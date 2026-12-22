# Onyx MCP v2 — single server, built in waves

One MCP server that replaces three: `mcp-server/` (local stdio, SDK 1.x),
`supabase/functions/onyx-mcp/` (hand-written JSON-RPC over HTTP) and
`supabase/functions/onyxchan-mcp/` (SDK 1.x over SSE).
Target: `@modelcontextprotocol/server` 2.6.x, spec 2026-07-28, zod ^4.2, Node 20+.

## Rules for every agent
- Write ONLY the files your wave assigns you, inside `mcp-server-v2/`.
- Never modify `mcp-server/`, `supabase/functions/**` (including `_shared`), `.mcp.json`, Claude config or `.env*`. No git commit, no deploy, no global installs. Never print secret values.
- Confirm SDK APIs in `node_modules/@modelcontextprotocol/server` typings before using them. Do not guess.
- Imports from `_shared` use relative paths `../../supabase/functions/_shared/<file>.ts`.
- Code is English. Logs to stderr only.

## Architecture (file ownership)
| File | Wave | Owns |
|---|---|---|
| package.json, tsconfig.json, src/index.ts, src/server.ts, src/caller.ts | W1 | scaffold, stdio entry, `buildServer(supabase, caller)` |
| src/tools.ts | W2-A | `registerOnyxTools(server, supabase, caller)` from ALL_ONYX_TOOLS |
| src/onyxchan.ts | W2-B | `registerOnyxchanTools(server, supabase, caller)` from ONYXCHAN_TOOLS + inline tools of onyxchan-mcp/onyx-mcp |
| src/resources.ts, src/prompts.ts | W2-C | port of old mcp-server resources (8) and prompts (4) |
| src/skills.ts | W2-D | `skillsExtension()` serving `git/app/.claude/skills/*/SKILL.md` |
| src/http.ts | W3-E | Streamable HTTP entry, /health, bearer auth like onyx-mcp |
| scripts/smoke.ts, README.md | W3-F | smoke checks, docs |

## Contracts (W1 creates these as stubs so W2 can fill them in parallel)
- `src/caller.ts`: `export type { CallerContext } from _shared/onyxDataHandlers.ts`; `export const DEVELOPER: CallerContext = { role: "Developer", isServiceRole: true }`; `export function canUse(requiredRoles: string[], caller): boolean`.
- `src/server.ts`: `export function buildServer(supabase, caller = DEVELOPER): McpServer` — constructs `new McpServer({ name: "onyx-mx-mcp-server", version: "2.0.0" }, { extensions: [skillsExtension()] })`, then calls registerOnyxTools, registerOnyxchanTools, registerResources, registerPrompts.
- Each register function: tools the caller may not use are NOT registered (so tools/list is role-filtered); handlers re-check the role; errors return `{ isError: true, content: [{type:"text", text}] }`.
- Tool name collisions between modules: first registration wins (W2-A), the later module skips it and logs to stderr.
- `src/index.ts`: env loading identical to old `mcp-server/src/index.ts` (same candidate paths, exit 1 without SUPABASE_SERVICE_ROLE_KEY, no anon fallback), then stdio that serves both 2025 and 2026-07-28 clients.

## Gates
- After each wave: `npm run typecheck` and `npm run build` pass.
- Final: `npm run smoke` passes (no network, dummy supabase client).
