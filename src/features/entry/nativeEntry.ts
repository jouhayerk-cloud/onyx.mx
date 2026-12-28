/**
 * The web side of the iPhone's native Add Item sheet (ios/OnyxCompanion/Sources/OnyxAddItemView.swift).
 *
 * The sheet only draws and collects. Types, hairline figures, suggestions, numbering, uploads and the insert are Add
 * Entry's own, so an item added there is the same row the web form would write.
 *
 * No stored price, cost or vendor name goes to the phone: vendors are a code and a colour, and the price only comes in,
 * as typed for the new item. Without a price the book codes stay empty, as in Add Entry.
 */
import { getDefaultStore } from 'jotai';
import { InventoryVersionAtom, activeViewAtom, batchCreateModeAtom, inventoryAtom, isDummyModeAtom, userAtom } from '../../lib/atoms';
import { buildAttributeSuggestions, buildSizeSuggestions } from '../../lib/attributeSuggestions';
import { canonicalType, typeKey } from '../../lib/canonicalType';
import { fetchNativeMediaBlob, releaseNativeMedia } from '../../lib/companionHardware';
import { vendors } from '../../lib/consts';
import { cleanSuggestions } from '../../lib/entrySuggestions';
import { tr, trf } from '../../lib/i18n';
import {
    ENTRY_BOOKS, ENTRY_STATUSES, buildInventoryRow, createInventoryItems, decimal, formatItemId, getNextItemNumber, isDuplicate, labelPrinted,
    loadInventoryRow, normalizeWorkbook, updateInventoryItem,
} from '../../lib/inventoryCreate';
import { canSee } from '../../lib/navAccess';
import { needsTopFlag } from '../../lib/taxonomy/onyx826';
import { buildTypeLibrary, type SavedType, type TypeEntry } from '../../lib/typeLibrary';
import { fetchHiddenValues, fetchSavedTypes } from '../../lib/typeLibraryStore';
import { setWorkHeld } from '../../lib/workGuard';
import { dimsFor, manualRows } from './EntryForm';
import { entryHandoffAtom, handOffEntry } from './EntryScreen';
import { uploadEntryPhotos } from './entryMedia';
import { EMPTY_ENTRY, VENDOR_CODES, isKnownVendor, mediaValues, toInventoryForm, type EntryPhoto, type EntryState } from './entryModel';
import { getFigureParts, getShapeColor } from './hairline/ShapeFigure';
import { composeShapeText, extraAxesFor, parseShapeText, subShapesFor } from './hairline/variantOptions';

type Form = Partial<EntryState>;
interface Draft { id: string; form: Form; photos: string[] }

const store = getDefaultStore();
const fail = (error: string) => ({ error });
const isBook826 = (book?: string) => normalizeWorkbook(book) === 'v826';

let saved: SavedType[] = [];
let hidden: ReadonlySet<string> = new Set();
/** Photos already in Drive, by their address on the phone: a second Save sends only what is missing. */
const uploaded = new Map<string, string>();

function library(): { manual: any[]; types: TypeEntry[] } {
    const manual = manualRows(store.get(inventoryAtom));
    return { manual, types: buildTypeLibrary(manual, saved, hidden) };
}

/** On a cold start the sheet can open before the inventory is loaded; without it there are no Types to offer. */
function inventoryLoaded(): Promise<void> {
    return new Promise(resolve => {
        const isReady = () => (store.get(inventoryAtom)?.length ?? 0) > 0;
        if (isReady()) { resolve(); return; }
        const done = () => { stop(); clearTimeout(timer); resolve(); };
        const stop = store.sub(inventoryAtom, () => { if (isReady()) done(); });
        const timer = setTimeout(done, 8000);
    });
}

async function start() {
    const user = store.get(userAtom);
    if (!user) return fail(tr('Sign in to add items.'));
    if (!canSee(user.role, 'add-entry')) return fail(tr('Your account cannot add items.'));
    [saved, hidden] = await Promise.all([fetchSavedTypes(), fetchHiddenValues(), inventoryLoaded()]);
    const lock = user.role === 'Vendor' && isKnownVendor(user.name) ? String(user.name) : null;
    return {
        vendors: (lock ? [lock] : VENDOR_CODES).map(code => ({ code, color: (vendors as Record<string, { color: string }>)[code].color })),
        books: ENTRY_BOOKS,
        statuses: ENTRY_STATUSES.map(value => ({ value, label: tr(value) })),
        types: library().types.map(t => ({
            label: t.label,
            count: t.count,
            figure: {
                color: getShapeColor(t.id, t.family, t.isMirror),
                parts: getFigureParts(t.family, t.isMirror, null, t.dims, t.holes[0], t.id),
            },
        })),
    };
}

/** What the sheet shows for the chosen Type, form and sizes. */
function describe(form: Form) {
    const { manual, types } = library();
    const type = form.type ?? '';
    const shape = form.shape ?? '';
    const entry = types.find(t => t.key === typeKey(type));
    const typeId = entry?.id ?? canonicalType(type).id;
    const info = subShapesFor(typeId);
    const chosen = parseShapeText(typeId, shape);
    const primary = chosen.primary ?? info.defaultValue;
    const family = entry?.family ?? 'box';
    const isMirror = entry?.isMirror ?? false;
    const dims = dimsFor({ ...EMPTY_ENTRY, ...form }) ?? entry?.dims ?? null;
    const isRack = info.kind === 'holes';
    const draw = (variant: string | null, top: string | null) =>
        getFigureParts(family, isMirror, null, dims, isRack ? Number(variant) || entry?.holes[0] : undefined, typeId, variant, top);
    const top = chosen.extra.top ?? null;

    const axes = extraAxesFor(typeId, primary).map(axis => ({
        label: tr(axis.label),
        value: chosen.extra[axis.kind] ?? null,
        isDone: chosen.extra[axis.kind] !== undefined,
        options: axis.options.map(o => ({
            value: o.value, label: tr(o.label), parts: draw(primary, o.value),
            shape: composeShapeText(typeId, primary, { ...chosen.extra, [axis.kind]: o.value }),
        })),
    }));
    if (info.options.length > 1) {
        axes.unshift({
            label: tr(info.label),
            value: chosen.primary,
            // Every wine rack has the same Shape text, so the text cannot tell which holes were picked.
            isDone: chosen.primary !== null || (isRack && shape !== ''),
            options: info.options.map(o => ({
                value: o.value, label: tr(o.label), parts: draw(o.value, top),
                shape: composeShapeText(typeId, o.value, chosen.extra),
            })),
        });
    }

    const near = buildAttributeSuggestions(manual, { shape, type, material: form.material, color: form.color }, undefined, { hidden });
    return {
        figure: { color: getShapeColor(typeId, family, isMirror), parts: draw(primary, top) },
        axes,
        materials: cleanSuggestions('material', near.material || []).slice(0, 12),
        colors: cleanSuggestions('color', near.color || []).slice(0, 12),
        sizes: buildSizeSuggestions(manual, { shape, type }),
        needsTop: isBook826(form.workbook) && needsTopFlag(type, shape),
        top,
    };
}

async function numbers({ vendorId = '', workbook = '', itemNumber = '' }: Form) {
    const [next, taken] = await Promise.all([
        getNextItemNumber(vendorId, workbook),
        itemNumber ? isDuplicate(vendorId, workbook, itemNumber) : false,
    ]);
    return { next, taken };
}

async function photosOf({ photos, id }: Draft): Promise<EntryPhoto[]> {
    return Promise.all(photos.map(async (local, i) => {
        const url = uploaded.get(local);
        if (url) return { key: local, preview: url, url, isVideo: false };
        const blob = await fetchNativeMediaBlob(local);
        return { key: local, file: new File([blob], `${id}-${i + 1}.jpg`, { type: blob.type || 'image/jpeg' }), preview: local, isVideo: false };
    }));
}

function forget(photos: readonly string[]): void {
    for (const local of photos) {
        uploaded.delete(local);
        void releaseNativeMedia(local).catch(() => { /* the phone deletes them at sign-out */ });
    }
}

async function save(draft: Draft) {
    const user = store.get(userAtom);
    if (!user || !canSee(user.role, 'add-entry')) return fail(tr('Your account cannot add items.'));
    const form: EntryState = { ...EMPTY_ENTRY, ...draft.form };
    if (user.role === 'Vendor' && isKnownVendor(user.name)) form.vendorId = String(user.name);
    const number = parseInt(form.itemNumber, 10);
    if (!form.vendorId) return fail(tr('Choose a vendor.'));
    if (!normalizeWorkbook(form.workbook)) return fail(tr('Choose a book.'));
    if (!Number.isFinite(number) || number < 1) return fail(tr('Enter the item number.'));
    if (store.get(isDummyModeAtom)) return fail(tr('Demo mode: nothing was saved.'));
    if (!isBook826(form.workbook) || !needsTopFlag(form.type, form.shape)) form.top = '';

    const label = formatItemId(form.vendorId, number);
    const work = Symbol('native-entry');
    setWorkHeld(work, true); // no automatic page reload in the middle of a save
    try {
        // The same draft may have been written by a Save whose answer never reached the phone.
        if (await isDuplicate(form.vendorId, form.workbook, number, { excludeId: draft.id })) {
            return fail(trf('{id} is already taken in this book.', { id: label }));
        }
        const up = await uploadEntryPhotos(await photosOf(draft), user);
        up.photos.forEach(p => { if (p.url) uploaded.set(p.key, p.url); });
        if (up.failed.length) return fail(trf('Could not upload {names}. Nothing was saved; press Save to try again.', { names: up.failed.join(', ') }));

        const values = toInventoryForm(form, mediaValues(up.photos));
        const row = buildInventoryRow(values, { mode: 'create', id: draft.id, user });
        const [res] = await createInventoryItems([row]);
        if (!res.ok) {
            const existing = await loadInventoryRow(draft.id);
            if (!existing) return fail(res.error || tr('Save failed.'));
            // Until a label is printed, the barcode follows the vendor, number and price as they are now.
            const isPrinted = labelPrinted({ ...existing, book_barcode: null });
            await updateInventoryItem(draft.id, isPrinted ? buildInventoryRow(values, { mode: 'edit', existing }) : row);
        }
        store.set(InventoryVersionAtom, v => v + 1);
        forget(draft.photos);
        // The database makes the barcode; without a price there is none yet.
        const added = await loadInventoryRow(draft.id).catch(() => null);
        return { label, barcode: added?.book_barcode ?? '' };
    } finally {
        setWorkHeld(work, false);
    }
}

/** Continues the entry in the Create Item page, where the AI and the colour map are. */
async function full(draft: Draft) {
    const photos = (await photosOf(draft)).map(p => (p.file ? { ...p, preview: URL.createObjectURL(p.file) } : p));
    const form: EntryState = { ...EMPTY_ENTRY, ...draft.form };
    // The page's number fields show "1,500" as empty.
    for (const field of ['widthCm', 'heightCm', 'lengthCm', 'weightKg', 'price'] as const) form[field] = String(decimal(form[field]) ?? '');
    if (!handOffEntry(form, photos, draft.id, store.get(userAtom))) {
        photos.forEach(p => { if (p.file) URL.revokeObjectURL(p.preview); });
        return fail(tr('The app has another entry that is not saved yet. Save or discard it first.'));
    }
    store.set(batchCreateModeAtom, 'single');
    store.set(entryHandoffAtom, n => n + 1);
    store.set(activeViewAtom, 'upload');
    forget(draft.photos);
    return {};
}

/** Answers the sheet as JSON text, which crosses to Swift unchanged. */
export async function nativeEntry(op: string, input: any): Promise<string> {
    try {
        switch (op) {
            case 'start': return JSON.stringify(await start());
            case 'describe': return JSON.stringify(describe(input));
            case 'numbers': return JSON.stringify(await numbers(input));
            case 'save': return JSON.stringify(await save(input));
            case 'full': return JSON.stringify(await full(input));
            default: return JSON.stringify(fail(`Unknown request ${op}`));
        }
    } catch (err: any) {
        console.error('[nativeEntry]', op, err);
        return JSON.stringify(fail(err?.message || tr('Save failed.')));
    }
}
