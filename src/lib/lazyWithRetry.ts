import React from 'react';
import { hasUnsavedWork } from './workGuard';

const HEAL_KEY = 'onyx_chunk_heal_ts';
const HEAL_COOLDOWN_MS = 60_000;
const RETRY_DELAYS_MS = [450, 1100];

const CHUNK_ERROR_RE =
  /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Loading chunk [\d\w-]+ failed|ChunkLoadError|Unable to preload CSS/i;

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const msg = typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  const name = typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name ?? '') : '';
  return CHUNK_ERROR_RE.test(`${name} ${msg} ${String(err)}`);
}

let healingInFlight = false;

/**
 * Unregisters service workers, deletes Cache Storage entries, and reloads with a cache-busting query param.
 * Never wipes caches while offline. Respects a 60s cooldown unless `force` is true (explicit user click).
 */
export async function recoverStaleBundle(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (navigator.onLine === false) return false;
  if (healingInFlight) return true;

  if (!force) {
    try {
      const last = Number(sessionStorage.getItem(HEAL_KEY) || 0);
      if (last && Date.now() - last < HEAL_COOLDOWN_MS) return false;
    } catch { /* ignore storage restrictions */ }
  }

  healingInFlight = true;
  try { sessionStorage.setItem(HEAL_KEY, String(Date.now())); } catch { /* ignore */ }

  const jobs: Promise<unknown>[] = [];
  try {
    if ('serviceWorker' in navigator) {
      jobs.push(
        navigator.serviceWorker.getRegistrations().then(regs =>
          Promise.allSettled(regs.map(r => r.unregister())),
        ),
      );
    }
    if ('caches' in window) {
      jobs.push(
        caches.keys().then(names =>
          Promise.allSettled(names.map(n => caches.delete(n))),
        ),
      );
    }
  } catch { /* ignore */ }

  await Promise.race([
    Promise.allSettled(jobs),
    new Promise(resolve => setTimeout(resolve, 2500)),
  ]);

  const url = new URL(window.location.href);
  url.searchParams.set('_v', String(Date.now()));
  window.location.replace(url.toString());
  return true;
}

/**
 * Wraps `React.lazy` with transient-network retries (2 retries with short backoff)
 * and automatic stale-SW cache recovery when all retries fail without unsaved work.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err)) throw err;
        if (attempt < RETRY_DELAYS_MS.length) {
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        }
      }
    }

    if (isChunkLoadError(lastError) && !hasUnsavedWork() && navigator.onLine !== false) {
      const triggered = await recoverStaleBundle(false);
      if (triggered) {
        // Hold Suspense fallback while the page replaces itself to avoid flashing an error card.
        return await new Promise<{ default: T }>(() => {});
      }
    }
    throw lastError;
  });
}
