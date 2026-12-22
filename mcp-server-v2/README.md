# Onyx MCP Server v2

Unified Model Context Protocol (MCP) v2 server for Onyx.mx (`@modelcontextprotocol/server` 2.6.x, protocol `2026-07-28` with 2025 fallback). Replaces three legacy servers:

- `mcp-server/` (local stdio, SDK 1.x)
- `supabase/functions/onyx-mcp/` (hand-written JSON-RPC over HTTP)
- `supabase/functions/onyxchan-mcp/` (SDK 1.x over SSE)

Serves all Onyx.mx data tools, OnyxChan robot/app tools, 8 `onyx://` resources, 4 workflow prompts, and the MCP Skills extension (`git/app/.claude/skills/*/SKILL.md`).

## Entry Points

| Mode | Built Entry | Command | Notes |
|---|---|---|---|
| Stdio | `dist/index.js` | `npm start` | Local agent entry (2025 + `2026-07-28`), runs as `Developer` service role. Logs to `stderr` only. |
| Streamable HTTP | `dist/http.js` | `npm run start:http` | Binds `HOST` (default `127.0.0.1`) and `PORT` (default `8787`), exposes `GET /health`, bearer-authenticated `POST`/`GET`/`DELETE` on `/mcp` (and `/`, with SDK returning `405` where appropriate), and device `POST /heartbeat`. |

## Environment Variables

Loaded automatically from `git/app/.env.local` (or local `.env.local` / `.env` candidates):

| Variable | Required | Description |
|---|---|---|
| `SUPABASE_URL` or `VITE_SUPABASE_URL` | Yes | Supabase project URL. |
| `SUPABASE_SERVICE_ROLE_KEY` (or `VITE_SUPABASE_SERVICE_ROLE_KEY`) | Yes | Service role key. Server exits with code 1 if missing (no anon-key fallback). |
| `ONYX_SKILLS_DIR` | No | Override skills root directory (default: `git/app/.claude/skills`). |
| `HOST` | No | HTTP bind host for `dist/http.js` (default: `127.0.0.1`). |
| `PORT` | No | HTTP listen port for `dist/http.js` (default: `8787`). |
| `ONYXCHAN_ALLOWED_ORIGIN` | No | Comma-separated CORS origin allow-list (default: `https://jouhayerk-cloud.github.io`). Echoes `Access-Control-Allow-Origin` only for allowed origins with `Vary: Origin`. |

## Scripts

| Script | Command | Purpose |
|---|---|---|
| `npm run build` | `esbuild ...` | Bundle `src/index.ts` and `src/http.ts` into `dist/`. |
| `npm start` | `node dist/index.js` | Run built stdio server. |
| `npm run start:http` | `node dist/http.js` | Run built HTTP server. |
| `npm run dev` | `tsx src/index.ts` | Run stdio server directly from TypeScript. |
| `npm run typecheck` | `tsc --noEmit` | Run TypeScript type check. |
| `npm run smoke` | `tsx scripts/smoke.ts` | Offline smoke tests (dummy Supabase client, in-memory MCP client, HTTP handler). |

## Role Model

All tools, resources, prompts, and skills are filtered at registration time and re-checked on invocation. Service-role callers resolve to `Developer`.

- Unredacted legacy OnyxChan inventory tools (`query_inventory`, `query_inventory_item`) are not registered (`inventory_search` / `inventory_get_item` cover them with cost redaction).
- Personal `mcp_` bearer tokens (`authKind: "mcp"`) are blocked from all OnyxChan tools (matching legacy `onyxchan-mcp`).
- For non-device callers, `get_robot_status` requires `DEVICE_TELEMETRY_ROLES` (`Developer`, `Admin`, `ClientBoss`, `ClientAccounting`).

| Role | Onyx Data Tools | Finance & Cost Columns / `query_payment_status` | Audit & Document Jobs | OnyxChan Tools (JWT / Service / Device only; `mcp_` gets None) | Resources (`onyx://`), Prompts & Skills |
|---|---|---|---|---|---|
| `Developer` (service role) | Full access | Yes | Audit + Doc Jobs | All (excl. `query_inventory` / `query_inventory_item`) | All 8 `onyx://` resources, 4 prompts, skills |
| `Admin` | Full access | Yes | Audit + Doc Jobs | All (excl. `query_inventory` / `query_inventory_item`) | All 8 `onyx://` resources, 4 prompts, skills |
| `ClientBoss` | Full internal staff access | Yes | Doc Jobs | All (excl. `query_inventory` / `query_inventory_item`) | All 8 `onyx://` resources, 4 prompts, skills |
| `ClientAccounting` | Full internal staff access | Yes | Doc Jobs | All (excl. `query_inventory` / `query_inventory_item`) | All 8 `onyx://` resources, 4 prompts, skills |
| `ClientViewer` | Internal staff read-only | No (costs redacted) | No | Staff non-finance, no `get_robot_status`, no `query_inventory*` | 6 `onyx://` resources (no `onyx://schema/finance`, no `onyx://config/vendors`), 4 prompts, skills |
| `Vendor` | Vendor-scoped inventory only | No (costs redacted) | No | None | None (0 resources, 0 prompts, 0 skills) |
| `Client` | Limited client-allowed tools | No (costs redacted) | No | None | None (0 resources, 0 prompts, 0 skills) |
| `device` (device token) | None | No | No | `DEVICE_TOOLS` only (`resolve_tag`, `get_robot_status`, `ping_robot`), `device_id` self-scoped | None (0 resources, 0 prompts, 0 skills) |

## Claude Code Registration

Build first (`npm run build`), then register the stdio server with Claude Code:

```bash
claude mcp add onyx-v2 -- node C:/Jouhayerk/git/app/mcp-server-v2/dist/index.js
```
