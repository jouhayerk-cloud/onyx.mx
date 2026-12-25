import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Download, ExternalLink, X } from 'lucide-react';
import { Field, Input, Key, Segmented } from '../../components/ui';
import { arCardUrl, drawArCard, inkContrast } from '../../lib/arCard';
import { AR_CARD_STYLE, loadArCard, type ArCardData } from '../../lib/arCardData';
import { tr, trf } from '../../lib/i18n';
import '../core/catalogShare.css';
import './arQr.css';

export interface ArQrModalProps {
    tag: string;
    /** Inventory row. */
    item: any;
    onClose: () => void;
}

/** Designs and downloads the printed AR card of one item: its QR code opens the piece in 3D and AR. */
export const ArQrModal: React.FC<ArQrModalProps> = ({ tag, item, onClose }) => {
    const [card, setCard] = useState<ArCardData | null>(null);
    const [title, setTitle] = useState('');
    const [character, setCharacter] = useState('');
    const [ink, setInk] = useState(AR_CARD_STYLE.ink);
    const [dots, setDots] = useState(AR_CARD_STYLE.dots);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const sheetRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const url = arCardUrl(tag);
    const paleInk = inkContrast(ink) < 4.5;

    const itemRef = useRef(item);
    useEffect(() => {
        let live = true;
        loadArCard(tag, itemRef.current).then(data => {
            if (!live) return;
            setTitle(data.title);
            setCharacter(data.character);
            setCard(data);
        }).catch(err => {
            console.error('[ar] card', err);
            if (live) setError((err as Error)?.message || tr('The card could not be drawn. Check the connection.'));
        });
        return () => { live = false; };
    }, [tag]);

    useEffect(() => {
        if (card && canvasRef.current && !drawArCard(canvasRef.current, card.hexMap, { ...card, tag, title, character, ink, dots })) {
            setError(tr('This piece has no stone color map yet, and the frame is made from it.'));
            setCard(null);
        }
    }, [card, tag, title, character, ink, dots]);

    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        const root = document.getElementById('root');
        root?.setAttribute('inert', '');
        sheetRef.current?.focus();
        return () => { root?.removeAttribute('inert'); opener?.focus?.(); };
    }, []);

    const download = () => canvasRef.current?.toBlob(blob => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${tag}_AR.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        setNotice(tr('Card saved. Print it 8 x 10 cm or larger, matte paper.'));
    }, 'image/png');

    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(url);
            setError('');
            setNotice(tr('Link copied'));
        } catch {
            setError(`${tr('Could not copy. The link is:')} ${url}`);
        }
    };

    return createPortal(
        <div
            className="ui-root cs-overlay"
            onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
        >
            <div ref={sheetRef} className="cs-sheet arq-sheet liquid-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
                <header className="cs-bar cs-bar--head">
                    <h2 id={titleId} className="cs-title">{trf('AR card of {tag}', { tag })}</h2>
                    <Key variant="quiet" iconOnly label={tr('Close')} icon={<X size={16} aria-hidden="true" />} onClick={onClose} />
                </header>

                <div className="cs-body arq-body">
                    <canvas ref={canvasRef} className="arq-card" role="img" aria-label={tr('Preview of the card')} />
                    <div className="cs-form">
                        {error && <p className="cs-msg cs-msg--error" role="alert">{error}</p>}
                        {!card && !error && <p className="cs-msg" role="status">{tr('Loading the piece…')}</p>}
                        {notice && <p className="cs-msg" role="status">{notice}</p>}
                        <Field label={tr('Title')}><Input value={title} maxLength={80} onChange={e => setTitle(e.target.value)} /></Field>
                        <Field label={tr('Character')}><Input value={character} maxLength={60} onChange={e => setCharacter(e.target.value)} /></Field>
                        <Field group label={tr('Dots')}>
                            <Segmented<'round' | 'square'> label={tr('Dots')} value={dots} onChange={setDots}
                                options={[{ value: 'round', label: tr('Round') }, { value: 'square', label: tr('Square') }]} />
                        </Field>
                        <Field label={tr('Color')} error={paleInk ? tr('Too pale to scan. Pick a darker color.') : undefined}>
                            <Input type="color" value={ink} onChange={e => setInk(e.target.value)} />
                        </Field>
                    </div>
                </div>

                <footer className="cs-bar arq-foot">
                    <div>
                        <Key variant="quiet" icon={<Copy size={14} aria-hidden="true" />} onClick={copyLink}>{tr('Copy link')}</Key>
                        <Key variant="quiet" icon={<ExternalLink size={14} aria-hidden="true" />} onClick={() => window.open(url, '_blank', 'noopener')}>{tr('Open')}</Key>
                    </div>
                    <Key variant="go" icon={<Download size={14} aria-hidden="true" />} disabled={paleInk || !card} onClick={download}>{tr('Download card')}</Key>
                </footer>
            </div>
        </div>,
        document.body
    );
};
