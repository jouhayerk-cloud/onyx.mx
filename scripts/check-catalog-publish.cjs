// Checks the live catalog row builder (src/lib/catalogPublish.ts) and the shared catalog sort.
// Run: node scripts/check-catalog-publish.cjs
const { execFileSync } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');
const assert = require('assert');
const root = path.join(__dirname, '..');
const src = root.split(path.sep).join('/') + '/src/lib';
const entry = path.join(os.tmpdir(), 'catalogPublish.entry.ts');
const out = path.join(os.tmpdir(), 'catalogPublish.check.cjs');
const stub = path.join(os.tmpdir(), 'catalogPublish.stub.js'); // heic2any needs a browser on import
fs.writeFileSync(stub, 'module.exports = {};');
fs.writeFileSync(entry, `export { buildCatalogRows, expiryToIso, isoToDate } from '${src}/catalogPublish';\nexport { sortCatalogItems } from '${src}/pdfExport';\nexport { vendors } from '${src}/consts';\nexport { selectByTags } from '${src}/tagSelection';\n`);
execFileSync(process.execPath, [path.join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'), entry, '--bundle', '--format=cjs', '--platform=node', '--define:import.meta.env={}', '--alias:heic2any=' + stub, '--loader:.css=empty', '--loader:.png=empty', '--outfile=' + out, '--log-level=error'], { cwd: root, stdio: 'inherit' });
const { buildCatalogRows, expiryToIso, isoToDate, sortCatalogItems, vendors, selectByTags } = require(out);

const MAP = Array(36).fill('#3A7F5C').join(',');
const rec = (id, tag, vendor, type, shape, color, extra = {}) => {
    const row = { id, item_id: `${vendor}-${id}`, vendor_id: vendor, book_barcode: tag, price_mxn: 500, workbook: 'v826', short_description: type, shape, color, material: 'Onyx', ...extra };
    return { ...row, row: id, source: 'inventory', data: row };
};
const records = [
    rec('1', 'EM82610MLF', 'EM', 'Vase', 'Tall', 'White'),
    rec('2', 'EM8262MLF', 'EM', 'Bowl', 'Large', 'White', { processed_media_urls: JSON.stringify({ _pixel_map_hex: MAP, _band_shades: '#111111,#222222' }) }),
    rec('3', 'EM8263MLF', 'EM', 'Bowl', 'Small', 'Green'),
    rec('4', 'CA8261MAF', 'CA', 'Bowl', 'Large', 'Green'),
    rec('5', 'CA8262MAF', 'CA', 'Vase', 'Tall', 'Green'),
    rec('6', '', 'EM', 'Bowl', 'Large', 'Green'),
    rec('7', 'EM8267MLF', 'EM', 'Bowl', 'Large', 'Green', { is_hidden: true }),
    { ...rec('8', 'EM8268MLF', 'EM', 'Bowl', 'Large', 'Green'), source: 'production' },
];

const { items, leftOut } = buildCatalogRows(records, 17, '826', new Map([['3', ['#aa0000', '#00bb00']]]));
assert.strictEqual(leftOut, 3, 'no stored tag, hidden and production rows are left out');
// Season order: Type, then color, then vendor / book / index (index 2 before 10, numerically).
assert.deepStrictEqual(items.map(i => i.id), ['4', '3', '2', '5', '1']);
assert.deepStrictEqual(items.map(i => i.type), ['Bowls', 'Bowls', 'Bowls', 'Vases', 'Vases']);
const by = Object.fromEntries(items.map(i => [i.id, i]));
assert.deepStrictEqual(by['3'].shades, ['#AA0000', '#00BB00'], 'a pin read from spatial_points wins');
assert.deepStrictEqual(by['2'].shades, ['#111111', '#222222'], 'a synced _band_shades pin is honoured');
assert.ok(by['4'].shades.length >= 1 && by['4'].shades.every(s => /^#[0-9a-f]{6}$/i.test(s)), 'palette fallback gives hex shades');
assert.strictEqual(by['4'].vendorColor, vendors.CA.color);
assert.strictEqual(by['1'].vendorColor, vendors.EM.color);
assert.strictEqual(by['4'].fig.typeId, 'bowl');
// The section key is the PDF's: material words stripped, upper case.
assert.strictEqual(buildCatalogRows([rec('9', 'EM8269MLF', 'EM', 'Bowl', 'Large', 'Honey Onyx')], 17, '826').items[0].colorGroup, 'HONEY');
assert.deepStrictEqual(by['4'].fig, by['2'].fig, 'one figure per Type');
for (const i of items) assert.deepStrictEqual(Object.keys(i), ['id', 'shades', 'type', 'colorGroup', 'vendorColor', 'fig']);
const json = JSON.stringify(items);
for (const v of Object.values(vendors)) if (v.name.length > 4) assert.ok(!json.includes(v.name), 'no vendor name in the catalog rows');

// Non-season PDF formats keep vendor / tag order only.
const art = (tag, type, color) => ({ data: { color, short_description: type }, codes: { bookBarcode: tag }, images: [] });
const plain = [art('EM82610', 'Bowl', 'White'), art('EM8262', 'Vase', 'Green'), art('CA8261', 'Vase', 'White')];
assert.deepStrictEqual(sortCatalogItems(plain, false).map(i => i.codes.bookBarcode), ['CA8261', 'EM8262', 'EM82610']);
assert.deepStrictEqual(sortCatalogItems(plain, true).map(i => i.codes.bookBarcode), ['EM82610', 'EM8262', 'CA8261']);
assert.strictEqual(plain[0].codes.bookBarcode, 'EM82610', 'the input is not reordered');

assert.strictEqual(expiryToIso(''), null);
assert.strictEqual(isoToDate(expiryToIso('2027-01-31')), '2027-01-31', 'expiry date round trip');
assert.deepStrictEqual(selectByTags(records, 'em8262mlf, CA8261MAF EM8262MLF EM8267MLF EM8268MLF NOPE1'),
    { ids: ['2', '4'], missing: ['EM8267MLF', 'EM8268MLF', 'NOPE1'] }, 'pasted tags: any separators, no repeats, no hidden or production rows');
assert.deepStrictEqual(selectByTags(records, 'https://jouhayerk-cloud.github.io/onyx.mx/?tagid=EM8262MLF'), { ids: ['2'], missing: [] }, 'an item link counts as its tag');
console.log('catalog publish ok');
