import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { listSearch, parseSearch } from "./searchTerms.ts";
import { canonicalType } from "../../../src/lib/canonicalType.ts";
import { CANONICAL_TYPES } from "../../../src/lib/inventoryTaxonomy.ts";

// The regular expressions are plain enough to mean the same in PostgreSQL and JavaScript.
type Row = Record<string, string>;
const hit = (row: Row, args: Parameters<typeof parseSearch>[0]): boolean => {
  const { filters, words } = parseSearch(args);
  const one = (f: string) => {
    const m = /^(\w+)\.(imatch|ilike)\.(.*)$/.exec(f)!;
    const v = (row[m[1]] ?? "").toLowerCase();
    if (m[2] === "imatch") return new RegExp(m[3].slice(1, -1), "i").test(v);
    return m[3].startsWith("%") ? v.includes(m[3].slice(1, -1)) : v.startsWith(m[3].slice(0, -1));
  };
  return filters.every((f) => f.split(/,(?=\w+\.i)/).some(one)) &&
    words.every((w) => Object.values(row).some((v) => v.toLowerCase().includes(w)));
};
const row = (type: string, shape = "", color = "", item_id = "EM826116EH"): Row => ({ short_description: type, shape, color, item_id, book_barcode: item_id });

Deno.test("every Type spelling in the inventory is found by its canonical name, and only by that one", () => {
  const types = ["Table Lamp", "Table Lamps", "Lamp", "Pendant", "Pendant Lamp", "Tower Lamp", "Floor Lamp", "Bowl", "Canoe", "Rock",
    "Painted Wall Panel", "Wall Panel", "Wall Panels", "Wall Panel Pair", "Panel Pair", "Luminary", "Mirror", "Table", "Cofee Table", "Table Set",
    "Bag", "Ball", "Bar", "Sculpture", "Sculptures Set", "Fountain", "Fountain Set", "Pillar", "Plate", "Sconces 3 pieces set", "V shaped couch"];
  const labels = [...new Set(types.map((t) => canonicalType(t).label))];
  for (const t of types) {
    for (const label of labels) {
      assertEquals(hit(row(t), { type: label }), canonicalType(t).label === label, `${t} by "${label}"`);
    }
  }
  assert(hit(row("8 holes", "Rustic Wine Rack"), { query: "portavinos" }));
  assert(hit(row("Client X", "Basin"), { query: "lavabo" }));
  assert(hit(row("Rock", "Fountain"), { query: "fuentes" }));
});

Deno.test("every Type name of the inventory taxonomy is understood, in English and Spanish", () => {
  for (const { english, spanish } of CANONICAL_TYPES) {
    for (const name of [english, ...spanish.split(" / ")]) {
      const { filters, words } = parseSearch({ query: name });
      assert(filters.some((f) => f.includes("short_description")), name);
      assertEquals(words.filter((w) => w !== "set" && w !== "pair"), [], name);
    }
  }
  assert(hit(row("Table Set"), { query: "juego de mesas" }));
  assert(!hit(row("Table"), { query: "juego de mesas" }));
  assert(hit(row("Wall Panel Pair"), { query: "par de paneles" }));
});

Deno.test("type, shape and color are read together, in both languages", () => {
  const lamp = row("Table Lamp", "Cylinder", "Green Talan");
  for (const q of ["green lamp", "lámpara verde", "lámparas de mesa verdes cilíndricas", "green cylinder table lamp", "onyx lamp in green", "EM lamp"]) {
    assert(hit(lamp, { query: q }), q);
  }
  for (const q of ["blue lamp", "green bowl", "round green lamp", "green pendant", "TE lamp"]) assert(!hit(lamp, { query: q }), q);
  assert(hit(lamp, { type: "lámpara", color: "verde", shape: "cilindro" }));
  assert(hit(row("Pendant"), { query: "lamps" }));
  assert(!hit(row("Table Lamp"), { query: "mesa" }));
  assert(hit(row("Bowl", "Large", "Red Pyramid"), { query: "tazón rojo grande" }));
  assert(!hit(row("Bowl", "Large", "Pearlescent"), { query: "red" }));
  assert(hit(row("Painted Wall Panel", "Bobcats"), { query: "bobcats" })); // not in the vocabulary: matched as text
});

Deno.test("the everyday words find what is saved in type, shape and color", () => {
  const rows: Array<[string, Row]> = [
    ["large|grande|grandes", row("Bowl", "Large")], ["small|chico|pequeñas", row("Canoe", "Small")], ["medium|mediano|medianas", row("Bowl", "Medium")],
    ["rectangular|rectangulares", row("Mirror", "Rectangular")], ["panel|panels|paneles", row("Wall Panel")],
    ["panel|paneles", row("Painted Wall Panel", "Horses")], ["canoe|canoes|canoa|canoas", row("Canoe")], ["bowl|bowls|tazones", row("Bowl")],
    ["green|verde|verdes", row("Bowl", "", "Green Talan")], ["amber|ámbar", row("Bowl", "", "Tehuacan Amber")], ["tehuacan|Tehuacán", row("Bowl", "", "Tehuacan Ice")],
  ];
  for (const [words, r] of rows) for (const w of words.split("|")) assert(hit(r, { query: w }), w);
});

Deno.test("a TagID wins over everything else", () => {
  for (const q of ["EM826116EH", "em826116eh", "EM 826 116 EH", "EM-826116-EH", "EM826116"]) assert(hit(row("Bowl"), { query: q }), q);
  assert(!hit(row("Bowl"), { query: "EM826117EH" }));
  for (const q of ["EM-116", "em116", "EM 116"]) assert(hit(row("Bowl", "", "", "EM-116"), { query: q }), q);
});

Deno.test("text from outside cannot change the filter", () => {
  const { filters, words } = parseSearch({ query: 'x),id.neq."0" (', type: 'a",status.eq.b', color: "%_*" });
  assertEquals(filters, ["short_description.ilike.%a status eq b%", "item_id.ilike.id%"]);
  for (const s of [...words]) assert(/^[a-z0-9]+$/.test(s));
});

Deno.test("packed and not packed, in English and Spanish, never the opposite", () => {
  const YES = "packing_status.eq.Packed", NO = "packing_status.is.null,packing_status.neq.Packed";
  for (const q of ["packed mirrors", "mirrors that are packed", "espejos empacados", "espejos que ya están empacados", "mirrors already packed"]) {
    assertEquals(parseSearch({ query: q }), { filters: [YES, 'short_description.imatch."mirror"'], words: [] }, q);
  }
  for (const q of ["not packed mirrors", "unpacked mirrors", "mirrors not yet packed", "mirrors that aren't packed", "mirrors that have not been packed yet",
    "mirrors to be packed", "espejos sin empacar", "espejos no empacados", "espejos que no están empacados", "espejos que aún no han sido empacados",
    "espejos por empacar", "espejos pendientes de empacar", "faltan por empacar espejos", "espejos desempacados"]) {
    assertEquals(parseSearch({ query: q }), { filters: [NO, 'short_description.imatch."mirror"'], words: [] }, q);
  }
  assertEquals(parseSearch({ query: "packed" }).filters, [YES]);
  // both, or all: no filter
  for (const a of [{ query: "mirrors packed and not packed" }, { query: "mirrors", packing_status: "all" }, { query: "mirrors" }]) {
    assertEquals(parseSearch(a), { filters: ['short_description.imatch."mirror"'], words: [] });
  }
  // as an argument, or sent as the status; the argument wins and is not repeated
  for (const a of [{ packing_status: "not_packed" }, { packing_status: "Not Packed" }, { status: "unpacked" }, { query: "not packed", packing_status: "not_packed" }]) {
    assertEquals(parseSearch(a).filters, [NO]);
  }
  assertEquals(parseSearch({ status: "Acquisition" }).filters, []);
  // one piece comes back whatever its status, so the question can be answered
  const tag = parseSearch({ query: "EM826116EH" });
  for (const a of [{ query: "is EM826116EH packed" }, { query: "packing status of EM826116EH" }, { query: "EM826116EH", packing_status: "packed" }]) {
    assertEquals(parseSearch(a), tag);
  }
  // asked as a question
  for (const q of ["how many mirrors are not packed", "cuántos espejos faltan por empacar", "cuántos espejos hay sin empacar"]) {
    assertEquals(parseSearch({ query: q }), { filters: [NO, 'short_description.imatch."mirror"'], words: [] }, q);
  }
});

Deno.test("the list search keeps the typed words and takes out packed / not packed", () => {
  assertEquals(listSearch("mirror+blue EM*116"), { packing: null, text: "mirror+blue EM*116" });
  assertEquals(listSearch("mirror+blue not packed"), { packing: "Not Packed", text: "mirror+blue" });
  assertEquals(listSearch("packed"), { packing: "Packed", text: "" });
  assertEquals(listSearch("Tehuacán sin empacar"), { packing: "Not Packed", text: "Tehuacán" });
});
