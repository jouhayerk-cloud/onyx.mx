"""Cloud Run L4 GPU Job: Hunyuan3D-2 batch GLB generation from hero cutouts.

Runs directly on 24 GB L4 VRAM without 3-stage CPU/GPU model swapping.
Adapts PCA upright alignment from c:\\Jouhayerk\\swarm\\tools\\Hunyuan3D-2\\generate_item_glb.py.
"""

import json
import logging
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
import numpy as np
import torch
import trimesh
from PIL import Image

DEFAULT_SUPABASE_URL = "https://yircifkayqpuydfdqzlm.supabase.co"
DEFAULT_SCRIPT_URL = (
    "https://script.google.com/macros/s/"
    "AKfycbz7HTsC9FEqbJ0jiMLjk327q4Qo07SWPh2zZzu7V4vjvdqOcc0iwsrtBWWvywRz_Jn5xw/exec"
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
log = logging.getLogger("onyx-hunyuan3d-job")


def align_upright_pca(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    """Level a mesh via right-handed PCA (longest axis -> X, shortest -> Y, mid -> Z)."""
    v = np.asarray(mesh.vertices, dtype=np.float64)
    if len(v) < 4:
        return mesh
    vc = v - v.mean(axis=0)
    _, vecs = np.linalg.eigh(np.cov(vc.T))
    R = np.column_stack([vecs[:, 2], vecs[:, 0], vecs[:, 1]])
    if np.linalg.det(R) < 0:
        R[:, 2] = -R[:, 2]
    aligned = vc @ R
    y_min, y_max = aligned[:, 1].min(), aligned[:, 1].max()
    y_mid = 0.5 * (y_min + y_max)
    if (aligned[:, 1] > y_mid).sum() > (aligned[:, 1] < y_mid).sum():
        aligned[:, 1] = -aligned[:, 1]
        aligned[:, 2] = -aligned[:, 2]
    out = mesh.copy()
    out.vertices = aligned
    out.vertices[:, 1] -= out.vertices[:, 1].min()
    return out


def _supabase_headers() -> Dict[str, str]:
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or os.environ.get("SUPABASE_ANON_KEY", "").strip()
    )
    if not key:
        raise RuntimeError("Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY")
    return {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def _extract_drive_id(url: str) -> Optional[str]:
    m = re.search(r"(?:/d/|id=)([\w-]{15,})", url or "")
    return m.group(1) if m else None


def _fetch_targets(client: httpx.Client, workbook: str, item_ids_csv: str) -> List[Dict[str, Any]]:
    sb_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
    headers = _supabase_headers()
    params: Dict[str, str] = {
        "select": "id,item_id,generated_png_url,workbook",
        "order": "item_id.asc",
        "limit": "2000",
    }
    if workbook:
        params["workbook"] = f"eq.{workbook}"
    if item_ids_csv.strip():
        tags = [t.strip() for t in item_ids_csv.split(",") if t.strip()]
        params["item_id"] = f"in.({','.join(tags)})"

    inv_res = client.get(f"{sb_url}/rest/v1/inventory", headers=headers, params=params)
    inv_res.raise_for_status()
    items = inv_res.json()

    seg_res = client.get(
        f"{sb_url}/rest/v1/item_segmentation",
        headers=headers,
        params={"select": "item_id,cutout_png_file_id", "angle_index": "eq.0", "limit": "5000"},
    )
    seg_res.raise_for_status()
    cutout_by_uuid = {str(r["item_id"]): r.get("cutout_png_file_id") for r in seg_res.json() if r.get("cutout_png_file_id")}

    targets = []
    for it in items:
        fid = cutout_by_uuid.get(str(it["id"])) or _extract_drive_id(it.get("generated_png_url") or "")
        if fid:
            targets.append({"id": it["id"], "tag": it.get("item_id") or it["id"], "fileId": fid})
    return targets


def _load_hunyuan_pipeline():
    from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

    model_id = os.environ.get("HUNYUAN_MODEL_ID", "tencent/Hunyuan3D-2mini")
    subfolder = os.environ.get("HUNYUAN_SUBFOLDER", "hunyuan3d-dit-v2-mini-turbo")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        model_id, subfolder=subfolder, torch_dtype=dtype
    )
    return pipe.to(device)


def run_job() -> int:
    task_idx = int(os.environ.get("CLOUD_RUN_TASK_INDEX", "0"))
    task_count = max(1, int(os.environ.get("CLOUD_RUN_TASK_COUNT", "1")))
    workbook = os.environ.get("WORKBOOK", "v826")
    item_ids_csv = os.environ.get("ITEM_IDS", "")
    dry_run = os.environ.get("DRY_RUN", "1") != "0"
    upload_to_drive = os.environ.get("UPLOAD_TO_DRIVE", "0") == "1"
    out_dir = Path(os.environ.get("GLB_OUT_DIR", "/models/glb_out"))
    out_dir.mkdir(parents=True, exist_ok=True)

    with httpx.Client(timeout=60.0) as client:
        targets = _fetch_targets(client, workbook, item_ids_csv)
        shard = targets[task_idx::task_count]
        log.info("Hunyuan3D shard %d/%d: %d targets (dry_run=%s)", task_idx, task_count, len(shard), dry_run)

        if dry_run:
            report = {
                "shard": task_idx,
                "count": task_count,
                "dry_run": True,
                "targets": [t["tag"] for t in shard],
            }
            (out_dir / f"hunyuan_task_{task_idx}.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
            return 0

        pipe = _load_hunyuan_pipeline()
        results = []
        for t_item in shard:
            tag = t_item["tag"]
            t0 = time.time()
            try:
                img_res = client.get(f"https://lh3.googleusercontent.com/d/{t_item['fileId']}=s1024", follow_redirects=True)
                img_res.raise_for_status()
                from io import BytesIO

                img = Image.open(BytesIO(img_res.content)).convert("RGBA")
                mesh = pipe(image=img, num_inference_steps=10, octree_resolution=256)[0]
                mesh = align_upright_pca(mesh)
                glb_path = out_dir / f"{tag}.glb"
                mesh.export(str(glb_path))
                meta = {
                    "tag": tag,
                    "vertices": int(len(mesh.vertices)),
                    "faces": int(len(mesh.faces)),
                    "seconds": round(time.time() - t0, 2),
                    "glbPath": str(glb_path),
                }
                if upload_to_drive and os.environ.get("APPS_SCRIPT_TOKEN"):
                    import base64

                    up = client.post(
                        os.environ.get("APPS_SCRIPT_URL", DEFAULT_SCRIPT_URL),
                        json={
                            "action": "uploadMedia",
                            "folderType": "processed",
                            "fileName": f"{tag}.glb",
                            "mimeType": "model/gltf-binary",
                            "base64": base64.b64encode(glb_path.read_bytes()).decode("ascii"),
                            "accessToken": os.environ["APPS_SCRIPT_TOKEN"],
                        },
                        follow_redirects=True,
                        timeout=180.0,
                    ).json()
                    meta["driveUrl"] = up.get("url")
                (out_dir / f"{tag}_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
                results.append(meta)
                log.info("GLB OK %s (%d faces) %.2fs", tag, meta["faces"], meta["seconds"])
            except Exception as exc:
                log.exception("GLB FAIL %s", tag)
                results.append({"tag": tag, "error": str(exc)[:240]})

        (out_dir / f"hunyuan_task_{task_idx}.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(run_job())
