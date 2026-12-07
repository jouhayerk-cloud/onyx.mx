---
name: OnyxMX-PicoHardware
description: "Onyx.mx CoreS3/StickS3 hardware: PlatformIO Arduino and ESP-IDF v5.5.6 AFE/AEC firmware in git/onyxchan-firmware, CoreS3 SD card sync, the PicoBridge module in git/app, and device transports."
---

# OnyxMX Pico Hardware

Covers the physical side of Onyx.mx: M5Stack CoreS3 ("OnyxChan" / "StackChan") and M5StickS3 hardware, firmware builds, and the `PicoBridge` module inside the web app.

**Two active repos are involved.** The web-app side lives in `C:\Jouhayerk\git\app\src\features\pico\`; the canonical firmware, Cloud Run gateway, and protocol contracts live in `C:\Jouhayerk\git\onyxchan-firmware\` (superseding legacy `C:\Jouhayerk\Onyx.mx-Pico\StackChan\firmware_cpp\`).

## 1. Current state — read this first

- The app-side `src/features/pico/` tree is committed on `git/app` (including Fleet telemetry, Web Bluetooth NUS modal, and device admin).
- Live DB has `onyxchan_devices`, `onyxchan_commands`, `onyxchan_audit`, and per-device `ocd_` token RPCs (`verify_device_token`, `issue_device_token`, `revoke_device_token`, `record_device_heartbeat`).
- Legacy `pico_devices`/`pico_sessions`/`pico_scan_logs` migrations (`20260725_pico_bridge_schema.sql`) remain unapplied; Draft gateway migrations (`0001`–`0004`, adding `admin-device` role and leased `onyxchan_commands`) live in `git/onyxchan-firmware/supabase-draft/migrations/`.
- Live Edge Functions include `onyx-mcp` (36 data/audit tools), `onyxchan-mcp` (16 robot/app/data tools), `onyx-ai`, `siri-inventory`, `siri-token`, and `artifact`. `onyxchan-gateway-api` is staged in `git/onyxchan-firmware/supabase-draft/functions/`.

## 2. Hardware & role mapping

Role → device, per `Onyx.mx-Pico/device_root/m5stack_specs/`:

| Role | Device |
|------|--------|
| Developer | M5Stack Tab5 (ESP32-P4) |
| Admin | M5StackChan AI Desktop Robot (ESP32-S3) |
| Vendor | ATOM Lite / AtomS3R-CAM |
| Staff | M5StickS3 |
| User | M5Stack CoreS3 |

Accessories map through an `accessories` JSONB field: ATOMIC Barcode/QR Base,
QR Scanner Unit (STM32F030), NFC Universal Unit (ST25R3916), UHF RFID (JRD-4035).

## 3. Firmware (`c:\Jouhayerk\git\onyxchan-firmware\`)

1. **PlatformIO Arduino (`firmware/`)**:
   - Targets: `m5stack-cores3` (direct Gemini Live + SD cache), `m5stack-cores3-gw` (`-D ONYX_GATEWAY=1`), `staff-sticks3` (M5StickS3 NFC/QR/BLE scanner), and `appcheck`.
   - Core modules: `main.cpp`, `Face.*`, `GeminiLiveProbe.*` (`models/gemini-4-live`, fallback `models/gemini-3.8-live`), `GeminiToolBridge.*` (`show_item_card` + `inventory_get_item_card`), `OnyxItemViewer.*`, `SdAssetCache.*`, `gateway_glue.*`, `ScreenApps.*`, `ServoGestureController.*`, `AudioClient.*`.
2. **ESP-IDF v5.5.6 Rewrite (`firmware-idf/`)**:
   - Full-duplex `I2S_NUM_1` audio (`ES7210` dual mics + `AW88298` speaker) with **ESP-SR AFE v1 (`"MMR"`)** AEC/NS/VAD + **WakeNet9** (`wn9_hilexin`) for hands-free barge-in and wake word.
   - Full CoreS3 hardware parity (`board_cores3`, `nvs_config`, `sd_cache` with `CONFIG_FATFS_LFN_HEAP=y`, `wifi_portal`, `display_ui` pure-C PNG decoder via ROM `miniz`, `gateway_client`, `gemini_live`).
   - Verified TLS via `esp_crt_bundle_attach`; Gemini defaults `models/gemini-4-live` (fallback `models/gemini-3.8-live`), `thinkingLevel: MINIMAL`, `proactiveAudio: true`.
3. **CoreS3 SD Card Offline Cache (`sd sync`)**:
   - Populated via `onyx_cli.py sd sync --out <SD> --workbook v826 --include-angles`: exports `/onyx/items/*.json`, `index.jsonl`, multi-angle PNG cutouts (`/onyx/cutouts/`), and axonometric views (`/onyx/axo/`).

*(Legacy `C:\Jouhayerk\Onyx.mx-Pico\StackChan\firmware_cpp\` is archived; always edit `git\onyxchan-firmware\`.)*

## 4. App side — the hidden PicoBridge module

`PicoBridge` is deliberately absent from sidebar navigation. Three access paths, all
implemented in `features/core/MainAppView.tsx` and `features/control/ControlView.tsx`:

1. `Ctrl/Cmd + Shift + P` (or `O`) global shortcut
2. URL parameter check during init
3. A "PicoBridge" button in ControlView (Developer/Admin only)

Keep it unlisted — do not add a nav entry.

**State lives in `src/lib/picoAtoms.ts`.** Critical caveat: `picoDevicesAtom`,
`activePicoSessionAtom`, `picoRealtimePayloadAtom` and `picoWorkflowStateAtom` are plain
in-memory atoms. Only `picoRssiThresholdAtom` persists. **Registered devices are lost on
every page reload** — the registry is not backed by Supabase despite the tables existing.

## 5. Transports — three channels

1. **Web Bluetooth** (`useBleDevice.ts`) — requires a secure context. The dev server runs
   HTTPS via `@vitejs/plugin-basic-ssl` for exactly this reason; the cert is self-signed
   (`CN=example.org`), so browsers need a manual exception.
2. **WebSocket** (`useStackChanSocket.ts`) — direct to the robot's ESP32 server on the
   LAN, probing several candidate endpoints.
3. **Supabase Realtime** (`PicoRealtimeController.tsx`) — channel `pico-bridge-global`,
   broadcast events `SCAN_EVENT` and `STATUS_HEARTBEAT`.

`onyxChanMcpClient.ts` POSTs to the edge function and **falls back to Realtime broadcast**
when that call fails (`dispatchRealtimeFallback`). This is why the system appears to work
despite the function being undeployed — know which path you are actually exercising.

## 6. MCP, transports and servers

Covered in depth by [[OnyxMX-OnyxChanMCP]] — the 16-tool `onyxchan-mcp` + 36-tool `onyx-mcp` contracts, the Cloud Run `gateway/`, and `contract/roles.json` (`voice`, `staff-device`, `admin-device`). Read that skill before touching anything between the app and the device.

## 7. Working rules

1. **Check what is deployed before debugging.** Most "broken" behaviour here traces to the
   undeployed edge function, the unapplied migration, or the non-persisted device atoms —
   not to logic errors.
2. **Never add a PicoBridge nav entry.** The module is intentionally hidden.
3. **Prefer `StackChan/firmware_cpp`** and confirm which copy the user means before editing.
4. **Web Bluetooth needs HTTPS** — never move the dev server to plain HTTP.
5. **Device identity must be validated** (MAC/chip ID) against the role table in §2 before
   granting workflow permissions.
6. When adding a tool, add it to the edge function's schema *and* `onyxChanMcpClient.ts`,
   and decide whether the Realtime fallback can service it.
