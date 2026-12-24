/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { atom } from 'jotai';
import type { PrimitiveAtom } from 'jotai';
import type { HexRange } from './hexColorMap';
import { rowWorkbook } from './seasons';
import type { CatalogProcess } from './catalogHubProcesses';
/**
 * A nullable primitive atom.
 *
 * With `strictNullChecks` off, `null` is assignable to a function type, so
 * jotai's read-only `atom(read)` overload matches `atom(null)` first and the
 * result types as a read-only `Atom<T>`. Every `useSetAtom` on it then fails
 * with "No overload matches this call", and every setter call with "This
 * expression is not callable" -- seven errors across the app, none of which
 * are really about the call sites.
 *
 * Pinning the overload here fixes all of them at the declaration. Delete this
 * helper if `strictNullChecks` is ever turned on; it becomes unnecessary.
 */
export const nullableAtom = <T,>(): PrimitiveAtom<T | null> =>
    atom(null) as unknown as PrimitiveAtom<T | null>;

import { atomWithStorage, createJSONStorage } from 'jotai/utils';
const sessionJSONStorage = createJSONStorage<any>(() => sessionStorage);
/** Survives closing and reopening the app (sessionStorage is cleared with the tab or the Home Screen app). */
const localJSONStorage = createJSONStorage<any>(() => localStorage);
import { colors, DEFAULT_EXCHANGE_RATE } from './consts';
export { inventoryStatusSetsAtom } from './inventoryStatusAtom';
import {
  getStoredGlassTransparency,
  setStoredGlassTransparency,
  GLASS_TRANSPARENCY_STORAGE_KEY,
  DEFAULT_GLASS_TRANSPARENCY,
} from './glassTransparency';

import {
  BoundingBox2DType,
// Atom Registry Reload
  BoundingBoxMaskType,
  CameraView,
  Crate,
  InventoryItem,
  InventoryItemData,
  PaymentDestination,
  PointingType,
  UploadedFile,
} from './Types';

/**
 * Application role.
 *
 * 'Client' is the offline fallback tier, not a value app_users ever stores.
 * resolveUserRole (utils.tsx:24) returns it for four hardcoded emails, and
 * App.tsx:157 uses that only when the app_users table is unreachable. It was
 * always produced at runtime; this union simply never admitted it, so the one
 * check that reads it (DetailsPanel:676) looked like dead code to the compiler.
 *
 * Declaring it changes no permission: module visibility is decided by the
 * explicit allow-list at MainAppView:289 ['ClientBoss','ClientAccounting',
 * 'ClientViewer'], which 'Client' is deliberately not part of, and there is no
 * Record<UserRole, ...> anywhere that would now demand an entry for it.
 */
export type UserRole = 'Developer' | 'Admin' | 'ClientBoss' | 'ClientAccounting' | 'ClientViewer' | 'Vendor' | 'Client';

/**
 * Crate lifecycle state, shared so the views cannot drift apart again.
 *
 * Three files previously declared this inline and none of them agreed:
 * CratesInventoryView and CratePackingManager both said
 * 'Empty' | 'Packed' | 'Partial', while PackWizard added 'In Transit'. Meanwhile
 * logistics.status holds Deployed on 25 rows, so every branch handling a
 * deployed or in-transit crate compared against a value its own type said was
 * impossible -- 12 of the 15 no-overlap errors in the typecheck baseline.
 */
export type CrateStatus = 'Empty' | 'Partial' | 'Packed' | 'Deployed' | 'In Transit';

export const CRATE_STATUSES: readonly CrateStatus[] = ['Empty', 'Partial', 'Packed', 'Deployed', 'In Transit'];

/**
 * Narrow logistics.status, which is a free-text column, to the union above.
 * Anything unrecognised falls back to 'Empty' -- the state that grants the
 * fewest assumptions about a crate's contents.
 */
export const toCrateStatus = (value: string | null | undefined): CrateStatus =>
    (CRATE_STATUSES as readonly string[]).includes(value ?? '') ? (value as CrateStatus) : 'Empty';

export type User = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
};
export const userAtom = atomWithStorage<User | null>('userSession', null, createJSONStorage<User | null>(), { getOnInit: true });   // getOnInit: no sign-in screen on the first render of a signed-in reload

/** TALAN and AQUA are the only themes left; FLUORITE (dark violet) and NACAR
 *  (light stone) were retired — see themes-assets.ts and slab.css/tokens.css,
 *  which no longer carry palette blocks for either. themeAtom persists a raw
 *  string via atomWithStorage, so a browser that saved 'fluorite' or 'nacar'
 *  would otherwise load into a theme class with no matching palette and every
 *  --main-color / --slab-* token would resolve to nothing. Fold each retired
 *  theme onto the survivor with the same brightness (dark -> talan, light ->
 *  aqua) at the storage boundary, so every consumer of themeAtom — this file,
 *  Settings, App.tsx's classList effect — only ever sees a valid value. */
const rawThemeStorage = createJSONStorage<string>();
const themeStorage = {
  ...rawThemeStorage,
  getItem: (key: string, initialValue: string) => {
    const stored = rawThemeStorage.getItem(key, initialValue);
    if (stored === 'fluorite') return 'talan';
    if (stored === 'nacar') return 'aqua';
    return stored;
  },
};
export const themeAtom = atomWithStorage<string>('appTheme', 'talan', themeStorage, { getOnInit: true });

/** ROCK = layered glass · SLAB = neumorphic carved stone. PAPER (flat ink) was
 *  retired along with its stylesheet (styles/paper.css, deleted). A browser
 *  holding the persisted string 'paper' falls back to ROCK — the original
 *  style, and the same safe default StudioSettingsPortal already used for an
 *  unrecognized value — at the storage boundary, same reasoning as themeStorage. */
export type AppStyle = 'rock' | 'slab';
export const APP_STYLES: AppStyle[] = ['slab'];   // 'slab' is displayed as LiquidOnyx, the only style (rock retired 2026-10-17)
const rawStyleStorage = createJSONStorage<AppStyle>();
const appStyleStorage = {
  ...rawStyleStorage,
  getItem: (key: string, initialValue: AppStyle) => {
    void rawStyleStorage.getItem(key, initialValue);
    return 'slab' as AppStyle;   // LiquidOnyx only: any stored 'rock' / 'paper' becomes the LiquidOnyx (slab) style
  },
};
export const appStyleAtom = atomWithStorage<AppStyle>('appStyle', 'slab', appStyleStorage);

/** iOS (incl. iPadOS, which reports as "Macintosh" but exposes touch points a real Mac never does). */
const isIOSDevice = (): boolean =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** Performance Mode disables backdrop-filter (glass/blur) everywhere -- see "Performance Mode
 *  Overrides" in index.css. It was defaulted ON for every platform (key bumped to force it on all
 *  sessions) to help weak Android GPUs with the 8-layer mesh backdrop; that swept in iOS, whose
 *  GPUs handle backdrop-filter fine and lost their glass look for no reason. Bumping the key again
 *  (_v2 -> _v3) re-defaults it, this time per platform: off (glass restored) on iOS, on (unchanged)
 *  everywhere else. A value a user explicitly sets after this, on either platform, is still honoured
 *  -- only a session with nothing stored under the new key gets the platform-aware default. */
const performanceModeStorage = {
  ...createJSONStorage<boolean>(),
  getItem: (key: string, initialValue: boolean) => {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (raw === null) return !isIOSDevice();
    try { return JSON.parse(raw) as boolean; } catch { return initialValue; }
  },
};
export const performanceModeAtom = atomWithStorage<boolean>('performanceMode_v3', true, performanceModeStorage);
const glassTransparencyStorage = {
  getItem: (_key: string, initialValue: number) => {
    return getStoredGlassTransparency() ?? initialValue;
  },
  setItem: (_key: string, value: number) => {
    setStoredGlassTransparency(value);
  },
  removeItem: (key: string) => {
    try { localStorage.removeItem(key); } catch {}
  },
};
export const glassTransparencyAtom = atomWithStorage<number>(
  GLASS_TRANSPARENCY_STORAGE_KEY,
  DEFAULT_GLASS_TRANSPARENCY,
  glassTransparencyStorage
);
export const languageAtom = atomWithStorage<'en' | 'es'>('appLanguage', 'en', createJSONStorage<'en' | 'es'>(), { getOnInit: true });
// NOTE: atomWithStorage persists, so a browser that stored an older rate keeps it
// until changed in Settings — this default only applies to fresh sessions. The key
// was renamed from 'exchangeRate' on 2026-09-30: browsers from before April still
// held the old 18 default and priced book codes off it instead of the 17 the
// database trigger uses. The new key starts every browser at 17 once.
export const exchangeRateAtom = atomWithStorage<number>('exchangeRate.v17', DEFAULT_EXCHANGE_RATE);
export type CurrencyMode = 'MXN' | 'USD';
export const currencyModeAtom = atomWithStorage<CurrencyMode>('currencyMode', 'MXN');

export type AdminViewMode = 'active_devices' | 'financials' | 'control';
export const adminViewModeAtom = atom<AdminViewMode>('active_devices');
export const localStatusOpenAtom = atom<boolean>(false);
/** The Devices panel is on screen: the live link pings faster and device pop-ups stay quiet. */
export const devicesPanelOpenAtom = atom<boolean>(false);

// ── Offline / Sync State ─────────────────────────────────────────────────────
export type SyncStatus = 'idle' | 'syncing' | 'error' | 'pending';
export const isOfflineModeAtom = atomWithStorage<boolean>('offlineMode', false);
export const syncStatusAtom = atom<SyncStatus>('idle');
export const syncQueueCountAtom = atom<number>(0);
export const lastSyncedAtAtom = atomWithStorage<string | null>('lastSyncedAt', null);
// ────────────────────────────────────────────────────────────────────────────

export const workflowStepAtom = atom<
  | 'idle'
  | 'processing'
  | 'fullscreenEdit'
  | 'fullscreenView'
  | 'formReview'
  | 'fastEntry'
  | 'fastEntryPendingUpload'
  | 'voiceEntryPendingUpload'
  | 'voiceEntry'
>('idle');

export const ImageSrcAtom = atomWithStorage<string | null>('imageSrc', null);
export const ActiveGalleryMediaAtom = atom<string[]>([]);
export const ActiveGalleryIndexAtom = atom<number>(0);
export const IsUploadedImageAtom = atomWithStorage<boolean>(
  'isUploadedImage',
  false,
);

export const allAnnotationDataAtom = atom<{
  boxes: BoundingBox2DType[];
  masks: BoundingBoxMaskType[];
  points: PointingType[];
}>({ boxes: [], masks: [], points: [] });

export const BoundingBoxes2DAtom = atom(
  (get) => get(allAnnotationDataAtom).boxes,
  (get, set, update: BoundingBox2DType[]) =>
    set(allAnnotationDataAtom, (prev) => ({ ...prev, boxes: update })),
);

export const BoundingBoxMasksAtom = atom(
  (get) => get(allAnnotationDataAtom).masks,
  (get, set, update: BoundingBoxMaskType[]) =>
    set(allAnnotationDataAtom, (prev) => ({ ...prev, masks: update })),
);

export const PointsAtom = atom(
  (get) => get(allAnnotationDataAtom).points,
  (get, set, update: PointingType[]) =>
    set(allAnnotationDataAtom, (prev) => ({ ...prev, points: update })),
);

export type SidebarState = 'expanded' | 'rail' | 'compact' | 'hidden';
// First visit of a session: a phone starts with the sidebar hidden (it would cover most of a 390 px list), larger screens expanded.
const initialSidebarState = (): SidebarState => (typeof window !== 'undefined' && window.innerWidth <= 768 ? 'hidden' : 'expanded');
export const sidebarStateAtom = atomWithStorage<SidebarState>('sidebarState', initialSidebarState(), sessionJSONStorage);
export const isUploadWizardOpenAtom = atom<boolean>(false);
export const isAiProcessingEnabledAtom = atomWithStorage<boolean>('isAiProcessingEnabled', true, sessionJSONStorage);

// Studio Settings Portal
export type StudioSettingsViewMode = 'settings' | 'about';
export const isStudioSettingsOpenAtom = atom<boolean>(false);
export const studioSettingsViewModeAtom = atom<StudioSettingsViewMode>('settings');

export interface SharedToast {
    id: string;
    message: string;
    type: 'success' | 'error' | 'loading' | 'default';
    timestamp: number;
}
export const sharedToastAtom = atomWithStorage<SharedToast | null>('sharedToast', null);

export const SelectedMasksAtom = atomWithStorage<number[]>(
  'selectedMasks',
  [],
);
export const selectedBoxesAtom = atom<number[]>([]);
export const selectedPointsAtom = atom<number[]>([]);

export const ShareStreamAtom = atom(null as MediaStream | null);
export const VideoRefAtom = atom<{ current: HTMLVideoElement | null }>({
  current: null,
});
export const InitFinishedAtom = atom(true);
export const IsLoadingAtom = atom(false);
export const SelectedItemRowAtom = atomWithStorage<number | string | null>(
  'selectedItemRow',
  null,
  sessionJSONStorage
);
export const SelectedItemDataAtom = atomWithStorage<InventoryItemData | null>(
  'selectedItemData',
  null,
  sessionJSONStorage
);

export const isInventoryPanelOpenAtom = atom(true);
export const InventoryVersionAtom = atom(0);
export const IsImageGeneratorPanelOpenAtom = atom(false);
export const editingMaskIndexAtom = atom(null as number | null);
export const editedMaskPointsAtom = atom(
  null as { x: number; y: number }[] | null,
);
export const imageDimensionsAtom = atom({ width: 1, height: 1 });
export const activeSubMenuAtom = atomWithStorage<string | null>('activeSubMenu', 'catalog', sessionJSONStorage);

export const isEditingMaskAtom = atom(
  (get) => get(editingMaskIndexAtom) !== null,
);
export const editorZoomAtom = atom(1);
export const editorPanOffsetAtom = atom<{ x: number; y: number }>({ x: 0, y: 0 });
export const selectedPointsIndicesAtom = atom<number[]>([]);
export const isPanningAtom = atom(false);
export const draggingPointInfoAtom = atom<{
  startPoints: { x: number; y: number }[] | null;
}>({ startPoints: null });

export const creationGalleryFilesAtom = atom<UploadedFile[]>([]);
export const creationGalleryIndexAtom = atom(0);
export const triggerFileUploadAtom = atom(0);
export const triggerAiAutofillAtom = atom(0);
export const newItemGeneratedFilesAtom = atom<{
  pngData: string | null;
  svgData: string | null;
}>({ pngData: null, svgData: null });
export const creationVendorIdAtom = atom(null as string | null);

export const isDetailsPanelOpenAtom = atom(false);
export const detailsPanelModeAtom = atom<'view' | 'create' | 'edit' | 'market'>('view');
export const detailsPanelDataAtom = atom(null as Partial<InventoryItemData> | null);
export const detailsPanelFilesAtom = atom(null as UploadedFile[] | null);

export const isBottomPanelCollapsedAtom = atom(false);

export const ActiveColorAtom = atom(colors[6]);

export const isCatalogBatchSelectModeAtom = atom(false);
export const catalogBatchSelectedItemsAtom = atom<(number | string)[]>([]); // stores item row numbers
export const isBatchActionsModalOpenAtom = atom(false);
export const batchActionItemsDataAtom = atom<InventoryItem[]>([]);

export const isMarketMultiSelectModeAtom = atom(false);
export const marketMultiSelectItemsAtom = atom<InventoryItem[]>([]);

export const activeViewAtom = atomWithStorage<'create' | 'inventory' | 'logistics' | 'warehouse' | 'trucking' | 'packing' | 'finance' | 'upload' | 'control' | 'dashboard' | 'overview' | 'workbook' | 'typeboard' | 'store' | 'showroom' | 'process' | 'viewer' | 'welcome' | 'onyx' | 'pico-bridge' | 'onyx-reg' | 'devices' | 'threed' | 'image-canvas' | 'gallery'>('activeView', 'welcome', sessionJSONStorage);

/** The inventory row, its 0-based still photo and tool that the ImageCanvas view opens on. */
export interface ImageCanvasTarget {
    itemId: string;
    angleIndex?: number;
    tool?: 'brush' | 'vector';
}
// No explicit `| null` type argument: this project runs with strictNullChecks off, where it collapses and jotai picks its read-only overload.
export const imageCanvasTargetAtom = atom(null as ImageCanvasTarget | null);
/** The item ids sent to ImageCanvas from the inventory selection dock; the view lists them to switch between. */
export const imageCanvasItemIdsAtom = atom<string[]>([]);
/** The item ids sent to the Gallery view from the inventory selection dock. */
export const galleryItemIdsAtom = atom<string[]>([]);
export const onyxMessagesAtom = atom<any[]>([]);
export const onyxIsListeningAtom = atom<boolean>(false);
export const onyxIsTypingAtom = atom<boolean>(false);
export const onyxApiKeyAtom = atomWithStorage<string>('onyxApiKey', '');
export const isBotOrbOpenAtom = atom<boolean>(false);
export const showFinancialsAtom = atomWithStorage<boolean>('showFinancials', true);
// Inventory View bar toggles: MXN price / total on the rows and cards, USD acquisition / landed / retail in the open item.
export const showInventoryMxnAtom = atomWithStorage<boolean>('showInventoryMxn', true);
export const showInventoryUsdAtom = atomWithStorage<boolean>('showInventoryUsd', true);
// View bar toggles for the open item's payments table and logistics section.
export const showInventoryPaymentsAtom = atomWithStorage<boolean>('showInventoryPayments', true);
export const showInventoryLogisticsAtom = atomWithStorage<boolean>('showInventoryLogistics', true);
// View bar toggle for the generated copy (Shopify / invoice titles, type, body); its check and colours stay.
export const showInventoryGeneratedAtom = atomWithStorage<boolean>('showInventoryGenerated', true);
export const createViewActiveTabAtom = atom<'new' | 'voice' | 'batch' | 'video' | 'videoBatch' | 'batchEntry'>('new');
export type InventoryStatusFilter = 'All' | 'Requested' | 'Paid' | 'Acquired' | 'New' | 'Shipped' | 'Packed' | 'Not Packed' | 'Not Shipped';

/** 'Production' and 'Partial' were retired from the filter bar. Their chips
 *  are gone, but this atom persists, so a session holding either value would
 *  sit behind an active filter with no control left to clear it — the list
 *  would look broken with nothing to click. Fold them back to 'All' on read,
 *  the same way the retired themes are handled above. */
const rawStatusStorage = createJSONStorage<InventoryStatusFilter>(() => sessionStorage);
const statusFilterStorage = {
  ...rawStatusStorage,
  getItem: (key: string, initialValue: InventoryStatusFilter) => {
    const stored = rawStatusStorage.getItem(key, initialValue) as InventoryStatusFilter | 'Production' | 'Partial';
    return (stored === 'Production' || stored === 'Partial') ? 'All' : stored;
  },
};
export const inventoryStatusFilterAtom = atomWithStorage<InventoryStatusFilter>('inventoryStatusFilter', 'All', statusFilterStorage);
export const inventorySortKeyAtom = atomWithStorage<'Date' | 'Vendor' | 'Status' | 'Number' | 'Shape+Type' | 'Color+Material' | 'Value' | 'Qty'>('inventorySortKey', 'Date', localJSONStorage);
export const inventorySortOrderAtom = atomWithStorage<'asc' | 'desc'>('inventorySortOrder', 'desc', localJSONStorage);
export const inventoryCategoryFilterAtom = atomWithStorage<string>('inventoryCategoryFilter', 'All', sessionJSONStorage);
export const isInventoryCategoryFilterOpenAtom = atom<boolean>(false);
/** Nested smart filters. Flat key lists: "Onyx" selects a whole material,
 *  "Onyx>Verde" one colour within it. See lib/smartFilters.ts. The shape
 *  counterpart is inventoryShapeFilterAtom, further down. */
export const inventoryMaterialColorFilterAtom = atomWithStorage<string[]>('inventoryMaterialColorFilter', [], sessionJSONStorage);
// Colour map filter (lib/hexColorMap): a hue x lightness range of the inventory's hex maps.
export const inventoryHexRangeAtom = atom<HexRange | null>(null) as PrimitiveAtom<HexRange | null>;
export const isInventoryHexMapOpenAtom = atom<boolean>(false);

export const inventoryMaterialFilterAtom = atomWithStorage<string>('inventoryMaterialFilter', 'All', sessionJSONStorage);
export const isInventoryMaterialFilterOpenAtom = atom<boolean>(false);
export const isInventorySortMenuOpenAtom = atom<boolean>(false);
export const inventoryViewModeAtom = atomWithStorage<'grid' | 'list' | 'gallery'>('inventoryViewMode', 'list', localJSONStorage);
export const inventoryViewSliderAtom = atomWithStorage<number>('inventoryViewSlider', 0, localJSONStorage);
export const isInventoryViewSliderOpenAtom = atom<boolean>(false);
export const logisticsSubTabAtom = atomWithStorage<'empty' | 'packed' | 'boxes' | 'packing' | 'shipping' | 'deployed' | 'crates'>('logisticsSubTab', 'empty', sessionJSONStorage);
export const isCrateCreationModalOpenAtom = atom<boolean>(false);
export const financeSubTabAtom = atomWithStorage<'overview' | 'payments' | 'tracking' | 'expenses'>('financeSubTab', 'overview', sessionJSONStorage);
export const isFinanceScrolledAtom = atom(false);
export const financeTotalsAtom = atom({ 
    queueLength: 0, 
    queueMxn: 0, 
    upcomingLength: 0, 
    upcomingMxn: 0,
    pendingGroups: [] as any[]
});
export const isDashboardOpenAtom = atom(false);
export const isCatalogViewOpenAtom = atom(false);
export const catalogMarketViewModeAtom = atomWithStorage<'catalog' | 'market'>('catalogMarketViewMode', 'catalog', sessionJSONStorage);
export const isShippingOpenAtom = atom(false);
export const marketActiveTabAtom = atom<'description' | 'images'>('images');

export const uploadItemDataAtom = atom<Partial<InventoryItemData> & {
  quantity?: string;
  color?: string;
  material?: string;
  shape?: string;
  itemType?: string;
  itemNumber?: string;
  weightKg?: string;
  widthCm?: string;
  heightCm?: string;
  lengthCm?: string;
  mediaType?: string;
}>({});

export const uploadCurrentStepAtom = atom<'media' | 'details' | 'review'>('media');

// Batch Create from XLSX
export interface BatchCreateItem {
  id: string;
  itemNumber: string;
  shape: string;
  itemType: string;
  color: string;
  material: string;
  widthCm: string;
  heightCm: string;
  lengthCm: string;
  weightKg: string;
  price: string;
  quantity: string;
  description: string;
  top?: 'open' | 'closed' | string;
  mediaFiles: UploadedFile[];
  /** The spreadsheet row it came from (header = row 1), for naming it in issue lists. */
  sheetRow?: number;
  /** Numbered at import (the sheet had no '#'), not typed: Renumber may move it. */
  autoNumber?: boolean;
}
export const batchCreateItemsAtom = atom<BatchCreateItem[]>([]);
export const batchCreateModeAtom = atom<'single' | 'batch'>('single');

export const dashboardActiveTabAtom = atomWithStorage<'acquisitions' | 'payments' | 'shipping'>('dashboardActiveTab', 'acquisitions', sessionJSONStorage);
export const acquisitionsVersionAtom = atom(0);
export const paymentsVersionAtom = atom(0);
export const withdrawalsVersionAtom = atom(0);
export const recurringVersionAtom = atom(0);
export const invoicesVersionAtom = atom(0);
export const cratesVersionAtom = atom(0);
export const isDashboardStatsVisibleAtom = atom(false);
export const dashboardSearchTermAtom = atom('');
export type TrafficLightStatus = 'ALL' | 'RED' | 'YELLOW' | 'GREEN';
export const dashboardStatusFilterAtom = atom<TrafficLightStatus>('ALL');
export const paymentDestinationFilterAtom = atom<'All' | PaymentDestination>('All');
export const paymentBankFilterAtom = atom<'All' | 'Ramses BBVA' | 'Martha BBVA' | 'BOA' | 'Direct Client Wire'>('All');
export const paymentVendorFilterAtom = atom<string>('All');
export const isPaymentVendorFilterOpenAtom = atom<boolean>(false);
export const isPaymentDestinationFilterOpenAtom = atom<boolean>(false);
export const dispersalStatusFilterAtom = atom<'Requested' | 'Sent' | 'Dispersed' | 'All'>('All');
export type PaymentsOverviewMode = 'extended' | 'minimal' | 'collapsed';
export const paymentsOverviewModeAtom = atom<PaymentsOverviewMode>('collapsed');
export const liveExchangeRateAtom = nullableAtom<number>();
export const financeSearchTermAtom = atom('');
export type PaymentCategory = 'All' | 'Acq' | 'Prod' | 'Monthly' | 'Sppl' | 'Labr' | 'Packing' | 'Oprt';
export const paymentCategoryFilterAtom = atom<PaymentCategory>('All');
export const isPaymentCategoryFilterOpenAtom = atom<boolean>(false);
export const paymentFilterBarModeAtom = atom<'left' | 'right' | 'off'>('right');
export type PaymentStatusFilter = 'All' | 'Paid' | 'Requested';
export const paymentStatusFilterAtom = atom<PaymentStatusFilter>('All');
export const isPaymentFiltersOpenAtom = atom<boolean>(false);
export const isPaymentActionPanelOpenAtom = atom<boolean>(false);
export const isPaymentQueueOpenAtom = atomWithStorage('isPaymentQueueOpen', true, sessionJSONStorage);
// Open from the start on a desktop only: on a phone it would cover half of the Finance page.
export const isPaymentUpcomingOpenAtom = atomWithStorage('isPaymentUpcomingOpen', typeof window === 'undefined' || !window.matchMedia('(max-width: 768px)').matches, sessionJSONStorage);
export const isPaymentPendingBarOpenAtom = atomWithStorage('isPaymentPendingBarOpen', true, sessionJSONStorage);


export const dashboardExpDataAtom = atom<Record<string, any[]>>({});

export const is3DViewerOpenAtom = atom(false);
export const is3DWorkspaceOpenAtom = atom(false);
export const is3DWorkspaceInventoryOpenAtom = atom(true);
export const is3DWorkspaceDetailsOpenAtom = atom(false);

export const inventoryAtom = atom<InventoryItem[]>([]);
export const inventorySearchTermAtom = atom('');
export const TOP_BAR_SEARCH_ATOM = atom('');
export const isInventorySearchOpenAtom = atom(false);
export const inventoryActiveFilterAtom = atom('All');
export interface FilteredInventoryStats {
  count: number;
  totalQty: number;
  totalValue: number;
  ids: (string | number)[];
}

export const filteredInventoryStatsAtom = atom<FilteredInventoryStats>({
  count: 0,
  totalQty: 0,
  totalValue: 0,
  ids: [],
});

export const filteredInventoryCountAtom = atom(
  (get) => get(filteredInventoryStatsAtom).count,
  (_get, set, update: number) => set(filteredInventoryStatsAtom, (prev) => ({ ...prev, count: update }))
);
export const filteredInventoryTotalQtyAtom = atom(
  (get) => get(filteredInventoryStatsAtom).totalQty,
  (_get, set, update: number) => set(filteredInventoryStatsAtom, (prev) => ({ ...prev, totalQty: update }))
);
export const filteredInventoryTotalValueAtom = atom(
  (get) => get(filteredInventoryStatsAtom).totalValue,
  (_get, set, update: number) => set(filteredInventoryStatsAtom, (prev) => ({ ...prev, totalValue: update }))
);
export const filteredInventoryIdsAtom = atom(
  (get) => get(filteredInventoryStatsAtom).ids,
  (_get, set, update: (string | number)[]) => set(filteredInventoryStatsAtom, (prev) => ({ ...prev, ids: update }))
);
export const isInventorySelectionModeAtom = atom<boolean>(false);
export const selectedInventoryIdsAtom = atom<(string | number)[]>([]);
export const isStoreSelectionModeAtom = atom<boolean>(false);
export const selectedStoreIdsAtom = atom<string[]>([]);
export const isWarehouseSelectionModeAtom = atom<boolean>(false);
export const warehouseSelectedIdsAtom = atom<Set<string>>(new Set<string>());
export const showWarehouseExportWizardAtom = atom<boolean>(false);
export const activeVendorsAtom = atom<string[], [string[]], void>(
  (get) => {
    const items = get(inventoryAtom);
    const detected = new Set<string>();
    items.forEach(i => {
      const v = i.data?.itemId?.split('-')[0];
      if (v) detected.add(v);
    });
    return Array.from(detected).sort();
  },
  (_get, _set, _update) => {}
);

export const showroomItemsAtom = atom<any[]>([]);
export const showroomTabAtom = atom<'live' | 'add' | 'archive'>('live');
export const showroomLoadingAtom = atom<boolean>(false);
export const storeInventoryAtom = atom<any[]>([]);
export const storeShoppingBagAtom = atom<any[]>([]);
export const storeActiveUserAtom = nullableAtom<string>(); // To view someone's store
export const isDummyModeAtom = atom<boolean>(false);

export const workbookVersionAtom = atom<'825' | '326'>('825');
export const workbookSearchTermAtom = atom('');
export const storeSearchTermAtom = atom('');
export const storeActiveVendorFilterAtom = atomWithStorage<string>('storeActiveVendorFilter', 'All', sessionJSONStorage);
export const storeViewModeAtom = atomWithStorage<'grid' | 'gallery' | 'list'>('storeViewMode', 'grid', sessionJSONStorage);
export const storeVendorOptionsAtom = atom((get) => {
  const inventory = get(storeInventoryAtom);
  const detected = new Set<string>();
  inventory.forEach(item => {
    const d = item.data || {};
    // Only detect vendors for available items
    if (d.status === 'Available') {
      const rawId = d.vendor_id || d.vendorId || item.label || d.itemId || d.item_id || d.tag_id || '';
      const prefixId = (typeof rawId === 'string' && rawId.length >= 2) ? rawId.substring(0, 2).toUpperCase() : '';
      if (prefixId) detected.add(prefixId);
    }
  });
  return ['All', ...Array.from(detected).sort()];
});

export const filtersPanelOpenAtom = atom<boolean>(false);
export const workbookSelectedItemsAtom = atom<Set<string>>(new Set<string>());
export const workbookActiveTabAtom = atomWithStorage<'inventory' | 'archive' | 'finance' | 'production' | 'logistics' | 'database'>('workbookActiveTab', 'inventory', sessionJSONStorage);
export const workbookViewModeAtom = atomWithStorage<'table' | 'gallery' | 'kanban'>('workbookViewMode', 'table', sessionJSONStorage);
export const workbookDensityAtom = atomWithStorage<'compact' | 'comfortable'>('workbookDensity', 'compact', sessionJSONStorage);
export const workbookMetricScopeAtom = atom<'all' | 'filtered'>('all');
export const workbookAtom = atom(null as any);
export const workbookActiveSheetAtom = atom<string>('');
export const workbookDataAtom = atom<{ data: any[], sheetName: string }[]>([]);
export const workbookPropertiesDataAtom = atom<{ sheetName: string, data: any[] }[]>([]); // For -v* sheets
export const workbookShippingLogsAtom = atom<{ sheetName: string, data: any[] }[]>([]); // For -TRK* sheets
export const workbookBookVDataAtom = atom(null as any);

export const workbookLogDataAtom = atom([] as any[]);
export const workbookProductionDataAtom = atom([] as any[]);
export const workbookSuppliesDataAtom = atom([] as any[]);
export const workbookCratesFileDataAtom = atom([] as any[]);
export const workbookPayLogDataAtom = atom([] as any[]);

export const financeDataAtom = atom([] as any[]);
export const logisticsDataAtom = atom([] as any[]);

/** True until the first inventory batch arrives from DataSyncProvider.
 *  Modules can use this instead of local isLoading state for initial skeletons. */
export const isSyncingAtom = atom<boolean>(true);


export const shippingViewModeAtom = atom<'warehouse' | 'truck'>('warehouse');
export const shippingCameraViewAtom = atom<CameraView>('perspective');
export const shippingTruckDimsAtom = atom({ length: 13.6, width: 2.45, height: 2.7 });
export const WAREHOUSE_DIMS = atom({ width: 10, depth: 30 });
export const truckMaxWeightAtom = atom(24000); // kg


export const shippingCratesAtom = atom([] as Crate[]);
export const selectedCrateIdAtom = atom(null as string | null);
export const isShippingSidebarCollapsedAtom = atom(false);
export const areCrateInfoLabelsVisibleAtom = atom(true);
export const triggerWarehouseOrganizationAtom = atom(0);
export const truckViewSelectedWarehouseCrateIdAtom = atom(null as string | null);
export const tempCratePositionAtom = atom(null as { x: number; y: number; z: number } | null);
export const shippingSelectedInventoryItemIdsAtom = atom([] as (number | string)[]);

export const workbookShippingCratesAtom = atom([] as Crate[]);
export const workbookSelectedCrateIdAtom = atom(null as string | null);
export const workbookShippingViewModeAtom = atom<'warehouse' | 'truck'>('warehouse');
export const workbookShippingCameraViewAtom = atom<CameraView>('perspective');
export const workbookIsShippingSidebarCollapsedAtom = atom(false);
export const workbookAreCrateInfoLabelsVisibleAtom = atom(true);
export const workbookTriggerWarehouseOrganizationAtom = atom(0);
export const workbookTruckViewSelectedWarehouseCrateIdAtom = atom(null as string | null);
export const workbookTempCratePositionAtom = atom(null as { x: number; y: number; z: number } | null);
export const workbookCratesVersionAtom = atom(0);


export type Notification = {
  id: number;
  type: 'success' | 'error' | 'warning' | 'notice' | 'loading';
  message: string;
};
export const notificationsAtom = atom<Notification[]>([]);

// Top-bar deployable panel states
export const isInventoryVendorFilterOpenAtom = atomWithStorage<boolean>('invVendorFilter', false, sessionJSONStorage);
export const inventoryVendorFilterAtom = atomWithStorage<string[]>('inventoryVendorFilter', ['All'], sessionJSONStorage);
export const isInventorySmartFiltersOpenAtom = atomWithStorage<boolean>('invSmartFilters', false, sessionJSONStorage);
export const isInventoryFiltersPanelOpenAtom = atomWithStorage<boolean>('invFiltersPanel', false, sessionJSONStorage);
export const isInventoryStatusFilterOpenAtom = atomWithStorage<boolean>('invStatusFilter', false, sessionJSONStorage);
export const isPaymentsSearchOpenAtom = atom<boolean>(false);
export const isPaymentsDestFilterOpenAtom = atom<boolean>(false);
export const isPaymentsDispFilterOpenAtom = atom<boolean>(false);
export const isPaymentsAddPanelOpenAtom = atom<boolean>(false);
export const isPaymentsDetailOpenAtom = atomWithStorage<boolean>('paymentsDetail', false, sessionJSONStorage);
export const paymentsSearchTermAtom = atom<string>('');
export const isStoreBagOpenAtom = atom<boolean>(false);
export const controlPanelAtom = atomWithStorage<'users' | 'db' | 'store'>('controlPanel', 'users', sessionJSONStorage);

// Process Module Atoms
export const processActiveTabAtom = atom<'workspace' | 'vault' | 'batch'>('workspace');
export const processToolAtom = atom<'move' | 'mask' | 'point'>('move');
export const processShowTerminalAtom = atom<boolean>(false);
export const processShowVaultAtom = atom<boolean>(false);
export const processShowBatchListAtom = atom<boolean>(false);
export const processTriggerAnalyzeAtom = atom<number>(0);
export const processTriggerBatchAtom = atom<number>(0);
export const processActiveStepLabelAtom = atom<string>('ENGINE READY');
export const processIsProcessingAtom = atom<boolean>(false);
export const processLogsAtom = atom<{ id: string, msg: string, time: string, type: 'info' | 'error' | 'success' | 'warn' }[]>([]);
// Inventory Artifact Atom
export type InventoryArtifactConfig = {
  isOpen: boolean;
  itemIds: (string | number)[];
  title?: string;
  viewMode?: 'modal' | 'sidebar' | 'embedded';
  displayMode?: 'list' | 'grid' | 'gallery';
};
export const inventoryArtifactConfigAtom = atom<InventoryArtifactConfig>({
  isOpen: false,
  itemIds: [],
  title: 'Inventory Artifact',
  viewMode: 'modal',
  displayMode: 'gallery'
});

// Payments Artifact Atom
export type PaymentsArtifactConfig = {
  isOpen: boolean;
  vendor?: string;
  date?: string;
  itemIds?: (string | number)[];
  paymentIds?: string[];
  paymentType?: string;
  destination?: string;
  status?: string;
  title?: string;
};
export const paymentsArtifactConfigAtom = atom<PaymentsArtifactConfig>({
  isOpen: false,
  title: 'Payments Artifact',
});

// Viewer & Artifact Atoms
export const viewerSearchQueryAtom = atomWithStorage<string>('viewerSearchQuery', '', sessionJSONStorage);
export const tagIdAtom = atom<string | null, [string | null], void>(
  typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('tagid') || new URLSearchParams(window.location.search).get('tagID')) : null, 
  (get, set, update) => set(tagIdAtom, update)
);
export const sentTruckIdAtom = atom<string | null>(
  typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('truckid') || new URLSearchParams(window.location.search).get('manifestid')) : null
);

const getInitialUniversalView = (): 'app' | 'tag' | 'viewer' | 'truck' => {
  if (typeof window === 'undefined') return 'app';
  const params = new URLSearchParams(window.location.search);
  if (params.get('truckid') || params.get('manifestid')) return 'truck';
  if (params.get('tagid') || params.get('tagID')) return 'tag';
  if (params.get('viewer') === 'true' || window.location.hash.includes('viewer')) return 'viewer';
  return 'app';
};
export const universalViewAtom = atom<'app' | 'tag' | 'viewer' | 'truck', ['app' | 'tag' | 'viewer' | 'truck'], void>(getInitialUniversalView(), (get, set, update) => set(universalViewAtom, update));

// Packing Module Atoms
export const packingViewModeAtom = atomWithStorage<'grid' | 'list'>('packingViewMode', 'list');
export const packingVendorFilterAtom = atomWithStorage<string | null>('packingVendorFilter', null);
export const packingLabelSizeAtom = atomWithStorage<'40x30' | '50x30' | '50x50' | '50x80'>('packingLabelSize', '50x30');
export const packingSortKeyAtom = atomWithStorage<'Date' | 'Status' | 'Vendor' | '#'>('packingSortKey', 'Date');
export const packingSortOrderAtom = atomWithStorage<'asc' | 'desc'>('packingSortOrder', 'asc');
export const packingSelectedIdsAtom = atomWithStorage<Set<string>>('packingSelectedIds', new Set<string>(), {
  getItem: (key, initialValue) => {
    const saved = localStorage.getItem(key);
    try {
      return saved ? new Set(JSON.parse(saved) as string[]) : initialValue;
    } catch {
      return initialValue;
    }
  },
  setItem: (key, value) => {
    localStorage.setItem(key, JSON.stringify(Array.from(value)));
  },
  removeItem: (key) => {
    localStorage.removeItem(key);
  },
});

export interface CrateSeparator {
    id: string;
    y: number; // height in cm
    label?: string;
}

export interface PackingItemPosition {
    x: number;
    y: number;
    z: number;
    rotation: number;
    isFlipped: boolean;
}

export const crateSeparatorsAtom = atomWithStorage<Record<string, CrateSeparator[]>>('crateSeparators', {});
export const crateItemPositionsAtom = atomWithStorage<Record<string, Record<string, PackingItemPosition>>>('crateItemPositions', {});

export const isPackingPrintWizardOpenAtom = atom<boolean>(false);
export const packingExportPDFTriggerAtom = atom<number>(0);
export const packingExportXLSXTriggerAtom = atom<number>(0);
export const packingExportJSONTriggerAtom = atom<number>(0);
export const inventoryExportSelectedXLSXTriggerAtom = atom<number>(0);
export const isPackingFiltersOpenAtom = atom<boolean>(false);
export const isPackingNFCWizardOpenAtom = atom<boolean>(false);
export const isPackingCrateWizardOpenAtom = atom<boolean>(false);
export const isCratePackingManagerOpenAtom = atom<boolean>(false);
export const packingManagerTargetCrateIdAtom = nullableAtom<string>();
export const isPaymentWizardOpenAtom = atom<boolean>(false);

// Trucking Module Atoms
export const truckReadyTriggerAtom = atom<number>(0); // increment to fire Ready Truck workflow
export const truckIsBusyAtom = atom<boolean>(false);  // true while handleReadyTruck is running
export const truckViewModeAtom = atom<'top' | 'side' | 'iso'>('top'); // trailer view: top-down, lateral, or iso
export const truckIsCompactAtom = atom<boolean>(false);       // compact dock/info panels
export const truckShowSaveDraftAtom = atom<boolean>(false);   // open Save Draft modal
export const truckShowOpenDraftAtom = atom<boolean>(false);   // open Load Drafts modal
export const truckShowExportModalAtom = atom<boolean>(false); // open Exportation wizard
export const truckShowReadyWizardAtom = atom<boolean>(false);   // open Ready Truck wizard
export const truckTopBarStateAtom = atom<'crates' | 'trailers' | 'deployed'>('crates'); // toggle between loading, history, and deployed crates
export const truckShowPanelsAtom = atomWithStorage('truck_show_panels', true); // SHOW or HIDE all controls panels
export const truckDockIsCompactAtom = atomWithStorage('truck_dock_is_compact', false);
export const truckStatsIsCompactAtom = atomWithStorage('truck_stats_is_compact', false);

export const logisticsDocsAtom = atom<any[]>([]);
export const truckingPositionsAtom = atomWithStorage<Record<string, any>>('truckingPositions', {});
export const truckingSelectedIdAtom = nullableAtom<string>();
export const truckingReadyFieldsAtom = atomWithStorage<any>('truckingReadyFields', {
    manifestId: '',
    tractorNumber: '',
    trailerNumber: '',
    sealNumber: '',
    driverName: '',
    truckPlates: '',
    trailerPlates: '',
    carrier: '',
    senders: ['ONYX CORE'],
    packingItems: [],
    destination: '326',
    notes: ''
});
// NOTE: this atom, and several others, resolve to jotai's READ-ONLY Atom<T>
// rather than PrimitiveAtom<T>, which makes every write against them fail with
// "this expression is not callable". The cause is not the declaration: tsconfig
// leaves `strict` unset, so strictNullChecks is off, and null then satisfies the
// `atom(read: Read<Value>)` overload's function parameter. Narrowing the value
// type here does not help; enabling strictNullChecks would, and is its own
// project.
export const truckingRecalledShipmentAtom = nullableAtom<any>();
export const truckingZoomAtom = atom<number>(1);

// Derived Trucking Stats
export const truckingAllCratesAtom = atom((get) => {
    const docs = get(logisticsDocsAtom);
    const recalled = get(truckingRecalledShipmentAtom);
    const live = docs.filter(d => {
        const s = (d.status || '').toLowerCase().trim();
        return ['packed', 'partial', 'in transit', 'deployed'].includes(s);
    });
    
    if (recalled) {
        const payload = typeof recalled.payload === 'string' ? JSON.parse(recalled.payload) : recalled.payload;
        const recalledCrates = (payload?.crates || []).filter((rc: any) => !live.some(l => l.id === rc.id));
        const virtual = recalledCrates.map((rc: any) => ({
            id: rc.id,
            type: rc.h > 40 ? 'crate' : 'pallet',
            status: 'In Transit',
            width_cm: rc.w,
            length_cm: rc.l,
            height_cm: rc.h,
            inventory_ids: (rc.items || []).map((i: any) => `${i.itemId}:${i.qty}`).join(','),
            description: `RECALLED: ${rc.label || rc.id}`,
            isVirtual: true
        }));
        return [...live, ...virtual];
    }
    return live;
});

export const truckingDockCratesAtom = atom((get) => {
    const all = get(truckingAllCratesAtom);
    const pos = get(truckingPositionsAtom);
    return all.filter(c => !pos[c.id] && !c.parent_id && ['packed', 'partial'].includes((c.status || '').toLowerCase().trim()));
});

export const truckingTruckCratesAtom = atom((get) => {
    const all = get(truckingAllCratesAtom);
    const pos = get(truckingPositionsAtom);
    return all.filter(c => !!pos[c.id]);
});

export const truckingTotalWeightAtom = atom((get) => {
    const truckCrates = get(truckingTruckCratesAtom);
    const allInventory = get(inventoryAtom);
    const allCrates = get(truckingAllCratesAtom);
    // We need to import computeCrateWeight or move it to a shared place. 
    // Since it's in TruckingModule, we might have a circular dependency if we import it here.
    // For now, let's just use a simplified version or assume it's passed.
    // Actually, let's move computeCrateWeight to utils.tsx or a new shared file.
    return truckCrates.reduce((s, c) => s + (c.weight_kg || 0), 0); 
});

export const TRUCK_L_CM = 1615;
export const TRUCK_W_CM = 244;

export const truckingFloorPctAtom = atom((get) => {
    const truckCrates = get(truckingTruckCratesAtom);
    const pos = get(truckingPositionsAtom);
    const totalArea = truckCrates.reduce((s, c) => {
        const p = pos[c.id];
        if (!p) return s;
        return s + (c.width_cm * c.length_cm);
    }, 0);
    return Math.min(100, Math.round((totalArea / (TRUCK_L_CM * TRUCK_W_CM)) * 100));
});

export const onyxRequestSendAtom = atom(0);

export const isBatchWizardOpenAtom = atom<boolean>(false);
export const batchWizardItemsAtom = atom<any[]>([]);

/**
 * A hand-off into the Catalog Hub, set together with batchWizardItemsAtom and
 * isBatchWizardOpenAtom by a screen that sends the hub items to work on
 * (Batch Create, after its rows are inserted). The hub reads it once when it
 * opens: `processes` become its ticked processes, `donor` adds Write From
 * Similar for the items without a photo, and `autoRun` starts the run as
 * soon as the items are in the engine, so review and save happen in the hub
 * with its usual flow. Cleared by the hub; null means open as usual.
 */
export interface CatalogHubHandoff {
  processes: CatalogProcess['id'][];
  donor: boolean;
  autoRun: boolean;
}
export const batchWizardHandoffAtom = atom(null as CatalogHubHandoff | null);

// PicoBridge & OnyxChan State
export interface PicoDevice {
  id: string;
  name: string;
  role: 'ADMIN' | 'SCANNER' | 'DISPLAY' | 'ROBOT';
  status: 'online' | 'offline';
  lastSeen: string;
  hardware: string;
}

export const picoDevicesAtom = atomWithStorage<Record<string, PicoDevice>>('picoDevices', {
  'onyxchan-01': {
    id: 'onyxchan-01',
    name: 'OnyxChan (StackChan)',
    role: 'ROBOT',
    status: 'offline',
    lastSeen: new Date().toISOString(),
    hardware: 'M5Stack CoreS3'
  }
});
export const activePicoDeviceAtom = atom<string | null>('onyxchan-01');
export const picoRemoteCommandAtom = nullableAtom<{deviceId: string, command: string, payload: any}>();

// Defaults ON while the 826 season is still empty: with it off, "hide archive"
// correctly resolves to an empty list and the app looks broken on a fresh browser.
// Flip back to false once inventory_826/finance_826 carry real data.
/** Whether the inventory tool group is disclosed. It gates the tool buttons
 *  AND the bars they deploy, so collapsing the group hides View/Filter/Search
 *  without clearing which of them were open — reopening restores exactly what
 *  was on screen. */
export const inventoryToolsOpenAtom = atomWithStorage<boolean>('inventoryToolsOpen', false);
/** Inventory island: the Actions group (Add, Select, Export) is deployed to the right of the face. */
export const inventoryActionsOpenAtom = atomWithStorage<boolean>('inventoryActionsOpen', false);

export const isArchiveVisibleAtom = atomWithStorage<boolean>('isArchiveVisible', true);

/** Per-season visibility, replacing the single archive boolean. All three
 *  default to visible, which is what isArchiveVisible=true used to mean. */
export type WorkbookVisibility = { v825: boolean; v326: boolean; v826: boolean };
export const visibleWorkbooksAtom = atomWithStorage<WorkbookVisibility>(
    'visibleWorkbooks_v1',
    { v825: true, v326: true, v826: true }
);
/** The inventory rows in the workbooks toggled ON (825 / 326 / 826), hidden rows left out: what the Vendor, Type and
 *  Colour filters build their options from, so they only offer what the list can show. */
export const visibleInventoryAtom = atom((get) => {
    const vis = get(visibleWorkbooksAtom);
    return get(inventoryAtom).filter((r: any) => {
        const d = r?.data || r;
        return d && !d.is_hidden && vis[rowWorkbook(d)] !== false;
    });
});
/** Vendor prefixes present in the visible workbooks. */
export const visibleVendorsAtom = atom((get) => {
    const found = new Set<string>();
    for (const i of get(visibleInventoryAtom)) { const v = i.data?.itemId?.split('-')[0]; if (v) found.add(v); }
    return Array.from(found).sort();
});
/**
 * Smart-filter bars, split from the single "Tags" disclosure so each one is
 * deployable on its own — the earlier version had one toggle unfolding both
 * hierarchies at once, which is exactly the "everything on screen together"
 * failure this rework exists to undo. Appended here rather than placed beside
 * isInventorySmartFiltersOpenAtom/inventoryTypeShapeFilterAtom above: those two
 * still back UnifiedInventoryView.tsx's existing import and the old Tags
 * button wiring, both owned by other in-flight edits, so this file only adds.
 *
 * Material -> Colour defaults OPEN: the user named it the MAIN filter, so it
 * should be visible the moment the Tags group is disclosed, without an extra
 * click to drill in. Shape defaults CLOSED — it is the sub filter, deployed
 * on request, same as every other panel behind the Tools disclosure.
 */
export const isInventoryMaterialColorFilterOpenAtom = atomWithStorage<boolean>('invMaterialColorFilterOpen', true, sessionJSONStorage);
export const isInventoryShapeFilterOpenAtom = atomWithStorage<boolean>('invShapeFilterOpen', false, sessionJSONStorage);
/** Selection for the geometry-headed Shape bar. Same flat-Set encoding as
 *  inventoryTypeShapeFilterAtom above ("Box", "Box>Round Bowl") but a
 *  separate atom rather than a repurposing of that one: the old atom's name
 *  and its still-live consumer in UnifiedInventoryView.tsx both say "type",
 *  and silently changing what it means under an unchanged name is the kind
 *  of drift that produces a filter that looks like it does one thing and
 *  quietly does another. */
/** Which enrichment stages an item must carry. Keys from lib/aiContent
 *  ('enriched' | 'vision' | 'copy' | 'cutout' | 'none'), OR-ed together. */
export const inventoryContentFilterAtom = atomWithStorage<string[]>('inventoryContentFilter', [], sessionJSONStorage);
export const isInventoryContentFilterOpenAtom = atomWithStorage<boolean>('invContentFilterOpen', false, sessionJSONStorage);

export const inventoryShapeFilterAtom = atomWithStorage<string[]>('inventoryShapeFilter', [], sessionJSONStorage);

/** How many inventory filters are applied (the Filters count and the dot on the island's Filter tool). */
export const inventoryActiveFilterCountAtom = atom((get) => {
    const vendorSel = get(inventoryVendorFilterAtom);
    return (get(inventoryStatusFilterAtom) !== 'All' ? 1 : 0)
        + (get(inventoryContentFilterAtom) || []).length
        + (vendorSel.includes('All') ? 0 : vendorSel.length)
        + (get(inventoryShapeFilterAtom) || []).length
        + (get(inventoryMaterialColorFilterAtom) || []).length
        + (get(inventoryHexRangeAtom) ? 1 : 0);
});

// ── Packaging Studio Atoms ────────────────────────────────────────────────────
export const isPackagingStudioOpenAtom = atom<boolean>(false);
export const packagingStudioStagedItemsAtom = atom<any[]>([]);
export const packagingStudioInitialSpecAtom = atom<any | null>(null);
