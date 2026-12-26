import { createRoot } from 'react-dom/client';
import { ArView } from './features/public/ArView';

// Entry for ar.html: opened by the QR code of a printed AR card (arCardUrl).
const params = new URLSearchParams(window.location.search);
const tag = (params.get('tagid') || '').trim().toUpperCase();
const initialModel = (params.get('model') || '').trim() || undefined;
const rawPiece = parseInt(params.get('piece') || '', 10);
const initialPiece = Number.isFinite(rawPiece) && rawPiece >= 1 ? rawPiece : undefined;

createRoot(document.getElementById('root')!).render(
    <ArView tag={tag} initialModel={initialModel} initialPiece={initialPiece} />
);
