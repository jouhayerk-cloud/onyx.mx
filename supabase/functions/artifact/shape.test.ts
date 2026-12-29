import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type { CatalogResponse } from "../../../src/lib/catalogContract.ts";
import { catalogBody, catalogCard, catalogCode, publicModels3d, retailFromCost } from "./shape.ts";

const RAW = "https://drive.google.com/uc?id=RAWRAWRAWRAWRAWRAWRAW1";
const CLEAN = "https://drive.google.com/uc?id=CLEANCLEANCLEANCLEAN1";
const CUTOUT = "https://drive.google.com/uc?id=CUTOUTCUTOUTCUTOUT001";

// A row carrying everything that must never leave the server, including what the SQL should already omit.
const row = {
  id: "11111111-2222-3333-4444-555555555555",
  entry: {
    id: "11111111-2222-3333-4444-555555555555",
    shades: ["#AABBCC", "Secret Vendor Name"],
    type: "Bowl",
    colorGroup: "GREEN",
    vendorColor: "#00AEEF",
    fig: { typeId: "bowl", motif: null, vendorName: "Secret Vendor Name" },
    vendorName: "Secret Vendor Name",
  },
  book_barcode: "EM826111MLF",
  detailed_description: "Onyx bowl",
  invoice_title: "Green Onyx Round Bowl",
  short_description: "Bowl",
  shape: "Round",
  color: "Green",
  material: "Onyx",
  quantity: 2,
  width_cm: 10,
  height_cm: 0,
  length_cm: null,
  weight_kg: "1.5",
  book_retail: 2007.4,
  book_aq_code: "MOD",
  book_land_code: "MLF",
  price_mxn: 987654,
  status: "Warehouse",
  crate_id: "CRATE-SECRET",
  media_urls: RAW,
  generated_png_url: null,
  processed_media_urls: { [RAW]: CLEAN, _pixel_map_hex: "#010203,#040506" },
  spatial_masks: { angle_0: [{ cutoutUrl: CUTOUT }] },
  spatial_points: "#0A0B0C",
  sold: true,
  ar_ready: true,
  models_3d: {
    ar_ready: true,
    main_lit: true,
    source: "fountain_builder",
    size_cm: { x: 40, height: 17, z: 32 },
    other_count: 2,
    has_lit: true,
    web_glb_url: "./models/3d/glb/EM826111MLF_best.glb",
    drive_folder_id: "SECRET_CATALOG_FOLDER",
    drive_glb: { file_id: "SECRET_CATALOG_GLB", url: "https://drive.google.com/uc?id=SECRET_CATALOG_GLB" },
  },
};

Deno.test("catalog card carries only the contract fields", () => {
  const body: CatalogResponse = catalogBody({
    title: "Winter", subtitle: "", updatedAt: "2026-12-04T00:00:00Z",
    rows: [row, { ...row, book_barcode: " " }],
  });
  assert(body.found);
  assertEquals(body.items, [{
    tag: "EM826111MLF",
    codeSuffix: "2008MOD",
    type: "Bowl",
    colorGroup: "GREEN",
    fig: { typeId: "bowl", motif: null, holes: undefined },
    shades: ["#AABBCC"],
    vendorColor: "#00AEEF",
    title: "Onyx bowl",
    invoiceTitle: "Green Onyx Round Bowl",
    kind: "Bowl",
    shape: "Round",
    color: "Green",
    material: "Onyx",
    quantity: 2,
    sold: true,
    specs: { widthCm: 10, heightCm: null, lengthCm: null, weightKg: 1.5 },
    thumb: "https://lh3.googleusercontent.com/d/CUTOUTCUTOUTCUTOUT001",
    arReady: true,
    variantCount: 3,
    hasLit: true,
    sizeCm: { x: 40, height: 17, z: 32 },
    webGlbUrl: "./models/3d/glb/EM826111MLF_best.glb",
  }]);
  const out = JSON.stringify(body);
  for (const secret of ["RAWRAW", "#010203", "#0A0B0C", "11111111", "987654", "CRATE-SECRET", "Warehouse", "Secret Vendor", "price_mxn", "media_urls", "SECRET_CATALOG", "drive.google.com", "drive_glb", "drive_folder_id"]) {
    assert(!out.includes(secret), `leaked: ${secret}`);
  }
});

Deno.test("thumb falls back to the clean photo, never the raw upload", () => {
  assertEquals(catalogCard({ ...row, spatial_masks: null })?.thumb, "https://lh3.googleusercontent.com/d/CLEANCLEANCLEANCLEAN1");
  assertEquals(catalogCard({ ...row, spatial_masks: null, processed_media_urls: null })?.thumb, null);
});

Deno.test("code suffix: retail fallback, missing parts", () => {
  // 1700 MXN / 17 = 100 USD, * 1.4 * 12 = 1680
  assertEquals(retailFromCost(1700), 1680);
  assertEquals(catalogCard({ ...row, book_retail: null, price_mxn: 1700 })?.codeSuffix, "1680MOD");
  assertEquals(catalogCard({ ...row, book_aq_code: "-" })?.codeSuffix, "2008");
  assertEquals(catalogCard({ ...row, book_retail: null, price_mxn: null })?.codeSuffix, "MOD");
  assertEquals(catalogCard({ ...row, book_retail: 0, book_aq_code: null })?.codeSuffix, "");
});

Deno.test("not found and link code", () => {
  assertEquals(catalogBody(null), { found: false });
  assertEquals(catalogCode("Winter2026-7f3a9c2b51de"), "7f3a9c2b51de");
  assertEquals(catalogCode("7F3A9C2B51DE"), "7f3a9c2b51de");
  for (const bad of ["", "Winter2026", "EM826111MLF", "x7f3a9c2b51de", "7f3a9c2b51dex", "a-7f3a9c2b51d"]) {
    assertEquals(catalogCode(bad), null, bad);
  }
});

Deno.test("publicModels3d strips Drive master ids and unsafe fields", () => {
  const safe = publicModels3d({
    ar_ready: true,
    source: "canoe_builder",
    viewer_url: "./models/3d/EM826108OLX.html",
    web_glb_url: "./models/3d/glb/EM826108OLX_best.glb",
    web_usdz_url: "./models/3d/usdz/EM826108OLX.usdz",
    drive_folder_id: "SECRET_FOLDER_1234567890",
    drive_glb: { file_id: "SECRET_GLB_ID", url: "https://drive.google.com/uc?id=SECRET_GLB_ID", bytes: 5048576, sha256: "abc" },
    drive_usdz: { file_id: "SECRET_USDZ_ID", url: "https://drive.google.com/uc?id=SECRET_USDZ_ID", bytes: 3834396, sha256: "def" },
    size_cm: { x: 110, height: 11, z: 22 },
    triangles: 63561,
    updated_at: "2026-12-25T00:00:00Z",
    extra_secret: "nope",
  }, false);
  assertEquals(safe, {
    ar_ready: false,
    source: "canoe_builder",
    viewer_url: "./models/3d/EM826108OLX.html",
    web_glb_url: "./models/3d/glb/EM826108OLX_best.glb",
    web_usdz_url: "./models/3d/usdz/EM826108OLX.usdz",
    size_cm: { x: 110, height: 11, z: 22 },
    triangles: 63561,
    updated_at: "2026-12-25T00:00:00Z",
  });
  const text = JSON.stringify(safe);
  for (const secret of ["SECRET_FOLDER", "SECRET_GLB_ID", "SECRET_USDZ_ID", "drive.google.com", "extra_secret"]) {
    assert(!text.includes(secret), `leaked: ${secret}`);
  }
  assertEquals(publicModels3d({ source: "canoe_builder", drive_folder_id: "ONLY_DRIVE" }), null);
});

Deno.test("publicModels3d exposes allow-listed variants for Drive-only multi-model items without leaking secrets", () => {
  const safe = publicModels3d({
    ar_ready: true,
    source: "photo_canoe_builder",
    drive_folder_id: "SECRET_FOLDER_ONLY",
    drive_glb: { file_id: "SECRET_MAIN_GLB", url: "https://drive.google.com/uc?id=SECRET_MAIN_GLB" },
    drive_usdz: { file_id: "SECRET_MAIN_USDZ", url: "https://drive.google.com/uc?id=SECRET_MAIN_USDZ" },
    other_models: [
      {
        name: "EM82665OXN_p2",
        drive_glb: { file_id: "SECRET_P2_GLB", url: "https://drive.google.com/uc?id=SECRET_P2_GLB", sha256: "000000000000ffff" },
        drive_usdz: { file_id: "SECRET_P2_USDZ", url: "https://drive.google.com/uc?id=SECRET_P2_USDZ", sha256: "ABCDEF0123456789abcdef" },
      },
      {
        name: "EM82665OXN_p3_lit",
        piece: 3,
        lit: true,
        drive_usdz: { file_id: "SECRET_P3_USDZ", sha256: "short" },
      },
      {
        name: "EM82665OXN_lit",
        drive_usdz: { url: "https://drive.google.com/uc?id=SECRET_LIT", sha256: "1234567890ab" },
      },
    ],
  });
  assertEquals(safe, {
    ar_ready: true,
    source: "photo_canoe_builder",
    viewer_url: null,
    web_glb_url: null,
    web_usdz_url: null,
    size_cm: null,
    triangles: null,
    updated_at: null,
    variants: [
      { name: "EM82665OXN_p2", piece: 2, lit: false, version: "abcdef012345" },
      { name: "EM82665OXN_p3_lit", piece: 3, lit: true, version: null },
      { name: "EM82665OXN_lit", piece: 1, lit: true, version: "1234567890ab" },
    ],
  });
  const text = JSON.stringify(safe);
  for (const secret of ["SECRET_FOLDER", "SECRET_MAIN", "SECRET_P2", "SECRET_P3", "SECRET_LIT", "file_id", "drive_usdz", "drive_glb", "drive.google.com"]) {
    assert(!text.includes(secret), `leaked: ${secret}`);
  }
});

Deno.test("publicModels3d rejects malformed other_models names and allows new builder sources", () => {
  const safe = publicModels3d({
    ar_ready: true,
    source: "mirror_builder",
    other_models: [
      { name: "../evil", drive_usdz: { sha256: "abcdef0123456789" } },
      { name: "EM82665OXN.glb" },
      { name: "em82665oxn_p2" },
      { name: "EM82665OXN_bad" },
      { name: "EM82665OXN_p123" },
      { name: "" },
      null,
      "EM82665OXN_p2",
      { name: "EM82665OXN_p2", piece: 2, drive_usdz: { sha256: "fedcba9876543210" } },
    ],
  });
  assertEquals(safe?.source, "mirror_builder");
  assertEquals(safe?.variants, [
    { name: "EM82665OXN_p2", piece: 2, lit: false, version: "fedcba987654" },
  ]);
  assertEquals(publicModels3d({ ar_ready: true, source: "box_builder", other_models: [{ name: "../evil" }] }), {
    ar_ready: true,
    source: "box_builder",
    viewer_url: null,
    web_glb_url: null,
    web_usdz_url: null,
    size_cm: null,
    triangles: null,
    updated_at: null,
  });
  assertEquals(publicModels3d({ ar_ready: false, source: "unknown_source", other_models: [{ name: "../evil" }] }), null);
});

Deno.test("publicModels3d supports extended builder sources and main_lit flag", () => {
  for (const src of ["fountain_builder", "table_builder", "wall_builder", "canoe_v5"] as const) {
    const m = publicModels3d({ ar_ready: true, source: src, main_lit: true });
    assertEquals(m?.source, src);
    assertEquals(m?.main_lit, true);
  }
});

Deno.test("catalogCard blocks Drive web_glb_url and zeros 3D summary when not arReady", () => {
  const driveAttempt = catalogCard({
    ...row,
    models_3d: { ...row.models_3d, web_glb_url: "javascript:alert(1)" },
  });
  assertEquals(driveAttempt?.webGlbUrl, null);
  const no3d = catalogCard({ ...row, ar_ready: false, models_3d: null });
  assertEquals(no3d?.arReady, false);
  assertEquals(no3d?.variantCount, 0);
  assertEquals(no3d?.hasLit, false);
  assertEquals(no3d?.sizeCm, null);
  assertEquals(no3d?.webGlbUrl, null);
});
