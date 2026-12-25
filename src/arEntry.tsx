import { createRoot } from 'react-dom/client';
import { ArView } from './features/public/ArView';

// Entry for ar.html: opened by the QR code of a printed AR card (arCardUrl).
createRoot(document.getElementById('root')!).render(
    <ArView tag={(new URLSearchParams(window.location.search).get('tagid') || '').trim().toUpperCase()} />
);
