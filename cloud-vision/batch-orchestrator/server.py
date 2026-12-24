"""Always-Free CPU Cloud Run service: onyx-batch-cpu.

Endpoints:
- GET  /health                     (public health probe)
- POST /v1/veins                   (CPU-only LAB k-means vein SVG extraction; requires mask)
- POST /v1/gemini-batch/submit     (50%-off Gemini Batch API JSONL submit for bgReplace / copy)
- GET  /v1/gemini-batch/{name}     (poll Gemini Batch job; ?collect=1&uploadToDrive=1 parses & uploads to Drive)
- POST /v1/jobs/{job_name}/run     (Admin/Developer only: trigger Cloud Run GPU batch jobs)
"""

import asyncio
import base64
import io
import json
import logging
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
import httpx
import numpy as np
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from PIL import Image, ImageFilter

_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent
for _p in (str(_HERE), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from shared.auth import ADMIN_ROLES, get_cors_origins, require_role  # noqa: E402

VERSION = "1-cpu"
DEFAULT_SCRIPT_URL = (
    "https://script.google.com/macros/s/"
    "AKfycbz7HTsC9FEqbJ0jiMLjk327q4Qo07SWPh2zZzu7V4vjvdqOcc0iwsrtBWWvywRz_Jn5xw/exec"
)
DEFAULT_GCP_PROJECT = os.environ.get("GCP_PROJECT", "onyxchan-gateway")
DEFAULT_GCP_REGION = os.environ.get("GCP_REGION", "us-central1")
ALLOWED_JOBS = {"onyx-resegment-job", "onyx-hunyuan3d-job"}
MAX_BODY = 25 * 1024 * 1024

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
log = logging.getLogger("onyx-batch-cpu")

app = FastAPI(title="onyx-batch-cpu", version=VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def private_network(request: Request, call_next):
    resp = await call_next(request)
    if request.headers.get("access-control-request-private-network"):
        resp.headers["Access-Control-Allow-Private-Network"] = "true"
    return resp


# ── Pure CPU OpenCV geometry + LAB k-means veins ──────────────────────────────
def _smooth_closed(pts, sigma):
    r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    ext = np.vstack([pts[-r:], pts, pts[:r]])
    return np.stack([np.convolve(ext[:, i], k, mode="valid") for i in (0, 1)], 1)


def _to_beziers(a, tension=1 / 6):
    n = len(a)
    segs = []
    for i in range(n):
        p0, p1, p2, p3 = a[i - 1], a[i], a[(i + 1) % n], a[(i + 2) % n]
        segs.append((p1, p1 + (p2 - p0) * tension, p2 - (p3 - p1) * tension, p2))
    return segs


def _sample(segs, k=12):
    t = np.linspace(0, 1, k, endpoint=False)[:, None]
    out = []
    for p0, c1, c2, p3 in segs:
        out.append(((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * c1 + 3 * (1 - t) * t * t * c2 + t ** 3 * p3)
    return np.vstack(out)


def _resample(pts, step):
    closed = np.vstack([pts, pts[:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = max(int(s[-1] / step), 8)
    u = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(u, s, closed[:, i]) for i in (0, 1)], 1)


def _outline_one(c, max_dev):
    even = _resample(c[:, 0, :].astype(float), 1.0)
    dev = 0.0
    segs = []
    for sigma, spacing in [(6, 36), (5, 30), (4, 24), (3, 18), (2, 12), (1.5, 8), (1.0, 6), (0.8, 4)]:
        segs = _to_beziers(_resample(_smooth_closed(even, sigma), spacing))
        dev = max(abs(cv2.pointPolygonTest(c, (float(x), float(y)), True)) for x, y in _sample(segs, 6))
        if dev <= max_dev:
            break
    d = (
        f"M{segs[0][0][0]:.1f} {segs[0][0][1]:.1f} "
        + " ".join(f"C{a[0]:.1f} {a[1]:.1f} {b[0]:.1f} {b[1]:.1f} {p[0]:.1f} {p[1]:.1f}" for _, a, b, p in segs)
        + " Z"
    )
    return d, segs, dev


def _decode_data_url(data_url: str) -> np.ndarray:
    m = re.match(r"data:image/[\w.+-]+;base64,", data_url or "")
    if not m:
        raise ValueError("image must be a data:image/...;base64 URL")
    img = cv2.imdecode(np.frombuffer(base64.b64decode(data_url[m.end() :]), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("cannot decode image")
    return img


def _png_url(arr: np.ndarray) -> str:
    return "data:image/png;base64," + base64.b64encode(cv2.imencode(".png", arr)[1]).decode()


MAX_VEIN_K = 12
MIN_VEIN_K = 4
LAB_WEIGHTS = np.array([0.35, 1.0, 1.0], np.float32)


def _choose_k_clusters(sample_pts: np.ndarray) -> int:
    if len(sample_pts) < 50:
        return MIN_VEIN_K
    term = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 15, 0.5)
    wcss = {}
    for k in range(MIN_VEIN_K, MAX_VEIN_K + 1):
        compactness, _, _ = cv2.kmeans(sample_pts, k, None, term, 3, cv2.KMEANS_PP_CENTERS)
        wcss[k] = float(compactness)
    w2, w6 = wcss[MIN_VEIN_K], wcss[MAX_VEIN_K]
    if w2 - w6 < 1e-6:
        return MIN_VEIN_K
    best_k = MIN_VEIN_K
    max_dist = -1.0
    for k in range(MIN_VEIN_K, MAX_VEIN_K + 1):
        xk = (k - MIN_VEIN_K) / float(MAX_VEIN_K - MIN_VEIN_K)
        yk = (wcss[k] - w6) / (w2 - w6)
        dist = 1.0 - xk - yk
        if dist > max_dist:
            max_dist = dist
            best_k = k
    if max_dist < 0.05:
        return MIN_VEIN_K
    return best_k


def process_veins_cpu(body: Dict[str, Any]) -> Dict[str, Any]:
    mask_data = body.get("mask") or body.get("base_mask")
    if not mask_data:
        raise ValueError("onyx-batch-cpu requires 'mask' (or 'base_mask'); use onyx-seg-gpu when no mask is provided")
    max_side = min(int(body.get("max_side") or 1024), 1024)
    ms: Dict[str, int] = {}
    t = time.time()

    def lap(k: str):
        nonlocal t
        ms[k] = round((time.time() - t) * 1000)
        t = time.time()

    img = _decode_data_url(body.get("image") or "")
    s = max_side / max(img.shape[:2])
    if s < 1:
        img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    h, w = img.shape[:2]
    lap("decode")

    m_decoded = _decode_data_url(mask_data)
    if len(m_decoded.shape) == 3:
        m_decoded = cv2.cvtColor(m_decoded, cv2.COLOR_BGR2GRAY)
    if m_decoded.shape[:2] != (h, w):
        m_decoded = cv2.resize(m_decoded, (w, h), interpolation=cv2.INTER_NEAREST)
    mask = (m_decoded > 127).astype(np.uint8)
    lap("base")
    if mask.sum() == 0:
        raise ValueError("Foreground mask is empty")

    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    down_scale = min(1.0, 256.0 / max(h, w))
    if down_scale < 1.0:
        img_down = cv2.resize(img, None, fx=down_scale, fy=down_scale, interpolation=cv2.INTER_AREA)
        mask_down = cv2.resize(mask, (img_down.shape[1], img_down.shape[0]), interpolation=cv2.INTER_NEAREST)
    else:
        img_down, mask_down = img, mask
    lab_down = cv2.cvtColor(img_down, cv2.COLOR_BGR2LAB)
    sample_pts = lab_down[mask_down > 0].astype(np.float32) * LAB_WEIGHTS
    if len(sample_pts) > 10000:
        idx = np.linspace(0, len(sample_pts) - 1, 10000, dtype=int)
        sample_pts = sample_pts[idx]
    if len(sample_pts) < 10:
        sample_pts = lab[mask > 0].astype(np.float32) * LAB_WEIGHTS

    k_param = body.get("k_clusters") or body.get("k")
    if k_param is not None:
        try:
            k_val = int(k_param)
            chosen_k = k_val if 2 <= k_val <= MAX_VEIN_K else _choose_k_clusters(sample_pts)
        except (ValueError, TypeError):
            chosen_k = _choose_k_clusters(sample_pts)
    else:
        chosen_k = _choose_k_clusters(sample_pts)

    mask_ys, mask_xs = np.nonzero(mask)
    full_pts = lab[mask_ys, mask_xs].astype(np.float32) * LAB_WEIGHTS
    term = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 0.5)
    _, labels, _ = cv2.kmeans(full_pts, chosen_k, None, term, 5, cv2.KMEANS_PP_CENTERS)
    labels = labels.flatten()
    lap("cluster")

    min_area = int(body.get("min_area") or 50)
    max_dev = float(body.get("max_dev") or 2.0)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    vein_list = []

    for c in range(chosen_k):
        c_mask = np.zeros((h, w), dtype=np.uint8)
        c_indices = labels == c
        c_mask[mask_ys[c_indices], mask_xs[c_indices]] = 1
        closed = cv2.morphologyEx(c_mask, cv2.MORPH_CLOSE, kernel)

        num_labels, comp_map, stats, _ = cv2.connectedComponentsWithStats(closed, connectivity=8)
        clean_cluster = np.zeros((h, w), dtype=np.uint8)
        for lbl in range(1, num_labels):
            if stats[lbl, cv2.CC_STAT_AREA] >= min_area:
                clean_cluster[comp_map == lbl] = 1
        clean_cluster &= mask

        cluster_px_count = int(clean_cluster.sum())
        if cluster_px_count < min_area:
            continue

        cs, _ = cv2.findContours(clean_cluster, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        subpaths = []
        for cnt in cs:
            if cv2.contourArea(cnt) < min_area or cv2.arcLength(cnt, True) < 15:
                continue
            d_str, _, _ = _outline_one(cnt, max_dev=max_dev)
            subpaths.append(d_str)
        if not subpaths:
            continue

        cluster_pixels = img[clean_cluster > 0]
        hsv_px = cv2.cvtColor(cluster_pixels.reshape(-1, 1, 3), cv2.COLOR_BGR2HSV).reshape(-1, 3)
        val = hsv_px[:, 2].astype(np.float32)
        lo, hi = np.percentile(val, [20, 80])
        mid_mask = (val >= lo) & (val <= hi)
        core_pixels = cluster_pixels[mid_mask] if mid_mask.sum() >= 20 else cluster_pixels
        dom_bgr = np.median(core_pixels, axis=0)
        dom_hsv = cv2.cvtColor(np.uint8([[dom_bgr]]), cv2.COLOR_BGR2HSV)[0][0].astype(np.float32)
        target_sat = float(np.median(hsv_px[mid_mask][:, 1])) if mid_mask.sum() >= 20 else dom_hsv[1]
        dom_hsv[1] = max(dom_hsv[1], min(255.0, target_sat * 1.15))
        dom_bgr = cv2.cvtColor(np.uint8([[dom_hsv.clip(0, 255).astype(np.uint8)]]), cv2.COLOR_HSV2BGR)[0][0]
        r = min(255, max(0, int(round(dom_bgr[2]))))
        g = min(255, max(0, int(round(dom_bgr[1]))))
        b = min(255, max(0, int(round(dom_bgr[0]))))
        hex_color = f"#{r:02x}{g:02x}{b:02x}"

        vein_list.append({"color": hex_color, "d": " ".join(subpaths), "area_px": cluster_px_count})

    vein_list.sort(key=lambda v: v["area_px"], reverse=True)
    for i, v in enumerate(vein_list):
        v["id"] = f"vein_{i}"
    lap("vectorize")

    head = (
        f'<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
    )
    paths = "".join(f'  <path id="{v["id"]}" fill="{v["color"]}" d="{v["d"]}"/>\n' for v in vein_list)
    svg_str = head + paths + "</svg>\n"

    mask_area = int(mask.sum())
    if len(vein_list) > 1:
        coverage = round(float(sum(v["area_px"] for v in vein_list[1:]) / max(mask_area, 1)), 4)
    elif len(vein_list) == 1:
        coverage = round(float(vein_list[0]["area_px"] / max(mask_area, 1)), 4)
    else:
        coverage = 0.0

    return {
        "svg": svg_str,
        "base_mask_png": _png_url(mask * 255),
        "veins": vein_list,
        "stats": {"k": chosen_k, "paths": len(vein_list), "coverage": coverage, "ms": ms},
    }


# ── Gemini Batch API helpers (exact parity with src/lib/bgReplace.ts) ─────────
ROOMS = {
    "dark": {
        "roomName": "backdrop",
        "surroundings": "a professional product-photography studio backdrop",
        "scene": (
            "- One seamless backdrop of matte charcoal-grey paper, a continuous sweep: the surface under the piece curves up into the background with no horizon line, corner, wall edge or seam.\n"
            "- Light the backdrop, not the piece: a wide, soft pool of light sits on the backdrop behind and around the piece, mid grey at its centre, falling off smoothly and evenly to deep charcoal at the edges of the frame. The backdrop stays clearly lighter than black, so dark stone edges stand out against it.\n"
            "- The backdrop has a very fine, even matte paper grain only: no blotches, stains, texture patterns, folds, wrinkles, vignetting bands, spotlight circles or visible lights and stands.\n"
            "- Its tone is neutral grey, with no colour cast on the backdrop or on the stone.\n"
            "- When the camera looks straight down, the piece lies flat on that same seamless paper, and the pool of light spreads around it."
        ),
        "floor": (
            "- The piece may be resting on cardboard, foam sheet or another slab. Those are not part of the piece: put the seamless backdrop in their place, at the height the piece already rests at."
        ),
        "extend": "the seamless backdrop",
        "glass": "a smooth gradient from charcoal to mid grey",
    },
    "light": {
        "roomName": "studio room",
        "surroundings": "an empty light grey studio room",
        "scene": (
            "- Behind the subject, a large empty light grey room bathed in soft, diffused light, thrown far out of focus as if photographed at a wide aperture: smooth and soft, the far wall and floor fading into a gentle brightness. Keep the piece itself sharp from front to back."
        ),
        "floor": (
            "- The piece is usually standing on flattened cardboard boxes or packing sheets. Those are floor covering, not part of the piece: put the studio floor in their place at the height the piece already rests at, so it stands directly on the floor."
        ),
        "extend": "the empty room",
        "glass": "a smooth gradient",
    },
}

MIRROR_UPRIGHT = "- The mirror stands upright on that same seamless paper, with the pool of light on the backdrop behind it."
FLAT_LAY = "- When the camera looks straight down, the piece lies flat on that same seamless paper, and the pool of light spreads around it."
KEEP_LINES = "- Reproduce it pixel-for-pixel. Do not restyle, retouch, straighten, recolour, relight or \"improve\" it."
MIRROR_KEEP_LINES = (
    "- Reproduce the stone frame exactly: the same veining, banding, colours and tone, and the same irregular inner edge around the glass. Do not restyle, recolour, relight or \"improve\" it.\n"
    "- Where a small paper or tape label is stuck on the frame, or a hand holds it, continue the natural stone banding over that spot."
)
SQUARE_FRAME = (  # .format(extend=...)
    "Keep the camera angle, and keep the piece at its photographed size and proportions. Output a square 1:1 image: the whole piece in frame and centred, with {extend} extended around it to fill the square. The piece is never stretched, squashed or cropped."
)
MIRROR_SQUARE_FRAME = (
    "Show the mirror straight on: a level frontal view, its sides vertical and parallel, at its own width-to-height proportions. Output a square 1:1 image: the whole mirror in frame and centred, about 80% of the square tall or wide, with {extend} extended around it to fill the square. The piece is never stretched, squashed or cropped."
)


def _mirror_glass_line(room_name: str, glass: str) -> str:
    return (
        f"- The mirror glass reflects only the new empty {room_name}: a soft, even studio reflection, "
        f"{glass} with one gentle diagonal highlight. Paint that soft reflection over the whole "
        f"glass, in place of the workshop, people, the camera, windows, lights and other pieces it showed "
        f"in the original photograph. The glass meets the stone edge cleanly all the way round, and the "
        f"frame stays exactly as it is."
    )


def build_room_prompt(
    shape: Optional[str] = None,
    material: Optional[str] = None,
    description: Optional[str] = None,
    room: str = "dark",
    is_mirror: bool = False,
) -> str:
    """Port of buildRoomPrompt() from src/lib/bgReplace.ts."""
    piece = " ".join(p for p in [material, shape] if p).strip() or "natural stone artisan piece"
    detail = f" ({description})" if description else ""
    r = ROOMS.get(room, ROOMS["dark"])
    mirror = f"\n{_mirror_glass_line(r['roomName'], r['glass'])}" if is_mirror else ""

    return (
        f"Replace ONLY the background of this photograph{', and show the mirror from straight on' if is_mirror else ''}. The subject is a handmade {piece}{detail} in natural Mexican stone.\n\n"
        f"Keep the subject exactly as photographed:\n"
        f"{MIRROR_KEEP_LINES if is_mirror else KEEP_LINES}\n"
        f"- Its natural veining, mineral banding and dark or near-black patches are STONE, not dirt or shadow. Preserve every one at its original tone.\n"
        f"- The stone keeps its own colour all the way out to its outline. The {r['roomName']} and its shadows stay behind the piece and outside it, never spilling onto its surface -- especially around mirror glass, openings and cut-outs, where the stone edge stays clean and unbroken.\n"
        f"- Its rough, unpolished, chipped or bark-like outer edges are part of the piece. Never smooth, trim or tidy them.\n"
        f"- If any part is translucent or lit from within, preserve that glow and its exact colour.\n"
        f"- Keep every component: bases, arms, fittings, hardware, mirror glass and each separate piece in a set.\n\n"
        f"Replace the surroundings with {r['surroundings']}:\n"
        f"{r['scene'].replace(FLAT_LAY, MIRROR_UPRIGHT) if is_mirror else r['scene']}\n"
        f"{r['floor']}\n"
        f"- Add a soft contact shadow where the piece meets the floor, consistent with the existing lighting direction.\n"
        f"- Remove all props, packing material, cardboard, pallets, tools, people, hands, text and watermarks.\n"
        f"- Remove any power cord, plug, extension cord or power strip visible in the shot, including where a cord runs off the piece toward a wall outlet. A cord is not part of the stone even when the piece is a lamp photographed while lit.\n"
        f"- Add nothing new: no furniture, plants, decor, reflections or text.{mirror}\n\n"
        f"{(MIRROR_SQUARE_FRAME if is_mirror else SQUARE_FRAME).format(extend=r['extend'])}"
    )


def prepare_square_jpeg(image_bytes: bytes, max_edge: int = 1536) -> str:
    """Port of loadImageForGeneration(): 1:1 square canvas with blurred margin, base64 JPEG."""
    im = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    long_edge = max(im.width, im.height)
    scale = max_edge / long_edge if long_edge > max_edge else 1.0
    w = max(1, round(im.width * scale))
    h = max(1, round(im.height * scale))
    if scale != 1.0:
        im = im.resize((w, h), Image.Resampling.LANCZOS)
    side = max(w, h)
    if w != h:
        cover = side / min(w, h)
        bg = im.resize((max(1, round(w * cover)), max(1, round(h * cover))), Image.Resampling.BILINEAR)
        left = (bg.width - side) // 2
        top = (bg.height - side) // 2
        canvas = bg.crop((left, top, left + side, top + side)).filter(ImageFilter.GaussianBlur(radius=40))
    else:
        canvas = Image.new("RGB", (side, side))
    canvas.paste(im, ((side - w) // 2, (side - h) // 2))
    out = io.BytesIO()
    canvas.save(out, format="JPEG", quality=92)
    return base64.b64encode(out.getvalue()).decode("ascii")


def _extract_drive_id(url: str) -> Optional[str]:
    m = re.search(r"(?:/d/|id=)([\w-]{15,})", url or "")
    return m.group(1) if m else None


async def _fetch_image_bytes(client: httpx.AsyncClient, url: str) -> bytes:
    fid = _extract_drive_id(url)
    target = f"https://lh3.googleusercontent.com/d/{fid}=s2048" if fid else url
    res = await client.get(target, follow_redirects=True)
    if res.status_code != 200 and fid:
        res = await client.get(f"https://drive.google.com/uc?export=download&id={fid}", follow_redirects=True)
    res.raise_for_status()
    return res.content


async def build_gemini_batch_records(
    mode: str,
    items: List[Dict[str, Any]],
    room: str = "dark",
    quality: str = "2K",
    fetcher: Optional[httpx.AsyncClient] = None,
) -> List[Dict[str, Any]]:
    """Build Gemini Batch API JSONL request dicts for bgReplace or copy."""
    if mode not in ("bgReplace", "copy"):
        raise ValueError("mode must be 'bgReplace' or 'copy'")

    records: List[Dict[str, Any]] = []
    owns_client = fetcher is None
    client = fetcher or httpx.AsyncClient(timeout=45.0)
    try:
        for idx, item in enumerate(items):
            key = str(item.get("id") or item.get("itemId") or f"item_{idx}")
            image_url = item.get("imageUrl") or ""
            inline_b64 = item.get("imageBase64")
            mime_type = item.get("mimeType") or "image/jpeg"

            if mode == "bgReplace":
                if not inline_b64:
                    if not image_url:
                        raise ValueError(f"bgReplace item '{key}' missing imageUrl/imageBase64")
                    raw = await _fetch_image_bytes(client, image_url)
                    inline_b64 = prepare_square_jpeg(raw)
                    mime_type = "image/jpeg"
                prompt = build_room_prompt(
                    shape=item.get("shape"),
                    material=item.get("material"),
                    description=item.get("description"),
                    room=room,
                    is_mirror=bool(item.get("isMirror")),
                )
                records.append(
                    {
                        "key": key,
                        "request": {
                            "contents": [
                                {
                                    "role": "user",
                                    "parts": [
                                        {"inlineData": {"mimeType": mime_type, "data": inline_b64}},
                                        {"text": prompt},
                                    ],
                                }
                            ],
                            "generationConfig": {
                                "responseModalities": ["IMAGE"],
                                "imageConfig": {"aspectRatio": "1:1", "imageSize": quality},
                            },
                        },
                    }
                )
            else:
                prompt = item.get("prompt") or ""
                if not prompt:
                    raise ValueError(f"copy item '{key}' missing prompt")
                parts: List[Dict[str, Any]] = []
                if inline_b64:
                    parts.append({"inlineData": {"mimeType": mime_type, "data": inline_b64}})
                elif image_url:
                    raw = await _fetch_image_bytes(client, image_url)
                    parts.append({"inlineData": {"mimeType": "image/jpeg", "data": prepare_square_jpeg(raw, 1024)}})
                parts.append({"text": prompt})
                req: Dict[str, Any] = {"contents": [{"role": "user", "parts": parts}]}
                if item.get("system"):
                    req["systemInstruction"] = {"parts": [{"text": str(item["system"])}]}
                if item.get("schema"):
                    req["generationConfig"] = {
                        "responseMimeType": "application/json",
                        "responseSchema": item["schema"],
                    }
                records.append({"key": key, "request": req})
    finally:
        if owns_client:
            await client.aclose()
    return records


def _get_genai_client():
    from google import genai

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(status_code=500, detail="Server misconfigured: GEMINI_API_KEY is missing")
    return genai.Client(api_key=api_key)


def _extract_token(request: Request) -> Optional[str]:
    auth = request.headers.get("authorization") or request.headers.get("Authorization") or ""
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    return None


async def _upload_to_drive(
    client: httpx.AsyncClient,
    b64_data: str,
    mime_type: str,
    file_name: str,
    access_token: str,
) -> Dict[str, Any]:
    script_url = os.environ.get("APPS_SCRIPT_URL", DEFAULT_SCRIPT_URL)
    payload = {
        "action": "uploadMedia",
        "folderType": "processed",
        "fileName": file_name,
        "mimeType": mime_type,
        "base64": b64_data,
        "accessToken": access_token,
    }
    res = await client.post(script_url, json=payload, follow_redirects=True, timeout=120.0)
    res.raise_for_status()
    return res.json()


# ── Routes ────────────────────────────────────────────────────────────────────
@app.get("/health")
async def health():
    return {
        "ok": True,
        "service": "onyx-batch-cpu",
        "version": VERSION,
        "hasGeminiKey": bool(os.environ.get("GEMINI_API_KEY")),
        "project": DEFAULT_GCP_PROJECT,
        "region": DEFAULT_GCP_REGION,
    }


@app.post("/v1/veins")
async def veins(request: Request):
    await require_role(request)
    raw = await request.body()
    if len(raw) > MAX_BODY:
        return JSONResponse({"error": "body too large"}, status_code=413)
    try:
        body = json.loads(raw)
    except Exception:
        return JSONResponse({"error": "invalid json"}, status_code=400)
    try:
        res = await asyncio.get_running_loop().run_in_executor(None, process_veins_cpu, body)
        return res
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)
    except Exception as exc:
        log.exception("veins failed")
        return JSONResponse({"error": f"{type(exc).__name__}: {exc}"}, status_code=500)


@app.post("/v1/gemini-batch/submit")
async def gemini_batch_submit(request: Request):
    await require_role(request)
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "invalid json"}, status_code=400)

    mode = body.get("mode", "bgReplace")
    room = body.get("room", "dark")
    quality = body.get("quality", "2K")
    items = body.get("items") or []
    if not isinstance(items, list) or len(items) == 0:
        return JSONResponse({"error": "items must be a non-empty list"}, status_code=400)

    default_model = "gemini-nano-banana-2.1" if mode == "bgReplace" else "gemini-4-hydrogen"
    model = str(body.get("model") or default_model)

    try:
        records = await build_gemini_batch_records(mode=mode, items=items, room=room, quality=quality)
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"Failed fetching item image: {exc}"}, status_code=502)

    client = _get_genai_client()
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile("w", suffix=".jsonl", encoding="utf-8", delete=False) as fp:
            tmp_path = fp.name
            for rec in records:
                fp.write(json.dumps(rec, ensure_ascii=False) + "\n")

        uploaded = await asyncio.get_running_loop().run_in_executor(
            None,
            lambda: client.files.upload(
                file=tmp_path,
                config={"display_name": f"onyx-{mode}-{int(time.time())}", "mime_type": "jsonl"},
            ),
        )
        batch_job = await asyncio.get_running_loop().run_in_executor(
            None,
            lambda: client.batches.create(
                model=model,
                src=uploaded.name,
                config={"display_name": f"onyx-{mode}-{len(records)}items"},
            ),
        )
        return {
            "ok": True,
            "batchName": batch_job.name,
            "model": model,
            "state": str(getattr(batch_job, "state", "JOB_STATE_PENDING")),
            "itemCount": len(records),
            "submittedAt": int(time.time()),
        }
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


@app.get("/v1/gemini-batch/{batch_name:path}")
async def gemini_batch_status(
    request: Request,
    batch_name: str,
    collect: int = Query(0),
    uploadToDrive: int = Query(0),
):
    await require_role(request)
    client = _get_genai_client()
    job = await asyncio.get_running_loop().run_in_executor(None, lambda: client.batches.get(name=batch_name))
    state = str(getattr(job, "state", ""))
    done = state in ("JOB_STATE_SUCCEEDED", "JOB_STATE_FAILED", "JOB_STATE_CANCELLED", "JOB_STATE_EXPIRED")

    out: Dict[str, Any] = {
        "batchName": getattr(job, "name", batch_name),
        "state": state,
        "done": done,
        "error": str(getattr(job, "error", "")) if getattr(job, "error", None) else None,
    }
    if not collect or state != "JOB_STATE_SUCCEEDED":
        return out

    dest = getattr(job, "dest", None)
    file_name = getattr(dest, "file_name", None) if dest else None
    if not file_name:
        out["results"] = []
        return out

    raw_bytes = await asyncio.get_running_loop().run_in_executor(
        None, lambda: client.files.download(file=file_name)
    )
    token = _extract_token(request)
    results = []
    async with httpx.AsyncClient() as http_client:
        for line in raw_bytes.decode("utf-8", errors="replace").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            key = row.get("key")
            err = row.get("error")
            if err:
                results.append({"key": key, "ok": False, "error": str(err)})
                continue
            parts = (((row.get("response") or {}).get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
            img_part = next((p.get("inlineData") for p in parts if p.get("inlineData")), None)
            txt_part = next((p.get("text") for p in parts if p.get("text")), None)
            item_res: Dict[str, Any] = {"key": key, "ok": True}
            if img_part and img_part.get("data"):
                mime = img_part.get("mimeType") or "image/png"
                ext = "jpg" if "jpeg" in mime else "png"
                if uploadToDrive and token:
                    up = await _upload_to_drive(
                        http_client, img_part["data"], mime, f"{key}_batch_clean.{ext}", token
                    )
                    item_res["driveUrl"] = up.get("url")
                    item_res["fileId"] = up.get("fileId")
                else:
                    item_res["dataUrl"] = f"data:{mime};base64,{img_part['data']}"
            if txt_part is not None:
                item_res["text"] = txt_part
            results.append(item_res)
    out["results"] = results
    return out


@app.post("/v1/jobs/{job_name}/run")
async def trigger_cloud_run_job(request: Request, job_name: str):
    await require_role(request, allowed_roles=ADMIN_ROLES)
    if job_name not in ALLOWED_JOBS:
        raise HTTPException(status_code=400, detail=f"Unsupported job '{job_name}'")
    try:
        body = await request.json()
    except Exception:
        body = {}

    env_overrides = []
    for k in ("WORKBOOK", "ITEM_IDS", "DRY_RUN", "ONLY_MISSING"):
        if k in body and body[k] is not None:
            env_overrides.append({"name": k, "value": str(body[k])})

    payload: Dict[str, Any] = {}
    overrides: Dict[str, Any] = {}
    if body.get("tasks"):
        overrides["taskCount"] = int(body["tasks"])
    if env_overrides:
        overrides["containerOverrides"] = [{"env": env_overrides}]
    if overrides:
        payload["overrides"] = overrides

    async with httpx.AsyncClient(timeout=20.0) as client:
        tok_res = await client.get(
            "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
            headers={"Metadata-Flavor": "Google"},
        )
        tok_res.raise_for_status()
        access_token = tok_res.json()["access_token"]

        run_url = (
            f"https://run.googleapis.com/v2/projects/{DEFAULT_GCP_PROJECT}"
            f"/locations/{DEFAULT_GCP_REGION}/jobs/{job_name}:run"
        )
        res = await client.post(
            run_url,
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            json=payload,
        )
        if res.status_code >= 400:
            raise HTTPException(status_code=res.status_code, detail=res.text)
        return res.json()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), log_level="info")
