import React from 'react';
import { MessageCircleMore } from 'lucide-react';
import './deviceBubble.css';

/** Kitchen scale as the device draws it: plate, neck, body with a round dial hole. */
export const ScaleGlyph: React.FC<{ size?: number }> = ({ size = 24 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="3" y="3" width="18" height="3.4" rx="1.2" />
        <rect x="10" y="6" width="4" height="4" />
        <path fillRule="evenodd" d="M7 9.5h10a2 2 0 0 1 2 1.8l1 8a1.8 1.8 0 0 1-1.8 2H5.8a1.8 1.8 0 0 1-1.8-2l1-8a2 2 0 0 1 2-1.8ZM12 12.2a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Z" />
    </svg>
);

export const BarGlyph: React.FC<{ size?: number }> = ({ size = 24 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M2.5 5h3v14h-3zM7 5h1v14H7zM9.5 5h2v14h-2zM13 5h1v14h-1zM15.5 5h1v14h-1zM18.5 5h3v14h-3z" />
    </svg>
);

const GLYPH = { weight: ScaleGlyph, scan: BarGlyph, message: MessageCircleMore };

export const DeviceBubble: React.FC<{
    kind: 'weight' | 'scan' | 'message';
    title: string;
    note?: string;
    color: string;
    ink: string;
    ring?: boolean;
}> = ({ kind, title, note, color, ink, ring }) => {
    const Glyph = GLYPH[kind];
    return (
        <div className={`dbub dbub--${kind}`}>
            <span className={`dbub-badge${ring ? ' dbub-badge--ring' : ''}`} style={{ backgroundColor: color, color: ink }}>
                <Glyph size={24} />
            </span>
            <div className="dbub-body">
                <span className="dbub-title">{title}</span>
                {note && <span className="dbub-note">{note}</span>}
            </div>
        </div>
    );
};
