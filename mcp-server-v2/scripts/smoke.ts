import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  Client,
  InMemoryTransport,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEVELOPER, type OnyxCaller } from "../src/caller.ts";
import { buildServer } from "../src/server.ts";
import { skillsExtension } from "../src/skills.ts";
import { ALL_ONYX_TOOLS } from "../../supabase/functions/_shared/allTools.ts";
import {
  ALL_STAFF,
  FINANCE_ROLES,
} from "../../supabase/functions/_shared/onyxDataTools.ts";
import { ONYXCHAN_TOOLS } from "../../supabase/functions/_shared/onyxchanTools.ts";
import { DEVICE_TOOLS } from "../../supabase/functions/_shared/onyxchanDispatch.ts";

const PROTOCOL_VERSION = "2026-07-28";

const UNREDACTED_EXCLUDED_TOOLS = new Set([
  "query_inventory",
  "query_inventory_item",
]);

const EXPECTED_ONYX_RESOURCES = [
  "onyx://schema/inventory",
  "onyx://schema/finance",
  "onyx://schema/logistics",
  "onyx://schema/production",
  "onyx://stats/overview",
  "onyx://config/vendors",
  "onyx://config/settings",
  "onyx://config/app",
] as const;

type ResolveCallerFn = (req: Request) => Promise<OnyxCaller | null>;
type CreateHttpHandlerFn = (
  supabase: SupabaseClient,
  resolveCaller?: ResolveCallerFn
) => (req: Request) => Promise<Response>;

const supabase = createClient("http://127.0.0.1:1", "dummy", {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

let passCount = 0;
let failCount = 0;
const failedChecks: string[] = [];

function check(name: string, ok: boolean, detail?: string): void {
  const suffix = detail ? ` — ${detail}` : "";
  if (ok) {
    passCount++;
    console.log(`PASS: ${name}${suffix}`);
  } else {
    failCount++;
    failedChecks.push(name);
    console.log(`FAIL: ${name}${suffix}`);
  }
}

async function withInMemoryClient<T>(
  caller: OnyxCaller,
  fn: (client: Client) => Promise<T>
): Promise<T> {
  const server = buildServer(supabase, caller);
  const client = new Client({
    name: "onyx-smoke-client",
    version: "1.0.0",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

function makeStatelessToolsListBody(id = 1): Record<string, unknown> {
  return {
    jsonrpc: "2.0",
    id,
    method: "tools/list",
    params: {
      _meta: {
        [PROTOCOL_VERSION_META_KEY]: PROTOCOL_VERSION,
        [CLIENT_CAPABILITIES_META_KEY]: {},
        [CLIENT_INFO_META_KEY]: { name: "onyx-smoke-http", version: "1.0.0" },
      },
    },
  };
}

function makeStatelessToolsListRequest(url: string, id = 1): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PROTOCOL_VERSION,
      "Mcp-Method": "tools/list",
    },
    body: JSON.stringify(makeStatelessToolsListBody(id)),
  });
}

async function extractJsonRpcResponse(
  res: Response
): Promise<Record<string, unknown> | null> {
  const contentType = res.headers.get("content-type") ?? "";
  const raw = await res.text();
  if (!raw.trim()) return null;

  if (contentType.includes("application/json")) {
    return JSON.parse(raw) as Record<string, unknown>;
  }

  if (contentType.includes("text/event-stream")) {
    const dataLines = raw
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        const parsed = JSON.parse(dataLines[i]) as Record<string, unknown>;
        if ("result" in parsed || "error" in parsed) return parsed;
      } catch {
        // Ignore non-JSON SSE frames
      }
    }
  }

  return null;
}

async function inspectResourcesAndSkills(client: Client): Promise<{
  resourceCount: number;
  resourcesSupported: boolean;
  skillsSupported: boolean;
  skillCount: number;
  promptsSupported: boolean;
  promptCount: number;
}> {
  const caps = client.getServerCapabilities();
  const resourcesSupported = Boolean(caps?.resources);
  const resourceCount = resourcesSupported
    ? (await client.listResources()).resources.length
    : 0;
  const promptsSupported = Boolean(caps?.prompts);
  const promptCount = promptsSupported
    ? (await client.listPrompts()).prompts.length
    : 0;
  const skillsClient = new SkillsClient(client);
  const { skills } = await skillsClient.list();
  return {
    resourceCount,
    resourcesSupported,
    skillsSupported: skillsClient.supported,
    skillCount: skills.length,
    promptsSupported,
    promptCount,
  };
}

async function main(): Promise<void> {
  const allOnyxNames = new Set(ALL_ONYX_TOOLS.map((t) => t.name));
  const onyxchanNames = new Set(ONYXCHAN_TOOLS.map((t) => t.name));
  const collisionCount = ONYXCHAN_TOOLS.filter((t) =>
    allOnyxNames.has(t.name)
  ).length;
  const excludedUnredactedCount = ONYXCHAN_TOOLS.filter(
    (t) => !allOnyxNames.has(t.name) && UNREDACTED_EXCLUDED_TOOLS.has(t.name)
  ).length;
  const expectedDevCount =
    ALL_ONYX_TOOLS.length +
    ONYXCHAN_TOOLS.length -
    collisionCount -
    excludedUnredactedCount;

  const observedToolNamesByCaller = new Map<string, string[]>();

  // ── 1. Developer caller: tools, resources, prompts, skills ────────────────
  let devToolCount = 0;

  try {
    await withInMemoryClient(DEVELOPER, async (client) => {
      const { tools } = await client.listTools();
      const toolNames = tools.map((t) => t.name);
      const uniqueNames = new Set(toolNames);
      devToolCount = tools.length;
      observedToolNamesByCaller.set("Developer", toolNames);

      check(
        "dev.tools.count",
        tools.length === expectedDevCount,
        `got ${tools.length}, expected ${expectedDevCount} (${ALL_ONYX_TOOLS.length} onyx + ${ONYXCHAN_TOOLS.length} onyxchan - ${collisionCount} collisions - ${excludedUnredactedCount} excluded unredacted inventory tools: query_inventory, query_inventory_item)`
      );
      check(
        "dev.tools.no_duplicates",
        uniqueNames.size === toolNames.length,
        `unique ${uniqueNames.size} / total ${toolNames.length}`
      );

      // Resources
      const { resources } = await client.listResources();
      const resourceUris = new Set(resources.map((r) => r.uri));
      const missingResources = EXPECTED_ONYX_RESOURCES.filter(
        (uri) => !resourceUris.has(uri)
      );
      check(
        "dev.resources.has_8_onyx_uris",
        missingResources.length === 0,
        missingResources.length === 0
          ? `all ${EXPECTED_ONYX_RESOURCES.length} onyx:// URIs present (total resources: ${resources.length})`
          : `missing: ${missingResources.join(", ")}`
      );

      // Prompts
      const { prompts } = await client.listPrompts();
      check(
        "dev.prompts.count_is_4",
        prompts.length === 4,
        `got ${prompts.length} (${prompts.map((p) => p.name).join(", ")})`
      );

      // Skills via @modelcontextprotocol/client/ext/skills
      const skillsClient = new SkillsClient(client);
      const { skills } = await skillsClient.list();
      const skillNames = skills.map((s) => s.frontmatter.name);
      check(
        "dev.skills.at_least_one",
        skillsClient.supported && skills.length >= 1,
        `supported=${skillsClient.supported}, count=${skills.length}`
      );
      check(
        "dev.skills.has_onyxmaster",
        skillNames.includes("onyxmaster"),
        `found=[${skillNames.join(", ")}]`
      );
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check("dev.in_memory_session", false, msg);
  }

  // Finding 6: module-level singleton for skills extension
  check(
    "skills.singleton_same_instance",
    skillsExtension() === skillsExtension(),
    "skillsExtension() returns cached singleton per process"
  );

  // ── 2. Vendor caller ──────────────────────────────────────────────────────
  try {
    await withInMemoryClient(
      { role: "Vendor", isServiceRole: false },
      async (client) => {
        const { tools } = await client.listTools();
        const names = tools.map((t) => t.name);
        observedToolNamesByCaller.set("Vendor", names);
        const leakedOnyxchan = names.filter((n) => onyxchanNames.has(n));

        check(
          "vendor.tools.fewer_than_developer",
          tools.length < devToolCount,
          `vendor=${tools.length}, developer=${devToolCount}`
        );
        check(
          "vendor.tools.no_onyxchan",
          leakedOnyxchan.length === 0,
          leakedOnyxchan.length === 0
            ? "0 OnyxChan tools exposed"
            : `exposed ${leakedOnyxchan.length} OnyxChan tools: ${leakedOnyxchan.join(", ")}`
        );
        check(
          "vendor.tools.no_query_payment_status",
          !names.includes("query_payment_status"),
          names.includes("query_payment_status")
            ? "query_payment_status was exposed"
            : "absent"
        );

        const surface = await inspectResourcesAndSkills(client);
        check(
          "vendor.resources_and_skills.zero",
          surface.resourceCount === 0 &&
            !surface.resourcesSupported &&
            !surface.skillsSupported &&
            surface.skillCount === 0 &&
            !surface.promptsSupported &&
            surface.promptCount === 0,
          `resources=${surface.resourceCount} (cap=${surface.resourcesSupported}), skills=${surface.skillCount} (supported=${surface.skillsSupported}), prompts=${surface.promptCount}`
        );
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check("vendor.in_memory_session", false, msg);
  }

  // ── 3. ClientBoss vs non-finance staff caller (ClientViewer) ──────────────
  try {
    await withInMemoryClient(
      { role: "ClientBoss", isServiceRole: false, authKind: "jwt" },
      async (client) => {
        const { tools } = await client.listTools();
        const names = tools.map((t) => t.name);
        observedToolNamesByCaller.set("ClientBoss", names);
        const hasQueryPayment = names.includes("query_payment_status");
        check(
          "clientboss.tools.has_query_payment_status",
          hasQueryPayment,
          `total=${tools.length}, present=${hasQueryPayment}`
        );
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check("clientboss.in_memory_session", false, msg);
  }

  const nonFinanceStaffRole =
    ALL_STAFF.find(
      (r) => !FINANCE_ROLES.includes(r) && r !== "Vendor" && r !== "Client"
    ) ?? ALL_STAFF.find((r) => !FINANCE_ROLES.includes(r));

  if (nonFinanceStaffRole) {
    try {
      await withInMemoryClient(
        { role: nonFinanceStaffRole, isServiceRole: false, authKind: "jwt" },
        async (client) => {
          const { tools } = await client.listTools();
          const names = tools.map((t) => t.name);
          observedToolNamesByCaller.set(nonFinanceStaffRole, names);
          const hasQueryPayment = names.includes("query_payment_status");
          check(
            "staff_non_finance.tools.no_query_payment_status",
            !hasQueryPayment,
            `role=${nonFinanceStaffRole}, total=${tools.length}, present=${hasQueryPayment}`
          );

          // Finding 3: get_robot_status for non-device requires DEVICE_TELEMETRY_ROLES
          const hasRobotStatus = names.includes("get_robot_status");
          check(
            "clientviewer.tools.no_get_robot_status",
            !hasRobotStatus,
            `role=${nonFinanceStaffRole}, get_robot_status present=${hasRobotStatus}`
          );

          // Finding 1: ClientViewer cannot list or read onyx://config/vendors (or onyx://schema/finance)
          const { resources } = await client.listResources();
          const uris = new Set(resources.map((r) => r.uri));
          const vendorsListed = uris.has("onyx://config/vendors");
          const financeSchemaListed = uris.has("onyx://schema/finance");
          let readBlocked = false;
          let readDetail = "unexpectedly succeeded";
          try {
            await client.readResource({ uri: "onyx://config/vendors" });
          } catch (err) {
            readBlocked = true;
            readDetail = err instanceof Error ? err.message : String(err);
          }
          check(
            "clientviewer.resources.cannot_read_config_vendors",
            !vendorsListed && !financeSchemaListed && readBlocked,
            `role=${nonFinanceStaffRole}, vendorsListed=${vendorsListed}, financeSchemaListed=${financeSchemaListed}, readBlocked=${readBlocked} (${readDetail})`
          );
        }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      check("staff_non_finance.in_memory_session", false, msg);
    }
  }

  // ── 4. Device caller ──────────────────────────────────────────────────────
  try {
    const deviceCaller: OnyxCaller = {
      role: "device",
      deviceId: "dev-test",
      isServiceRole: false,
      authKind: "device",
    };

    await withInMemoryClient(deviceCaller, async (client) => {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      observedToolNamesByCaller.set("device", names);
      const deviceOnyxchan = names.filter((n) => onyxchanNames.has(n));
      const unexpected = deviceOnyxchan.filter((n) => !DEVICE_TOOLS.has(n));
      const missing = [...DEVICE_TOOLS].filter(
        (n) => !deviceOnyxchan.includes(n)
      );

      check(
        "device.tools.only_device_tools",
        unexpected.length === 0 && missing.length === 0,
        `onyxchan=[${deviceOnyxchan.join(", ")}], expected=[${[...DEVICE_TOOLS].join(", ")}]`
      );

      const surface = await inspectResourcesAndSkills(client);
      check(
        "device.resources_and_skills.zero",
        surface.resourceCount === 0 &&
          !surface.resourcesSupported &&
          !surface.skillsSupported &&
          surface.skillCount === 0 &&
          !surface.promptsSupported &&
          surface.promptCount === 0,
        `resources=${surface.resourceCount} (cap=${surface.resourcesSupported}), skills=${surface.skillCount} (supported=${surface.skillsSupported}), prompts=${surface.promptCount}`
      );
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check("device.in_memory_session", false, msg);
  }

  // ── 4b. Finding 2: mcp_ personal token staff caller sees 0 OnyxChan tools ─
  try {
    const mcpStaffCaller: OnyxCaller = {
      role: "Developer",
      isServiceRole: false,
      authKind: "mcp",
    };

    await withInMemoryClient(mcpStaffCaller, async (client) => {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      observedToolNamesByCaller.set("mcp_staff", names);
      const leakedOnyxchan = names.filter((n) => onyxchanNames.has(n));

      check(
        "mcp_staff.tools.no_onyxchan",
        leakedOnyxchan.length === 0 && tools.length === ALL_ONYX_TOOLS.length,
        `total=${tools.length}, onyxchan=${leakedOnyxchan.length} (expected ${ALL_ONYX_TOOLS.length} onyx data tools, 0 onyxchan)`
      );
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check("mcp_staff.in_memory_session", false, msg);
  }

  // ── 4c. Finding 3: no caller sees query_inventory / query_inventory_item ──
  {
    const leaks: string[] = [];
    for (const [label, names] of observedToolNamesByCaller.entries()) {
      for (const forbidden of UNREDACTED_EXCLUDED_TOOLS) {
        if (names.includes(forbidden)) {
          leaks.push(`${label}:${forbidden}`);
        }
      }
    }
    check(
      "all_callers.tools.no_query_inventory",
      observedToolNamesByCaller.size >= 5 && leaks.length === 0,
      leaks.length === 0
        ? `checked ${observedToolNamesByCaller.size} caller profiles (${[...observedToolNamesByCaller.keys()].join(", ")}), none expose query_inventory or query_inventory_item`
        : `leaked: ${leaks.join(", ")}`
    );
  }

  // ── 5. HTTP handler (../src/http.ts) ──────────────────────────────────────
  let createHttpHandler: CreateHttpHandlerFn | undefined;
  try {
    const httpMod = (await import("../src/http.ts")) as {
      createHttpHandler?: CreateHttpHandlerFn;
    };
    if (typeof httpMod.createHttpHandler === "function") {
      createHttpHandler = httpMod.createHttpHandler;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check("http.module_import", false, msg);
  }

  if (!createHttpHandler) {
    const stubMsg =
      "createHttpHandler not exported from ../src/http.ts (still a W3 stub)";
    check("http.unauth.get_health_200", false, stubMsg);
    check("http.unauth.post_mcp_401", false, stubMsg);
    check("http.dev.post_tools_list_200_and_count", false, stubMsg);
    check("http.cors.disallowed_origin_preflight_no_acao", false, stubMsg);
    check("http.dev.get_mcp_not_404", false, stubMsg);
  } else {
    try {
      const unauthHandler = createHttpHandler(supabase, async () => null);
      const healthRes = await unauthHandler(
        new Request("http://x/health", { method: "GET" })
      );
      check(
        "http.unauth.get_health_200",
        healthRes.status === 200,
        `status=${healthRes.status}`
      );

      const unauthMcpRes = await unauthHandler(
        makeStatelessToolsListRequest("http://x/mcp", 1)
      );
      check(
        "http.unauth.post_mcp_401",
        unauthMcpRes.status === 401,
        `status=${unauthMcpRes.status}`
      );

      // Finding 4: disallowed-origin preflight gets no ACAO header (and Vary: Origin is set)
      const evilPreflightRes = await unauthHandler(
        new Request("http://x/mcp", {
          method: "OPTIONS",
          headers: { Origin: "https://evil.example" },
        })
      );
      const evilAcao = evilPreflightRes.headers.get(
        "access-control-allow-origin"
      );
      const evilVary = evilPreflightRes.headers.get("vary") ?? "";
      const allowedPreflightRes = await unauthHandler(
        new Request("http://x/mcp", {
          method: "OPTIONS",
          headers: { Origin: "https://jouhayerk-cloud.github.io" },
        })
      );
      const allowedAcao = allowedPreflightRes.headers.get(
        "access-control-allow-origin"
      );
      check(
        "http.cors.disallowed_origin_preflight_no_acao",
        evilAcao === null &&
          evilVary.toLowerCase().includes("origin") &&
          allowedAcao === "https://jouhayerk-cloud.github.io",
        `evilAcao=${String(evilAcao)}, vary=${evilVary}, defaultAllowedAcao=${String(allowedAcao)}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      check("http.unauth.error", false, msg);
    }

    try {
      const devHandler = createHttpHandler(supabase, async () => DEVELOPER);
      const devMcpRes = await devHandler(
        makeStatelessToolsListRequest("http://x/mcp", 2)
      );
      const payload = await extractJsonRpcResponse(devMcpRes);
      const result = payload?.result as
        | { tools?: Array<{ name: string }> }
        | undefined;
      const httpToolCount = Array.isArray(result?.tools)
        ? result.tools.length
        : -1;

      check(
        "http.dev.post_tools_list_200_and_count",
        devMcpRes.status === 200 && httpToolCount === devToolCount,
        `status=${devMcpRes.status}, tools=${httpToolCount}, expected=${devToolCount}`
      );

      // Finding 5: authed GET /mcp (and DELETE /mcp) reaches mcpHandler.fetch (not 404)
      const devGetRes = await devHandler(
        new Request("http://x/mcp", { method: "GET" })
      );
      const devDeleteRes = await devHandler(
        new Request("http://x/mcp", { method: "DELETE" })
      );
      check(
        "http.dev.get_mcp_not_404",
        devGetRes.status !== 404 && devDeleteRes.status !== 404,
        `GET /mcp status=${devGetRes.status}, DELETE /mcp status=${devDeleteRes.status}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      check("http.dev.error", false, msg);
    }
  }

  console.log(`\nSummary: ${passCount} passed, ${failCount} failed`);
  if (failedChecks.length > 0) {
    console.log(`Failed checks: ${failedChecks.join(", ")}`);
    process.exit(1);
  }
}

await main();
