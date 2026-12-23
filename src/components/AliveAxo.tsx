import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildAliveAxo, paintAliveAxo, sampledHexMap, type AliveAxoFrameData } from '../lib/aliveAxo';
import { describeAxoIcon, getAxoIcon } from '../lib/axoIconCache';
import { onStoneTick } from '../lib/livingStone';

/**
 * The item's axo icon with its own stone moving on the faces. Takes the item like the other axo icons do; `hexMap`
 * overrides the item's map. No map: the usual static icon. Never touches the network.
 */
export interface AliveAxoProps {
    item: any;
    hexMap?: string;
    /** CSS pixels, square. */
    size?: number;
    className?: string;
    label?: string;
}

// shortcut: bounded by count, not bytes (~300 KB each at 192 px); key by stone and shape keeps it small in practice.
const MAX_BUILT = 80;
const built = new Map<string, Promise<AliveAxoFrameData | null>>();

export function AliveAxo({ item, hexMap, size = 96, className, label }: AliveAxoProps) {
    const ref = useRef<HTMLCanvasElement>(null);
    const [still, setStill] = useState('');
    const { req, map, mapId } = useMemo(() => {
        const req = describeAxoIcon(item);
        const map = sampledHexMap(hexMap || req.hexMapString);
        let hash = 0;
        for (let i = 0; i < map.length; i++) hash = (hash * 31 + map.charCodeAt(i)) | 0;
        return { req, map, mapId: `${map.length}:${hash}` };
    }, [item, hexMap]);
    const pixels = Math.min(192, Math.round(size * Math.min(window.devicePixelRatio || 1, 2)));
    const key = `${req.key}|${pixels}|${mapId}`;

    useEffect(() => {
        let alive = true, stop = () => {};
        let observer: IntersectionObserver | undefined;
        const fallback = () => {
            // no hexPngUrl: that would download from Drive
            getAxoIcon({ ...req, hexPngUrl: undefined, key: `${req.key}|inline` }).then(url => { if (alive) setStill(url); });
        };
        setStill('');
        if (!map) { fallback(); return () => { alive = false; }; }

        let job = built.get(key);
        if (!job) {
            job = buildAliveAxo(req, map, pixels).catch(() => null);
            if (built.size >= MAX_BUILT) built.delete(built.keys().next().value!);
            built.set(key, job);
        }
        job.then(data => {
            const canvas = ref.current, cx = canvas?.getContext('2d');
            if (!alive) return;
            if (!data || !canvas || !cx) { fallback(); return; }
            // one private pixel buffer each: two icons of the same stone share everything else
            const own = { ...data, image: new ImageData(new Uint8ClampedArray(data.image.data), data.size) };
            let t = Math.random() * 60, since = 0;
            const tick = (dt: number) => {
                t += dt; since += dt;
                if (since < 0.06) return; // 15 frames a second: the stone drifts slowly
                since = 0;
                paintAliveAxo(cx, own, t);
            };
            paintAliveAxo(cx, own, t);
            observer = new IntersectionObserver(([entry]) => {
                stop();
                stop = entry.isIntersecting ? onStoneTick(tick) : () => {};
            });
            observer.observe(canvas);
        });
        return () => { alive = false; observer?.disconnect(); stop(); };
        // `key` covers the request, the map and the resolution
    }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

    const name = label || [item?.shape, item?.shortDescription || item?.short_description].filter(Boolean).join(' ') || 'Item';
    const style = { width: size, height: size };
    if (still) return <img src={still} alt={name} style={style} className={className} />;
    return <canvas ref={ref} width={pixels} height={pixels} role="img" aria-label={name} style={style} className={className} />;
}
