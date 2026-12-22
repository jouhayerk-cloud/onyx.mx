/**
 * Publish to Gallery (plan: docs/plans/item-gallery-drive-local-2026-12-20.md, Phases 1-2).
 *
 * For each ready item: render every clean room image in both layouts, upload each JPG through the Apps Script
 * `galleryUpload` action (apps-script/Gallery.gs) into Onyx Gallery/826/<Type>/<Shape>/<tagid>/, then item.json.
 * Re-publishing overwrites the same file names in place, so Drive ids and links stay the same.
 *
 * No Supabase reads or writes here: the rows come from the local synced DB and files go to Drive. The result is kept
 * in a local publish log (db_saved: false); saveGalleryLogToDb() then copies it into inventory.gallery_drive
 * (migration 20261223000000) once per publish batch.
 */
import { fetchScriptWithTimeout, scriptBody } from '../../lib/utils';
import { supabase } from '../../lib/supabase';
import { canvasToJpeg, galleryFileName, GalleryItem, GalleryLayout, renderGalleryFrame } from './galleryFrame';

const BOOK = '826'; // Ramses, 20 Dec 2026: book 826 only (the script refuses any other)
const LOG_KEY = 'galleryPublishLog';

/** Same shape as the planned inventory.gallery_drive column. */
export interface GalleryDriveRecord {
    published_at: string;
    folder_id: string;
    item_json_id: string;
    images: { n: number; portrait: string; landscape: string }[];
}
export interface GalleryLogEntry extends GalleryDriveRecord { tagid: string; itemId: string; folder_url: string; db_saved: boolean }

export function readGalleryLog(): Record<string, GalleryLogEntry> {
    try { return JSON.parse(localStorage.getItem(LOG_KEY) || '{}') || {}; } catch { return {}; }
}
function writeGalleryLog(entry: GalleryLogEntry) {
    const log = readGalleryLog();
    log[entry.tagid] = entry;
    localStorage.setItem(LOG_KEY, JSON.stringify(log));
}

function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(r.error || new Error('read failed'));
        r.readAsDataURL(blob);
    });
}

interface UploadResult { fileId: string; folderId: string; folderUrl: string }

async function uploadGalleryFile(g: GalleryItem, fileName: string, mimeType: string, blob: Blob): Promise<UploadResult> {
    const base64 = await blobToBase64(blob);
    const res = await fetchScriptWithTimeout({
        method: 'POST',
        mode: 'cors',
        cache: 'no-cache',
        // No content-type header: a JSON one would force a CORS preflight the script cannot answer.
        body: await scriptBody({ action: 'galleryUpload', book: BOOK, type: g.type, shape: g.shape, tagid: g.tagid, fileName, mimeType, base64 }),
    }, base64.length);
    if (!res.ok) throw new Error(`${fileName}: HTTP ${res.status}`);
    const out = await res.json();
    if (out?.status !== 'success' || !out.fileId) throw new Error(`${fileName}: ${out?.message || 'upload failed'}`);
    return { fileId: out.fileId, folderId: out.folderId, folderUrl: out.folderUrl };
}

/** Public fields only: no prices or costs, vendor as its code. */
function itemJson(g: GalleryItem, images: GalleryDriveRecord['images']): Blob {
    const data = {
        tagid: g.tagid,
        book: BOOK,
        vendor: g.vendorCode,
        title: g.title,
        invoice_title: g.subtitle || g.title,
        description: g.body,
        character: g.character,
        classification: g.chips,
        colors: g.colors.map(c => c.name),
        type: g.type,
        shape: g.shape,
        public_url: g.publicUrl,
        images: images.map(i => ({
            n: i.n,
            portrait: { file: galleryFileName(g, i.n - 1, 'portrait'), id: i.portrait },
            landscape: { file: galleryFileName(g, i.n - 1, 'landscape'), id: i.landscape },
        })),
        rendered_at: new Date().toISOString(),
    };
    return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
}

export type PublishProgress = (msg: string, done: number, total: number) => void;

/** Renders and uploads one ready item. Throws on the first failed file; files already uploaded stay (re-publish overwrites). */
export async function publishGalleryItem(itemId: string, g: GalleryItem, row: Record<string, any>, onProgress?: PublishProgress): Promise<GalleryLogEntry> {
    if (!g.tagid || !g.images.length) throw new Error(`${g.tagid || itemId}: not ready (no clean room images)`);
    const total = g.images.length * 2 + 1;
    let done = 0, folderId = '', folderUrl = '';
    const images: GalleryDriveRecord['images'] = [];
    for (let i = 0; i < g.images.length; i++) {
        const ids = {} as Record<GalleryLayout, string>;
        for (const layout of ['portrait', 'landscape'] as const) {
            const name = galleryFileName(g, i, layout);
            onProgress?.(name, done, total);
            const blob = await canvasToJpeg(await renderGalleryFrame(g, row, i, layout));
            const up = await uploadGalleryFile(g, name, 'image/jpeg', blob);
            ids[layout] = up.fileId; folderId = up.folderId; folderUrl = up.folderUrl;
            done++;
        }
        images.push({ n: i + 1, portrait: ids.portrait, landscape: ids.landscape });
    }
    onProgress?.('item.json', done, total);
    const json = await uploadGalleryFile(g, 'item.json', 'application/json', itemJson(g, images));
    const entry: GalleryLogEntry = {
        tagid: g.tagid, itemId, folder_id: folderId || json.folderId, folder_url: folderUrl || json.folderUrl,
        item_json_id: json.fileId, images, published_at: new Date().toISOString(), db_saved: false,
    };
    writeGalleryLog(entry);
    onProgress?.('done', total, total);
    return entry;
}

export interface DbSaveResult { saved: number; pending: number; error: string | null }

/**
 * Writes every unsaved log entry to inventory.gallery_drive, one update per item, after a publish batch (never per
 * file): each update bumps updated_at, so every device's delta sync pulls that whole row again.
 * Until the migration is applied the column is missing; entries then stay db_saved: false and are retried next time.
 */
export async function saveGalleryLogToDb(): Promise<DbSaveResult> {
    const log = readGalleryLog();
    const pending = Object.values(log).filter(e => !e.db_saved);
    let saved = 0;
    for (const e of pending) {
        const record: GalleryDriveRecord = { published_at: e.published_at, folder_id: e.folder_id, item_json_id: e.item_json_id, images: e.images };
        // No .select(): the update returns no row, so no row comes back down (egress).
        const { error } = await supabase.from('inventory').update({ gallery_drive: record as any }).eq('id', e.itemId);
        if (error) {
            const missing = /gallery_drive/.test(error.message) && /column|schema cache/i.test(error.message);
            return { saved, pending: pending.length - saved, error: missing ? 'gallery_drive column not created yet (migration 20261223000000)' : error.message };
        }
        log[e.tagid] = { ...e, db_saved: true };
        localStorage.setItem(LOG_KEY, JSON.stringify(log));
        saved++;
    }
    return { saved, pending: 0, error: null };
}
