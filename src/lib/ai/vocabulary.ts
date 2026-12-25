/**
 * The brand and terminology rules, written once.
 *
 * They used to be pasted into each prompt by hand: the title rules twice,
 * the colour list twice (as a literal, not from ALLOWED_SHOPIFY_COLORS), the
 * "lamp -> Luminary" rule twice, and the donor prompt had none of them, so a
 * variation could come back with a lamp, an 85-character title and a colour
 * Shopify rejects. Every builder in prompts.ts injects these blocks, and
 * finalize.ts enforces the parts that can be checked after the fact.
 *
 * The wording is the wording the ~500 catalogued items were generated with.
 * Change it here, deliberately, and every prompt moves together.
 */
import { ALLOWED_SHOPIFY_COLORS, type ShopifyColor } from '../colorExtractor';
import { SHOPIFY_PRODUCT_TYPES } from '../utils';

export { ALLOWED_SHOPIFY_COLORS, SHOPIFY_PRODUCT_TYPES };
export type { ShopifyColor };

export type ShopifyProductType = typeof SHOPIFY_PRODUCT_TYPES[number];

/** Grant's brief: 60-70 characters, enforced by the export's word-boundary trim. */
export const TITLE_MIN_CHARS = 60;
export const TITLE_MAX_CHARS = 70;

export const TITLE_RULE =
    `A product title of ${TITLE_MIN_CHARS} to ${TITLE_MAX_CHARS} characters, and NEVER longer than ${TITLE_MAX_CHARS}. ` +
    `Capitalize Every Word Like This. Do NOT use articles (a, an, the, and). Do NOT end with a period.`;

export const BODY_RULE =
    `A 400 to 700 character (at most 100 words) marketing description formatted in clean HTML (<p>, <ul>, <li>). ` +
    `Describe only what the record and the photo show, without invented claims.`;

export const DONOR_BODY_RULE =
    `Marketing description in clean HTML (<p>, <ul>, <li>), matching the template's length and structure (at most 100 words). ` +
    `Describe only what the new item's recorded attributes support, without invented claims.`;

export const TYPE_CHOICE =
    `When a Type specification exists, generatedType must match the spec shopifyType exactly.`;

export const SAY_IT_ONCE_RULE =
    `Say each thing ONCE. Do not restate the title, the material or the colour after the opening sentence, ` +
    `and do not close with a summary of what you just said. Every sentence must add a fact or an image the reader did not already have.`;

export const COLOR_RULE =
    `An array of 2 to 3 color names selected strictly from this allowed list: [${ALLOWED_SHOPIFY_COLORS.join(', ')}].`;

/**
 * Every photo is shot on black studio cloth, and resizeImage pads it with
 * #121212 on top of that. The cylinder prompt was the only one that said so,
 * which left Black free to win on any dark-edged photo of a cream bowl.
 */
export const STUDIO_BLACK_RULE =
    `The photo is taken against a black studio background cloth with dark padding around it. ` +
    `That background is not the stone: name Black only when the stone itself is black.`;

/** Open or closed top belongs to lamps only (owner, 24 Dec 2026); every other Type's prompt carries this. */
export const NO_TOP_RULE =
    `This piece is not a lamp: NEVER say or imply that its top is open or closed, in the title or the description, in any language.`;

/** Grant, 21 Jul. finalize.ts also rewrites "Luminarie" via normalizeBrandTerms. */
export const LAMP_RULE =
    `Do NOT use the word 'lamp'. ALL lamps MUST be described as 'Luminary' or 'Luminaries'.`;

export const TYPE_RULE =
    `Choose ONE category strictly from this allowed list: [${SHOPIFY_PRODUCT_TYPES.join(', ')}]. ` +
    `CRITICAL RULE: Canoes, canoe dishes, or canoe bowls MUST be classified as "Home Decor > Decorative Trays".`;

/**
 * Stone variety names that are names, not words to translate. The colour
 * mappers (STONE_VARIETY_COLORS in MainHeader.tsx, getStoneStyleColors in
 * colorExtractor.ts) key on them as typed, so a translator that turned
 * "Nacar" into "Mother Of Pearl" or "Talan" into something English silently
 * broke the colour column downstream. "Ambar" is the one exception: Grant
 * asked for it to read "Amber", and both tables already accept either.
 */
export const STONE_VARIETY_NAMES = [
    'Talan', 'Zebra', 'Emperor', 'Ice', 'Pearlescent', 'Nacar', 'Cristaline',
    'Galaxy', 'Cloud', 'Cosmic', 'Queretaro', 'Tehuacan', 'Guatemala', 'Serpentine',
] as const;

/**
 * Book 826 character_ai: the short visual fingerprint that tells sibling pieces apart
 * (AI_PROCESS_826_PLAN section B). A descriptor is built only from these words.
 */
export const CHARACTER_PATTERN_TOKENS: readonly string[] = [
    'bands', 'veins', 'swirls', 'clouds', 'speckles', 'rings', 'fault line', 'layered stripes', 'marbling', 'crystal pockets',
];

export const CHARACTER_TONE_TOKENS: readonly string[] = [
    'honey', 'smoky', 'milky', 'amber', 'white', 'ivory', 'cream', 'yellow', 'gold', 'orange', 'red', 'pink', 'coral',
    'burgundy', 'green', 'emerald', 'mint', 'teal', 'blue', 'purple', 'violet', 'lavender', 'grey', 'charcoal', 'black',
    'brown', 'caramel', 'tan', 'beige', 'rust', 'terracotta', 'multicolor', 'translucent', 'banded', 'veined', 'rainbow',
    'tri-color',
];

export const CHARACTER_POSITION_TOKENS: readonly string[] = ['top', 'base', 'diagonal', 'centre', 'edge'];

/**
 * Stone, object and variety words a character_ai must not contain. "crystal pockets" is a pattern
 * token, so the validator removes that phrase before it looks for these words.
 */
export const CHARACTER_FORBIDDEN_NOUNS: readonly string[] = [
    'onyx', 'marble', 'fluorite', 'calcite', 'travertine', 'stone', 'rock', 'crystal', 'quartz', 'agate',
    'lamp', 'pendant', 'sconce', 'bowl', 'sink', 'vessel', 'table', 'pedestal', 'sculpture', 'tray', 'holder', 'mirror',
    'talan', 'zebra', 'emperor', 'nacar', 'cristaline', 'galaxy', 'cosmic', 'queretaro', 'tehuacan', 'guatemala',
    'serpentine', 'pearlescent',
];
