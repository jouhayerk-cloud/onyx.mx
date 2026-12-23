import React, { useEffect, useRef } from 'react';
import { onStoneTick } from '../../../lib/livingStone';
import type { Look } from '../live/robotModel';
import wasmUrl from './onyxFace.wasm?url';

export type { Look };

interface FaceCode {
    memory: WebAssembly.Memory;
    count(): number;
    name(e: number): number;
    frame(e: number, gx: number, gy: number, level: number, ms: number, gloss: number, w: number, h: number, cx: number, cy: number, scale: number, gap: number): number;
}

// The devices' own face code, built by build_app_face.sh in the firmware repo. Each face on screen runs its own copy.
let compiled: Promise<WebAssembly.Module> | undefined;
const { sin, cos, exp, sqrt, atan2, hypot, round, abs, min, max } = Math;
const env = {
    sinf: sin, cosf: cos, expf: exp, sqrtf: sqrt, atan2f: atan2, hypotf: hypot, roundf: round, lroundf: round,
    fabsf: abs, fminf: min, fmaxf: max, esp_random: () => (Math.random() * 2 ** 32) | 0,
};
async function load() {
    compiled ??= fetch(wasmUrl).then(r => {
        if (!r.ok) throw new Error(`face ${r.status}`);
        return r.arrayBuffer();
    }).then(b => WebAssembly.compile(b));
    compiled.catch(() => { compiled = undefined; }); // tried again by the next face
    const code = (await WebAssembly.instantiate(await compiled, { env })).exports as unknown as FaceCode;
    const bytes = new Uint8Array(code.memory.buffer);
    const names = Array.from({ length: code.count() }, (_, e) => {
        const from = code.name(e);
        return new TextDecoder().decode(bytes.subarray(from, bytes.indexOf(0, from)));
    });
    return { code, names };
}

// Face position on each screen, in its own pixels, as display_ui.c and face.c place it. `lift`: room for a bubble.
export const SCREEN = {
    chan: { w: 320, h: 240, cy: 128, lift: 16, scale: 1, shrink: 0, gap: 70 },
    stick: { w: 240, h: 135, cy: 79, lift: 27, scale: 0.7, shrink: 0.09, gap: 58 },
};
const SHARP = 2; // drawn at twice the device's pixels

export const DeviceFace: React.FC<{ look: Look; device: keyof typeof SCREEN; gloss: boolean; raised: boolean; still?: boolean }> = props => {
    const ref = useRef<HTMLCanvasElement>(null);
    const now = useRef(props);
    now.current = props;
    const jump = useRef<() => void>(undefined);
    const { look, device, gloss, raised, still } = props;
    const { w, h } = SCREEN[device];

    useEffect(() => {
        const cx = ref.current?.getContext('2d');
        if (!cx) return;
        let stop: (() => void) | undefined, seen: IntersectionObserver | undefined, gone = false;
        load().then(({ code, names }) => {
            if (gone) return;
            const s = SCREEN[device], W = s.w * SHARP, H = s.h * SHARP;
            let ms = 1500, lift = now.current.raised ? 1 : 0;
            const draw = (dt: number) => {
                const p = now.current, name = p.look.face;
                ms += dt * 1000 * (name === 'sleepy' ? 0.25 : name === 'drowsy' ? 0.5 : 1); // the device slows down too
                lift += ((p.raised ? 1 : 0) - lift) * (dt > 0.4 ? 1 : 0.35);
                // the devices do not send how loud they are: a voice-like movement instead
                const level = name === 'speaking' || name === 'listening' ? abs(sin(ms * 0.011) * sin(ms * 0.0043)) * 0.7 : 0;
                const from = code.frame(max(0, names.indexOf(name)), p.look.at[0], p.look.at[1], level, ms, p.gloss ? 1 : 0, W, H,
                    W / 2, round((s.cy - lift * s.lift) * SHARP), (s.scale - lift * s.shrink) * SHARP, s.gap);
                cx.putImageData(new ImageData(new Uint8ClampedArray(code.memory.buffer, from, W * H * 4), W, H), 0, 0);
            };
            jump.current = () => { if (!stop) draw(1); }; // not animated: straight to the new face
            draw(0);
            if (still || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            seen = new IntersectionObserver(([e]) => {
                stop?.();
                stop = e.isIntersecting ? onStoneTick(draw) : undefined;
            });
            seen.observe(cx.canvas);
        }).catch(e => console.warn('Device face not drawn', e));
        return () => { gone = true; jump.current = undefined; seen?.disconnect(); stop?.(); };
    }, [device, still]);

    useEffect(() => { jump.current?.(); }, [look.face, look.at[0], look.at[1], gloss, raised]);

    return <canvas ref={ref} className="dchan-face" width={w * SHARP} height={h * SHARP} aria-hidden="true" />;
};
