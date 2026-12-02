import { createRoot } from 'react-dom/client';
import { CrateLiveView } from './features/logistics/CrateLiveView';

// Entry for crate.html: the public online crate manifest opened by crate QR codes.
const crateId = new URLSearchParams(window.location.search).get('crateid') || '';
createRoot(document.getElementById('root')!).render(<CrateLiveView crateId={crateId} />);
