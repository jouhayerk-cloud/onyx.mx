import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import type { getDefaultStore } from 'jotai';

import {
  userAtom,
  activeViewAtom,
  inventorySearchTermAtom,
  visibleWorkbooksAtom,
  filteredInventoryCountAtom,
  inventoryAtom,
  selectedInventoryIdsAtom,
  inventoryVendorFilterAtom,
  inventoryStatusFilterAtom,
  inventoryMaterialColorFilterAtom,
  inventoryShapeFilterAtom,
  sidebarStateAtom,
} from '../../../lib/atoms';
import { allToolsAtom } from '../../../lib/toolRegistry';
import { onyxRobotDeviceIdAtom } from '../agentState';
import {
  getNotificationSnapshot,
  useIslandNotifications,
} from '../../onyxIsland/notify/store';

export interface AppContextSnapshot {
  activeView: string;
  role: string;
  seasonInScope: '825' | '826' | '326';
  readout: {
    inventory: number;
    archived: number;
  };
  selectionCount: number;
  activeFilters: {
    vendor: string[];
    status: string;
    materialColor: string[];
    shape: string[];
  };
  searchText: string;
  sidebarState: string;
  unreadNotifications: number;
  tools: Array<{ id: string; pressed?: boolean }>;
  robotStatus: { id: string | null; online: boolean };
}

function resolveSeason(vis: { v825?: boolean; v326?: boolean; v826?: boolean } | undefined): '825' | '826' | '326' {
  if (vis?.v826) return '826';
  if (vis?.v825) return '825';
  return '326';
}

function countArchived(rows: readonly any[]): number {
  let count = 0;
  for (const item of rows) {
    const wb = String(item?.data?.workbook || item?.workbook || '');
    if (wb.includes('825')) count++;
  }
  return count;
}

/** Hook returning the current app context snapshot (view, role, filters, counts, tools, robot), memoized. */
export function useAppContext(robotOnline = false): AppContextSnapshot {
  const user = useAtomValue(userAtom);
  const activeView = useAtomValue(activeViewAtom);
  const searchText = useAtomValue(inventorySearchTermAtom);
  const visibleWorkbooks = useAtomValue(visibleWorkbooksAtom);
  const inventoryCount = useAtomValue(filteredInventoryCountAtom);
  const allInventory = useAtomValue(inventoryAtom);
  const selectedIds = useAtomValue(selectedInventoryIdsAtom);
  const vendorFilter = useAtomValue(inventoryVendorFilterAtom);
  const statusFilter = useAtomValue(inventoryStatusFilterAtom);
  const materialColorFilter = useAtomValue(inventoryMaterialColorFilterAtom);
  const shapeFilter = useAtomValue(inventoryShapeFilterAtom);
  const sidebarState = useAtomValue(sidebarStateAtom);
  const allTools = useAtomValue(allToolsAtom);
  const robotId = useAtomValue(onyxRobotDeviceIdAtom);
  const notifications = useIslandNotifications();

  const archivedCount = useMemo(() => countArchived(allInventory), [allInventory]);

  return useMemo(() => ({
    activeView,
    role: user?.role || 'Client',
    seasonInScope: resolveSeason(visibleWorkbooks),
    readout: {
      inventory: inventoryCount,
      archived: archivedCount,
    },
    selectionCount: selectedIds.length,
    activeFilters: {
      vendor: vendorFilter,
      status: String(statusFilter || 'All'),
      materialColor: materialColorFilter,
      shape: shapeFilter,
    },
    searchText: searchText || '',
    sidebarState: String(sidebarState || 'expanded'),
    unreadNotifications: notifications.unread,
    tools: allTools.map(t => ({ id: t.id, pressed: t.pressed })),
    robotStatus: { id: robotId, online: robotOnline },
  }), [
    activeView,
    user?.role,
    visibleWorkbooks,
    inventoryCount,
    archivedCount,
    selectedIds.length,
    vendorFilter,
    statusFilter,
    materialColorFilter,
    shapeFilter,
    searchText,
    sidebarState,
    notifications.unread,
    allTools,
    robotId,
    robotOnline,
  ]);
}

export function getAppContextSnapshot(store: ReturnType<typeof getDefaultStore>): AppContextSnapshot {
  const user = store.get(userAtom);
  const activeView = store.get(activeViewAtom);
  const searchText = store.get(inventorySearchTermAtom);
  const visibleWorkbooks = store.get(visibleWorkbooksAtom);
  const inventoryCount = store.get(filteredInventoryCountAtom);
  const allInventory = store.get(inventoryAtom);
  const selectedIds = store.get(selectedInventoryIdsAtom);
  const vendorFilter = store.get(inventoryVendorFilterAtom);
  const statusFilter = store.get(inventoryStatusFilterAtom);
  const materialColorFilter = store.get(inventoryMaterialColorFilterAtom);
  const shapeFilter = store.get(inventoryShapeFilterAtom);
  const sidebarState = store.get(sidebarStateAtom);
  const allTools = store.get(allToolsAtom);
  const robotId = store.get(onyxRobotDeviceIdAtom);
  const notif = getNotificationSnapshot();

  return {
    activeView,
    role: user?.role || 'Client',
    seasonInScope: resolveSeason(visibleWorkbooks),
    readout: {
      inventory: inventoryCount,
      archived: countArchived(allInventory),
    },
    selectionCount: selectedIds.length,
    activeFilters: {
      vendor: vendorFilter,
      status: String(statusFilter || 'All'),
      materialColor: materialColorFilter,
      shape: shapeFilter,
    },
    searchText: searchText || '',
    sidebarState: String(sidebarState || 'expanded'),
    unreadNotifications: notif.unread,
    tools: allTools.map(t => ({ id: t.id, pressed: t.pressed })),
    robotStatus: { id: robotId, online: false },
  };
}
