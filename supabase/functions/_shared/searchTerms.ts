// What inventory_search understands: a TagID, else Type, Shape, Color and packed / not packed, in English and Spanish.
// Type is free text in short_description, Shape in shape and Color in color, so "round green lamp" or "canoa verde"
// must be split before the database is asked. The Types follow the app's canonicalType.ts and inventoryTaxonomy.ts (see searchTerms.test.ts).
// Pure TypeScript, no imports: used by Deno and Node.

export interface SearchTerms {
  /** PostgREST or() filters; a row must pass each of them. */
  filters: string[];
  /** Words not understood: each must appear somewhere in the item. */
  words: string[];
}

/** [spoken names, regular expression for short_description, also a regular expression for shape] */
const TYPES: ReadonlyArray<readonly [string, string, string?]> = [
  ["table lamp|desk lamp|lampara de mesa", "^(table )?lamps?$"],
  ["floor lamp|tower lamp|lampara de piso|lampara de pie|lampara torre|lampara de torre", "(floor|tower) lamp"],
  ["pendant lamp|pendant|lampara colgante|colgante", "pendant"],
  // "lamps" on its own: every lamp, whatever its Type
  ["lamp|lampara", "lamp|pendant|sconce"],
  ["sconce set|wall sconce|sconce|arbotante|aplique", "sconce"],
  ["painted wall panel|panel pintado|panel de pared pintado", "painted wall panel"],
  ["wall panel|panel de pared|wall luminary|luminary|luminarie|luminaria", "^wall panel|panel pair|luminar"],
  ["panel", "panel|luminar"], // on its own: every panel, the painted ones too
  ["bowl|tazon|cuenco", "bowl"],
  ["canoe|canoa", "canoe|canoa"],
  ["plate|tray|plato|charola|bandeja", "plate|plato|tray"],
  ["basin|sink|washbasin|lavabo|lavamanos|palangana|ovalin", "basin|sink", "basin|sink"],
  ["pebble stone|pebble|guijarro|piedra de rio|piedra pulida", "pebble", "pebble"],
  ["boulder|roca monumental|penasco", "boulder", "boulder"],
  ["rock|roca|piedra", "rock"],
  ["fountain|fuente|cascada", "fountain", "fountain"], // most are Type Rock, Shape Fountain
  ["sculpture|statue|escultura|figura", "sculpture"],
  ["pillar|pedestal|pilar|columna", "pillar"],
  ["ball|bola", "^ball"],
  ["bag of stone|bag|bolsa de piedra|bolsa", "^bag"],
  ["mirror|espejo", "mirror"],
  ["wine rack|portavino|portavinos|cava", "wine rack|[0-9] *holes?$", "wine rack"],
  ["coffee table|cofee table|mesa de centro|mesa de cafe", "cof+ee table"],
  ["table|stand|mesa", "tables?( set)?$"],
  ["couch|sofa|sillon", "couch|sofa"],
  ["bar|barra", "^bar$"],
  ["chair|silla", "chair", "chair"],
  ["chess|ajedrez", "chess", "chess"],
  ["bathtub|bath tub|tina de bano|tina", "bath ?tub"],
  ["vase|florero", "vase"],
  ["shot glass|tequilero", "shot glass"],
  ["candleholder|candle holder|candle|portavela|portavelas|candelero", "candle"],
  ["coaster|portavaso|portavasos|posavasos", "coaster"],
  ["wine stopper|stopper|tapon de vino|tapon para vino|tapon", "stopper"],
];

/** [spoken names, regular expression for shape, also a regular expression for short_description] */
const SHAPES: ReadonlyArray<readonly [string, string, string?]> = [
  ["cylinder|cylindrical|cilindro|cilindrico|cilindrica", "cylinder"],
  ["square|squared|cuadrado|cuadrada", "square"],
  ["open top|abierto|abierta", "open top"],
  ["closed top|cerrado|cerrada", "closed top"],
  ["rectangular|rectangle|rectangulo", "rectang"],
  ["round|circular|redondo|redonda", "round"],
  ["free form|freeform|forma libre", "free ?form"],
  ["irregular", "irregular"],
  ["cube|cubo", "cube"],
  ["diamond|diamante", "diamond"],
  ["sphere|esfera", "sphere|ball", "^ball"],
  ["l shaped|l shape|forma l|forma de l", "^l[ -]shape"],
  ["s shaped|s shape|forma s|forma de s", "^s[ -]shape"],
  ["large|big|grande", "large"],
  ["medium|mediano|mediana", "medium"],
  ["small|chico|chica|pequeno|pequena", "small"],
  ["mini", "mini"],
  ["petal|petalo", "petal"],
  ["horse|caballo", "horse"],
  ["elk|moose|alce", "elk|moose"],
  ["deer|venado|ciervo", "deer"],
  ["bear|oso", "bear"],
  ["turtle|tortuga", "turtle"],
  ["flame|flama|llama", "flame"],
  ["bobcat|lince", "bobcat"],
  ["climber|escalador", "climber"],
  ["rustic|rustico|rustica", "rustic"],
];

/** [spoken names, regular expression for color] */
const COLORS: ReadonlyArray<readonly [string, string]> = [
  ["green|verde", "green"],
  ["blue|azul", "blue"],
  ["pink|rosa|rosado|rosada", "pink"],
  ["red|rojo|roja", "(^|[^a-z])red"],
  ["orange|naranja", "orange"],
  ["yellow|amarillo|amarilla", "yellow"],
  ["white|blanco|blanca", "white"],
  ["black|negro|negra", "black"],
  ["gray|grey|gris", "gr[ae]y"],
  ["brown|cafe|marron|chocolate", "brown|chocolate"],
  ["purple|morado|morada|violeta", "purple"],
  ["gold|golden|dorado|dorada|oro", "gold"],
  ["beige|crema|cream", "beige|cream"],
  ["teal|turquesa|turquoise", "teal"],
  ["aqua", "aqua"],
  ["amber|ambar", "amber"],
  ["multicolor|multicolour|assorted|surtido|rainbow|arcoiris", "multicolor|assorted|rainbow"],
  ["crystalline|cristaline|cristalino|cristalina|clear|transparente", "cr[iy]stal+in"],
  ["pearlescent|perlado|perlada|nacarado", "pearlescent"],
  ["nacar", "nacar"],
  ["ice|hielo", "(^|[^a-z])ice"],
  ["zebra|cebra", "z[ae]bra"],
  ["serpentine|serpentina", "serpentine"],
  ["pyramid|piramide", "p[iy]ramid"],
  ["cherry|cereza", "cherry"],
  ["argentina|argentinian|argentine|argentino", "argentin"],
  ["tehuacan", "tehuacan"],
  ["talan", "talan"],
  ["galaxy|galaxia", "galaxy"],
  ["cosmic|cosmico", "cosmic"],
  ["emperor|emperador", "emperor"],
  ["jasper|jaspe", "jasper"],
  ["mint|menta", "mint"],
];

// Packed or not. packing_status is "Packed", else blank or "Unpacked": everything that is not "Packed" is not packed, as in the app's list.
const PACKED = "(?:packed|empacad[oa]s?|empaquetad[oa]s?|embalad[oa]s?)";
const PACKED_RE = new RegExp(` ${PACKED}(?= )`, "g");
const NOT_PACKED_RE = new RegExp(
  " (?:(?:not?|sin|never|nunca|(?:is|are|has|have|was|were)n ?t)" +
    " (?:(?:yet|been|be|being|is|are|has|have|ha|han|he|hemos|sido|es|esta|estan|estar|fue|fueron|aun|todavia) )*" + PACKED +
    "|unpacked|desempacad[oa]s?|to be packed|to pack|sin empaque" +
    "|(?:sin|por|para|falta|faltan|falta por|faltan por|pendientes? de|pendientes? por) (?:empacar|empaquetar|embalar))(?= )", "g");

export type Packing = "Packed" | "Not Packed";

/** Reads packed / not packed out of a phrase. Both or neither said: no filter. rest is the phrase without it. */
export function takePacking(raw: unknown): { packing: Packing | null; rest: string } {
  const all = ` ${fold(raw)} `;
  const left = all.replace(NOT_PACKED_RE, " ");
  const rest = left.replace(PACKED_RE, " ");
  const no = left !== all, yes = rest !== left;
  return { packing: no === yes ? null : no ? "Not Packed" : "Packed", rest: rest.replace(/ +/g, " ").trim() };
}

/** For the app's list search: the phrase without packed / not packed, the other words exactly as typed. */
export function listSearch(raw: string): { packing: Packing | null; text: string } {
  const { packing, rest } = takePacking(raw);
  if (!packing) return { packing, text: raw };
  return { packing, text: raw.split(/\s+/).filter((w) => fold(w) && !FILLER.has(fold(w)) && ` ${rest} `.includes(` ${fold(w)} `)).join(" ") };
}

const packingFilter = (p: Packing) =>
  p === "Packed" ? "packing_status.eq.Packed" : "packing_status.is.null,packing_status.neq.Packed";

/** Written in English in the inventory: "Table Set", "Panel Pair" */
const TRANSLATE: Readonly<Record<string, string>> = { juego: "set", juegos: "set", sets: "set", par: "pair", pares: "pair", pairs: "pair" };

/** Words that say nothing about the piece. Every piece is onyx or sold as such. */
/** Words that say nothing about the piece. */
export const FILLER = new Set(
  "a an the of in with and all any item items piece pieces decorative onyx color colors colour colours colores type stone un una el la los las de del en con y e todo todos toda todas articulo articulos pieza piezas onix tipo decorativo decorativa that are is been have has yet still already packing status que es esta estan ya aun todavia estado empaque how many much which what show find search count there do does we i me left cuantos cuantas cuanto cuanta cuales cual hay tenemos tengo falta faltan quedan muestra muestrame busca buscame encuentra dime".split(" "),
);

const PLURAL = "(?:s|es)?";

const fold = (raw: unknown): string =>
  String(raw ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim().slice(0, 100);

/** Plurals of every word of a name: "lampara de mesa" also reads "lamparas de mesa". */
const nameRe = (names: string): RegExp =>
  new RegExp(` (?:${names.split("|").sort((a, b) => b.length - a.length)
    .map((n) => n.split(" ").map((w) => w + PLURAL).join(" ")).join("|")})(?= )`);

const TYPE_RE = TYPES.map(([names]) => nameRe(names));
const SHAPE_RE = SHAPES.map(([names]) => nameRe(names));
const COLOR_RE = COLORS.map(([names]) => nameRe(names));

/** Double quotes: the value may hold commas and parentheses, which or() would read as its own. */
const match = (column: string, re: string) => `${column}.imatch."${re}"`;

const typeFilter = (i: number) => {
  const [, type, shape] = TYPES[i];
  return [match("short_description", type), ...(shape ? [match("shape", shape)] : [])].join(",");
};

const shapeFilter = (i: number) => {
  const [, shape, type] = SHAPES[i];
  return [match("shape", shape), ...(type ? [match("short_description", type)] : [])].join(",");
};

const colorFilter = (i: number) => match("color", COLORS[i][1]);

function take(words: string, regs: RegExp[], filters: string[], toFilter: (i: number) => string, max: number): string {
  // The longest name wins, so "table lamp" is never read as a table.
  for (let n = 0; n < max; n++) {
    let best = -1, found = "";
    regs.forEach((re, i) => {
      const m = re.exec(words);
      if (m && m[0].length > found.length) { best = i; found = m[0]; }
    });
    if (best < 0) break;
    filters.push(toFilter(best));
    words = words.replace(found, " ").replace(/ +/g, " ");
  }
  return words;
}

/** One named argument: the vocabulary when it knows the words, else the text itself. */
function named(raw: unknown, column: string, regs: RegExp[], toFilter: (i: number) => string, max: number, filters: string[]) {
  const words = fold(raw);
  const before = filters.length;
  if (!words) return;
  take(` ${words} `, regs, filters, toFilter, max);
  if (filters.length === before) filters.push(`${column}.ilike.%${words}%`);
}

/** Splits a search into a TagID, or Type, Shape, Color and the rest. A row must match everything that was said. */
export function parseSearch(args: { query?: unknown; type?: unknown; shape?: unknown; color?: unknown; packing_status?: unknown; status?: unknown }): SearchTerms {
  const filters: string[] = [];
  named(args.type, "short_description", TYPE_RE, typeFilter, 1, filters);
  named(args.shape, "shape", SHAPE_RE, shapeFilter, 3, filters);
  named(args.color, "color", COLOR_RE, colorFilter, 4, filters);

  const said = takePacking(args.query);
  const q = said.rest.split(" ").filter((w) => !FILLER.has(w)).join(" "); // "is EM826116EH packed"
  // A TagID, also when read aloud or typed with separators: "EM 826 116 EH"
  const tag = q.replace(/ /g, "");
  if (/^[a-z]{2}\d{3,}[a-z0-9]*$/.test(tag)) {
    // item_id is written "EM-116" and the barcode "EM826116EH": a separator is optional where one was said
    // and after the vendor code
    const spaced = "^" + (/^[a-z]{2} /.test(q) ? q : q.replace(/^../, "$& ")).replace(/ /g, "[ -]?");
    filters.push(`${match("item_id", spaced)},${match("book_barcode", spaced)}`);
    return { filters, words: [] };
  }

  // Left out with a TagID: that piece comes back with its packing status. "packed" is often sent as the status.
  const packing = takePacking(String(args.packing_status ?? "").replace(/_/g, " ")).packing ??
    takePacking(args.status).packing ?? said.packing;
  if (packing) filters.push(packingFilter(packing));

  let left = take(` ${said.rest} `, TYPE_RE, filters, typeFilter, 1);
  left = take(left, SHAPE_RE, filters, shapeFilter, 3);
  left = take(left, COLOR_RE, filters, colorFilter, 4);
  const words: string[] = [];
  for (const w of left.trim().split(" ")) {
    if (!w || FILLER.has(w)) continue;
    if (/^[a-z]{2}$/.test(w)) filters.push(`item_id.ilike.${w}%`); // two letters: the vendor code a TagID starts with
    else words.push(TRANSLATE[w] ?? w);
  }
  return { filters, words };
}
