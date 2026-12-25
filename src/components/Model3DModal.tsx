import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Box, ExternalLink, View, X } from 'lucide-react';
import { arPreview, isNativeArAvailable } from '../lib/companionHardware';
import { tr } from '../lib/i18n';

export interface Model3DModalProps {
    isOpen: boolean;
    onClose: () => void;
    viewerUrl: string;
    title: string;
    usdzUrl?: string | null;
    arReady?: boolean;
}

/**
 * Responsive Liquid Onyx glass modal that hosts a baked 3D room viewer page
 * (./models/3d/<TAGID>.html) in an iframe, with optional AR Quick Look handoff.
 */
export const Model3DModal: React.FC<Model3DModalProps> = ({
    isOpen,
    onClose,
    viewerUrl,
    title,
    usdzUrl,
    arReady = false,
}) => {
    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    if (!isOpen || !viewerUrl || typeof document === 'undefined') return null;

    const handleArClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
        if (!usdzUrl || !isNativeArAvailable()) return;
        e.preventDefault();
        void arPreview(usdzUrl, title);
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[100001] flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-2xl"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={onClose}
        >
            <div
                className="relative w-full h-full max-w-[1440px] max-h-[92vh] rounded-2xl overflow-hidden flex flex-col border border-white/15 bg-neutral-950/90 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-black/50 backdrop-blur-xl">
                    <div className="flex items-center gap-2 min-w-0">
                        <Box size={16} className="text-sky-300 shrink-0" aria-hidden="true" />
                        <span className="text-sm font-bold text-white truncate">{title}</span>
                        {arReady && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                                {tr('AR Ready')}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        {usdzUrl && (
                            <a
                                rel="ar"
                                href={usdzUrl}
                                onClick={handleArClick}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 text-white border border-white/15 hover:bg-white/20 transition-colors"
                            >
                                <View size={14} aria-hidden="true" />
                                <span>{tr('AR')}</span>
                            </a>
                        )}
                        <a
                            href={viewerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white/10 text-white/85 border border-white/15 hover:bg-white/20 transition-colors"
                            title={tr('Open viewer in new tab')}
                        >
                            <ExternalLink size={14} aria-hidden="true" />
                            <span className="hidden sm:inline">{tr('Open')}</span>
                        </a>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label={tr('Close')}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/10 text-white/80 border border-white/15 hover:bg-white/20 hover:text-white transition-colors cursor-pointer"
                        >
                            <X size={16} aria-hidden="true" />
                        </button>
                    </div>
                </div>
                <iframe
                    src={viewerUrl}
                    title={title}
                    className="w-full flex-1 border-0 bg-neutral-950"
                    allow="xr-spatial-tracking; fullscreen"
                    allowFullScreen
                />
            </div>
        </div>,
        document.body
    );
};
