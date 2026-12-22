import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Resource, ServerExtension } from "@modelcontextprotocol/server";
import {
  DIRECTORY_MIME_TYPE,
  SkillsExtension,
  skillEntry,
  type Skill,
  type SkillReadResult,
  type SkillSource,
  type SkillWarning,
} from "@modelcontextprotocol/server/ext/skills";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SKILLS_ROOT = path.resolve(MODULE_DIR, "../../.claude/skills");

const UTF8_ENCODER = new TextEncoder();
const MIME_BY_EXT: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  json: "application/json",
  yaml: "application/yaml",
  yml: "application/yaml",
  py: "text/x-python",
  sh: "application/x-sh",
  bash: "application/x-sh",
  js: "text/javascript",
  mjs: "text/javascript",
  ts: "text/typescript",
  html: "text/html",
  css: "text/css",
  csv: "text/csv",
  xml: "application/xml",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
};

interface IndexedFile {
  fsPath: string;
  mimeType: string;
  slug?: string; // set only for SKILL.md so frontmatter name normalization stays consistent
}

interface LoadedCatalog {
  skills: Skill[];
  byUri: Map<string, Skill>;
  files: Map<string, IndexedFile>;
  dirs: Map<string, Resource[]>;
  listed: Resource[];
}

function compareUris(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function canonicalUri(uri: string): string | undefined {
  try {
    return new URL(uri).href;
  } catch {
    return undefined;
  }
}

function decodeUtf8Lossless(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function mimeTypeFor(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return "application/octet-stream";
  const ext = fileName.slice(dot + 1).toLowerCase();
  return Object.hasOwn(MIME_BY_EXT, ext) ? MIME_BY_EXT[ext] : "application/octet-stream";
}

function slugifySkillName(dirName: string): string {
  return dirName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * SEP-2640 requires frontmatter `name` to match `^[a-z0-9]+(?:-[a-z0-9]+)*$` and the
 * skill directory URI segment. Rewrites only the top-level `name:` line when needed so
 * published entries and served `SKILL.md` bytes stay digest- and frontmatter-consistent.
 */
function normalizeSkillMd(bytes: Uint8Array, slug: string): Uint8Array {
  const text = decodeUtf8Lossless(bytes);
  if (text === undefined) return bytes;
  const match = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/.exec(text);
  if (!match) return bytes;
  const [, open, frontmatter, close] = match;
  const rewritten = frontmatter.replace(/^name:[ \t]*[^\r\n]*/m, `name: ${slug}`);
  if (rewritten === frontmatter) return bytes;
  return UTF8_ENCODER.encode(open + rewritten + close + text.slice(match[0].length));
}

async function collectFiles(
  dir: string,
  prefix: string,
  visitedDirs: Set<string>,
  out: Map<string, { fsPath: string; bytes: Uint8Array }>
): Promise<void> {
  const real = await realpath(dir);
  if (visitedDirs.has(real)) return;
  visitedDirs.add(real);

  const names = (await readdir(dir)).sort(compareUris);
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const fullPath = path.join(dir, name);
    let info;
    try {
      info = await stat(fullPath);
    } catch {
      continue;
    }
    const rel = prefix === "" ? name : `${prefix}/${name}`;
    if (info.isDirectory()) {
      await collectFiles(fullPath, rel, visitedDirs, out);
    } else if (info.isFile()) {
      const buf = await readFile(fullPath);
      out.set(rel, {
        fsPath: fullPath,
        bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      });
    }
  }
}

async function loadCatalog(
  root: string,
  warn: (warning: SkillWarning) => void
): Promise<LoadedCatalog> {
  const skills: Skill[] = [];
  const byUri = new Map<string, Skill>();
  const files = new Map<string, IndexedFile>();
  const dirChildren = new Map<string, Map<string, Resource>>();
  const listed: Resource[] = [];

  let topEntries: string[];
  try {
    topEntries = (await readdir(root)).sort(compareUris);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warn({ path: root, message: `skills directory unavailable: ${msg}` });
    return { skills, byUri, files, dirs: new Map(), listed };
  }

  const seenSlugs = new Set<string>();
  const addDirChild = (dirUri: string, child: Resource) => {
    let map = dirChildren.get(dirUri);
    if (!map) {
      map = new Map();
      dirChildren.set(dirUri, map);
    }
    map.set(child.uri, child);
  };

  for (const dirName of topEntries) {
    if (dirName.startsWith(".")) continue;
    const skillDir = path.join(root, dirName);
    let info;
    try {
      info = await stat(skillDir);
    } catch {
      continue;
    }
    if (!info.isDirectory()) continue;

    const slug = slugifySkillName(dirName);
    if (!slug || seenSlugs.has(slug)) {
      warn({ path: dirName, message: `invalid or duplicate skill slug "${slug}" (skipped)` });
      continue;
    }

    const collected = new Map<string, { fsPath: string; bytes: Uint8Array }>();
    await collectFiles(skillDir, "", new Set(), collected);
    const manifest = collected.get("SKILL.md");
    if (!manifest) continue;

    const fileMap: Record<string, Uint8Array> = {};
    for (const [rel, item] of collected) {
      fileMap[rel] = rel === "SKILL.md" ? normalizeSkillMd(item.bytes, slug) : item.bytes;
    }

    let entry: Skill;
    try {
      entry = await skillEntry(slug, fileMap);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warn({ path: `${dirName}/SKILL.md`, message: `${msg} (skipped)` });
      continue;
    }

    seenSlugs.add(slug);
    skills.push(entry);
    byUri.set(entry.uri, entry);

    const rootUri = entry.uri.slice(0, -"/SKILL.md".length);
    const resources = entry.resources === "dynamic" ? [] : entry.resources;
    let manifestSize = 0;

    for (const res of resources) {
      const relPath = res.uri
        .slice(rootUri.length + 1)
        .split("/")
        .map(decodeURIComponent)
        .join("/");
      const sourceFile = collected.get(relPath);
      if (!sourceFile) continue;

      const mimeType = mimeTypeFor(relPath);
      const isManifest = relPath === "SKILL.md";
      if (isManifest) manifestSize = res.size;

      files.set(res.uri, {
        fsPath: sourceFile.fsPath,
        mimeType,
        slug: isManifest ? slug : undefined,
      });

      const lastSlash = res.uri.lastIndexOf("/");
      const parentUri = res.uri.slice(0, lastSlash);
      addDirChild(parentUri, {
        uri: res.uri,
        name: decodeURIComponent(res.uri.slice(lastSlash + 1)),
        mimeType,
        size: res.size,
      });

      let cur = parentUri;
      while (cur.length > rootUri.length) {
        const upSlash = cur.lastIndexOf("/");
        const upUri = cur.slice(0, upSlash);
        addDirChild(upUri, {
          uri: cur,
          name: decodeURIComponent(cur.slice(upSlash + 1)),
          mimeType: DIRECTORY_MIME_TYPE,
        });
        cur = upUri;
      }
    }

    listed.push({
      uri: entry.uri,
      name: entry.frontmatter.name,
      description: entry.frontmatter.description,
      mimeType: "text/markdown",
      size: manifestSize,
    });
  }

  skills.sort((a, b) => compareUris(a.uri, b.uri));
  listed.sort((a, b) => compareUris(a.uri, b.uri));

  const dirs = new Map<string, Resource[]>();
  for (const [dirUri, childMap] of dirChildren) {
    dirs.set(
      dirUri,
      Array.from(childMap.values()).sort((a, b) => compareUris(a.uri, b.uri))
    );
  }

  return { skills, byUri, files, dirs, listed };
}

export function resolveSkillsRoot(): string {
  const override = process.env.ONYX_SKILLS_DIR?.trim();
  return override ? path.resolve(override) : DEFAULT_SKILLS_ROOT;
}

let cachedSkillsExtension:
  | { root: string; extension: ServerExtension }
  | undefined;

/**
 * Synchronous factory returning the MCP Skills extension (`io.modelcontextprotocol/skills`).
 * Lazily builds and caches one extension + catalog per process (keyed by resolved root)
 * so repeated `buildServer` calls reuse the same instance without rescanning disk.
 */
export function skillsExtension(): ServerExtension {
  const root = resolveSkillsRoot();
  if (cachedSkillsExtension && cachedSkillsExtension.root === root) {
    return cachedSkillsExtension.extension;
  }

  const warn = (warning: SkillWarning) => {
    console.error(`[mcp-skills] ${warning.path}: ${warning.message}`);
  };

  let catalogPromise: Promise<LoadedCatalog> | undefined;
  const getCatalog = (): Promise<LoadedCatalog> => {
    if (!catalogPromise) {
      catalogPromise = loadCatalog(root, warn).catch((err) => {
        catalogPromise = undefined;
        throw err;
      });
    }
    return catalogPromise;
  };

  const source: SkillSource = {
    async list() {
      const catalog = await getCatalog();
      return { skills: catalog.skills };
    },

    async get(uri) {
      const canonical = canonicalUri(uri);
      if (canonical === undefined) return undefined;
      const catalog = await getCatalog();
      return catalog.byUri.get(canonical);
    },

    async read(uri): Promise<SkillReadResult | undefined> {
      const canonical = canonicalUri(uri);
      if (canonical === undefined) return undefined;
      const catalog = await getCatalog();
      const file = catalog.files.get(canonical);
      if (!file) return undefined;

      const buf = await readFile(file.fsPath);
      const raw = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      const bytes = file.slug !== undefined ? normalizeSkillMd(raw, file.slug) : raw;
      const text = decodeUtf8Lossless(bytes);
      return text === undefined
        ? { bytes, mimeType: file.mimeType }
        : { text, mimeType: file.mimeType };
    },

    async readDirectory(uri) {
      const canonical = canonicalUri(uri);
      if (canonical === undefined) return undefined;
      const key = canonical.endsWith("/") ? canonical.slice(0, -1) : canonical;
      const catalog = await getCatalog();
      const children = catalog.dirs.get(key);
      return children ? { resources: children } : undefined;
    },

    async listResources() {
      const catalog = await getCatalog();
      return catalog.listed;
    },
  };

  const extension = new SkillsExtension({ source, onWarning: warn });
  cachedSkillsExtension = { root, extension };
  return extension;
}
