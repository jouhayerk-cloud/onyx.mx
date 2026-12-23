import React, { useEffect, useRef } from 'react';
import { useAtomValue, useStore } from 'jotai';
import { Gradient } from '../lib/LiquidGradientMesh';
import { filteredInventoryStatsAtom, inventoryAtom, storeInventoryAtom, themeAtom, visibleInventoryAtom } from '../lib/atoms';
import { viewItemIdsAtom } from '../lib/viewItems';
import { gradientSlotsFromShades } from '../lib/canonicalColors';
import { itemShades, hasHexMap } from '../lib/itemShades';
import '../styles/liquid-gradient.css';

// The mesh's own colours: the login screen, and what the first item palette fades in from.
const THEME_COLORS = {
    talan: ['#1e2120', '#222627', '#2f3f40', '#4a3d2c'], // dark mineral slate, slate, subtle teal wave, warm bronze
    aqua: ['#EEE8DB', '#9DC3C4', '#CBAE73', '#69584D'],  // cream / bone, slate aqua, muted gold, dusty taupe
};
const RESTING_OPACITY = 0.325;
const FADE_MS = 4000;
const IDLE_MS = 60_000;

/** The same key the lists publish their rows under (viewItemIdsAtom, filteredInventoryStatsAtom.ids). */
const rowKey = (r: any) => String(r?.row ?? r?.data?.id ?? r?.data?.itemId);

/**
 * The stone colours behind the app. At rest the background is the plain light or dark ground. A click fades slowly to
 * the colours of one item the open view lists right now, after its search and filters. A view without a list of its own
 * keeps to the Inventory list (before Inventory has been opened: any item of the seasons switched on). A filter that
 * drops the item shown moves on to one that is still listed, or to the plain ground when none has a colour map. After a
 * minute without input it fades back to plain.
 *
 * `live` keeps the mesh flowing at full strength (the login screen); `palette` pins a theme's colours.
 */
export const LiquidOnyxBackground: React.FC<{ live?: boolean; palette?: 'talan' | 'aqua' }> = ({ live = false, palette }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const store = useStore();
    const theme = useAtomValue(themeAtom);
    const themeRef = useRef(palette ?? theme);
    themeRef.current = palette ?? theme;
    const recolorRef = useRef<() => void>(() => {});

    // One Gradient for the app's lifetime: a theme change recolours it in place, because a rebuild per theme or
    // language switch left the old WebGL context alive (iOS Safari allows only a handful). No loseContext() on
    // cleanup: React StrictMode remounts on the same canvas, and a lost context there never draws again.
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const gradient = new Gradient();
        gradient.initGradient(canvas, THEME_COLORS[themeRef.current === 'talan' ? 'talan' : 'aqua']);
        // liveSpeed too: a gradient dropped before its first frame would still start its loop
        const stop = () => { gradient.liveSpeed = 0; gradient.pause(); gradient.disconnect(); };
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        if (live) {
            canvas.style.opacity = '1';
            if (!reducedMotion?.matches) gradient.liveSpeed = 1.6;
            return stop;
        }

        let shown: any = null;      // the row whose colours are on screen
        let shownAt = 0;
        let lastInput = 0;
        let idleTimer = 0;
        let clickTimer = 0;
        let listTimer = 0;

        const show = (row: any, ms = FADE_MS) => {
            shown = row;
            shownAt = performance.now();
            const slots = row ? gradientSlotsFromShades(itemShades(row.data || row), themeRef.current === 'talan') : null;
            gradient.fadeTo(slots, row ? RESTING_OPACITY : 0, reducedMotion?.matches ? 0 : ms);
            if (row && !idleTimer) idleTimer = window.setTimeout(checkIdle, IDLE_MS);
        };
        const checkIdle = () => {
            const left = IDLE_MS - (performance.now() - lastInput);
            idleTimer = left > 0 ? window.setTimeout(checkIdle, left) : 0;
            if (!idleTimer && shown) show(null);
        };
        const listedKeys = () => {
            const stats = store.get(filteredInventoryStatsAtom);
            const ids = store.get(viewItemIdsAtom) ?? (stats === filteredInventoryStatsAtom.init ? null : stats.ids);
            return ids && new Set(ids.map(String));
        };
        /** A random item of the list with a colour map, another one than now if there is one. Reads maps only until one fits. */
        const pick = () => {
            const listed = listedKeys();
            const pool: any[] = listed
                ? [...store.get(inventoryAtom), ...store.get(storeInventoryAtom)].filter(r => listed.has(rowKey(r)))
                : [...store.get(visibleInventoryAtom)];
            let same: any = null;
            while (pool.length) {
                const i = Math.floor(Math.random() * pool.length);
                const row = pool[i];
                pool[i] = pool[pool.length - 1];
                pool.pop();
                if (shown && rowKey(row) === rowKey(shown)) { same = row; continue; }
                const d = row.data || row;
                if (hasHexMap(d) && itemShades(d).length >= 4) return row;
            }
            return same;
        };

        const onInput = () => { lastInput = performance.now(); };
        const onClick = () => {
            onInput();
            if (shown && performance.now() - shownAt < FADE_MS) return; // let the running fade finish
            const row = pick();
            if (row || shown) show(row);
        };
        // In capture, because many buttons stop the event; after it, so the click's own theme or view change comes first.
        const onClickCapture = () => { window.clearTimeout(clickTimer); clickTimer = window.setTimeout(onClick); };
        // The click on a filter comes before the list changes, so the list has its own say. One fade per pause in typing,
        // and none for the moment between one view's list and the next.
        const onList = () => {
            window.clearTimeout(listTimer);
            listTimer = window.setTimeout(() => { if (shown && listedKeys()?.has(rowKey(shown)) === false) show(pick()); }, 300);
        };
        const offLists = [store.sub(filteredInventoryStatsAtom, onList), store.sub(viewItemIdsAtom, onList)];
        recolorRef.current = () => { if (shown) show(shown, 0); };

        const inputs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
        inputs.forEach(type => window.addEventListener(type, onInput, { passive: true, capture: true }));
        window.addEventListener('click', onClickCapture, true);
        return () => {
            stop();
            offLists.forEach(off => off());
            [idleTimer, clickTimer, listTimer].forEach(t => window.clearTimeout(t));
            recolorRef.current = () => {};
            inputs.forEach(type => window.removeEventListener(type, onInput, { capture: true }));
            window.removeEventListener('click', onClickCapture, true);
        };
    }, []);

    // Theme switch: the same item's colours for the new ground, at once.
    useEffect(() => { recolorRef.current(); }, [theme]);

    return (
        <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none">
            <canvas 
                ref={canvasRef} 
                id="gradient-canvas" 
                className="w-full h-full"
            />
            {!live && <div 
                className="absolute inset-0 pointer-events-none opacity-40"
                style={{
                    background: 'radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,0.3) 100%)',
                }}
            />}
        </div>
    );
};
