"""
Compress embedded textures inside binary GLB v2 files using Pillow (PIL).
Preserves all meshes, UVs, nodes, and material bindings while shrinking 2K/4K PNGs
into crisp 256px (type-minis) or 512px (featured) JPEG textures.
"""
import io
import json
import os
import struct
import sys

from PIL import Image

REPO_ROOT = r"C:\Jouhayerk\git\onyxchan-wt\BLE-STICK"
MINIS_DIR = os.path.join(REPO_ROOT, "public", "models", "3d", "type-minis")
FEATURED_DIR = os.path.join(REPO_ROOT, "public", "models", "3d", "featured")


def pad4(data: bytes, fill: bytes = b"\x00") -> bytes:
    rem = len(data) % 4
    return data if rem == 0 else data + fill * (4 - rem)


def compress_glb(path: str, max_px: int, quality: int, drop_non_color: bool = False):
    with open(path, "rb") as f:
        raw = f.read()

    magic, version, total_len = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Not a GLB v2 file: {path}")

    off = 12
    json_bytes = None
    bin_bytes = b""
    while off < len(raw):
        chunk_len, chunk_type = struct.unpack_from("<II", raw, off)
        off += 8
        chunk_data = raw[off : off + chunk_len]
        off += chunk_len
        if chunk_type == 0x4E4F534A:  # JSON
            json_bytes = chunk_data
        elif chunk_type == 0x004E4942:  # BIN
            bin_bytes = chunk_data

    if json_bytes is None:
        raise ValueError(f"Missing JSON chunk: {path}")

    gltf = json.loads(json_bytes.decode("utf-8").rstrip("\x00 "))
    images = gltf.get("images") or []
    buffer_views = gltf.get("bufferViews") or []

    # Identify which image indices are used for baseColor or emissive (vs normal/roughness/metal)
    primary_imgs = set()
    secondary_imgs = set()
    textures = gltf.get("textures") or []
    for mat in gltf.get("materials") or []:
        pbr = mat.get("pbrMetallicRoughness") or {}
        for key in ("baseColorTexture",):
            if key in pbr and "index" in pbr[key]:
                src = textures[pbr[key]["index"]].get("source")
                if src is not None:
                    primary_imgs.add(src)
        if "emissiveTexture" in mat and "index" in mat["emissiveTexture"]:
            src = textures[mat["emissiveTexture"]["index"]].get("source")
            if src is not None:
                primary_imgs.add(src)
        if "metallicRoughnessTexture" in pbr and "index" in pbr["metallicRoughnessTexture"]:
            src = textures[pbr["metallicRoughnessTexture"]["index"]].get("source")
            if src is not None:
                secondary_imgs.add(src)
        if "normalTexture" in mat and "index" in mat["normalTexture"]:
            src = textures[mat["normalTexture"]["index"]].get("source")
            if src is not None:
                secondary_imgs.add(src)
        if "occlusionTexture" in mat and "index" in mat["occlusionTexture"]:
            src = textures[mat["occlusionTexture"]["index"]].get("source")
            if src is not None:
                secondary_imgs.add(src)

    # Map image bufferView index -> replacement bytes + mimeType
    bv_replacements = {}
    for idx, img_def in enumerate(images):
        bv_idx = img_def.get("bufferView")
        if bv_idx is None:
            continue
        bv = buffer_views[bv_idx]
        b_start = bv.get("byteOffset", 0)
        b_len = bv["byteLength"]
        img_raw = bin_bytes[b_start : b_start + b_len]

        # If dropping non-color maps on tiny miniatures, replace secondary maps with tiny 4x4 neutral JPEG
        if drop_non_color and idx in secondary_imgs and idx not in primary_imgs:
            tiny = Image.new("RGB", (4, 4), (128, 128, 255))
            buf = io.BytesIO()
            tiny.save(buf, format="JPEG", quality=50)
            bv_replacements[bv_idx] = (buf.getvalue(), "image/jpeg")
            img_def["mimeType"] = "image/jpeg"
            continue

        try:
            im = Image.open(io.BytesIO(img_raw))
        except Exception:
            continue

        # Check if alpha channel is actually used
        has_real_alpha = False
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            rgba = im.convert("RGBA")
            alpha_min, _ = rgba.getextrema()[3]
            has_real_alpha = alpha_min < 245

        target_px = max_px if (idx in primary_imgs or not secondary_imgs) else min(max_px, 128)
        w, h = im.size
        if max(w, h) > target_px:
            if w >= h:
                nw, nh = target_px, max(1, int(round(h * target_px / w)))
            else:
                nh, nw = target_px, max(1, int(round(w * target_px / h)))
            im = im.resize((nw, nh), Image.Resampling.LANCZOS)

        buf = io.BytesIO()
        if has_real_alpha:
            im.convert("RGBA").save(buf, format="PNG", optimize=True)
            img_def["mimeType"] = "image/png"
            new_bytes = buf.getvalue()
        else:
            im.convert("RGB").save(buf, format="JPEG", quality=quality, optimize=True)
            img_def["mimeType"] = "image/jpeg"
            new_bytes = buf.getvalue()

        # Always replace if smaller OR if converted from huge PNG
        if len(new_bytes) < len(img_raw):
            bv_replacements[bv_idx] = (new_bytes, img_def["mimeType"])

    # Rebuild BIN chunk cleanly preserving 4-byte alignment
    new_bin = bytearray()
    for i, bv in enumerate(buffer_views):
        if i in bv_replacements:
            data = bv_replacements[i][0]
        else:
            start = bv.get("byteOffset", 0)
            length = bv["byteLength"]
            data = bin_bytes[start : start + length]
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(data)
        new_bin.extend(data)

    new_bin_bytes = pad4(bytes(new_bin), b"\x00")
    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin_bytes)

    new_json_bytes = pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    out_total = 12 + 8 + len(new_json_bytes) + 8 + len(new_bin_bytes)
    out = bytearray()
    out.extend(struct.pack("<4sII", b"glTF", 2, out_total))
    out.extend(struct.pack("<II", len(new_json_bytes), 0x4E4F534A))
    out.extend(new_json_bytes)
    out.extend(struct.pack("<II", len(new_bin_bytes), 0x004E4942))
    out.extend(new_bin_bytes)

    before_kb = len(raw) / 1024
    after_kb = len(out) / 1024
    with open(path, "wb") as f:
        f.write(out)
    print(f"  {os.path.basename(path):<20} {before_kb:8.1f} KB -> {after_kb:6.1f} KB")
    return len(out)


def main():
    print("=== Compressing type-minis (256px JPEG q=72, drop secondary maps) ===")
    t1 = 0
    for name in sorted(os.listdir(MINIS_DIR)):
        if name.endswith(".glb"):
            p = os.path.join(MINIS_DIR, name)
            sz = compress_glb(p, max_px=256, quality=72, drop_non_color=True)
            if sz > 140 * 1024:
                sz = compress_glb(p, max_px=192, quality=62, drop_non_color=True)
            t1 += sz
    print(f"TOTAL type-minis: {t1 / 1024:.1f} KB\n")

    print("=== Compressing featured (512px JPEG q=78) ===")
    t2 = 0
    for name in sorted(os.listdir(FEATURED_DIR)):
        if name.endswith(".glb"):
            p = os.path.join(FEATURED_DIR, name)
            sz = compress_glb(p, max_px=512, quality=78, drop_non_color=False)
            t2 += sz
    print(f"TOTAL featured: {t2 / 1024:.1f} KB")


if __name__ == "__main__":
    main()
