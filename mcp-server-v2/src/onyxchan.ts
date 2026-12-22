import {
  fromJsonSchema,
  type CallToolResult,
  type JsonSchemaType,
  type McpServer,
} from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canUse, type OnyxCaller } from "./caller.ts";
import {
  DEVICE_TOOLS,
  dispatchOnyxchanTool,
  listOnyxchanTools,
  type DispatchContext,
  type DispatchToolResult,
  type MinimalSupabaseClient,
} from "../../supabase/functions/_shared/onyxchanDispatch.ts";
import type { OnyxChanTool } from "../../supabase/functions/_shared/onyxchanTools.ts";
import {
  DEVICE_TELEMETRY_ROLES,
  FINANCE_ROLES,
  INTERNAL_STAFF,
} from "../../supabase/functions/_shared/onyxDataTools.ts";

/**
 * Pure read-only database query tools in ONYXCHAN_TOOLS.
 * Every other OnyxChan tool either broadcasts a Realtime DEVICE_COMMAND to robot
 * hardware (including ping_robot) or broadcasts STATE_UPDATE / BATCH_UPDATE to
 * mutate Jotai atoms in connected Onyx.mx browser clients.
 */
const READ_ONLY_ONYXCHAN_TOOLS: ReadonlySet<string> = new Set([
  "get_robot_status",
  "query_payment_status",
  "count_vendor_items",
  "resolve_tag",
]);

/**
 * Unredacted legacy OnyxChan inventory query tools excluded for non-device callers
 * (`inventory_search` and `inventory_get_item` cover them with cost redaction).
 */
const UNREDACTED_INVENTORY_TOOLS: ReadonlySet<string> = new Set([
  "query_inventory",
  "query_inventory_item",
]);

/**
 * Device-scoped tools whose `device_id` argument is pinned to the authenticated
 * device's own ID in `onyxchan-mcp/index.ts` (confused-deputy prevention).
 */
const DEVICE_SELF_SCOPED_TOOLS: ReadonlySet<string> = new Set([
  "get_robot_status",
  "ping_robot",
]);

interface ResolvedOnyxchanCaller {
  authorized: boolean;
  kind: "device" | "staff";
  role: string;
  deviceId?: string;
}

/**
 * Resolves an OnyxCaller to the OnyxChan edge function's caller model:
 * - Personal `mcp_` tokens (`authKind === "mcp"`) are rejected (matching legacy `onyxchan-mcp`).
 * - Service-role callers map to staff ("Developer"), matching `./caller.ts`.
 * - Empty/missing role is rejected, mirroring `onyxchan-mcp/index.ts` (`!row?.role` -> 403).
 * - Role `"device"` is restricted to `DEVICE_TOOLS` and pins self-scoped `device_id`.
 * - Internal staff roles act as `"staff"` with role-gated OnyxChan tool access.
 */
function resolveOnyxchanCaller(caller: OnyxCaller): ResolvedOnyxchanCaller {
  if (caller.authKind === "mcp") {
    return { authorized: false, kind: "staff", role: "" };
  }

  const effectiveRole = caller.isServiceRole
    ? "Developer"
    : (caller.role ?? "").trim();

  if (!effectiveRole) {
    return { authorized: false, kind: "staff", role: "" };
  }

  const deviceId =
    typeof caller.deviceId === "string" ? caller.deviceId : undefined;

  if (effectiveRole === "device") {
    return {
      authorized: true,
      kind: "device",
      role: "device",
      deviceId,
    };
  }

  return {
    authorized: true,
    kind: "staff",
    role: effectiveRole,
  };
}

function getToolRequiredRoles(tool: OnyxChanTool): string[] | undefined {
  if (
    "requiredRoles" in tool &&
    Array.isArray((tool as { requiredRoles?: unknown }).requiredRoles)
  ) {
    return (tool as { requiredRoles: string[] }).requiredRoles;
  }
  return undefined;
}

function isCallerAllowedForTool(
  tool: OnyxChanTool,
  caller: OnyxCaller,
  resolved: ResolvedOnyxchanCaller
): boolean {
  if (!resolved.authorized) {
    return false;
  }

  const requiredRoles = getToolRequiredRoles(tool);
  if (requiredRoles) {
    return canUse(requiredRoles, caller);
  }

  if (resolved.kind === "device") {
    return DEVICE_TOOLS.has(tool.name);
  }

  if (UNREDACTED_INVENTORY_TOOLS.has(tool.name)) {
    return false;
  }

  // Stricter than onyxchan-mcp: one server now also faces Vendor callers, so OnyxChan is staff-only,
  // money stays behind FINANCE_ROLES, and non-device robot telemetry requires DEVICE_TELEMETRY_ROLES.
  if (!INTERNAL_STAFF.includes(resolved.role)) {
    return false;
  }
  if (tool.name === "query_payment_status") {
    return FINANCE_ROLES.includes(resolved.role);
  }
  if (tool.name === "get_robot_status") {
    return DEVICE_TELEMETRY_ROLES.includes(resolved.role);
  }

  return true;
}

function scopeArgsForCaller(
  toolName: string,
  rawArgs: Record<string, unknown>,
  resolved: ResolvedOnyxchanCaller
): Record<string, unknown> {
  if (
    resolved.kind === "device" &&
    resolved.deviceId &&
    DEVICE_SELF_SCOPED_TOOLS.has(toolName)
  ) {
    return { ...rawArgs, device_id: resolved.deviceId };
  }
  return rawArgs;
}

function humanizeToolName(name: string): string {
  return name
    .split("_")
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function toCallToolResult(result: DispatchToolResult): CallToolResult {
  const content =
    result.content && result.content.length > 0
      ? result.content.map((item) => ({
          type: "text" as const,
          text: String(item.text),
        }))
      : [
          {
            type: "text" as const,
            text:
              "error" in result && result.error?.message
                ? String(result.error.message)
                : "Unknown OnyxChan tool error",
          },
        ];

  if (result.isError) {
    return { isError: true, content };
  }

  return { content };
}

/**
 * Registers OnyxChan robot, data, and remote UI atom control tools from
 * `_shared/onyxchanTools.ts` / `_shared/onyxchanDispatch.ts` onto the MCP v2
 * server, applying the same caller-role filtering as `onyxchan-mcp/index.ts`.
 *
 * All 16 tools defined in `onyxchan-mcp/index.ts` (including the 4 remote UI
 * atom tools: `app_change_view`, `app_search_inventory`,
 * `app_open_inventory_artifact`, `app_open_add_item`) live in `ONYXCHAN_TOOLS`
 * and execute in Node via Supabase Realtime broadcast and PostgREST queries
 * through `dispatchOnyxchanTool`.
 */
export function registerOnyxchanTools(
  server: McpServer,
  supabase: SupabaseClient,
  caller: OnyxCaller
): void {
  const resolved = resolveOnyxchanCaller(caller);
  if (!resolved.authorized) {
    return;
  }

  const { tools } = listOnyxchanTools(
    resolved.kind === "device" ? "device" : resolved.role
  );

  for (const tool of tools) {
    if (!isCallerAllowedForTool(tool, caller, resolved)) {
      continue;
    }

    const isReadOnly = READ_ONLY_ONYXCHAN_TOOLS.has(tool.name);
    const inputSchema = fromJsonSchema<Record<string, unknown>>(
      tool.inputSchema as JsonSchemaType
    );

    try {
      server.registerTool(
        tool.name,
        {
          title: humanizeToolName(tool.name),
          description: tool.description,
          inputSchema,
          annotations: isReadOnly
            ? {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
              }
            : {
                readOnlyHint: false,
                destructiveHint: false,
              },
        },
        async (args) => {
          const currentResolved = resolveOnyxchanCaller(caller);
          if (!isCallerAllowedForTool(tool, caller, currentResolved)) {
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text:
                    currentResolved.kind === "device"
                      ? `Device tokens may not call ${tool.name}`
                      : `Forbidden: role '${currentResolved.role || "unknown"}' is not authorized to call tool '${tool.name}'`,
                },
              ],
            };
          }

          const rawArgs =
            args && typeof args === "object" && !Array.isArray(args)
              ? args
              : {};
          const scopedArgs = scopeArgsForCaller(
            tool.name,
            rawArgs,
            currentResolved
          );

          const dispatchCtx: DispatchContext = {
            caller: {
              kind: currentResolved.kind,
              role: currentResolved.role,
              ...(currentResolved.deviceId
                ? { deviceId: currentResolved.deviceId }
                : {}),
            },
            kind: currentResolved.kind,
            role: currentResolved.role,
            ...(currentResolved.deviceId
              ? { deviceId: currentResolved.deviceId }
              : {}),
            client: supabase as unknown as MinimalSupabaseClient,
          };

          try {
            const result = await dispatchOnyxchanTool(
              tool.name,
              scopedArgs,
              dispatchCtx
            );
            return toCallToolResult(result);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text: `Error executing ${tool.name}: ${message}`,
                },
              ],
            };
          }
        }
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("already registered")) {
        console.error(
          `[onyxchan] Skipping already-registered tool "${tool.name}": ${message}`
        );
        continue;
      }
      throw err;
    }
  }
}
