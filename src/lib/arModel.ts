import { SCRIPT_URL } from './consts';

const MIME = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' };
export type ArFileKind = keyof typeof MIME;

/**
 * Pieces with more than one model: what is added to the tag, and its name on the page. The first is the item's own model.
 * shortcut: a list in the code, because the public record leaves out the Drive files; move it to models_3d when more pieces need it.
 */
export const AR_VERSIONS: Record<string, { add: string; label: string }[]> = {
    EM82663NAAO: [
        { add: '', label: 'Lights off' },
        { add: '-METAL', label: 'Lights on, metal' },
        { add: '-ACRYLIC', label: 'Lights on, acrylic' },
    ],
};

/**
 * Address of an item's model file. The copy on this website wins (faster, streamed); every other item comes from the
 * private `Onyx 3D/<TAG>/` folder in Google Drive through the Apps Script (apps-script/Ar.gs), as a local blob address.
 */
export async function arModelUrl(
    tag: string,
    kind: ArFileKind,
    webUrl: string | null | undefined,
    name?: string | null
): Promise<string> {
    if (webUrl) return webUrl;
    const cleanName = name && name !== tag ? name : null;
    // Kept until the page closes, so comparing versions of a piece does not load 20 MB again each time.
    const key = `${tag}:${cleanName ?? 'main'}.${kind}`;
    if (!loaded.has(key)) loaded.set(key, load(tag, kind, cleanName).catch(err => { loaded.delete(key); throw err; }));
    return loaded.get(key)!;
}

const loaded = new Map<string, Promise<string>>();
async function load(tag: string, kind: ArFileKind, name: string | null): Promise<string> {
    // A plain string body keeps this a "simple" request: Apps Script cannot answer a CORS preflight.
    const res = await fetch(SCRIPT_URL, {
        method: 'POST',
        body: JSON.stringify({ action: 'arModel', tag, kind, ...(name ? { name } : {}) }),
    });
    const body = await res.json();
    if (body.status !== 'success' || !body.base64) throw new Error(body.message || 'No model');
    const bytes = Uint8Array.from(atob(body.base64), c => c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: MIME[kind] }));
}
