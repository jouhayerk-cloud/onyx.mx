import { McpServer } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { INTERNAL_STAFF } from "../../supabase/functions/_shared/onyxDataTools.ts";
import { canUse, DEVELOPER, type OnyxCaller } from "./caller.ts";
import { registerOnyxTools } from "./tools.ts";
import { registerOnyxchanTools } from "./onyxchan.ts";
import { registerResources } from "./resources.ts";
import { registerPrompts } from "./prompts.ts";
import { skillsExtension } from "./skills.ts";

/**
 * Builds a fresh McpServer instance configured with Onyx.mx tools, OnyxChan tools,
 * resources, prompts, and the MCP Skills extension for the given caller context.
 */
export function buildServer(
  supabase: SupabaseClient,
  caller: OnyxCaller = DEVELOPER
): McpServer {
  const isInternalStaff = canUse(INTERNAL_STAFF, caller);

  const server = new McpServer(
    { name: "onyx-mx-mcp-server", version: "2.0.0" },
    {
      ...(isInternalStaff ? { extensions: [skillsExtension()] } : {}),
      // Route SDK diagnostics strictly to stderr so stdout stays reserved for JSON-RPC.
      logger: {
        warn: (...args: unknown[]) => console.error(...args),
      },
    }
  );

  // Registration order defines collision precedence: first registration wins (W2-A).
  registerOnyxTools(server, supabase, caller);
  registerOnyxchanTools(server, supabase, caller);
  registerResources(server, supabase, caller);
  registerPrompts(server, caller);

  return server;
}
