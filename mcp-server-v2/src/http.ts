import dotenv from "dotenv";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createMcpHandler,
  DEFAULT_MAX_REQUEST_BODY_SIZE,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  allowRequest,
  isMcpToken,
  lookupMcpToken,
} from "../../supabase/functions/_shared/mcpToken.ts";
import { escapeLikeValue } from "../../supabase/functions/_shared/likeEscape.ts";
import type { OnyxCaller } from "./caller.ts";
import { buildServer } from "./server.ts";

const SERVER_NAME = "onyx-mx-mcp-server";
const SERVER_VERSION = "2.0.0";
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 8787;
const DEFAULT_ALLOWED_ORIGIN = "https://jouhayerk-cloud.github.io";
const RATE_LIMIT_MAX = 120;
const RATE_LIMIT_WINDOW_MS = 60_000;

const CORS_BASE_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

type AuthOutcome =
  | { ok: true; caller: OnyxCaller }
  | { ok: false; status: number; message: string };

function getAllowedOrigins(): Set<string> {
  const raw = process.env.ONYXCHAN_ALLOWED_ORIGIN;
  const source =
    raw && raw.trim().length > 0 ? raw : DEFAULT_ALLOWED_ORIGIN;
  return new Set(
    source
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0 && entry !== "*")
  );
}

function resolveAllowedOrigin(originHeader: string | null): string | null {
  const origin = originHeader?.trim() ?? "";
  if (!origin) return null;
  return getAllowedOrigins().has(origin) ? origin : null;
}

function appendVaryOrigin(headers: Headers): void {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("Vary", "Origin");
    return;
  }
  const tokens = existing
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  if (!tokens.includes("origin")) {
    headers.set("Vary", `${existing}, Origin`);
  }
}

function buildCorsHeaders(originHeader: string | null): Headers {
  const headers = new Headers(CORS_BASE_HEADERS);
  headers.set("Vary", "Origin");
  const allowedOrigin = resolveAllowedOrigin(originHeader);
  if (allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }
  return headers;
}

function jsonResponse(
  originHeader: string | null,
  status: number,
  body: unknown
): Response {
  const headers = buildCorsHeaders(originHeader);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), {
    status,
    headers,
  });
}

function jsonRpcErrorResponse(
  originHeader: string | null,
  status: number,
  code: number,
  message: string
): Response {
  return jsonResponse(originHeader, status, {
    jsonrpc: "2.0",
    id: null,
    error: { code, message },
  });
}

function withCors(req: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_BASE_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  appendVaryOrigin(headers);
  const allowedOrigin = resolveAllowedOrigin(req.headers.get("origin"));
  if (allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
  } else {
    headers.delete("Access-Control-Allow-Origin");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  return token.length > 0 ? token : null;
}

function getDeviceId(caller: OnyxCaller): string | null {
  if (caller.role !== "device" || caller.isServiceRole) return null;
  if (typeof caller.deviceId === "string") {
    const trimmed = caller.deviceId.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function buildAuthInfo(caller: OnyxCaller): AuthInfo {
  const deviceId = getDeviceId(caller);
  return {
    // Keep token empty so bearer secrets never travel into downstream context or logs.
    token: "",
    clientId: deviceId ? `device:${deviceId}` : `role:${caller.role}`,
    scopes: [],
    extra: { caller },
  };
}

function toOptionalInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

/**
 * Default bearer authenticator ported from `supabase/functions/onyx-mcp/index.ts`
 * and `supabase/functions/onyxchan-mcp/index.ts`.
 * Supports:
 * - `ocd_` hardware device tokens via `verify_device_token` RPC -> `{ role: "device", deviceId }`
 * - `mcp_` personal MCP tokens via `_shared/mcpToken.ts` (`lookupMcpToken` + `allowRequest`)
 * - Supabase Auth JWTs resolved against `app_users` (by `id` with escaped `email` fallback)
 */
async function authenticateDefault(
  supabase: SupabaseClient,
  req: Request
): Promise<AuthOutcome> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: Missing or malformed Authorization header",
    };
  }

  // 1. OnyxChan hardware device token (ocd_...)
  if (token.startsWith("ocd_")) {
    const { data: deviceData, error } = await supabase.rpc(
      "verify_device_token",
      { p_token: token }
    );
    const resolvedId =
      typeof deviceData === "object" && deviceData !== null
        ? String((deviceData as Record<string, unknown>).device_id ?? "")
        : String(deviceData ?? "");

    if (error || !resolvedId) {
      return {
        ok: false,
        status: 401,
        message: "Unauthorized: Invalid or revoked device token",
      };
    }

    if (!allowRequest(`dev:${resolvedId}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS)) {
      return {
        ok: false,
        status: 429,
        message: "Rate limit exceeded",
      };
    }

    const deviceCaller: OnyxCaller = {
      role: "device",
      deviceId: resolvedId,
      authKind: "device",
    };
    return { ok: true, caller: deviceCaller };
  }

  // 2. Personal MCP token (mcp_...)
  if (isMcpToken(token)) {
    const found = await lookupMcpToken(supabase, token);
    if (!found.ok) {
      return {
        ok: false,
        status: found.status,
        message: found.error,
      };
    }

    if (!allowRequest(`mcp:${found.tokenId}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS)) {
      return {
        ok: false,
        status: 429,
        message: "Rate limit exceeded",
      };
    }

    const owner = found.appUser;
    const role = typeof owner.role === "string" ? owner.role.trim() : "";
    if (!role) {
      return {
        ok: false,
        status: 403,
        message: "Forbidden: No application role assigned",
      };
    }

    return {
      ok: true,
      caller: {
        role,
        vendorPrefix:
          role === "Vendor"
            ? ((owner.vendor_prefix as string | undefined) ?? undefined)
            : undefined,
        authKind: "mcp",
      },
    };
  }

  // 3. Supabase Auth JWT + app_users RBAC lookup
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(token);

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized: Invalid or expired token",
    };
  }

  let appUser: Record<string, unknown> | null = null;
  const { data: userById } = await supabase
    .from("app_users")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (userById) {
    appUser = userById as Record<string, unknown>;
  } else if (user.email) {
    const { data: userByEmail } = await supabase
      .from("app_users")
      .select("*")
      .ilike("email", escapeLikeValue(user.email))
      .maybeSingle();
    if (userByEmail) {
      appUser = userByEmail as Record<string, unknown>;
    }
  }

  if (!appUser) {
    return {
      ok: false,
      status: 403,
      message: "Forbidden: User not provisioned in app_users",
    };
  }

  const isActive = appUser.active !== false && appUser.is_active !== false;
  if (!isActive) {
    return {
      ok: false,
      status: 403,
      message: "Forbidden: Account is inactive",
    };
  }

  const role = typeof appUser.role === "string" ? appUser.role.trim() : "";
  if (!role) {
    return {
      ok: false,
      status: 403,
      message: "Forbidden: No application role assigned",
    };
  }

  let vendorPrefix: string | undefined;
  if (role === "Vendor") {
    vendorPrefix =
      (appUser.vendor_prefix as string | undefined) ??
      (user.user_metadata?.vendor_prefix as string | undefined) ??
      undefined;
  }

  return {
    ok: true,
    caller: {
      role,
      vendorPrefix,
      authKind: "jwt",
    },
  };
}

function errorCodeForStatus(status: number): number {
  if (status === 401) return -32001;
  if (status === 403) return -32003;
  if (status === 429) return -32029;
  return -32000;
}

/**
 * Creates a web-standard `(req: Request) => Promise<Response>` handler serving:
 * - `OPTIONS *` -> CORS preflight (allow-list via `ONYXCHAN_ALLOWED_ORIGIN`)
 * - `GET /health` -> 200 JSON `{ ok: true, name, version }`
 * - `POST | GET | DELETE /mcp` and `/` -> Stateless MCP Streamable HTTP via `createMcpHandler`
 * - `POST /heartbeat` -> OnyxChan device telemetry heartbeat (`record_device_heartbeat` RPC, device tokens only)
 * - Everything else -> 404
 */
export function createHttpHandler(
  supabase: SupabaseClient,
  resolveCaller?: (req: Request) => Promise<OnyxCaller | null>
): (req: Request) => Promise<Response> {
  const mcpHandler = createMcpHandler(
    (ctx) => {
      const caller = ctx.authInfo?.extra?.caller as OnyxCaller | undefined;
      if (!caller) {
        throw new Error("Caller context missing for MCP request");
      }
      return buildServer(supabase, caller);
    },
    {
      legacy: "stateless",
      responseMode: "json",
      logger: {
        warn: (...args: unknown[]) => console.error(...args),
      },
      onerror: (err: Error) => {
        console.error("[onyx-mx-mcp-server] HTTP transport error:", err);
      },
    }
  );

  const resolveAuth = async (req: Request): Promise<AuthOutcome> => {
    if (resolveCaller) {
      const caller = await resolveCaller(req);
      if (!caller) {
        return { ok: false, status: 401, message: "Unauthorized" };
      }
      return { ok: true, caller };
    }
    return authenticateDefault(supabase, req);
  };

  return async (req: Request): Promise<Response> => {
    const method = req.method.toUpperCase();
    const origin = req.headers.get("origin");

    // 1. CORS preflight
    if (method === "OPTIONS") {
      return new Response("ok", {
        status: 200,
        headers: buildCorsHeaders(origin),
      });
    }

    const url = new URL(req.url);
    let pathname = url.pathname;
    if (pathname.length > 1 && pathname.endsWith("/")) {
      pathname = pathname.slice(0, -1);
    }

    // 2. Health endpoint
    if (method === "GET" && pathname === "/health") {
      return jsonResponse(origin, 200, {
        ok: true,
        name: SERVER_NAME,
        version: SERVER_VERSION,
      });
    }

    // 3. Stateless MCP Streamable HTTP (/mcp and / for POST, GET, DELETE; SDK returns 405 where appropriate)
    if (
      (method === "POST" || method === "GET" || method === "DELETE") &&
      (pathname === "/mcp" || pathname === "/")
    ) {
      const auth = await resolveAuth(req);
      if (!auth.ok) {
        return jsonRpcErrorResponse(
          origin,
          auth.status,
          errorCodeForStatus(auth.status),
          auth.message
        );
      }

      const response = await mcpHandler.fetch(req, {
        authInfo: buildAuthInfo(auth.caller),
      });
      return withCors(req, response);
    }

    // 4. OnyxChan device heartbeat (device token only; device_id always from credential)
    if (method === "POST" && pathname === "/heartbeat") {
      const auth = await resolveAuth(req);
      if (!auth.ok) {
        return jsonResponse(origin, auth.status, { error: auth.message });
      }

      const deviceId = getDeviceId(auth.caller);
      if (!deviceId) {
        return jsonResponse(origin, 403, {
          error: "Forbidden: Device token required for heartbeat",
        });
      }

      const rawBody = await req.json().catch(() => ({}));
      const body =
        rawBody && typeof rawBody === "object"
          ? (rawBody as Record<string, unknown>)
          : {};

      const { error } = await supabase.rpc("record_device_heartbeat", {
        p_device_id: deviceId,
        p_battery: toOptionalInt(body.battery),
        p_rssi: toOptionalInt(body.rssi),
      });

      if (error) {
        return jsonResponse(origin, 500, { error: `heartbeat failed: ${error.message}` });
      }

      return jsonResponse(origin, 200, { status: "ok", device_id: deviceId });
    }

    // 5. Fallback 404
    return jsonResponse(origin, 404, { error: "Not Found" });
  };
}

// ── Node HTTP <-> Web Request/Response Adapter ───────────────────────────────

async function readIncomingBody(
  req: IncomingMessage,
  maxBytes: number
): Promise<Uint8Array | "too_large"> {
  const declaredLength = req.headers["content-length"];
  if (declaredLength !== undefined) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      req.resume();
      return "too_large";
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      return "too_large";
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks);
}

async function nodeToWebRequest(
  req: IncomingMessage,
  res: ServerResponse,
  defaultPort: number
): Promise<Request | Response> {
  const method = (req.method ?? "GET").toUpperCase();
  const host = req.headers.host ?? `localhost:${defaultPort}`;
  const url = new URL(req.url ?? "/", `http://${host}`);

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, value);
    }
  }

  const abortController = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  if (method === "GET" || method === "HEAD") {
    return new Request(url, {
      method,
      headers,
      signal: abortController.signal,
    });
  }

  const body = await readIncomingBody(req, DEFAULT_MAX_REQUEST_BODY_SIZE);
  if (body === "too_large") {
    const originHeader = Array.isArray(req.headers.origin)
      ? req.headers.origin[0] ?? null
      : req.headers.origin ?? null;
    return jsonRpcErrorResponse(
      originHeader,
      413,
      -32000,
      `Request body too large (max ${DEFAULT_MAX_REQUEST_BODY_SIZE} bytes)`
    );
  }

  return new Request(url, {
    method,
    headers,
    body: body.byteLength > 0 ? body : undefined,
    signal: abortController.signal,
  });
}

async function sendWebResponse(
  webResponse: Response,
  nodeResponse: ServerResponse
): Promise<void> {
  nodeResponse.statusCode = webResponse.status;

  const setCookies =
    typeof webResponse.headers.getSetCookie === "function"
      ? webResponse.headers.getSetCookie()
      : [];

  webResponse.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    nodeResponse.setHeader(key, value);
  });

  if (setCookies.length > 0) {
    nodeResponse.setHeader("set-cookie", setCookies);
  }

  if (!webResponse.body) {
    nodeResponse.end();
    return;
  }

  const reader = webResponse.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        if (!nodeResponse.write(value)) {
          await new Promise<void>((resolve) => nodeResponse.once("drain", resolve));
        }
      }
    }
  } finally {
    reader.releaseLock();
    if (!nodeResponse.writableEnded) {
      nodeResponse.end();
    }
  }
}

// ── Main Guard (Standalone Node HTTP Server) ─────────────────────────────────

function resolveRealPath(targetPath: string): string {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  return (
    resolveRealPath(process.argv[1]) ===
    resolveRealPath(fileURLToPath(import.meta.url))
  );
}

function startStandaloneServer(): void {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);

  // Environment loading matching src/index.ts (duplicated so importing index.ts never starts stdio)
  const envPaths = [
    path.resolve(process.cwd(), "../.env.local"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "../.env"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "../.env.local"),
    path.resolve(__dirname, "../../.env.local"),
    path.resolve(__dirname, "../.env"),
    path.resolve(__dirname, "../../.env"),
  ];

  for (const envPath of envPaths) {
    dotenv.config({ path: envPath });
  }
  dotenv.config();

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseServiceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl) {
    console.error(
      "[ERROR] Missing SUPABASE_URL or VITE_SUPABASE_URL environment variable."
    );
    process.exit(1);
  }

  // No anon-key fallback: RLS denies anon on inventory/finance, so every data tool would fail quietly.
  if (!supabaseServiceKey) {
    console.error(
      "[ERROR] Missing SUPABASE_SERVICE_ROLE_KEY. Add it to git/app/.env.local (Supabase dashboard > Project Settings > API)."
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const host = process.env.HOST?.trim() || DEFAULT_HOST;
  const rawPort = Number(process.env.PORT ?? DEFAULT_PORT);
  const port =
    Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535
      ? rawPort
      : DEFAULT_PORT;

  const handler = createHttpHandler(supabase);

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const webReqOrErr = await nodeToWebRequest(req, res, port);
        const webRes =
          webReqOrErr instanceof Response
            ? webReqOrErr
            : await handler(webReqOrErr);
        await sendWebResponse(webRes, res);
      } catch (err) {
        console.error("[onyx-mx-mcp-server] Unhandled HTTP request error:", err);
        if (!res.headersSent) {
          const originHeader = Array.isArray(req.headers.origin)
            ? req.headers.origin[0] ?? null
            : req.headers.origin ?? null;
          await sendWebResponse(
            jsonRpcErrorResponse(originHeader, 500, -32603, "Internal server error"),
            res
          );
        } else if (!res.writableEnded) {
          res.end();
        }
      }
    })();
  });

  server.listen(port, host, () => {
    console.error(
      `[onyx-mx-mcp-server] HTTP v2 server listening on http://${host}:${port} (/health, /mcp, /heartbeat).`
    );
    console.error(
      `[onyx-mx-mcp-server] Supabase endpoint: ${new URL(supabaseUrl).hostname}`
    );
  });
}

if (isMainModule()) {
  startStandaloneServer();
}
