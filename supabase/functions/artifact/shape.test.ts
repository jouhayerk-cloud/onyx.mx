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
  }]);
  const out = JSON.stringify(body);
  for (const secret of ["RAWRAW", "#010203", "#0A0B0C", "11111111", "987654", "CRATE-SECRET", "Warehouse", "Secret Vendor", "price_mxn", "media_urls"]) {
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
