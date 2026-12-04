import { createRoot } from 'react-dom/client';
import { CatalogView } from './features/public/CatalogView';

// Entry for catalog.html: the public live catalog opened by a shared link or its QR.
// `catalog` is the shared link's parameter (catalogUrl, forwarded by index.html); `c` is the short form (?c=demo in dev).
const params = new URLSearchParams(window.location.search);
const id = (params.get('catalog') || params.get('c') || '').trim();
createRoot(document.getElementById('root')!).render(<CatalogView id={id} />);
// Show the link as it was shared (index.html forwarded it here). A reload or copy of that URL forwards again.
if (params.has('catalog')) history.replaceState(history.state, '', `./?${params}${location.hash}`);
