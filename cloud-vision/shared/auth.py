"""Supabase JWT + app_users role verification for Cloud Run services.

Matches c:\\Jouhayerk\\git\\app\\apps-script\\Auth.gs:
- Validates Bearer JWT against Supabase PostgREST RPC `get_my_app_role`.
- Caches sha256(token) -> (role, expires_at) in memory for 300s (max 512 entries).
- Enforces WRITE_ROLES / ADMIN_ROLES.
"""

import hashlib
import os
import time
from collections import OrderedDict
from typing import Iterable, Optional, Set, Tuple

import httpx
from fastapi import HTTPException, Request

DEFAULT_SUPABASE_URL = "https://yircifkayqpuydfdqzlm.supabase.co"
WRITE_ROLES: Set[str] = {"Developer", "Admin", "ClientBoss", "ClientAccounting"}
ADMIN_ROLES: Set[str] = {"Developer", "Admin"}

_CACHE_TTL_S = 300.0
_CACHE_MAX = 512
_role_cache: "OrderedDict[str, Tuple[str, float]]" = OrderedDict()

ALLOWED_CORS_ORIGINS = [
    "https://jouhayerk-cloud.github.io",
    "https://localhost:1001",
    "https://localhost:5173",
    "https://192.168.1.71:1001",
]


def get_cors_origins() -> list[str]:
    """Return strict CORS origins plus any EXTRA_CORS_ORIGINS entries."""
    extra = [o.strip() for o in os.environ.get("EXTRA_CORS_ORIGINS", "").split(",") if o.strip()]
    seen: list[str] = []
    for origin in [*ALLOWED_CORS_ORIGINS, *extra]:
        if origin not in seen:
            seen.append(origin)
    return seen


def _cache_get(token_hash: str) -> Optional[str]:
    entry = _role_cache.get(token_hash)
    if not entry:
        return None
    role, expires_at = entry
    if time.time() >= expires_at:
        _role_cache.pop(token_hash, None)
        return None
    _role_cache.move_to_end(token_hash)
    return role


def _cache_put(token_hash: str, role: str) -> None:
    _role_cache[token_hash] = (role, time.time() + _CACHE_TTL_S)
    _role_cache.move_to_end(token_hash)
    while len(_role_cache) > _CACHE_MAX:
        _role_cache.popitem(last=False)


def clear_auth_cache() -> None:
    """Clear the in-memory token role cache (primarily for tests)."""
    _role_cache.clear()


def _extract_bearer(request: Request) -> str:
    auth = request.headers.get("authorization") or request.headers.get("Authorization") or ""
    if not auth.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized: missing bearer token")
    token = auth[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Unauthorized: empty bearer token")
    return token


async def verify_token_role(
    token: str,
    allowed_roles: Iterable[str] = WRITE_ROLES,
) -> str:
    """Verify a Supabase JWT via `get_my_app_role` and check its role."""
    allowed = set(allowed_roles)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    role = _cache_get(token_hash)

    if role is None:
        anon_key = os.environ.get("SUPABASE_ANON_KEY", "").strip()
        if not anon_key:
            raise HTTPException(
                status_code=500,
                detail="Server misconfigured: SUPABASE_ANON_KEY is missing",
            )
        supabase_url = os.environ.get("SUPABASE_URL", DEFAULT_SUPABASE_URL).rstrip("/")
        url = f"{supabase_url}/rest/v1/rpc/get_my_app_role"
        headers = {
            "apikey": anon_key,
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                res = await client.post(url, headers=headers, json={})
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Auth upstream error: {exc}") from exc

        if res.status_code != 200:
            raise HTTPException(status_code=401, detail="Unauthorized: invalid or expired token")

        try:
            parsed = res.json()
        except ValueError as exc:
            raise HTTPException(status_code=401, detail="Unauthorized: invalid auth response") from exc

        if not parsed or not isinstance(parsed, str):
            raise HTTPException(status_code=403, detail="Forbidden: user not provisioned or inactive")

        role = parsed
        _cache_put(token_hash, role)

    if role not in allowed:
        raise HTTPException(status_code=403, detail=f"Forbidden: role '{role}' is not allowed")
    return role


async def require_role(
    request: Request,
    allowed_roles: Iterable[str] = WRITE_ROLES,
) -> str:
    """FastAPI request guard requiring a valid Supabase user with an allowed role."""
    if os.environ.get("AUTH_REQUIRED", "1") == "0":
        return "Developer"
    token = _extract_bearer(request)
    return await verify_token_role(token, allowed_roles=allowed_roles)
