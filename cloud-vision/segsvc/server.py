"""Cloud Run L4 GPU segmentation & vein service for Onyx.mx.

Endpoints:
- GET  /health      (public probe; does not cold-load ML weights)
- POST /v1/segment  (Supabase JWT protected: BiRefNet -> SAM 3 / SAM 2.1 CUDA -> smooth SVG/PNG)
- POST /v1/veins    (Supabase JWT protected: LAB k-means vein extraction -> multi-layer SVG)
"""

import asyncio
import base64
import gc
import json
import logging
import os
import re
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Ensure `cloud-vision/` parent is importable whether launched from `segsvc/` or `cloud-vision/`
_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent
for _p in (str(_HERE), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from shared.auth import get_cors_origins, require_role  # noqa: E402

# Respect GCS FUSE mount directories when present
os.environ.setdefault("U2NET_HOME", "/models/u2net")
os.environ.setdefault("HF_HOME", "/models/hf")
os.environ.setdefault("TORCH_HOME", "/models/torch")

MAX_BODY = 25 * 1024 * 1024
MAX_WAIT = int(os.environ.get("SEGSVC_MAX_WAIT", "8"))
IDLE_UNLOAD_S = int(os.environ.get("IDLE_UNLOAD_S", "0"))
SAM_BACKEND = os.environ.get("SEGSVC_SAM", "sam3")
VERSION = "2-cloud"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
log = logging.getLogger("onyx-seg-gpu")

app = FastAPI(title="onyx-seg-gpu", version=VERSION)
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


# ---- smoothing (from LongNight3/smooth_edit.py / segsvc.py) ----
def smooth_closed(pts, sigma):
    r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    ext = np.vstack([pts[-r:], pts, pts[:r]])
    return np.stack([np.convolve(ext[:, i], k, mode="valid") for i in (0, 1)], 1)


def to_beziers(a, tension=1 / 6):
    n = len(a)
    segs = []
    for i in range(n):
        p0, p1, p2, p3 = a[i - 1], a[i], a[(i + 1) % n], a[(i + 2) % n]
        segs.append((p1, p1 + (p2 - p0) * tension, p2 - (p3 - p1) * tension, p2))
    return segs


def sample(segs, k=12):
    t = np.linspace(0, 1, k, endpoint=False)[:, None]
    out = []
    for p0, c1, c2, p3 in segs:
        out.append(((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * c1 + 3 * (1 - t) * t * t * c2 + t ** 3 * p3)
    return np.vstack(out)


def resample(pts, step):
    closed = np.vstack([pts, pts[:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = max(int(s[-1] / step), 8)
    u = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(u, s, closed[:, i]) for i in (0, 1)], 1)


def filled_largest(m):
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cs, key=cv2.contourArea)
    out = np.zeros_like(m)
    cv2.drawContours(out, [c], -1, 1, -1)
    return out, c


def filled_pieces(m, frac=0.15):
    """Every piece at least `frac` of the largest one's area (pairs and sets), each filled."""
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cs:
        return np.zeros_like(m), []
    big = max(cv2.contourArea(c) for c in cs)
    if big == 0:
        return np.zeros_like(m), []
    keep = [c for c in cs if cv2.contourArea(c) >= frac * big]
    out = np.zeros_like(m)
    cv2.drawContours(out, keep, -1, 1, -1)
    return out, keep


def outline_one(c, max_dev):
    even = resample(c[:, 0, :].astype(float), 1.0)
    dev = 0.0
    segs = []
    for sigma, spacing in [(6, 36), (5, 30), (4, 24), (3, 18), (2, 12), (1.5, 8), (1.0, 6), (0.8, 4)]:
        segs = to_beziers(resample(smooth_closed(even, sigma), spacing))
        dev = max(abs(cv2.pointPolygonTest(c, (float(x), float(y)), True)) for x, y in sample(segs, 6))
        if dev <= max_dev:
            break
    d = (
        f"M{segs[0][0][0]:.1f} {segs[0][0][1]:.1f} "
        + " ".join(f"C{a[0]:.1f} {a[1]:.1f} {b[0]:.1f} {b[1]:.1f} {p[0]:.1f} {p[1]:.1f}" for _, a, b, p in segs)
        + " Z"
    )
    return d, segs, dev


def outline(mask, max_dev=4.0):
    """One closed Bezier subpath per piece."""
    pieces = filled_pieces(mask)[1]
    if not pieces:
        return "", {"curves": 0, "dev_px": 0.0, "pieces": 0}, []
    parts = [outline_one(c, max_dev) for c in pieces]
    return (
        " ".join(p[0] for p in parts),
        {"curves": sum(len(p[1]) for p in parts), "dev_px": round(float(max(p[2] for p in parts)), 2), "pieces": len(parts)},
        [p[1] for p in parts],
    )


def smooth_alpha(segs, w, h, ss=4):
    """The Bezier outline drawn as an 8-bit alpha: filled at 4x, area-downsampled."""
    if not segs:
        return np.zeros((h, w), np.uint8)
    big = np.zeros((h * ss, w * ss), np.uint8)
    pts = [np.round(sample(sg, 16) * ss * 16).astype(np.int32) for sg in segs if len(sg) > 0]
    if not pts:
        return np.zeros((h, w), np.uint8)
    cv2.fillPoly(big, pts, 255, cv2.LINE_AA, shift=4)
    return cv2.resize(big, (w, h), interpolation=cv2.INTER_AREA)


# ---- SAM frame method ----
def glass_from(frame_lowres, outer, ctr, thr=0.0):
    H, W = outer.shape
    fr = (cv2.resize(frame_lowres.astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR) > thr).astype(np.uint8) & outer
    fr = cv2.morphologyEx(fr, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    hole = ((outer > 0) & (fr == 0)).astype(np.uint8)
    n, lab, st, centroids = cv2.connectedComponentsWithStats(hole)
    if n <= 1:
        return None
    cx = int(round(min(max(ctr[0], 0), W - 1)))
    cy = int(round(min(max(ctr[1], 0), H - 1)))
    cid = int(lab[cy, cx])
    if cid == 0:
        r = 20
        sub = lab[max(0, cy - r) : min(H, cy + r + 1), max(0, cx - r) : min(W, cx + r + 1)]
        nz = sub[sub > 0]
        if len(nz) > 0:
            cid = int(np.bincount(nz).argmax())
        else:
            best_cid, best_dist = None, 1e9
            for c_i in range(1, n):
                if st[c_i, cv2.CC_STAT_AREA] >= 0.05 * outer.sum():
                    d = np.hypot(centroids[c_i][0] - ctr[0], centroids[c_i][1] - ctr[1])
                    if d < best_dist:
                        best_dist = d
                        best_cid = c_i
            cid = best_cid or 0
    if cid == 0:
        return None
    g = (lab == cid).astype(np.uint8)
    cs, _ = cv2.findContours(g, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cs:
        return None
    out = np.zeros_like(g)
    cv2.drawContours(out, [max(cs, key=cv2.contourArea)], -1, 1, -1)
    return out


def sane(g, outer):
    return g is not None and 0.08 < g.sum() / outer.sum() < 0.85


# ---- models ----
class BadRequest(ValueError):
    pass


class Models:
    birefnet = None
    sam2 = None
    sam_backend = None
    sam_error = None


M = Models()


def unload_models():
    M.birefnet = None
    M.sam2 = None
    M.sam_backend = None
    gc.collect()


def _find_cached_sam3_ckpt():
    """Return local GCS-cached SAM 3 checkpoint path when present to skip HF metadata requests."""
    hf_home = Path(os.environ.get("HF_HOME", "/models/hf"))
    snaps = sorted((hf_home / "hub" / "models--facebook--sam3" / "snapshots").glob("*/sam3.pt"))
    for p in snaps:
        try:
            if p.is_file() and p.stat().st_size > 100 * 1024 * 1024:
                return str(p)
        except OSError:
            pass
    return None


def load_birefnet():
    if M.birefnet is None:
        import onnxruntime as ort
        from rembg.sessions import sessions_class

        if hasattr(ort, "preload_dlls"):
            try:
                ort.preload_dlls()
            except Exception as exc:
                log.warning("ort.preload_dlls warning: %s", exc)

        sc = next(c for c in sessions_class if c.name() == "birefnet-general")
        use_gpu = (
            os.environ.get("SEGSVC_BIREFNET_CPU") != "1"
            and "CUDAExecutionProvider" in ort.get_available_providers()
        )
        if use_gpu:
            try:
                so_gpu = ort.SessionOptions()
                cuda_opts = {
                    "arena_extend_strategy": "kSameAsRequested",
                    "cudnn_conv_algo_search": "HEURISTIC",
                    "cudnn_conv_use_max_workspace": "0",
                }
                M.birefnet = sc(
                    "birefnet-general",
                    so_gpu,
                    providers=[("CUDAExecutionProvider", cuda_opts), "CPUExecutionProvider"],
                )
                log.info("BiRefNet loaded with providers=%s", M.birefnet.inner_session.get_providers())
                return M.birefnet
            except Exception as exc:
                log.warning("BiRefNet CUDA init failed, falling back to CPU: %s", exc)

        so = ort.SessionOptions()
        so.enable_cpu_mem_arena = False
        so.enable_mem_pattern = False
        M.birefnet = sc("birefnet-general", so, providers=["CPUExecutionProvider"])
        log.info("BiRefNet loaded with providers=%s", M.birefnet.inner_session.get_providers())
    return M.birefnet


class Sam3Pred:
    """SAM2ImagePredictor-shaped wrapper over SAM 3 instance interactivity."""

    def __init__(self, version):
        if version == "sam3.1":
            raise NotImplementedError("SAM 3.1 checkpoint has no image point/box predictor weights")
        import torch
        from sam3.model.sam3_image_processor import Sam3Processor
        from sam3.model_builder import build_sam3_image_model, download_ckpt_from_hf

        dev = "cuda" if torch.cuda.is_available() else "cpu"
        ckpt_path = _find_cached_sam3_ckpt() or download_ckpt_from_hf(version=version)
        self.model = build_sam3_image_model(
            device=dev,
            checkpoint_path=ckpt_path,
            enable_inst_interactivity=True,
            enable_segmentation=False,
        )
        self.proc = Sam3Processor(self.model, device=dev)
        self.state = None
        log.info("SAM 3 loaded on device=%s (%s)", dev, ckpt_path)

    def set_image(self, rgb):
        from PIL import Image

        self.state = self.proc.set_image(Image.fromarray(rgb))

    def predict(self, **kw):
        mi = kw.get("mask_input")
        if mi is not None:
            hw = tuple(self.model.inst_interactive_predictor.model.sam_prompt_encoder.mask_input_size)
            if tuple(mi.shape[-2:]) != hw:
                kw["mask_input"] = np.stack(
                    [cv2.resize(np.asarray(m, np.float32), hw[::-1], interpolation=cv2.INTER_LINEAR) for m in mi]
                )
        return self.model.predict_inst(self.state, **kw)

    def reset_predictor(self):
        self.state = None


def load_sam():
    if M.sam2 is None and SAM_BACKEND in ("sam3.1", "sam3"):
        try:
            M.sam2 = Sam3Pred(SAM_BACKEND)
            M.sam_backend = SAM_BACKEND
        except Exception as exc:
            M.sam_error = f"{type(exc).__name__}: {exc}"[:300]
            log.warning("SAM %s unavailable, falling back to sam2: %s", SAM_BACKEND, M.sam_error)
    if M.sam2 is not None and M.sam_backend is None:
        M.sam_backend = "sam2"
    if M.sam2 is None:
        import torch
        from sam2.sam2_image_predictor import SAM2ImagePredictor

        dev = "cuda" if torch.cuda.is_available() else "cpu"
        model_id = os.environ.get("SAM2_HF_MODEL", "facebook/sam2.1-hiera-large")
        M.sam2 = SAM2ImagePredictor.from_pretrained(model_id, device=dev)
        M.sam_backend = "sam2"
        log.info("SAM 2.1 loaded on device=%s (%s)", dev, model_id)
    return M.sam2


def birefnet_mask(img_bgr):
    from PIL import Image
    from rembg import remove

    a = np.array(
        remove(Image.fromarray(cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)), session=load_birefnet(), only_mask=True)
    )
    return filled_pieces((a > 127).astype(np.uint8))[0]


# ---- pipeline ----
def decode(data_url):
    m = re.match(r"data:image/[\w.+-]+;base64,", data_url or "")
    if not m:
        raise BadRequest("image must be a data:image/...;base64 URL")
    img = cv2.imdecode(np.frombuffer(base64.b64decode(data_url[m.end() :]), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise BadRequest("cannot decode image")
    return img


def png_url(arr):
    return "data:image/png;base64," + base64.b64encode(cv2.imencode(".png", arr)[1]).decode()


def process(body):
    import torch

    mode = body.get("mode", "object")
    if mode not in ("object", "mirror"):
        raise BadRequest("mode must be object or mirror")
    outs = body.get("outputs") or ["mask", "cutout", "white", "svg"]
    max_side = int(body.get("max_side") or 1024)
    ms = {}
    t = time.time()

    def lap(k):
        nonlocal t
        ms[k] = round((time.time() - t) * 1000)
        t = time.time()

    img = decode(body.get("image"))
    s = max_side / max(img.shape[:2])
    img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    h, w = img.shape[:2]
    lap("decode")

    outer = birefnet_mask(img)
    lap("birefnet")
    inner_d = inner_stats = glass = None
    sam_used = False
    mask = outer
    ys, xs = np.nonzero(outer)
    if len(xs) == 0:
        raise BadRequest("No foreground object detected")
    box = np.array([xs.min(), ys.min(), xs.max(), ys.max()])
    pred = load_sam()
    with torch.inference_mode():
        pred.set_image(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        if mode == "object":
            lo = cv2.resize(outer.astype(np.float32), (256, 256), interpolation=cv2.INTER_AREA) * 16 - 8
            mk, _, _ = pred.predict(box=box, mask_input=lo[None], multimask_output=False)
            cand = filled_pieces(
                (cv2.resize(mk[0].astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR) > 0).astype(np.uint8)
            )[0]
            iou = (cand & outer).sum() / max((cand | outer).sum(), 1)
            if iou >= 0.85:
                mask = cand
                sam_used = True
        else:
            c = filled_largest(outer)[1][:, 0, :].astype(float)
            ctr = np.array([xs.mean(), ys.mean()])
            idx = np.linspace(0, len(c), 16, endpoint=False).astype(int)
            pts = [list(ctr + (c[i] - ctr) * 0.93) for i in idx] + [list(ctr)]
            labels = [1] * 16 + [0]
            kw = dict(point_coords=np.array(pts), point_labels=np.array(labels), box=box)
            ms1, sc1, lo1 = pred.predict(**kw, multimask_output=True)
            k = int(np.argmax(sc1))
            ms2, _, _ = pred.predict(**kw, mask_input=lo1[k][None], multimask_output=False)
            for thr in (0.0, 1.5, 3.0, -1.5):
                cand_g = glass_from(ms2[0], outer, ctr, thr=thr)
                if sane(cand_g, outer):
                    glass = cand_g
                    sam_used = True
                    break
            if glass is None:
                for cand_ms in ms1:
                    for thr in (0.0, 1.5, 3.0, -1.5):
                        cand_g = glass_from(cand_ms, outer, ctr, thr=thr)
                        if sane(cand_g, outer):
                            glass = cand_g
                            sam_used = True
                            break
                    if glass is not None:
                        break
    if hasattr(pred, "reset_predictor"):
        pred.reset_predictor()
    lap("sam")

    res = {}
    d_out, st_out, segs_out = outline(mask)
    if glass is not None:
        inner_d, inner_stats, segs_in = outline(glass, max_dev=1.2)
        a8_outer = smooth_alpha(segs_out, w, h)
        a8_inner = smooth_alpha(segs_in, w, h)
        a8 = np.clip(a8_outer.astype(np.int16) - a8_inner.astype(np.int16), 0, 255).astype(np.uint8)
    else:
        a8 = smooth_alpha(segs_out, w, h)
    lap("outline")

    if "mask" in outs:
        res["mask_png"] = png_url(a8)
    if "cutout" in outs or "white" in outs:
        if "cutout" in outs:
            res["cutout_png"] = png_url(np.dstack([img, a8]))
        if "white" in outs:
            a = (a8.astype(np.float32) / 255)[..., None]
            res["white_png"] = png_url((img * a + 255 * (1 - a)).round().astype(np.uint8))
    if "svg" in outs:
        head = (
            f'<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        )
        if mode == "object":
            paths = f'  <path id="outline" d="{d_out}" fill="none" stroke="#ff00ff" stroke-width="2"/>\n'
        else:
            both = d_out + (" " + inner_d if inner_d else "")
            paths = f'  <path id="frame" fill-rule="evenodd" fill="none" stroke="#ff00ff" stroke-width="2" d="{both}"/>\n'
            if inner_d:
                paths += f'  <path id="inner_rim" fill="none" stroke="#ffe500" stroke-width="2" d="{inner_d}"/>\n'
        res["svg"] = head + paths + "</svg>\n"
    lap("encode")
    res["stats"] = {
        "mode": mode,
        "ms": ms,
        "outer": st_out,
        "inner": inner_stats,
        "glass_frac": round(float(glass.sum() / mask.sum()), 3) if glass is not None else None,
        "sam_used": sam_used,
        "sam_backend": M.sam_backend,
        "w": w,
        "h": h,
    }
    return res


MAX_VEIN_K = 12
MIN_VEIN_K = 4
LAB_WEIGHTS = np.array([0.35, 1.0, 1.0], np.float32)


def choose_k_clusters(sample_pts):
    """Choose k between MIN_VEIN_K and MAX_VEIN_K using normalized elbow method on WCSS."""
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


def process_veins(body):
    max_side = min(int(body.get("max_side") or 1024), 1024)
    ms = {}
    t = time.time()

    def lap(k):
        nonlocal t
        ms[k] = round((time.time() - t) * 1000)
        t = time.time()

    img = decode(body.get("image"))
    s = max_side / max(img.shape[:2])
    if s < 1:
        img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    h, w = img.shape[:2]
    lap("decode")

    if body.get("mask") or body.get("base_mask"):
        mask_data = body.get("mask") or body.get("base_mask")
        m_decoded = decode(mask_data)
        if len(m_decoded.shape) == 3:
            m_decoded = cv2.cvtColor(m_decoded, cv2.COLOR_BGR2GRAY)
        if m_decoded.shape[:2] != (h, w):
            m_decoded = cv2.resize(m_decoded, (w, h), interpolation=cv2.INTER_NEAREST)
        mask = (m_decoded > 127).astype(np.uint8)
        lap("base")
    else:
        outer = birefnet_mask(img)
        ys, xs = np.nonzero(outer)
        if len(xs) == 0:
            raise BadRequest("No foreground object detected")
        box = np.array([xs.min(), ys.min(), xs.max(), ys.max()])
        pred = load_sam()
        mask = outer
        import torch

        with torch.inference_mode():
            pred.set_image(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
            lo = cv2.resize(outer.astype(np.float32), (256, 256), interpolation=cv2.INTER_AREA) * 16 - 8
            mk, _, _ = pred.predict(box=box, mask_input=lo[None], multimask_output=False)
            cand = filled_pieces(
                (cv2.resize(mk[0].astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR) > 0).astype(np.uint8)
            )[0]
            iou = (cand & outer).sum() / max((cand | outer).sum(), 1)
            if iou >= 0.85:
                mask = cand
        if hasattr(pred, "reset_predictor"):
            pred.reset_predictor()
        lap("base")

    if mask.sum() == 0:
        raise BadRequest("Foreground mask is empty")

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
            chosen_k = k_val if 2 <= k_val <= MAX_VEIN_K else choose_k_clusters(sample_pts)
        except (ValueError, TypeError):
            chosen_k = choose_k_clusters(sample_pts)
    else:
        chosen_k = choose_k_clusters(sample_pts)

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
            d_str, _, _ = outline_one(cnt, max_dev=max_dev)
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
        vein_px = sum(v["area_px"] for v in vein_list[1:])
        coverage = round(float(vein_px / max(mask_area, 1)), 4)
    elif len(vein_list) == 1:
        coverage = round(float(vein_list[0]["area_px"] / max(mask_area, 1)), 4)
    else:
        coverage = 0.0

    return {
        "svg": svg_str,
        "base_mask_png": png_url(mask * 255),
        "veins": vein_list,
        "stats": {"k": chosen_k, "paths": len(vein_list), "coverage": coverage, "ms": ms},
    }


# ---- routes ----
state = {"running": 0, "waiting": 0, "last": time.time()}
lock = asyncio.Lock()


async def idle_watch():
    if IDLE_UNLOAD_S <= 0:
        return
    while True:
        await asyncio.sleep(30)
        if (M.birefnet is not None or M.sam2 is not None) and time.time() - state["last"] > IDLE_UNLOAD_S:
            async with lock:
                if time.time() - state["last"] > IDLE_UNLOAD_S:
                    unload_models()
                    log.info("idle unload")


@app.on_event("startup")
async def start_idle_watch():
    if IDLE_UNLOAD_S > 0:
        asyncio.create_task(idle_watch())


@app.get("/health")
async def health():
    gpu = False
    gpu_name = None
    try:
        import torch

        gpu = bool(torch.cuda.is_available())
        if gpu:
            gpu_name = torch.cuda.get_device_name(0)
    except Exception:
        pass

    sam_loaded = M.sam2 is not None
    h = {
        "ok": True,
        "service": "onyx-seg-gpu",
        "gpu": gpu,
        "gpu_name": gpu_name,
        "models": {
            "birefnet": M.birefnet is not None,
            "sam": sam_loaded,
            "sam2": sam_loaded,
            "sam_requested": SAM_BACKEND,
            "sam_backend": M.sam_backend,
            "sam_error": M.sam_error,
        },
        "busy": state["running"] > 0,
        "version": VERSION,
    }
    try:
        import psutil

        h["rss_mb"] = round(psutil.Process().memory_info().rss / 1048576)
    except ImportError:
        pass
    return h


async def _run_locked(request: Request, fn):
    await require_role(request)
    if state["waiting"] >= MAX_WAIT:
        return JSONResponse({"error": "busy"}, status_code=503)
    raw = await request.body()
    if len(raw) > MAX_BODY:
        return JSONResponse({"error": "body too large"}, status_code=413)
    try:
        body = json.loads(raw)
    except Exception:
        return JSONResponse({"error": "invalid json"}, status_code=400)
    state["waiting"] += 1
    try:
        await lock.acquire()
    finally:
        state["waiting"] -= 1
    state["running"] += 1
    t = time.time()
    try:
        res = await asyncio.get_running_loop().run_in_executor(None, fn, body)
    except BadRequest as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)
    except HTTPException:
        raise
    except Exception as exc:
        log.exception("inference failed")
        return JSONResponse({"error": f"{type(exc).__name__}: {exc}"}, status_code=500)
    finally:
        state["running"] -= 1
        state["last"] = time.time()
        gc.collect()
        lock.release()
    return res, round((time.time() - t) * 1000)


@app.post("/v1/segment")
async def segment(request: Request):
    out = await _run_locked(request, process)
    if isinstance(out, JSONResponse):
        return out
    res, total_ms = out
    st = res["stats"]
    log.info(
        "segment mode=%s size=%dx%d total_ms=%d stages=%s sam_used=%s sam_backend=%s",
        st["mode"],
        st["w"],
        st["h"],
        total_ms,
        st["ms"],
        st["sam_used"],
        st["sam_backend"],
    )
    return res


@app.post("/v1/veins")
async def veins(request: Request):
    out = await _run_locked(request, process_veins)
    if isinstance(out, JSONResponse):
        return out
    res, total_ms = out
    st = res["stats"]
    log.info(
        "veins k=%d paths=%d coverage=%.3f total_ms=%d stages=%s",
        st["k"],
        st["paths"],
        st["coverage"],
        total_ms,
        st["ms"],
    )
    return res


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), log_level="info")
