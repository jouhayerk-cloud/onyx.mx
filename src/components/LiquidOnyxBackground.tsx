import React, { useEffect, useRef } from 'react';
import { useAtomValue, useStore } from 'jotai';
import { Gradient } from '../lib/LiquidGradientMesh';
import { filteredInventoryStatsAtom, themeAtom, visibleInventoryAtom } from '../lib/atoms';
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

/** The same key the Inventory list publishes its rows under (filteredInventoryStatsAtom.ids). */
const rowKey = (r: any) => r?.row ?? r?.data?.id ?? r?.data?.itemId;

/**
 * The stone colours behind the app. At rest the background is the plain light or dark ground. A click fades slowly to
 * the colours of one item of the Inventory list as it is filtered and searched right now (before Inventory has been
 * opened: any item of the seasons switched on). A filter that drops the item shown moves on to one that is still in
 * the list, or to the plain ground when none has a colour map. After a minute without input it fades back to plain.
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
        const stop = () => { gradient.pause(); gradient.disconnect(); };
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
        /** A random item of the list with a colour map, another one than now if there is one. Reads maps only until one fits. */
        const pick = () => {
            const stats = store.get(filteredInventoryStatsAtom);
            const listed = stats === filteredInventoryStatsAtom.init ? null : new Set(stats.ids);
            const pool: any[] = store.get(visibleInventoryAtom).filter(r => !listed || listed.has(rowKey(r)));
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
        // The click on a filter comes before the list changes, so the list has its own say.
        const offList = store.sub(filteredInventoryStatsAtom, () => {
            if (shown && !store.get(filteredInventoryStatsAtom).ids.includes(rowKey(shown))) show(pick());
        });
        recolorRef.current = () => { if (shown) show(shown, 0); };

        const inputs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
        inputs.forEach(type => window.addEventListener(type, onInput, { passive: true, capture: true }));
        window.addEventListener('click', onClick);
        return () => {
            stop();
            offList();
            window.clearTimeout(idleTimer);
            recolorRef.current = () => {};
            inputs.forEach(type => window.removeEventListener(type, onInput, { capture: true }));
            window.removeEventListener('click', onClick);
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
