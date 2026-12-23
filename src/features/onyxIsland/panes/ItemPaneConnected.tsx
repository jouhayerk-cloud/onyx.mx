import React, { useEffect, useMemo, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { SelectedItemDataAtom, inventorySearchTermAtom, activeViewAtom, showFinancialsAtom, showInventoryMxnAtom } from '../../../lib/atoms';
import { getCleanImageUrl } from '../../../lib/utils';
import { describeAxoIcon, getAxoIcon } from '../../../lib/axoIconCache';
import { sampledHexMap } from '../../../lib/aliveAxo';
import { tr, trf } from '../../../lib/i18n';
import toast from '../notify/toast';
import { islandModeAtom, islandItemAtom } from '../islandState';
import { ItemPane } from './ItemPane';

/**
 * The Item tab: the inventory row the user selected (SelectedItemDataAtom), with its first photo or, when it has none,
 * its axonometric icon (the stored link, else rendered through the shared cache). An item with a colour map sampled
 * from its photos gets the living icon. Pure ItemPane underneath.
 */
export const ItemPaneConnected: React.FC = () => {
    const listItem = useAtomValue(islandItemAtom);
    const selected = useAtomValue(SelectedItemDataAtom);
    const item = listItem ?? selected;
    const showFinancials = useAtomValue(showFinancialsAtom);
    const showMxn = useAtomValue(showInventoryMxnAtom);
    // the price follows the same switches as the inventory rows
    const shownItem = useMemo(() => item && !(showFinancials && showMxn) ? { ...item, price: '' } : item, [item, showFinancials, showMxn]);
    const setSearch = useSetAtom(inventorySearchTermAtom);
    const setView = useSetAtom(activeViewAtom);
    const setMode = useSetAtom(islandModeAtom);

    const photoUrl = useMemo(() => {
        const first = item?.mediaUrls ? item.mediaUrls.split(',').map(u => u.trim()).filter(Boolean)[0] : '';
        return first ? getCleanImageUrl(first) : null;
    }, [item?.mediaUrls]);

    const storedIcon = useMemo(() => {
        const raw = (item as { axo_icon_url?: string; axoIconUrl?: string } | null);
        const link = raw?.axo_icon_url || raw?.axoIconUrl;
        return link ? getCleanImageUrl(link) : null;
    }, [item]);

    const hasStoneMap = useMemo(() => Boolean(item && sampledHexMap(describeAxoIcon(item).hexMapString)), [item]);

    const [renderedIcon, setRenderedIcon] = useState<string | null>(null);
    useEffect(() => {
        setRenderedIcon(null);
        if (!item || photoUrl || storedIcon || hasStoneMap) return;   // only an item with nothing else to show needs a rendered icon
        let alive = true;
        getAxoIcon(describeAxoIcon(item)).then(url => { if (alive) setRenderedIcon(url); }).catch(() => { /* the pane shows its placeholder */ });
        return () => { alive = false; };
    }, [item, photoUrl, storedIcon, hasStoneMap]);

    const tag = String(item?.itemId || item?.itemNumber || '').trim();

    return (
        <ItemPane
            item={shownItem}
            photoUrl={photoUrl}
            iconUrl={storedIcon || renderedIcon}
            hasStoneMap={hasStoneMap}
            onCopyTag={() => {
                if (!tag) return;
                navigator.clipboard?.writeText(tag).then(
                    () => toast.success(trf('Copied {tag}', { tag })),
                    () => toast.error(tr('Could not copy the tag')),
                );
            }}
            onShowInList={() => { if (tag) setSearch(tag); setView('inventory'); setMode('rest'); }}
        />
    );
};
