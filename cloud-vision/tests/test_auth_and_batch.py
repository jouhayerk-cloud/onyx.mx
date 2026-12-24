"""Unit tests for shared.auth and batch-orchestrator Gemini Batch API builders."""

import asyncio
import base64
import importlib.util
import io
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from PIL import Image
from starlette.requests import Request

CLOUD_VISION_ROOT = Path(__file__).resolve().parents[1]
if str(CLOUD_VISION_ROOT) not in sys.path:
    sys.path.insert(0, str(CLOUD_VISION_ROOT))

from shared.auth import clear_auth_cache, require_role  # noqa: E402

_BATCH_SPEC = importlib.util.spec_from_file_location(
    "batch_orchestrator_server",
    CLOUD_VISION_ROOT / "batch-orchestrator" / "server.py",
)
batch_server = importlib.util.module_from_spec(_BATCH_SPEC)
assert _BATCH_SPEC and _BATCH_SPEC.loader
_BATCH_SPEC.loader.exec_module(batch_server)


def _fake_request(auth_header: str | None = None) -> Request:
    headers = []
    if auth_header is not None:
        headers.append((b"authorization", auth_header.encode("utf-8")))
    return Request({"type": "http", "headers": headers})


class _DummyResp:
    def __init__(self, status_code: int, payload):
        self.status_code = status_code
        self._payload = payload

    def json(self):
        return self._payload


class AuthTests(unittest.TestCase):
    def setUp(self):
        clear_auth_cache()
        self._prev_auth = os.environ.get("AUTH_REQUIRED")
        self._prev_anon = os.environ.get("SUPABASE_ANON_KEY")
        os.environ["AUTH_REQUIRED"] = "1"
        os.environ["SUPABASE_ANON_KEY"] = "test-anon-key"

    def tearDown(self):
        clear_auth_cache()
        if self._prev_auth is None:
            os.environ.pop("AUTH_REQUIRED", None)
        else:
            os.environ["AUTH_REQUIRED"] = self._prev_auth
        if self._prev_anon is None:
            os.environ.pop("SUPABASE_ANON_KEY", None)
        else:
            os.environ["SUPABASE_ANON_KEY"] = self._prev_anon

    def test_missing_token_raises_401(self):
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(require_role(_fake_request(None)))
        self.assertEqual(ctx.exception.status_code, 401)

    def test_invalid_token_raises_401(self):
        mock_post = AsyncMock(return_value=_DummyResp(401, {"message": "JWT expired"}))
        with patch("shared.auth.httpx.AsyncClient.post", mock_post):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(require_role(_fake_request("Bearer bad.jwt.token")))
        self.assertEqual(ctx.exception.status_code, 401)

    def test_unauthorized_role_raises_403(self):
        mock_post = AsyncMock(return_value=_DummyResp(200, "Vendor"))
        with patch("shared.auth.httpx.AsyncClient.post", mock_post):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(require_role(_fake_request("Bearer vendor.jwt.token")))
        self.assertEqual(ctx.exception.status_code, 403)

    def test_developer_role_succeeds_and_caches(self):
        mock_post = AsyncMock(return_value=_DummyResp(200, "Developer"))
        with patch("shared.auth.httpx.AsyncClient.post", mock_post):
            role1 = asyncio.run(require_role(_fake_request("Bearer dev.jwt.token")))
            role2 = asyncio.run(require_role(_fake_request("Bearer dev.jwt.token")))
        self.assertEqual(role1, "Developer")
        self.assertEqual(role2, "Developer")
        self.assertEqual(mock_post.await_count, 1)


class BatchBuilderTests(unittest.TestCase):
    def test_build_room_prompt_dark_light_mirror(self):
        dark = batch_server.build_room_prompt(shape="Mirror", material="Onyx", room="dark", is_mirror=True)
        self.assertIn("a professional product-photography studio backdrop:", dark)
        self.assertIn("with the seamless backdrop extended around it", dark)
        self.assertIn("Show the mirror straight on", dark)
        self.assertNotIn("Keep the camera angle", dark)
        self.assertIn("The mirror glass reflects only the new empty backdrop", dark)

        light = batch_server.build_room_prompt(shape="Bowl", material="Travertine", room="light", is_mirror=False)
        self.assertIn("empty light grey studio room", light)
        self.assertNotIn("The mirror glass reflects", light)

    def test_prepare_square_jpeg_non_square(self):
        im = Image.new("RGB", (80, 40), (120, 60, 30))
        buf = io.BytesIO()
        im.save(buf, format="JPEG")
        b64 = batch_server.prepare_square_jpeg(buf.getvalue(), max_edge=128)
        out = Image.open(io.BytesIO(base64.b64decode(b64)))
        self.assertEqual(out.size, (80, 80))

    def test_build_gemini_batch_records_bg_and_copy(self):
        im = Image.new("RGB", (32, 32), (200, 180, 140))
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        bg_records = asyncio.run(
            batch_server.build_gemini_batch_records(
                mode="bgReplace",
                room="dark",
                quality="2K",
                items=[{"id": "EM-001", "shape": "Mirror", "material": "Onyx", "isMirror": True, "imageBase64": b64, "mimeType": "image/png"}],
            )
        )
        self.assertEqual(len(bg_records), 1)
        self.assertEqual(bg_records[0]["key"], "EM-001")
        self.assertEqual(bg_records[0]["request"]["generationConfig"]["imageConfig"]["imageSize"], "2K")
        self.assertIn("inlineData", bg_records[0]["request"]["contents"][0]["parts"][0])

        copy_records = asyncio.run(
            batch_server.build_gemini_batch_records(
                mode="copy",
                items=[{"id": "EM-002", "prompt": "Describe this lamp", "system": "Be concise", "schema": {"type": "object"}}],
            )
        )
        self.assertEqual(len(copy_records), 1)
        self.assertEqual(copy_records[0]["key"], "EM-002")
        self.assertEqual(copy_records[0]["request"]["systemInstruction"]["parts"][0]["text"], "Be concise")
        self.assertEqual(copy_records[0]["request"]["generationConfig"]["responseMimeType"], "application/json")


if __name__ == "__main__":
    unittest.main()
