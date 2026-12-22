#!/usr/bin/env python3
"""Migrate legacy inline 120x120 / 60x60 hex strings out of Supabase into lossless Google Drive PNGs.

Dry-run by default. Pass `--commit` after reviewing the dry-run summary to upload lossless
PNGs to Google Drive (via existing Apps Script `uploadMedia` endpoint) and slim each row's
`spatial_points` and `processed_media_urls._pixel_map_hex` down to a <=12x12 preview + URL.

Auth:
- Reads `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GOOGLE_SHEETS_WEBHOOK` from `.env.local`
  (or overrides via `--supabase-url`, `--anon-key`, `--webhook`).
- Requires a valid Supabase user JWT with write role (`--token <jwt>` or `SUPABASE_ACCESS_TOKEN`) for
  Apps Script uploads, and either `--service-key <key>` (`SUPABASE_SERVICE_ROLE_KEY`) or the user JWT
  for reading/patching `public.inventory`.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image

DIMS_RE = re.compile(r"^\s*(\d+)x(\d+):([\s\S]+)$")
HEX_RE = re.compile(r"#?[0-9a-fA-F]{6}")
LEGACY_ANGLE_RE = re.compile(r"^_pixel_map_hex_\d+$")


def load_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def parse_hex_cells(raw: str) -> list[tuple[int, int, int]]:
    cells: list[tuple[int, int, int]] = []
    for m in HEX_RE.finditer(raw or ""):
        token = m.group(0).lstrip("#")
        cells.append((int(token[0:2], 16), int(token[2:4], 16), int(token[4:6], 16)))
    return cells


def resolve_dims(cells: list[tuple[int, int, int]], cols: Any = None, rows: Any = None, dims: Any = None) -> tuple[int, int]:
    if isinstance(cols, (int, float)) and isinstance(rows, (int, float)) and cols > 0 and rows > 0:
        return int(cols), int(rows)
    if isinstance(dims, str) and "x" in dims:
        parts = dims.lower().split("x", 1)
        try:
            c, r = int(parts[0]), int(parts[1])
            if c > 0 and r > 0:
                return c, r
        except ValueError:
            pass
    n = len(cells)
    known = {160: (20, 8), 400: (20, 20), 3600: (60, 60), 6400: (80, 80), 14400: (120, 120)}
    if n in known:
        return known[n]
    side = max(1, round(math.sqrt(max(1, n))))
    return side, max(1, math.ceil(max(1, n) / side))


def encode_png_b64(cells: list[tuple[int, int, int]], cols: int, rows: int) -> str:
    img = Image.new("RGB", (cols, rows), (255, 255, 255))
    needed = cols * rows
    padded = (cells + [(255, 255, 255)] * max(0, needed - len(cells)))[:needed]
    img.putdata(padded)
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def is_bg(rgb: tuple[int, int, int]) -> bool:
    r, g, b = rgb
    return (r <= 45 and g <= 45 and b <= 45) or (r >= 240 and g >= 240 and b >= 240)


def downsample_preview(cells: list[tuple[int, int, int]], cols: int, rows: int, max_dim: int = 12) -> tuple[str, str]:
    if cols <= max_dim and rows <= max_dim and cells:
        clean = [f"#{r:02X}{g:02X}{b:02X}" for r, g, b in cells[: cols * rows]]
        return ",".join(clean), f"{cols}x{rows}"

    out_cols = min(cols, max_dim) if cols >= rows else max(1, round((min(rows, max_dim) * cols) / max(1, rows)))
    out_rows = min(rows, max_dim) if rows >= cols else max(1, round((min(cols, max_dim) * rows) / max(1, cols)))
    out: list[str] = []
    for oc_r in range(out_rows):
        r0 = (oc_r * rows) // out_rows
        r1 = max(r0 + 1, ((oc_r + 1) * rows) // out_rows)
        for oc_c in range(out_cols):
            c0 = (oc_c * cols) // out_cols
            c1 = max(c0 + 1, ((oc_c + 1) * cols) // out_cols)
            sr = sg = sb = sn = 0
            for r in range(r0, min(rows, r1)):
                for c in range(c0, min(cols, c1)):
                    rgb = cells[r * cols + c] if (r * cols + c) < len(cells) else (255, 255, 255)
                    if not is_bg(rgb):
                        sr += rgb[0]
                        sg += rgb[1]
                        sb += rgb[2]
                        sn += 1
            if sn > 0:
                out.append(f"#{round(sr / sn):02X}{round(sg / sn):02X}{round(sb / sn):02X}")
            else:
                out.append("#FFFFFF")
    return ",".join(out), f"{out_cols}x{out_rows}"


def http_json(url: str, method: str = "GET", headers: dict[str, str] | None = None, body: Any = None) -> Any:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    with urllib.request.urlopen(req, timeout=45) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw.strip() else None


def upload_png_to_drive(webhook_url: str, token: str, filename: str, b64_png: str) -> str:
    payload = {
        "action": "uploadMedia",
        "folderType": "processed",
        "mimeType": "image/png",
        "fileName": filename,
        "base64Data": b64_png,
        "token": token,
    }
    res = http_json(
        webhook_url,
        method="POST",
        headers={"Content-Type": "text/plain"},
        body=payload,
    )
    if not isinstance(res, dict) or res.get("status") == "error":
        raise RuntimeError(f"Drive upload failed: {res}")
    url = res.get("thumbnailUrl") or res.get("fileUrl") or res.get("url")
    if not url:
        raise RuntimeError(f"Drive upload returned no URL: {res}")
    return str(url)


def main() -> int:
    parser = argparse.ArgumentParser(description="Backfill inline inventory hex maps to lossless Google Drive PNGs.")
    parser.add_argument("--supabase-url", default="")
    parser.add_argument("--anon-key", default="")
    parser.add_argument("--service-key", default=os.environ.get("SUPABASE_SERVICE_ROLE_KEY", ""))
    parser.add_argument("--token", default=os.environ.get("SUPABASE_ACCESS_TOKEN", ""))
    parser.add_argument("--webhook", default="")
    parser.add_argument("--limit", type=int, default=0, help="Max rows to inspect (0 = all)")
    parser.add_argument("--batch-size", type=int, default=20)
    parser.add_argument("--log", default="hex_migration_log.jsonl")
    parser.add_argument("--commit", action="store_true", help="Upload PNGs to Drive and patch Supabase rows")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    env_local = load_env_file(repo_root / ".env.local")
    supa_url = (args.supabase_url or os.environ.get("VITE_SUPABASE_URL") or env_local.get("VITE_SUPABASE_URL", "")).rstrip("/")
    anon_key = args.anon_key or os.environ.get("VITE_SUPABASE_ANON_KEY") or env_local.get("VITE_SUPABASE_ANON_KEY", "")
    webhook = args.webhook or os.environ.get("VITE_GOOGLE_SHEETS_WEBHOOK") or env_local.get("VITE_GOOGLE_SHEETS_WEBHOOK", "")
    db_bearer = args.service_key or args.token

    if not supa_url or not (anon_key or args.service_key):
        print("Missing Supabase URL or API key (--supabase-url / --anon-key / .env.local).", file=sys.stderr)
        return 2
    if not db_bearer:
        print("Missing DB bearer token (--token or --service-key).", file=sys.stderr)
        return 2
    if args.commit and (not webhook or not args.token):
        print("--commit requires Drive webhook (--webhook / .env.local) and user JWT (--token).", file=sys.stderr)
        return 2

    db_headers = {
        "apikey": args.service_key or anon_key,
        "Authorization": f"Bearer {db_bearer}",
        "Content-Type": "application/json",
    }

    last_id = ""
    inspected = 0
    candidates = 0
    migrated = 0
    saved_bytes = 0
    log_path = Path(args.log)

    with log_path.open("a", encoding="utf-8") as logf:
        while True:
            q = [
                ("select", "id,item_id,spatial_points,processed_media_urls"),
                ("order", "id.asc"),
                ("limit", str(args.batch_size)),
            ]
            if last_id:
                q.append(("id", f"gt.{last_id}"))
            url = f"{supa_url}/rest/v1/inventory?{urllib.parse.urlencode(q)}"
            rows = http_json(url, headers=db_headers)
            if not rows:
                break

            for row in rows:
                row_id = str(row["id"])
                last_id = row_id
                inspected += 1

                sp = row.get("spatial_points")
                if isinstance(sp, str):
                    try:
                        sp = json.loads(sp)
                    except json.JSONDecodeError:
                        sp = None
                sp_list = list(sp) if isinstance(sp, list) else ([sp] if isinstance(sp, dict) else [])

                pmu_raw = row.get("processed_media_urls")
                pmu: dict[str, Any] = {}
                if isinstance(pmu_raw, dict):
                    pmu = dict(pmu_raw)
                elif isinstance(pmu_raw, str) and pmu_raw.strip().startswith("{"):
                    try:
                        pmu = json.loads(pmu_raw) or {}
                    except json.JSONDecodeError:
                        pmu = {}

                has_inline_sp = any(isinstance(e, dict) and isinstance(e.get("hex_string"), str) and len(e["hex_string"]) > 4000 for e in sp_list)
                legacy_pmu_hex = str(pmu.get("_pixel_map_hex") or "")
                has_large_pmu = len(legacy_pmu_hex) > 6000
                has_legacy_dups = any(LEGACY_ANGLE_RE.match(k) for k in pmu.keys())

                if not (has_inline_sp or has_large_pmu or has_legacy_dups):
                    if args.limit and inspected >= args.limit:
                        break
                    continue

                candidates += 1
                before_bytes = len(json.dumps(sp_list)) + len(json.dumps(pmu))
                new_sp = []
                hero_png_url = str(pmu.get("_hex_png_url") or "")
                hero_dims = str(pmu.get("_hex_png_dims") or pmu.get("dimensions") or "")
                hero_cells: list[tuple[int, int, int]] = []
                hero_cols = 0
                hero_rows = 0

                for idx, entry in enumerate(sp_list):
                    if not isinstance(entry, dict):
                        new_sp.append(entry)
                        continue
                    e = dict(entry)
                    hs = e.get("hex_string")
                    if isinstance(hs, str) and hs:
                        m = DIMS_RE.match(hs)
                        cells = parse_hex_cells(m.group(3) if m else hs)
                        c, r = resolve_dims(
                            cells,
                            e.get("cols") or (int(m.group(1)) if m else None),
                            e.get("rows") or (int(m.group(2)) if m else None),
                            e.get("dimensions"),
                        )
                        if not hero_cells:
                            hero_cells, hero_cols, hero_rows = cells, c, r
                            hero_dims = f"{c}x{r}"
                        png_url = e.get("hex_png_url")
                        if not png_url and args.commit and cells:
                            b64 = encode_png_b64(cells, c, r)
                            png_url = upload_png_to_drive(webhook, args.token, f"hex_{row_id}_a{e.get('index', idx)}.png", b64)
                        if png_url:
                            e["hex_png_url"] = png_url
                            e.pop("hex_string", None)
                            if not hero_png_url:
                                hero_png_url = str(png_url)
                    new_sp.append(e)

                if not hero_cells and legacy_pmu_hex:
                    m = DIMS_RE.match(legacy_pmu_hex)
                    hero_cells = parse_hex_cells(m.group(3) if m else legacy_pmu_hex)
                    hero_cols, hero_rows = resolve_dims(
                        hero_cells,
                        int(m.group(1)) if m else None,
                        int(m.group(2)) if m else None,
                        pmu.get("dimensions"),
                    )
                    hero_dims = f"{hero_cols}x{hero_rows}"
                    if not hero_png_url and args.commit and hero_cells:
                        b64 = encode_png_b64(hero_cells, hero_cols, hero_rows)
                        hero_png_url = upload_png_to_drive(webhook, args.token, f"hex_{row_id}.png", b64)

                new_pmu = {k: v for k, v in pmu.items() if not LEGACY_ANGLE_RE.match(k)}
                if hero_cells and hero_png_url:
                    prev_hex, prev_dims = downsample_preview(hero_cells, hero_cols, hero_rows, 12)
                    new_pmu["_pixel_map_hex"] = prev_hex
                    new_pmu["dimensions"] = prev_dims
                    new_pmu["_hex_png_url"] = hero_png_url
                    new_pmu["_hex_png_dims"] = hero_dims
                after_bytes = len(json.dumps(new_sp)) + len(json.dumps(new_pmu))
                saved_bytes += max(0, before_bytes - after_bytes)

                record = {
                    "id": row_id,
                    "item_id": row.get("item_id"),
                    "before_bytes": before_bytes,
                    "after_bytes": after_bytes,
                    "hero_png_url": hero_png_url or None,
                    "committed": False,
                }

                if args.commit and hero_png_url:
                    patch = {
                        "spatial_points": new_sp,
                        "processed_media_urls": json.dumps(new_pmu),
                    }
                    http_json(
                        f"{supa_url}/rest/v1/inventory?id=eq.{urllib.parse.quote(row_id)}",
                        method="PATCH",
                        headers={**db_headers, "Prefer": "return=minimal"},
                        body=patch,
                    )
                    record["committed"] = True
                    migrated += 1

                logf.write(json.dumps(record) + "\n")
                if args.limit and inspected >= args.limit:
                    break

            if args.limit and inspected >= args.limit:
                break
            if len(rows) < args.batch_size:
                break

    mode = "COMMITTED" if args.commit else "DRY-RUN"
    print(f"[{mode}] inspected={inspected} candidates={candidates} migrated={migrated} est_saved_mb={saved_bytes / (1024 * 1024):.2f} log={log_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
