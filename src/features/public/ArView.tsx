import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Lightbulb, ScanLine, Smartphone, Sun, View } from 'lucide-react';
import { fetchPublicArtifactRecord, getItem3DInfo, type Item3DInfo } from '../../lib/artifactUtils';
import { AR_VERSIONS, arModelUrl } from '../../lib/arModel';
import { tr, trf } from '../../lib/i18n';
import type { ArScene, compileCard } from './arScene';
import './ArView.css';

const UA = navigator.userAgent;
const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
const IS_ANDROID = /Android/.test(UA);
const HAS_CAMERA = !!navigator.mediaDevices?.getUserMedia;

/** Opens the iPhone's own AR view at true size. Safari wants a click on an a[rel=ar] that holds an image. */
function openQuickLook(url: string) {
    const a = document.createElement('a');
    a.rel = 'ar';
    a.href = `${url}#allowsContentScaling=0`;
    if (url.startsWith('blob:')) a.download = 'model.usdz';
    a.appendChild(document.createElement('img'));
    a.click();
}

/** Android's own AR view. It downloads the file itself, so it needs a public address, not a blob. */
const sceneViewerUrl = (glb: string) =>
    `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(new URL(glb, location.href).href)}&mode=ar_preferred&resizable=false`
    + '#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;end;';

type CardState = 'off' | 'starting' | 'searching' | 'seen';

type ActiveVariant = {
    key: string;
    name: string;
    label: string;
    piece: number;
    lit: boolean;
    isMain: boolean;
    /** Present only for legacy AR_VERSIONS fallback entries (`tag + add`). */
    add: string | null;
};

type CachedRecord = {
    tag: string;
    title: string;
    size: string;
    hexMap: string | null;
    info: Item3DInfo | null;
    variants: ActiveVariant[];
};

function buildActiveVariants(tag: string, info: Item3DInfo | null): ActiveVariant[] {
    if (info && info.variants.length > 1) {
        return info.variants.map(v => ({
            key: v.name,
            name: v.name,
            label: v.label,
            piece: v.piece,
            lit: v.lit,
            isMain: v.isMain,
            add: null,
        }));
    }
    const legacy = AR_VERSIONS[tag];
    if (legacy && legacy.length > 1) {
        return legacy.map((v, idx) => ({
            key: v.add || 'main',
            name: tag + v.add,
            label: v.label,
            piece: 1,
            lit: idx > 0,
            isMain: idx === 0,
            add: v.add,
        }));
    }
    return [];
}

function pickInitialVariantKey(
    variants: ActiveVariant[],
    initialModel?: string,
    initialPiece?: number
): string {
    if (!variants.length) return '';
    if (initialModel) {
        const needle = initialModel.trim().toLowerCase();
        const byModel = variants.find(v => v.name.toLowerCase() === needle || v.key.toLowerCase() === needle);
        if (byModel) return byModel.key;
    }
    if (initialPiece && initialPiece >= 1) {
        const byPieceUnlit = variants.find(v => v.piece === initialPiece && !v.lit);
        if (byPieceUnlit) return byPieceUnlit.key;
        const byPieceAny = variants.find(v => v.piece === initialPiece);
        if (byPieceAny) return byPieceAny.key;
    }
    return variants[0].key;
}

export interface ArViewProps {
    tag: string;
    initialModel?: string;
    initialPiece?: number;
}

/** Public page of a printed AR card: the piece in 3D, in the room at true size, or standing on the card. */
export const ArView: React.FC<ArViewProps> = ({ tag, initialModel, initialPiece }) => {
    const host = useRef<HTMLDivElement>(null);
    const scene = useRef<ArScene | null>(null);
    const recordCache = useRef<Map<string, CachedRecord>>(new Map());
    const [record, setRecord] = useState<CachedRecord | null>(null);
    const [selectedKey, setSelectedKey] = useState('');
    const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
    const [text, setText] = useState({ title: '', size: '' });
    const [hexMap, setHexMap] = useState<string | null>(null);
    const target = useRef<ReturnType<typeof compileCard> | null>(null);
    const [webGlb, setWebGlb] = useState<string | null>(null);
    const [usdz, setUsdz] = useState<string | null>(null);
    const [usdzFailed, setUsdzFailed] = useState(false);
    const [card, setCard] = useState<CardState>('off');
    /** Number of the latest camera start: an older one that ends late must not touch the page. */
    const start = useRef(0);
    const [standing, setStanding] = useState(false);
    const [error, setError] = useState('');

    // Fetch public artifact record once per tag and cache it so variant switches never re-fetch.
    useEffect(() => {
        let live = true;
        target.current = null;
        setCard('off');
        setError('');
        setState('loading');
        setUsdz(null);
        setUsdzFailed(false);

        const cached = recordCache.current.get(tag);
        if (cached) {
            setRecord(cached);
            setText({ title: cached.title, size: cached.size });
            setHexMap(cached.hexMap);
            setSelectedKey(pickInitialVariantKey(cached.variants, initialModel, initialPiece));
            return () => { live = false; };
        }

        setRecord(null);
        (async () => {
            const item = await fetchPublicArtifactRecord(tag);
            if (!live) return;
            if (!item) throw new Error('No such piece');
            const info = getItem3DInfo(item);
            const s = item.specs;
            const cm = [s.lengthCm, s.widthCm, s.heightCm].filter(Boolean).join(' x ');
            const variants = buildActiveVariants(tag, info);
            const next: CachedRecord = {
                tag,
                title: item.title || item.name,
                size: cm ? `${cm} cm` : '',
                hexMap: item.hexMap || null,
                info,
                variants,
            };
            recordCache.current.set(tag, next);
            setRecord(next);
            setText({ title: next.title, size: next.size });
            setHexMap(next.hexMap);
            setSelectedKey(pickInitialVariantKey(variants, initialModel, initialPiece));
        })().catch(err => {
            console.error('[ar]', err);
            if (live) setState('error');
        });
        return () => { live = false; };
    }, [tag, initialModel, initialPiece]);

    // Load the selected variant's GLB (and pre-fetch USDZ on iOS).
    useEffect(() => {
        if (!record || record.tag !== tag) return;
        let live = true;
        const active = record.variants.find(v => v.key === selectedKey) ?? record.variants[0] ?? null;
        const isMain = !active || active.isMain;
        const isLegacy = active?.add !== null && active?.add !== undefined;
        const modelGlb = isMain ? record.info?.webGlbUrl : null;
        const modelUsdz = isMain ? record.info?.webUsdzUrl : null;

        setState('loading');
        setUsdz(null);
        setUsdzFailed(false);
        (async () => {
            const three = import('./arScene');
            const glb = isLegacy
                ? await arModelUrl(tag + active!.add!, 'glb', modelGlb)
                : await arModelUrl(tag, 'glb', modelGlb, isMain ? null : active!.name);
            const { ArScene } = await three;
            if (!live || !host.current) return;
            const view = new ArScene(host.current);
            scene.current = view;
            await view.load(glb);
            if (!live) return;
            setWebGlb(modelGlb || null);
            setState('ready');
            if (IS_IOS) {
                // Fetched ahead: Safari only opens AR straight from a tap.
                try {
                    const file = isLegacy
                        ? await arModelUrl(tag + active!.add!, 'usdz', modelUsdz)
                        : await arModelUrl(tag, 'usdz', modelUsdz, isMain ? null : active!.name);
                    if (live) setUsdz(file);
                } catch (err) {
                    console.error('[ar] usdz', err);
                    if (live) setUsdzFailed(true);
                }
            }
        })().catch(err => {
            console.error('[ar]', err);
            if (live) setState('error');
        });
        return () => {
            live = false;
            scene.current?.dispose();
            scene.current = null;
        };
    }, [record, tag, selectedKey]);

    const variants = record?.tag === tag ? record.variants : [];
    const activeVariant = useMemo(
        () => variants.find(v => v.key === selectedKey) ?? variants[0] ?? null,
        [variants, selectedKey]
    );
    const maxPiece = useMemo(
        () => variants.reduce((max, v) => Math.max(max, v.piece), 1),
        [variants]
    );
    const hasLit = useMemo(() => variants.some(v => v.lit), [variants]);
    const pieceNumbers = useMemo(
        () => Array.from(new Set(variants.map(v => v.piece))).sort((a, b) => a - b),
        [variants]
    );

    const selectPiece = (piece: number, btn?: HTMLButtonElement | null) => {
        const wantLit = activeVariant?.lit ?? false;
        const next = variants.find(v => v.piece === piece && v.lit === wantLit)
            ?? variants.find(v => v.piece === piece);
        if (next) setSelectedKey(next.key);
        btn?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    };

    const selectLit = (lit: boolean) => {
        const piece = activeVariant?.piece ?? 1;
        const next = variants.find(v => v.piece === piece && v.lit === lit);
        if (next) setSelectedKey(next.key);
    };

    const startCard = async () => {
        if (!hexMap || !scene.current) return;
        const mine = ++start.current;
        setError('');
        setCard('starting');
        try {
            // Every card is different, so the phone draws it again to know what to look for.
            target.current ||= import('./arScene').then(m => m.compileCard(tag, hexMap));
            await scene.current.showCard(target.current, standing, seen => setCard(seen ? 'seen' : 'searching'));
            if (mine === start.current) setCard(now => (now === 'starting' ? 'searching' : now));
        } catch (err) {
            console.error('[ar] card', err);
            if (mine !== start.current) return;
            target.current = null;
            stopCard();
            setError((err as Error)?.name === 'NotAllowedError'
                ? tr('Allow the camera for this page to see the piece on the card.')
                : tr('The camera could not start.'));
        }
    };
    const stopCard = () => { start.current++; scene.current?.showPiece(); setCard('off'); };

    // Turning the phone changes the camera picture's shape: the tracker starts again with the new one.
    const restart = useRef(() => {});
    restart.current = () => { if (card !== 'off') startCard(); };
    useEffect(() => {
        const portrait = window.matchMedia('(orientation: portrait)');
        const turned = () => restart.current();
        portrait.addEventListener('change', turned);
        return () => portrait.removeEventListener('change', turned);
    }, []);

    const inRoom = IS_IOS ? !usdzFailed : IS_ANDROID && webGlb;
    const renderVariantPicker = () => {
        if (card !== 'off' || variants.length <= 1) return null;

        // Lighting-only (2 options, or legacy 3-option EM82663NAAO).
        if (maxPiece === 1) {
            return (
                <div className="ar-versions" role="group" aria-label={tr('Version')}>
                    {variants.map(v => (
                        <button
                            key={v.key}
                            type="button"
                            aria-pressed={v.key === activeVariant?.key}
                            onClick={() => setSelectedKey(v.key)}
                        >
                            {tr(v.label)}
                        </button>
                    ))}
                </div>
            );
        }

        // Multi-piece only: scrollable pill strip + status readout.
        if (!hasLit) {
            return (
                <div className="ar-versions-group" role="group" aria-label={tr('Pieces')}>
                    <span className="ar-count">
                        {trf('Piece {n} of {total}', { n: activeVariant?.piece ?? 1, total: pieceNumbers.length })}
                    </span>
                    <div className="ar-versions ar-versions--scroll">
                        {variants.map(v => (
                            <button
                                key={v.key}
                                type="button"
                                aria-pressed={v.key === activeVariant?.key}
                                onClick={e => {
                                    setSelectedKey(v.key);
                                    e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
                                }}
                            >
                                {trf('Piece {n}', { n: v.piece })}
                            </button>
                        ))}
                    </div>
                </div>
            );
        }

        // Multi-piece + Lighting: compact scrollable #1..#N strip + Lights off / Lights on toggle.
        const currentPiece = activeVariant?.piece ?? 1;
        const canUnlit = variants.some(v => v.piece === currentPiece && !v.lit);
        const canLit = variants.some(v => v.piece === currentPiece && v.lit);
        return (
            <div className="ar-versions-group" role="group" aria-label={tr('Select model')}>
                <span className="ar-count">
                    {trf('Piece {n} of {total}', { n: currentPiece, total: pieceNumbers.length })}
                </span>
                <div className="ar-versions ar-versions--scroll">
                    {pieceNumbers.map(piece => (
                        <button
                            key={piece}
                            type="button"
                            aria-label={trf('Piece {n}', { n: piece })}
                            aria-pressed={currentPiece === piece}
                            onClick={e => selectPiece(piece, e.currentTarget)}
                        >
                            #{piece}
                        </button>
                    ))}
                </div>
                <div className="ar-lit-row" role="group" aria-label={tr('Version')}>
                    <button
                        type="button"
                        disabled={!canUnlit}
                        aria-pressed={!activeVariant?.lit}
                        onClick={() => selectLit(false)}
                    >
                        <Sun size={16} aria-hidden="true" />
                        {tr('Lights off')}
                    </button>
                    <button
                        type="button"
                        disabled={!canLit}
                        aria-pressed={Boolean(activeVariant?.lit)}
                        onClick={() => selectLit(true)}
                    >
                        <Lightbulb size={16} aria-hidden="true" />
                        {tr('Lights on')}
                    </button>
                </div>
            </div>
        );
    };

    return (
        <main id="ar" data-camera={card !== 'off' || undefined}>
            <div ref={host} className="ar-stage" aria-label={text.title} role="img" />
            {card === 'off' ? (
                <header className="ar-head">
                    <h1>{text.title}</h1>
                    {text.size && <p>{text.size}</p>}
                </header>
            ) : (
                <button type="button" className="ar-back" onClick={stopCard}><ArrowLeft size={20} aria-hidden="true" />{tr('Back')}</button>
            )}

            <div className="ar-foot">
                <p className="ar-note" role="status">
                    {state === 'loading' && tr('Loading the piece…')}
                    {state === 'error' && tr('This piece could not be opened. Check the connection and try again.')}
                    {state === 'ready' && error}
                    {card === 'starting' && tr('Starting the camera…')}
                    {card === 'searching' && tr('Point the camera at the whole card.')}
                </p>
                {renderVariantPicker()}
                {state === 'error' && <button type="button" className="ar-key ar-key--go" onClick={() => location.reload()}>{tr('Try again')}</button>}
                {state === 'ready' && card === 'off' && (
                    <>
                        {inRoom && (IS_IOS ? (
                            <button type="button" className="ar-key ar-key--go" disabled={!usdz} onClick={() => usdz && openQuickLook(usdz)}>
                                <View size={20} aria-hidden="true" />{usdz ? tr('See it in your room') : tr('Preparing AR…')}
                            </button>
                        ) : (
                            <a className="ar-key ar-key--go" href={sceneViewerUrl(webGlb!)}><View size={20} aria-hidden="true" />{tr('See it in your room')}</a>
                        ))}
                        {HAS_CAMERA && hexMap && (
                            <button type="button" className={`ar-key${inRoom ? '' : ' ar-key--go'}`} onClick={startCard}>
                                <ScanLine size={20} aria-hidden="true" />{tr('Show it on the card')}
                            </button>
                        )}
                    </>
                )}
                {card !== 'off' && card !== 'starting' && (
                    <button type="button" className="ar-key" aria-pressed={standing}
                        onClick={() => { scene.current?.placeOnCard(!standing); setStanding(!standing); }}>
                        <Smartphone size={20} aria-hidden="true" />{standing ? tr('Card is standing') : tr('Card is lying flat')}
                    </button>
                )}
            </div>
        </main>
    );
};
