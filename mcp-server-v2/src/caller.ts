import type { CallerContext } from "../../supabase/functions/_shared/onyxDataHandlers.ts";

export type { CallerContext };

export type AuthKind = "service" | "jwt" | "mcp" | "device";

export type OnyxCaller = CallerContext & {
  authKind?: AuthKind;
  deviceId?: string;
};

export const DEVELOPER: OnyxCaller = {
  role: "Developer",
  isServiceRole: true,
  authKind: "service",
};

/**
 * Checks whether the given caller is authorized for a tool requiring one of `requiredRoles`.
 * Service-role callers resolve to the Developer role, matching `_shared/onyxDataHandlers.ts`.
 */
export function canUse(requiredRoles: string[], caller: CallerContext): boolean {
  const effectiveRole = caller.isServiceRole ? "Developer" : caller.role;
  return requiredRoles.includes(effectiveRole);
}
