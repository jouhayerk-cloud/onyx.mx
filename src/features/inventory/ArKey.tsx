import type { MouseEvent } from 'react';
import { View } from 'lucide-react';
import { arCardUrl } from '../../lib/arCard';
import type { Item3DInfo } from '../../lib/artifactUtils';
import { arPreview, isNativeArAvailable } from '../../lib/companionHardware';
import { tr } from '../../lib/i18n';

/** The only 3D mark of an inventory item: a bare AR icon beside the tag, for AR-ready pieces only (owner's rule, 25 Dec 2026). */
export function ArKey({ info, title, onRoom }: { info: Item3DInfo | null; title: string; onRoom: () => void }) {
    if (!info?.arReady) return null;
    const open = (e: MouseEvent) => {
        e.stopPropagation();
        if (info.webUsdzUrl && isNativeArAvailable()) void arPreview(info.webUsdzUrl, title);
        else if (info.viewerUrl) onRoom();
        else window.open(arCardUrl(info.tag), '_blank', 'noopener'); // model only in Drive: no room page
    };
    // ui-root: opts out of the glass that the slab theme puts on every button. The padding is the touch area (44 px on a
    // phone); the negative margin keeps it out of the layout.
    return (
        <button type="button" onClick={open} title={tr('Open in AR')} aria-label={tr('Open in AR')}
            className="ui-root inline-flex shrink-0 cursor-pointer p-[13px] -m-[13px] md:p-1.5 md:-m-1.5 text-(--ui-accent-text)! hover:opacity-70 transition-opacity">
            <View size={18} strokeWidth={2} aria-hidden="true" />
        </button>
    );
}
