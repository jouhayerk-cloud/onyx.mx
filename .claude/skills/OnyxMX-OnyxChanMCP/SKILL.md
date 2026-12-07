---
name: OnyxMX-OnyxChanMCP
description: "OnyxChan agent and MCP layer: the tool contract and transports between the Onyx.mx app and ESP32 devices, the local Node/Python services, and their known disconnects."
---

# OnyxChan Agent & MCP Integration

Covers everything **between** the firmware and the app: transports, the MCP tool surface,
and the local servers. For the devices and firmware themselves see
[[OnyxMX-PicoHardware]].

## 1. Start here — the integration is not wired end to end

Audited 2026-08-29. Both sides implement the same command vocabulary; **no transport
carries it end to end**. Assume nothing works until you have verified which path you are
actually exercising.

## 2. Command schema (the contract)

Documented in `Onyx.mx-Pico/StackChan/firmware_cpp/APP_INTEGRATION_SPEC.md`. JSON over
WebSocket:

| Action | Payload | Firmware handles |
|--------|---------|------------------|
| `face` | `expression`, optional `duration` | ✅ |
| `move` | `pan` −90..90, `tilt` 0..90 | ✅ |
| `tts` | `text`, `language` (`es`\|`en`; `onyxchanTools` also allows `ja`) | ✅ |
| `vendor-display` | `vendor`, `color`, `title`, `details[]`, `icon` | ✅ |
| `vision` | `{type:"vision", state:bool}` | ✅ (sets `isVisionActive`) |
| `inventory-display` / `item-card` | `item_id`, `title`, `price`, `stock`, `vendor` | ✅ on WS/item-card viewer |
| `show_item_card` / `inventory_get_item_card` | `barcode`, `query` (returns cutouts + axo + TagID) | ✅ (`admin-device` / SD-first) |
| `gif` | `url`, `duration` | ❌ **dropped** |

The app emits all seven (`useDeviceControl.ts`); the firmware parses five. The last two
are accepted by the transport and silently discarded. Fix one side or the other before
building on this.

Audio: send Opus as binary WebSocket frames, not base64 JSON. Spec recommends a 50–100 ms
jitter buffer and device-side ACK/flow control.

## 3. The three transports — and how each fails

| # | Path | State |
|---|------|-------|
| A | `useDeviceControl` → Supabase Realtime broadcast → firmware | **Broken.** Firmware has no Realtime client. `_supabaseConnected` in `Face.cpp` is a display flag, not a connection. |
| B | `useStackChanSocket` → ESP32 WS server → firmware | **Broken — inverted topology.** Firmware declares only `WebSocketsClient` and dials *out*; there is no `WebSocketsServer` in it. This hook targets stock factory StackChan firmware. |
| C | firmware `wsClient` → `192.0.2.71` → `server.js` :3001 | **Correct topology.** But the second client, `xiaozhiClient`, points at the literal placeholder `"XIAOZHI_SERVER_IP"` and can never resolve. |

**Path C is the one to build on.** The ESP32 should hold one outbound WebSocket to a
gateway; it should not be taught Supabase Realtime.

## 4. MCP & Gateway Surfaces (`git/app` + `git/onyxchan-firmware`)

| Surface | Tools / Routes | Role / Auth | State |
|---|---|---|---|
| `git/app/supabase/functions/onyx-mcp/` | **36** (`34` `ONYX_DATA_TOOLS` + `2` `AUDIT_DOC_TOOLS`; `deviceCommandTools.ts` **7** draft) | Staff JWT or `mcp_` PAT (note: draft `deviceCommandTools.ts` covers `admin-device`) | Primary data/audit MCP |
| `git/app/supabase/functions/onyxchan-mcp/` | **16** (`onyxchanTools.ts`, 542 lines) | Staff JWT (active check) or `ocd_` (`DEVICE_TOOLS`, device-pinned) | Robot/App MCP (Realtime broadcast) |
| `git/onyxchan-firmware/gateway/` (Cloud Run) | `POST /v1/checkin`, `/v1/event`, `/v1/call`, `/v1/notify`, `GET /v1/item-media`, `WSS /v1/session` | `Bearer ocd_...` (`voice`, `staff-device`, `admin-device`), `models/gemini-4-live` (fallback `models/gemini-3.8-live`) | Production device gateway |
| `git/onyxchan-firmware/supabase-draft/functions/onyxchan-gateway-api/` | `/verify`, `/claim`, `/ack`, `/heartbeat`, `/set_session_open`, `/event`, `/call` | `X-Gateway-Secret` + `Bearer ocd_/ocs_` | Edge companion for gateway |
| `git/app/mcp-server/` | **36** tools + **8** resources + **4** prompts | Stdio service role (`Developer`) | Local stdio MCP |
| `swarm/bridge/bridge_mcp.mjs` | **7** tools | Local stdio | Agent swarm bridge |
| `git/app/scripts/colibri-mcp-server.cjs` | **4** tools | Local stdio (`127.0.0.1:8000`) | Local Colibrì LLM |

### The 16-tool `onyxchan-mcp` contract (`_shared/onyxchanTools.ts`)

- **Device → app (4):** `app_change_view`, `app_open_add_item`, `app_open_inventory_artifact`, `app_search_inventory`
- **Data (5):** `query_inventory`, `query_inventory_item`, `query_payment_status`, `count_vendor_items`, `resolve_tag`
- **App → robot (7):** `speak`, `set_expression`, `move_head`, `display_inventory_card`, `display_vendor_card`, `get_robot_status`, `ping_robot`
- **Gateway / Device Extensions (`contract/roles.json` `admin-device`):** `inventory_get_item_card`, `show_item_card`, `GET /v1/item-media` (cutouts/axo PNGs for `sd sync` & CoreS3 LCD viewer)

## 5. The fallback that hides failure

`mcp/onyxChanMcpClient.ts` POSTs to the edge function and, on failure, silently calls
`dispatchRealtimeFallback()` — broadcasting over Supabase Realtime instead. Because the
function is undeployed, **every MCP call has taken the fallback**; the MCP layer has never
executed. The system therefore looks functional while the integration is inert.

When debugging, always establish which path ran. After deploying the function, remove the
silent fallback or make it log loudly.

## 6. Local services (`Onyx.mx-Pico/`)

| Service | Purpose |
|---------|---------|
| `Onyx.mx-App/server/server.js` | Node WebSocket gateway, port **3001** — firmware's intended target |
| `Onyx.mx-App/client/` | Vite + react-three-fiber 3D StackChan viewer |
| `server/whisper-api/whisper_server.py` | Speech-to-text |
| `server/ui_generator.py` | UI generation helper |

Note `server/` also contains a 33k-file `.venv`; exclude it from searches.

## 7. Working rules

1. **Verify the path before debugging.** Most failures here are deployment/config, not logic:
   undeployed function, unapplied migration, placeholder host, non-persisted atoms.
2. **Check the port.** Gateway listens on 3001; the firmware's XiaoZhi client assumes 8080.
   Confirm which the build targets.
3. **One MCP surface.** Extend the edge function rather than adding another server.
4. **Adding a tool means three edits:** the edge function schema, `onyxChanMcpClient.ts`,
   and a decision about whether the Realtime fallback can service it.
5. **Adding a device command means two:** the app's `useDeviceControl` union *and* the
   firmware parser — the `inventory-display` gap is exactly what happens otherwise.
6. **Device identity is not persisted** — see [[OnyxMX-PicoHardware]] §4 before relying on
   the registry.
