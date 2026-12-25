import { SCRIPT_URL } from './consts';

const MIME = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' };
export type ArFileKind = keyof typeof MIME;

/**
 * Address of an item's model file. The copy on this website wins (faster, streamed); every other item comes from the
 * private `Onyx 3D/<TAG>/` folder in Google Drive through the Apps Script (apps-script/Ar.gs), as a local blob address.
 */
export async function arModelUrl(tag: string, kind: ArFileKind, webUrl: string | null | undefined): Promise<string> {
    if (webUrl) return webUrl;
    // A plain string body keeps this a "simple" request: Apps Script cannot answer a CORS preflight.
    const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'arModel', tag, kind }) });
    const body = await res.json();
    if (body.status !== 'success' || !body.base64) throw new Error(body.message || 'No model');
    const bytes = Uint8Array.from(atob(body.base64), c => c.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: MIME[kind] }));
}
