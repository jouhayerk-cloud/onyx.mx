import { fromJsonSchema, type JsonSchemaType, type McpServer } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ALL_ONYX_TOOLS } from "../../supabase/functions/_shared/allTools.ts";
import { executeOnyxDataTool } from "../../supabase/functions/_shared/onyxDataHandlers.ts";
import { canUse, type CallerContext } from "./caller.ts";

/**
 * Converts a snake_case tool name into a Title Case display name.
 */
function humanizeToolName(name: string): string {
  return name
    .split("_")
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ");
}

/**
 * Registers role-authorized Onyx.mx data tools from ALL_ONYX_TOOLS onto the McpServer instance.
 */
export function registerOnyxTools(
  server: McpServer,
  supabase: SupabaseClient,
  caller: CallerContext
): void {
  for (const tool of ALL_ONYX_TOOLS) {
    if (!canUse(tool.requiredRoles, caller)) continue;

    server.registerTool(
      tool.name,
      {
        title: humanizeToolName(tool.name),
        description: tool.description,
        inputSchema: fromJsonSchema<Record<string, unknown>>(
          tool.inputSchema as JsonSchemaType
        ),
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
        },
      },
      async (args) => {
        if (!canUse(tool.requiredRoles, caller)) {
          const effectiveRole = caller.isServiceRole ? "Developer" : caller.role;
          return {
            content: [
              {
                type: "text" as const,
                text: `Forbidden: role '${effectiveRole}' not permitted for tool '${tool.name}'. Requires one of: ${tool.requiredRoles.join(", ")}`,
              },
            ],
            isError: true,
          };
        }

        try {
          const result = await executeOnyxDataTool(
            supabase,
            tool.name,
            args ?? {},
            caller
          );
          return {
            content: result.content,
            isError: result.isError,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return {
            content: [
              {
                type: "text" as const,
                text: `Error executing tool '${tool.name}': ${message}`,
              },
            ],
            isError: true,
          };
        }
      }
    );
  }
}
