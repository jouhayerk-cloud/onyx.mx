import { vendors } from './consts';
import { supabase } from './supabase';

/**
 * Full vendor names are confidential and this repository is public, so the code only holds vendor codes.
 * The names live in the `settings` table (key 'vendor_names', { CODE: "FULL NAME" }), readable by signed-in staff only.
 * Until they are loaded every view shows the code.
 * shortcut: `vendors` is not reactive, so on a device's first sign-in names appear at each view's next render.
 */
const CACHE_KEY = 'onyx_vendor_names';
const table = vendors as Record<string, { name: string; color: string }>;
const defaults = Object.fromEntries(Object.entries(table).map(([code, v]) => [code, v.name]));
let version = 0;

const apply = (names: unknown): void => {
    if (!names || typeof names !== 'object') return;
    for (const [code, name] of Object.entries(names)) {
        if (Object.prototype.hasOwnProperty.call(table, code) && typeof name === 'string' && name.trim()) table[code].name = name.trim();
    }
    version++;
};

/** Changes whenever names are loaded or cleared; for caches derived from them. */
export const vendorNamesVersion = (): number => version;

/** The vendor's first name in lower case, or null while only the code is known. */
export const vendorFirstName = (code: string): string | null => {
    const name = table[code]?.name;
    return name && name !== code ? name.split(/\s+/)[0].toLowerCase() : null;
};

/** Loads the names for the signed-in user: the device copy first (offline), then the database. */
export async function loadVendorNames(): Promise<void> {
    try { apply(JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')); } catch { /* unreadable copy: the database one follows */ }
    const { data, error } = await supabase.from('settings').select('value').eq('key', 'vendor_names').maybeSingle();
    if (error || !data?.value) return;
    const names = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
    apply(names);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(names)); } catch { /* storage full: names stay in memory */ }
}

/** Sign-out: no names stay on the device. */
export function clearVendorNames(): void {
    try { localStorage.removeItem(CACHE_KEY); } catch { /* storage blocked */ }
    apply(defaults);
}
