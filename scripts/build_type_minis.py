"""
Build lightweight 3D type miniatures and fast featured cover GLBs using Blender 5.2.

Outputs (inside C:\\Jouhayerk\\git\\onyxchan-wt\\BLE-STICK\\public\\models\\3d\\):
  - type-minis/<slug>.glb  (10 types, <= 2,200 tris, 256px JPEG textures)
  - featured/<TAG>.glb     (5 featured cover items, <= 8,000 tris, 512px JPEG textures)

Source GLBs downloaded from Apps Script are cached in C:\\Jouhayerk\\scratch\\mini_glb_src\\
(outside the git repository).
"""
import base64
import json
import math
import os
import struct
import sys
import tempfile
import urllib.request

import bpy
from mathutils import Vector

REPO_ROOT = r"C:\Jouhayerk\git\onyxchan-wt\BLE-STICK"
SRC_CACHE = r"C:\Jouhayerk\scratch\mini_glb_src"
OUT_MINIS = os.path.join(REPO_ROOT, "public", "models", "3d", "type-minis")
OUT_FEATURED = os.path.join(REPO_ROOT, "public", "models", "3d", "featured")
LOCAL_CANOE = os.path.join(REPO_ROOT, "public", "models", "3d", "glb", "EM826108OLX_best.glb")

SCRIPT_URL = (
    "https://script.google.com/macros/s/"
    "AKfycbz7HTsC9FEqbJ0jiMLjk327q4Qo07SWPh2zZzu7V4vjvdqOcc0iwsrtBWWvywRz_Jn5xw/exec"
)

TYPE_SOURCES = [
    ("bowls", "EM82695OHO"),
    ("floor-lamps", "TE82610MONL"),
    ("canoes", "JM8261HAH"),
    ("mirrors", "EM82653XMMN"),
    ("table-lamps", "TE82616LHA"),
    ("wall-panels", "TE8261OADO"),
    ("tables", "EM82628AAM"),
    ("fountains", "AN8261MAMO"),
    ("sconce-sets", "TE8265MHDD"),
]

FEATURED_TAGS = [
    "EM82653XMMN",
    "TE8261OADO",
    "TE82610MONL",
    "EM82695OHO",
    "JM8261HAH",
]

os.makedirs(SRC_CACHE, exist_ok=True)
os.makedirs(OUT_MINIS, exist_ok=True)
os.makedirs(OUT_FEATURED, exist_ok=True)


MANIFEST_PATH = r"C:\Jouhayerk\swarm\tasks\RC\drive_manifest.json"
_MANIFEST_CACHE = None


def fetch_source_glb(tag: str) -> str:
    global _MANIFEST_CACHE
    if tag == "EM826108OLX" and os.path.isfile(LOCAL_CANOE):
        print(f"[local] {tag}: {os.path.getsize(LOCAL_CANOE) / 1024:.0f} KB")
        return LOCAL_CANOE

    if _MANIFEST_CACHE is None:
        with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
            _MANIFEST_CACHE = json.load(f)

    entry = _MANIFEST_CACHE.get("items", {}).get(tag, {})
    local_path = entry.get("main", {}).get("glb", {}).get("path")
    if local_path and os.path.isfile(local_path):
        print(f"[manifest] {tag}: {os.path.getsize(local_path) / 1024:.0f} KB ({local_path})")
        return local_path

    raise RuntimeError(f"Local GLB not found for {tag} in {MANIFEST_PATH}")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_mesh_objects():
    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.data and len(obj.data.polygons) > 0]


def world_bbox(objs):
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in objs:
        eval_obj = obj.evaluated_get(depsgraph)
        for corner in eval_obj.bound_box:
            wc = eval_obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, wc.x)
            mins.y = min(mins.y, wc.y)
            mins.z = min(mins.z, wc.z)
            maxs.x = max(maxs.x, wc.x)
            maxs.y = max(maxs.y, wc.y)
            maxs.z = max(maxs.z, wc.z)
    return mins, maxs


def normalize_scene():
    meshes = get_mesh_objects()
    if not meshes:
        raise RuntimeError("No mesh objects found after import")

    # Apply transforms cleanly
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

    # Remove non-mesh objects (empties, lights, cameras)
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    mins, maxs = world_bbox(meshes)
    size = maxs - mins
    max_dim = max(size.x, size.y, size.z)
    if max_dim <= 0:
        max_dim = 1.0
    cx = (mins.x + maxs.x) * 0.5
    cy = (mins.y + maxs.y) * 0.5
    min_z = mins.z
    scale = 1.0 / max_dim

    for o in meshes:
        for v in o.data.vertices:
            v.co.x = (v.co.x - cx) * scale
            v.co.y = (v.co.y - cy) * scale
            v.co.z = (v.co.z - min_z) * scale
        o.data.update()


def count_tris(meshes) -> int:
    total = 0
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for o in meshes:
        eval_o = o.evaluated_get(depsgraph)
        me = eval_o.to_mesh()
        me.calc_loop_triangles()
        total += len(me.loop_triangles)
        eval_o.to_mesh_clear()
    return total


def decimate_meshes(target_tris: int):
    meshes = get_mesh_objects()
    cur = count_tris(meshes)
    if cur <= target_tris:
        return cur

    ratio = max(0.015, min(0.98, target_tris / float(cur)))
    for o in meshes:
        faces = len(o.data.polygons)
        if faces < 40:
            continue
        mod = o.modifiers.new(name="MiniDecimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mod.name)

    return count_tris(get_mesh_objects())


def strip_secondary_maps():
    """Remove normal/roughness/metallic/occlusion image links to keep mini GLBs ultra-compact."""
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        nt = mat.node_tree
        for node in nt.nodes:
            if node.type == "BSDF_PRINCIPLED":
                for sock_name in ("Normal", "Roughness", "Metallic", "Specular IOR Level", "Emission Strength"):
                    sock = node.inputs.get(sock_name)
                    if sock and sock.is_linked:
                        for lk in list(sock.links):
                            nt.links.remove(lk)
                if "Roughness" in node.inputs and not node.inputs["Roughness"].is_linked:
                    node.inputs["Roughness"].default_value = 0.28
                if "Metallic" in node.inputs and not node.inputs["Metallic"].is_linked:
                    node.inputs["Metallic"].default_value = 0.04


def resize_images(max_px: int, strip_non_color: bool = False):
    tmp_dir = tempfile.mkdtemp(prefix="onyx_tex_")
    keep_images = set()

    if strip_non_color:
        for mat in bpy.data.materials:
            if not mat.use_nodes or not mat.node_tree:
                continue
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    for sock_name in ("Base Color", "Emission Color"):
                        sock = node.inputs.get(sock_name)
                        if sock and sock.is_linked:
                            src_node = sock.links[0].from_node
                            if src_node.type == "TEX_IMAGE" and src_node.image:
                                keep_images.add(src_node.image.name)
                            elif src_node.type == "MIX" or src_node.type == "VALTORGB":
                                for inp in src_node.inputs:
                                    if inp.is_linked and inp.links[0].from_node.type == "TEX_IMAGE" and inp.links[0].from_node.image:
                                        keep_images.add(inp.links[0].from_node.image.name)

    for idx, img in enumerate(list(bpy.data.images)):
        if img.type != "IMAGE" or img.source not in ("FILE", "GENERATED", "PACKED"):
            continue
        if strip_non_color and keep_images and img.name not in keep_images:
            continue
        w, h = img.size[0], img.size[1]
        if w <= 0 or h <= 0:
            continue
        if w > max_px or h > max_px:
            if w >= h:
                nw = max_px
                nh = max(1, int(round(h * max_px / w)))
            else:
                nh = max_px
                nw = max(1, int(round(w * max_px / h)))
            img.scale(nw, nh)
        # Re-save as RGB JPEG and pack so glTF embeds tiny JPEG
        out_jpg = os.path.join(tmp_dir, f"tex_{idx}.jpg")
        img.filepath_raw = out_jpg
        img.file_format = "JPEG"
        try:
            scene = bpy.context.scene
            scene.render.image_settings.file_format = "JPEG"
            scene.render.image_settings.quality = 74 if max_px <= 256 else 80
            img.save_render(out_jpg, scene=scene) if False else img.save()
        except Exception:
            pass
        try:
            if os.path.isfile(out_jpg):
                img.filepath = out_jpg
                img.reload()
                img.pack()
        except Exception:
            pass


def export_glb(out_path: str, jpeg_quality: int = 75):
    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = dict(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    if "export_image_format" in props:
        kwargs["export_image_format"] = "JPEG"
    if "export_image_quality" in props:
        kwargs["export_image_quality"] = jpeg_quality
    elif "export_jpeg_quality" in props:
        kwargs["export_jpeg_quality"] = jpeg_quality
    if "export_lights" in props:
        kwargs["export_lights"] = False
    if "export_cameras" in props:
        kwargs["export_cameras"] = False
    if "export_extras" in props:
        kwargs["export_extras"] = False
    if "export_unused_images" in props:
        kwargs["export_unused_images"] = False
    if "export_unused_textures" in props:
        kwargs["export_unused_textures"] = False
    bpy.ops.export_scene.gltf(**kwargs)


def validate_glb(path: str):
    if not os.path.isfile(path):
        raise RuntimeError(f"Missing output: {path}")
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        header = f.read(12)
    magic, version, length = struct.unpack("<4sII", header)
    if magic != b"glTF":
        raise RuntimeError(f"Invalid GLB magic in {path}: {magic}")
    return size


def process_glb(src_path: str, out_path: str, target_tris: int, max_tex: int, jpeg_quality: int, aggressive_strip: bool = False):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=src_path)
    normalize_scene()
    tris_before = count_tris(get_mesh_objects())
    tris_after = decimate_meshes(target_tris)
    if aggressive_strip:
        strip_secondary_maps()
    resize_images(max_tex, strip_non_color=aggressive_strip)
    export_glb(out_path, jpeg_quality=jpeg_quality)
    sz = validate_glb(out_path)
    print(f"  -> {os.path.basename(out_path)}: {tris_before} -> {tris_after} tris, {sz / 1024:.1f} KB")

    # If mini is still larger than 120 KB, retry with stripped secondary maps & lower texture/quality
    if aggressive_strip and sz > 120 * 1024:
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=src_path)
        normalize_scene()
        decimate_meshes(min(target_tris, 1600))
        strip_secondary_maps()
        resize_images(128, strip_non_color=True)
        export_glb(out_path, jpeg_quality=60)
        sz = validate_glb(out_path)
        print(f"  -> [repack] {os.path.basename(out_path)}: {sz / 1024:.1f} KB")


def build_pendant_mini(out_path: str):
    """Procedural square backlit striated forest-green onyx pendant cube (IH8265MA)."""
    clear_scene()

    # Create 256x256 marbled forest-green + warm amber onyx texture
    w, h = 256, 256
    img = bpy.data.images.new("TalanOnyxPendant", width=w, height=h, alpha=False)
    pixels = [0.0] * (w * h * 4)
    for y in range(h):
        ny = y / float(h)
        for x in range(w):
            nx = x / float(w)
            wave = (
                math.sin(ny * 18.0 + math.sin(nx * 6.0) * 1.4) * 0.5
                + math.sin(ny * 39.0 - math.cos(nx * 11.0) * 0.9) * 0.25
                + math.sin(ny * 9.0 + nx * 3.0) * 0.25
            )
            t = max(0.0, min(1.0, 0.5 + wave * 0.45))
            # Band from deep forest green -> jade -> warm honey amber core glow
            glow = math.exp(-((nx - 0.5) ** 2 + (ny - 0.5) ** 2) * 5.2)
            r = 0.08 + t * 0.26 + glow * 0.48
            g = 0.22 + t * 0.38 + glow * 0.36
            b = 0.14 + t * 0.14 + glow * 0.08
            # Fine ochre vein
            vein = max(0.0, 1.0 - abs(math.sin(ny * 26.0 + nx * 8.0)) * 18.0)
            r = min(1.0, r + vein * 0.38)
            g = min(1.0, g + vein * 0.25)
            b = min(1.0, b + vein * 0.06)
            i = (y * w + x) * 4
            pixels[i] = min(1.0, r)
            pixels[i + 1] = min(1.0, g)
            pixels[i + 2] = min(1.0, b)
            pixels[i + 3] = 1.0
    img.pixels.foreach_set(pixels)
    tmp_jpg = os.path.join(tempfile.gettempdir(), "talan_pendant_256.jpg")
    img.filepath_raw = tmp_jpg
    img.file_format = "JPEG"
    img.save()
    img.pack()

    # Onyx material
    mat_onyx = bpy.data.materials.new("TalanOnyx")
    mat_onyx.use_nodes = True
    nt = mat_onyx.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.35
    bsdf.inputs["Roughness"].default_value = 0.18
    bsdf.inputs["Metallic"].default_value = 0.0

    # Brushed brass material
    mat_brass = bpy.data.materials.new("BrushedBrass")
    mat_brass.use_nodes = True
    bbsdf = mat_brass.node_tree.nodes.get("Principled BSDF")
    bbsdf.inputs["Base Color"].default_value = (0.76, 0.59, 0.28, 1.0)
    bbsdf.inputs["Metallic"].default_value = 0.9
    bbsdf.inputs["Roughness"].default_value = 0.28

    # Pendant cube (0.46 x 0.46 x 0.42) with subtle bevel
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.22))
    cube = bpy.context.active_object
    cube.scale = (0.46, 0.46, 0.42)
    bpy.ops.object.transform_apply(scale=True)
    bev = cube.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.018
    bev.segments = 2
    bpy.ops.object.modifier_apply(modifier=bev.name)
    cube.data.materials.append(mat_onyx)

    # Brass top collar
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.055, depth=0.032, location=(0.0, 0.0, 0.446))
    collar = bpy.context.active_object
    collar.data.materials.append(mat_brass)

    # Slim brass suspension rod
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.012, depth=0.50, location=(0.0, 0.0, 0.70))
    rod = bpy.context.active_object
    rod.data.materials.append(mat_brass)

    # Brass ceiling canopy disc
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.095, depth=0.025, location=(0.0, 0.0, 0.96))
    canopy = bpy.context.active_object
    canopy.data.materials.append(mat_brass)

    normalize_scene()
    export_glb(out_path, jpeg_quality=76)
    sz = validate_glb(out_path)
    print(f"  -> {os.path.basename(out_path)} (procedural): {count_tris(get_mesh_objects())} tris, {sz / 1024:.1f} KB")


def main():
    print("=== Fetching representative GLBs ===")
    src_map = {}
    for _, tag in TYPE_SOURCES:
        if tag not in src_map:
            src_map[tag] = fetch_source_glb(tag)
    for tag in FEATURED_TAGS:
        if tag not in src_map:
            src_map[tag] = fetch_source_glb(tag)

    print("\n=== Building Tier A: Cover Type Miniatures ===")
    for slug, tag in TYPE_SOURCES:
        out_path = os.path.join(OUT_MINIS, f"{slug}.glb")
        print(f"[mini] {slug} <- {tag}")
        process_glb(src_map[tag], out_path, target_tris=2200, max_tex=256, jpeg_quality=72, aggressive_strip=True)

    print("[mini] pendants <- procedural IH8265MA")
    build_pendant_mini(os.path.join(OUT_MINIS, "pendants.glb"))

    print("\n=== Building Tier B: Fast Featured Cover GLBs ===")
    for tag in FEATURED_TAGS:
        out_path = os.path.join(OUT_FEATURED, f"{tag}.glb")
        print(f"[featured] {tag}")
        process_glb(src_map[tag], out_path, target_tris=8000, max_tex=512, jpeg_quality=80, aggressive_strip=False)

    print("\n=== Summary ===")
    mini_total = 0
    for f in sorted(os.listdir(OUT_MINIS)):
        if f.endswith(".glb"):
            sz = os.path.getsize(os.path.join(OUT_MINIS, f))
            mini_total += sz
            print(f"  type-minis/{f:<20} {sz / 1024:6.1f} KB")
    print(f"  TOTAL type-minis: {mini_total / 1024:.1f} KB")

    feat_total = 0
    for f in sorted(os.listdir(OUT_FEATURED)):
        if f.endswith(".glb"):
            sz = os.path.getsize(os.path.join(OUT_FEATURED, f))
            feat_total += sz
            print(f"  featured/{f:<22} {sz / 1024:6.1f} KB")
    print(f"  TOTAL featured: {feat_total / 1024:.1f} KB")


if __name__ == "__main__":
    main()
