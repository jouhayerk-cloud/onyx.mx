import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ScanLine, Smartphone, View } from 'lucide-react';
import { fetchPublicArtifactRecord, getItem3DInfo } from '../../lib/artifactUtils';
import { arModelUrl } from '../../lib/arModel';
import { tr } from '../../lib/i18n';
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

/** Public page of a printed AR card: the piece in 3D, in the room at true size, or standing on the card. */
export const ArView: React.FC<{ tag: string }> = ({ tag }) => {
    const host = useRef<HTMLDivElement>(null);
    const scene = useRef<ArScene | null>(null);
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

    useEffect(() => {
        let live = true;
        const blobs: string[] = [];
        const keep = (url: string) => { if (url.startsWith('blob:')) blobs.push(url); return url; };
        (async () => {
            const item = await fetchPublicArtifactRecord(tag);
            if (!live) return;
            if (!item) throw new Error('No such piece');
            const model = getItem3DInfo(item);
            const s = item.specs;
            const cm = [s.lengthCm, s.widthCm, s.heightCm].filter(Boolean).join(' x ');
            setText({ title: item.title || item.name, size: cm && `${cm} cm` });
            const three = import('./arScene');
            const glb = keep(await arModelUrl(tag, 'glb', model?.webGlbUrl));
            const { ArScene } = await three;
            if (!live || !host.current) return;
            const view = new ArScene(host.current);
            scene.current = view;
            await view.load(glb);
            if (!live) return;
            setWebGlb(model?.webGlbUrl || null);
            setHexMap(item.hexMap || null);
            setState('ready');
            if (IS_IOS) {
                // Fetched ahead: Safari only opens AR straight from a tap.
                try {
                    const file = keep(await arModelUrl(tag, 'usdz', model?.webUsdzUrl));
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
            blobs.forEach(URL.revokeObjectURL);
        };
    }, [tag]);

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
