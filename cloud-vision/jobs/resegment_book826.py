"""Cloud Run L4 GPU Job: shard-parallel Book 826 SAM 3 re-segmentation + veins.

Environment variables:
- CLOUD_RUN_TASK_INDEX / CLOUD_RUN_TASK_COUNT (sharding)
- WORKBOOK (default: v826)
- ITEM_IDS (optional comma-separated list of item_id tags, e.g. EM-002,EM-004)
- ONLY_MISSING (1/0, default: 0)
- DRY_RUN (1/0, default: 1 — safe preview mode)
- INCLUDE_VEINS (1/0, default: 1)
- MAX_SIDE (default: 1536)
- SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY)
- APPS_SCRIPT_URL, APPS_SCRIPT_TOKEN (for Drive upload when DRY_RUN=0)
"""

import base64
import json
import logging
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
import httpx
import numpy as np

_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from segsvc.server import process as seg_process, process_veins as seg_veins  # noqa: E402

DEFAULT_SUPABASE_URL = "https://yircifkayqpuydfdqzlm.supabase.co"
DEFAULT_SCRIPT_URL = (
    "https://script.google.com/macros/s/"
    "AKfycbz7HTsC9FEqbJ0jiMLjk327q4Qo07SWPh2zZzu7V4vjvdqOcc0iwsrtBWWvywRz_Jn5xw/exec"
)
VIDEO_EXT_RE = re.compile(r"\.(mp4|mov|avi|webm|mkv)(\?|$)", re.IGNORECASE)
MIRROR_RE = re.compile(r"mirror|espejo", re.IGNORECASE)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
log = logging.getLogger("onyx-resegment-job")


def _extract_drive_id(url: str) -> Optional[str]:
    m = re.search(r"(?:/d/|id=)([\w-]{15,})", url or "")
    return m.group(1) if m else None


def _supabase_headers() -> Dict[str, str]:
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or os.environ.get("SUPABASE_ANON_KEY", "").strip()
    )
    if not key:
        raise RuntimeError("Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY")
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }


def _fetch_items(client: httpx.Client, workbook: str, item_ids_csv: str) -> List[Dict[str, Any]]:
    sb_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    headers = _supabase_headers()
    params: Dict[str, str] = {
        "select": "id,item_id,shape,short_description,generated_type,media_urls,workbook,generated_png_url,generated_svg_url",
        "order": "item_id.asc",
        "limit": "2000",
    }
    if workbook:
        params["workbook"] = f"eq.{workbook}"
    if item_ids_csv.strip():
        tags = [t.strip() for t in item_ids_csv.split(",") if t.strip()]
        params["item_id"] = f"in.({','.join(tags)})"

    res = client.get(f"{sb_url}/rest/v1/inventory", headers=headers, params=params)
    res.raise_for_status()
    return res.json()


def _fetch_existing_seg_keys(client: httpx.Client) -> set[tuple[str, int]]:
    sb_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    headers = _supabase_headers()
    res = client.get(
        f"{sb_url}/rest/v1/item_segmentation",
        headers=headers,
        params={"select": "item_id,angle_index", "limit": "10000"},
    )
    res.raise_for_status()
    return {(str(r["item_id"]), int(r["angle_index"])) for r in res.json()}


def _download_image_data_url(client: httpx.Client, url: str) -> str:
    fid = _extract_drive_id(url)
    target = f"https://lh3.googleusercontent.com/d/{fid}=s2048" if fid else url
    res = client.get(target, follow_redirects=True, timeout=60.0)
    if res.status_code != 200 and fid:
        res = client.get(f"https://drive.google.com/uc?export=download&id={fid}", follow_redirects=True, timeout=60.0)
    res.raise_for_status()
    arr = np.frombuffer(res.content, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError(f"Unreadable image from {url}")
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    if not ok:
        raise ValueError("JPEG encode failed")
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode("ascii")


def _upload_drive(client: httpx.Client, data_url: str, file_name: str) -> Dict[str, Any]:
    script_url = os.environ.get("APPS_SCRIPT_URL", DEFAULT_SCRIPT_URL)
    token = os.environ.get("APPS_SCRIPT_TOKEN", "").strip()
    if not token:
        raise RuntimeError("APPS_SCRIPT_TOKEN is required when DRY_RUN=0")
    m = re.match(r"data:([^;,]+);base64,(.+)$", data_url)
    if m:
        mime, b64 = m.group(1), m.group(2)
    else:
        mime = "image/svg+xml"
        b64 = base64.b64encode(data_url.encode("utf-8")).decode("ascii")
    res = client.post(
        script_url,
        json={
            "action": "uploadMedia",
            "folderType": "processed",
            "fileName": file_name,
            "mimeType": mime,
            "base64": b64,
            "accessToken": token,
        },
        follow_redirects=True,
        timeout=120.0,
    )
    res.raise_for_status()
    data = res.json()
    if data.get("status") != "success":
        raise RuntimeError(f"Apps Script upload failed: {data}")
    return data


def _upsert_segmentation(client: httpx.Client, row: Dict[str, Any]) -> None:
    sb_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {**_supabase_headers(), "Prefer": "resolution=merge-duplicates"}
    res = client.post(
        f"{sb_url}/rest/v1/item_segmentation",
        headers=headers,
        params={"on_conflict": "item_id,angle_index"},
        json=row,
    )
    res.raise_for_status()


def _patch_inventory_hero(client: httpx.Client, item_uuid: str, png_url: str, svg_url: str) -> None:
    sb_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    res = client.patch(
        f"{sb_url}/rest/v1/inventory",
        headers=_supabase_headers(),
        params={"id": f"eq.{item_uuid}"},
        json={"generated_png_url": png_url, "generated_svg_url": svg_url},
    )
    res.raise_for_status()


def run_job() -> int:
    task_idx = int(os.environ.get("CLOUD_RUN_TASK_INDEX", "0"))
    task_count = max(1, int(os.environ.get("CLOUD_RUN_TASK_COUNT", "1")))
    workbook = os.environ.get("WORKBOOK", "v826")
    item_ids_csv = os.environ.get("ITEM_IDS", "")
    only_missing = os.environ.get("ONLY_MISSING", "0") == "1"
    dry_run = os.environ.get("DRY_RUN", "1") != "0"
    include_veins = os.environ.get("INCLUDE_VEINS", "1") == "1"
    max_side = int(os.environ.get("MAX_SIDE", "1536"))
    report_dir = Path(os.environ.get("REPORT_DIR", "/models/reports"))
    report_dir.mkdir(parents=True, exist_ok=True)

    log.info(
        "Starting shard %d/%d workbook=%s dry_run=%s only_missing=%s include_veins=%s",
        task_idx,
        task_count,
        workbook,
        dry_run,
        only_missing,
        include_veins,
    )

    summary: List[Dict[str, Any]] = []
    with httpx.Client(timeout=60.0) as client:
        items = _fetch_items(client, workbook, item_ids_csv)
        existing = _fetch_existing_seg_keys(client) if only_missing else set()
        shard = items[task_idx::task_count]
        log.info("Fetched %d items total; shard owns %d items", len(items), len(shard))

        for item in shard:
            item_uuid = str(item.get("id") or "")
            tag = str(item.get("item_id") or item_uuid)
            media = item.get("media_urls") or []
            if isinstance(media, str):
                try:
                    media = json.loads(media)
                except ValueError:
                    media = [media]
            stills = [u for u in media if isinstance(u, str) and u.strip() and not VIDEO_EXT_RE.search(u)]
            is_mirror = bool(
                MIRROR_RE.search(f"{item.get('generated_type') or ''} {item.get('short_description') or ''} {item.get('shape') or ''}")
            )
            mode = "mirror" if is_mirror else "object"

            for angle_idx, url in enumerate(stills):
                if only_missing and (item_uuid, angle_idx) in existing:
                    summary.append({"tag": tag, "angle": angle_idx, "status": "skipped"})
                    continue
                t0 = time.time()
                try:
                    data_url = _download_image_data_url(client, url)
                    seg_res = seg_process(
                        {"image": data_url, "mode": mode, "max_side": max_side, "outputs": ["mask", "cutout", "svg"]}
                    )
                    vein_stats = None
                    vein_svg = None
                    if include_veins and seg_res.get("cutout_png") and seg_res.get("mask_png"):
                        v_res = seg_veins({"image": data_url, "mask": seg_res["mask_png"], "max_side": min(max_side, 1024)})
                        vein_stats = v_res.get("stats")
                        vein_svg = v_res.get("svg")

                    if not dry_run:
                        up_png = _upload_drive(client, seg_res["cutout_png"], f"seg_{tag}_a{angle_idx}.png")
                        up_svg = _upload_drive(client, seg_res["svg"], f"seg_{tag}_a{angle_idx}.svg")
                        if vein_svg:
                            _upload_drive(client, vein_svg, f"veins_{tag}_a{angle_idx}.svg")
                        _upsert_segmentation(
                            client,
                            {
                                "item_id": item_uuid,
                                "angle_index": angle_idx,
                                "source_image_url": url,
                                "svg_data": seg_res["svg"],
                                "cutout_png_file_id": up_png["fileId"],
                                "image_width": seg_res["stats"]["w"],
                                "image_height": seg_res["stats"]["h"],
                                "method": "sam3-cloud-job",
                            },
                        )
                        if angle_idx == 0:
                            _patch_inventory_hero(client, item_uuid, up_png["url"], up_svg["url"])

                    rec = {
                        "tag": tag,
                        "angle": angle_idx,
                        "mode": mode,
                        "status": "dry-run-ok" if dry_run else "saved",
                        "samBackend": seg_res["stats"].get("sam_backend"),
                        "veinPaths": vein_stats.get("paths") if vein_stats else 0,
                        "seconds": round(time.time() - t0, 2),
                    }
                    summary.append(rec)
                    log.info("OK %s a%d (%s) %.2fs", tag, angle_idx, rec["status"], rec["seconds"])
                except Exception as exc:
                    log.exception("FAIL %s a%d", tag, angle_idx)
                    summary.append({"tag": tag, "angle": angle_idx, "status": "failed", "error": str(exc)[:240]})

    out_path = report_dir / f"resegment_task_{task_idx}.json"
    out_path.write_text(json.dumps({"shard": task_idx, "count": task_count, "results": summary}, indent=2), encoding="utf-8")
    log.info("Wrote shard report to %s (%d records)", out_path, len(summary))
    return 0


if __name__ == "__main__":
    raise SystemExit(run_job())
