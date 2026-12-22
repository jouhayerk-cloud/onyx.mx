import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createClient } from "@supabase/supabase-js";
import { DEVELOPER } from "./caller.ts";
import { buildServer } from "./server.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Environment Configuration ────────────────────────────────────────────────
// Attempt loading environment variables from candidate paths (.env.local / .env)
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
  console.error("[ERROR] Missing SUPABASE_URL or VITE_SUPABASE_URL environment variable.");
  process.exit(1);
}

// No anon-key fallback: RLS denies anon on inventory/finance, so every data tool would fail quietly.
if (!supabaseServiceKey) {
  console.error("[ERROR] Missing SUPABASE_SERVICE_ROLE_KEY. Add it to git/app/.env.local (Supabase dashboard > Project Settings > API).");
  process.exit(1);
}

// ── Supabase Client Initialization ───────────────────────────────────────────
const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

// ── Serve Stdio (2025 + 2026-07-28 dual-era support) ─────────────────────────
try {
  serveStdio(() => buildServer(supabase, DEVELOPER), {
    legacy: "serve",
    onerror: (err) => {
      console.error("[onyx-mx-mcp-server] Stdio transport error:", err);
    },
  });

  // Status and diagnostic logs MUST ALWAYS go to stderr (stdout is strictly reserved for JSON-RPC)
  console.error("[onyx-mx-mcp-server] MCP v2 server listening on stdio (2025 + 2026-07-28).");
  console.error(`[onyx-mx-mcp-server] Supabase endpoint: ${new URL(supabaseUrl).hostname}`);
} catch (err) {
  console.error("[onyx-mx-mcp-server] Fatal startup error:", err);
  process.exit(1);
}
