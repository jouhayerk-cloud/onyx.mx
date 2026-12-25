import { useState, type MouseEvent } from 'react';
import { LoaderCircle, View } from 'lucide-react';
import { arCardUrl } from '../../lib/arCard';
import type { Item3DInfo } from '../../lib/artifactUtils';
import { arPreview, isNativeArAvailable } from '../../lib/companionHardware';
import { tr } from '../../lib/i18n';
import toast from '../onyxIsland/notify/toast';

/** The only 3D mark of an inventory item: a bare AR icon beside the tag, for AR-ready pieces only (owner's rule, 25 Dec 2026). */
export function ArKey({ info, title, onRoom }: { info: Item3DInfo | null; title: string; onRoom: () => void }) {
    const [busy, setBusy] = useState(false);
    if (!info?.arReady) return null;
    const open = async (e: MouseEvent) => {
        e.stopPropagation();
        if (busy) return;
        if (isNativeArAvailable()) {
            // The iPhone's own AR viewer. A model that is only in Drive takes about 12 s the first time.
            setBusy(true);
            const shown = await arPreview(info.webUsdzUrl, title, undefined, { tag: info.tag, version: info.driveUsdz?.sha256 ?? info.updatedAt });
            setBusy(false);
            if (shown) return;
            // The app has no new windows, so the AR page below cannot open there.
            if (info.viewerUrl) onRoom();
            else toast.error(tr('AR could not open. Check the connection and try again.'));
            return;
        }
        if (info.viewerUrl) onRoom();
        else window.open(arCardUrl(info.tag), '_blank', 'noopener'); // model only in Drive: no room page
    };
    // ui-root: opts out of the glass that the slab theme puts on every button. The padding is the touch area (44 px on a
    // phone); the negative margin keeps it out of the layout.
    const label = busy ? tr('Preparing AR…') : tr('Open in AR');
    const Icon = busy ? LoaderCircle : View;
    return (
        <button type="button" onClick={open} title={label} aria-label={label} aria-busy={busy}
            className="ui-root inline-flex shrink-0 cursor-pointer p-[13px] -m-[13px] md:p-1.5 md:-m-1.5 text-(--ui-accent-text)! hover:opacity-70 transition-opacity">
            <Icon size={18} strokeWidth={2} aria-hidden="true" className={busy ? 'animate-spin' : undefined} />
        </button>
    );
}
