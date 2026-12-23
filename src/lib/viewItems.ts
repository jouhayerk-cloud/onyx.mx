import { useEffect, useRef } from 'react';
import { useSetAtom } from 'jotai';
import { nullableAtom } from './atoms';

type Keys = (string | number)[];

/**
 * Row keys (`row`, else the data id) of the pieces the open view lists now, after its search and filters; null when the
 * view lists none. The app background takes its colours from them. Inventory publishes filteredInventoryStatsAtom.
 */
export const viewItemIdsAtom = nullableAtom<Keys>();

/** For a view whose pieces are not inventory rows and carry no colour map: the background stays plain. */
export const NO_COLOUR_MAPS: Keys = [];

/** Publishes a view's list while it is mounted. Pass a memoised array, or null to leave it to a nested view. */
export function useViewItemIds(ids: Keys | null) {
    const publish = useSetAtom(viewItemIdsAtom);
    const mine = useRef(ids);
    useEffect(() => {
        const before = mine.current;
        mine.current = ids;
        publish(now => ids ?? (now === before ? null : now));
    }, [ids, publish]);
    useEffect(() => () => publish(now => (now === mine.current ? null : now)), [publish]);
}
