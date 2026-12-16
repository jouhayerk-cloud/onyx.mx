"""Supabase-authenticated FastAPI reverse proxy in front of local IOPaint (:8081).

Routes:
- GET /health         -> proxies /api/v1/model (returns 503 while LaMa warms up)
- GET /api/v1/model   -> proxies /api/v1/model (public health probe for iopaintService.ts)
- POST /api/v1/inpaint -> enforces Supabase JWT + WRITE_ROLES, forwards to IOPaint, returns PNG bytes
"""

import os
import sys
from pathlib import Path

import httpx
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent
for _p in (str(_HERE), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from shared.auth import get_cors_origins, require_role  # noqa: E402

UPSTREAM_URL = os.environ.get("IOPAINT_UPSTREAM", "http://127.0.0.1:8081").rstrip("/")
INPAINT_TIMEOUT_S = float(os.environ.get("IOPAINT_TIMEOUT_S", "180"))

app = FastAPI(title="onyx-iopaint-gpu", version="1")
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


async def _probe_upstream():
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            res = await client.get(f"{UPSTREAM_URL}/api/v1/model")
        if res.status_code == 200:
            return Response(
                content=res.content,
                status_code=200,
                media_type=res.headers.get("content-type", "application/json"),
            )
        return JSONResponse({"ok": False, "status": res.status_code}, status_code=503)
    except httpx.HTTPError as exc:
        return JSONResponse({"ok": False, "error": f"warming up: {exc}"}, status_code=503)


@app.get("/health")
async def health():
    return await _probe_upstream()


@app.get("/api/v1/model")
async def model_info():
    return await _probe_upstream()


@app.post("/api/v1/inpaint")
async def inpaint(request: Request):
    await require_role(request)
    body = await request.body()
    try:
        async with httpx.AsyncClient(timeout=INPAINT_TIMEOUT_S) as client:
            res = await client.post(
                f"{UPSTREAM_URL}/api/v1/inpaint",
                content=body,
                headers={"Content-Type": "application/json"},
            )
    except httpx.TimeoutException:
        return JSONResponse({"error": "IOPaint upstream timed out"}, status_code=504)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"IOPaint upstream unreachable: {exc}"}, status_code=502)

    if res.status_code != 200:
        return Response(
            content=res.content,
            status_code=res.status_code,
            media_type=res.headers.get("content-type", "application/json"),
        )
    return Response(
        content=res.content,
        status_code=200,
        media_type=res.headers.get("content-type", "image/png"),
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), log_level="info")
