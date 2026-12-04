import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const env = (typeof import.meta !== 'undefined' && (import.meta as any).env) || (typeof process !== 'undefined' && (process as any).env) || {};
const rawUrl = env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY || '';
const supabaseUrl = rawUrl.includes('://')
    ? rawUrl
    : rawUrl.length > 0
        ? `https://${rawUrl}.supabase.co`
        : 'https://placeholder.supabase.co';

if ((!rawUrl || !supabaseAnonKey || rawUrl.includes('placeholder')) && typeof window !== 'undefined') {
    console.error('❌ Supabase Configuration Error: VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is missing.');
    console.info('Ensure these are set in .env.local for local dev and GitHub Secrets for production.');
}

// Database and auth requests get a hard timeout so a half-open mobile connection can never leave a
// save, a sync or a token refresh (which holds the auth lock every request waits on) pending forever:
// the request rejects and the caller's catch clears its toast. Storage uploads and edge functions
// (images, AI) are left alone because they can legitimately run longer.
const REQUEST_TIMEOUT_MS = 30_000; // matches the sync engine; full inventory pulls on a slow phone need the headroom
const fetchWithTimeout: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!/\/(rest|auth)\/v1\//.test(url)) return fetch(input, init);
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const callerSignal = init?.signal;
    // shortcut: without AbortSignal.any (Safari < 17.4) a caller's own signal wins and the timeout is skipped.
    const signal = !callerSignal ? timeout : typeof AbortSignal.any === 'function' ? AbortSignal.any([callerSignal, timeout]) : callerSignal;
    return fetch(input, { ...init, signal });
};

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey || 'placeholder', {
    global: { fetch: fetchWithTimeout },
});
