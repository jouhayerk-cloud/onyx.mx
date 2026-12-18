import { useAtom, useAtomValue, useSetAtom } from 'jotai/react';
import { SeasonToggles } from './SeasonToggles';
import type { InventoryItemData } from '../../lib/Types';
// Navigation Modernization - Atomic Sync Force
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
    activeViewAtom,
    inventoryAtom,
    inventoryActiveFilterAtom,
    inventorySearchTermAtom,
    TOP_BAR_SEARCH_ATOM,
    inventoryStatusFilterAtom,
    showFinancialsAtom,
    dashboardStatusFilterAtom,
    dashboardSearchTermAtom,
    userAtom,
    isDetailsPanelOpenAtom,
    SelectedItemDataAtom,
    TrafficLightStatus,
    logisticsSubTabAtom,
    financeSubTabAtom,
    uploadItemDataAtom,
    shippingCameraViewAtom,
    shippingCratesAtom,
    shippingTruckDimsAtom,
    truckMaxWeightAtom,
    shippingViewModeAtom,
    sidebarStateAtom,
    triggerWarehouseOrganizationAtom,
    exchangeRateAtom,
    InventoryVersionAtom,
    inventoryViewModeAtom,
    filteredInventoryCountAtom,
    filteredInventoryTotalQtyAtom,
    filteredInventoryTotalValueAtom,
    filteredInventoryIdsAtom,
    inventoryArtifactConfigAtom,
    financeDataAtom,
    isUploadWizardOpenAtom,
    languageAtom,
    themeAtom,
    performanceModeAtom,
    paymentsOverviewModeAtom,
    paymentDestinationFilterAtom,
    liveExchangeRateAtom,
    currencyModeAtom,
    logisticsDataAtom,
    storeSearchTermAtom,
    storeActiveVendorFilterAtom,
    storeViewModeAtom,
    storeVendorOptionsAtom,
    storeShoppingBagAtom,
    isStoreBagOpenAtom,
    activeVendorsAtom,
    inventoryVendorFilterAtom,
    isInventoryVendorFilterOpenAtom,
    isInventoryFiltersPanelOpenAtom,
    isInventoryViewSliderOpenAtom,
    isInventorySelectionModeAtom,
    selectedInventoryIdsAtom,
    inventoryViewSliderAtom,
    isInventorySearchOpenAtom,
    isInventorySortMenuOpenAtom,
    inventoryExportSelectedXLSXTriggerAtom,
    financeSearchTermAtom,
    paymentVendorFilterAtom,
    isPaymentVendorFilterOpenAtom,
    isPaymentDestinationFilterOpenAtom,
    paymentCategoryFilterAtom,
    isPaymentCategoryFilterOpenAtom,
    PaymentCategory,
    paymentFilterBarModeAtom,
    processActiveTabAtom,
    packingViewModeAtom,
    packingVendorFilterAtom,
    packingLabelSizeAtom,
    isPackingPrintWizardOpenAtom,
    packingExportPDFTriggerAtom,
    packingExportXLSXTriggerAtom,
    packingExportJSONTriggerAtom,
    isPackingFiltersOpenAtom,
    isPackingNFCWizardOpenAtom,
    truckReadyTriggerAtom,
    truckIsBusyAtom,
    truckViewModeAtom,
    truckShowSaveDraftAtom,
    truckShowOpenDraftAtom,
    truckShowExportModalAtom,
    truckShowReadyWizardAtom,
    truckShowPanelsAtom,
    packingSelectedIdsAtom,
    isStudioSettingsOpenAtom,
    isPaymentsSearchOpenAtom,
    isPaymentFiltersOpenAtom,
    isPaymentActionPanelOpenAtom,
    isPaymentUpcomingOpenAtom,
    isPaymentWizardOpenAtom,
    isCrateCreationModalOpenAtom,
    isBotOrbOpenAtom,
    sentTruckIdAtom,
    onyxApiKeyAtom,
    isWarehouseSelectionModeAtom,
    warehouseSelectedIdsAtom,
    showWarehouseExportWizardAtom,
    visibleWorkbooksAtom,
    inventoryToolsOpenAtom,
    isInventorySmartFiltersOpenAtom
} from '../../lib/atoms';
import { isAiProcessingEnabledAtom } from '../../lib/atoms';
import { WORKBOOK_IDS, type WorkbookId } from '../../lib/seasons';
// Consolidated imports to prevent duplicates

const OnyxBar: React.FC = () => null;

import { vendors , DEFAULT_EXCHANGE_RATE, SCRIPT_URL, BOOK826_SHEET_URL} from '../../lib/consts';
import { missingShopifyFields, SHOPIFY_REQUIRED_FIELDS, type ShopifyField } from '../../lib/aiContent';
import { calculateCodesAndPrices, normalizeInventoryData, collectAllImages, collectExportImages, getProductCategoryAndType, hasWord, foldText, isAllowedProductType, formatProductTitle, normalizeBrandTerms, formatDimensionsImperial, formatWeightImperial, formatDimensionsMetricOnly, formatDimensionsImperialOnly, formatWeightMetricOnly, formatWeightImperialOnly, getStatusClass, getCleanImageUrl, toDriveDownloadUrl, syncAllCalculatedFieldsToDB, scriptBody, fetchScriptWithTimeout } from '../../lib/utils';
import { getDynamicCrateIdComponents } from '../../lib/crateNaming';
import { getStoneStyleColors, generateFallbackMarketingHtml, ALLOWED_SHOPIFY_COLORS } from '../../lib/colorExtractor';
import { lookupCanonicalColors } from '../../lib/colorVocabulary';
import { inventoryStatusSetsAtom } from '../../lib/inventoryStatusAtom';
import { destinationsConfig } from '../../lib/paymentConfig';
import { useTranslation, useLogout, useDatabase } from '../../lib/hooks';

import { CameraView } from '../../lib/Types';
import type { Fill } from 'exceljs';
import { getStatusColor, getCategoryColor, getVendorColor, getContrastColor, EXCEL_STYLES } from '../../lib/excelStyles';
import { sanitizeExcelRow } from '../../lib/xlsxUtils';
import { sanitizeWorkbookForExcel, cleanExcelUrl, XLSX_MIME } from '../../lib/excelSafe';
import { OnyxLogo, OnyxMiniLogo } from '../../components/OnyxLogo';
import toast from '../onyxIsland/notify/toast';
import userIcons from '../../components/userIcons';
import { supabase } from '../../lib/supabase';
import { syncSelect, SYNC_PAGE_SIZE, INVENTORY_SYNC_COLUMNS } from '../../lib/database';

import {
    ArrowUpDown, ArrowUp, ArrowDown, Share2, Copy, ExternalLink, Layout, ShoppingBag,
    CreditCard, Truck, Upload, Shield, Search, RefreshCw, LogOut, LayoutGrid, 
    LayoutDashboard, List, Bookmark, Sun, Moon, Layers, Camera, Zap, Settings, 
    Download, DownloadCloud, Filter, ArrowUpRight, Check, X, ChevronRight, 
    ChevronLeft, Plus, Trash2, Grid, FileText, Database, Calendar, DollarSign, 
    Globe, Languages, Cpu, Clock, ArrowRight, Lock, Unlock, Printer,
    Landmark, Wallet, Play, Store, Package, MapPin, LayoutList,
    Target, Library, FolderKanban, FileJson, FileSpreadsheet, Nfc, ListFilter,
    Grid3x3, PanelTop, PanelTopClose, FolderOpen, Save, SlidersHorizontal, Archive,
    PackagePlus, Boxes, PackageOpen, History, Bot, Brain, Hourglass, SquareLibrary, Activity, FolderUp, DatabaseBackup, CloudUpload,
    Wrench, ClipboardClock, LayoutTemplate, Tag, Pointer, QrCode, Table,
    PanelLeftOpen
} from 'lucide-react';

// ⚡ Dynamic import — themes-assets.ts is 878KB of base64 images.
// Loading it asynchronously prevents it from blocking the initial JS parse.
// The swatch images are non-critical (shown in the settings sidebar only).

import { ShoppingBagDrawer } from '../store/ShoppingBagDrawer';
import { tr } from '../../lib/i18n';
import { IslandBand } from '../onyxIsland/IslandBand';
import { ArchivedBar, ArchivedReadout } from '../archived/ArchivedChrome';
import { ArchivedToolsRegistrar } from '../archived/archivedTools';
import { InventoryToolsRegistrar } from './inventoryTools';
import { islandCommandsEnabledAtom, useRegisterTools } from '../../lib/toolRegistry';
import { pushNotification } from '../onyxIsland/notify/store';
import { StoreToolsRegistrar } from '../store/storeTools';
import { FinanceToolsRegistrar } from '../finance/financeTools';
import { LogisticsToolsRegistrar, logisticsReadout } from '../logistics/logisticsTools';
import { PackingToolsRegistrar } from '../logistics/packingTools';
import { ProcessToolsRegistrar } from '../process/processTools';
import { UploadToolsRegistrar } from '../upload/uploadTools';
import { ControlToolsRegistrar } from '../control/controlTools';
import { MiscViewToolsRouter } from './miscViewTools';
import { PrintToolsRegistrar } from '../print/printTools';
import { ONYX_MESH_TOPOLOGY } from '../../lib/network/localMeshMap';
import { trackDocumentJob, saveExportFile } from '../print/jobTracking';
import { isWorkbookV3Item, isWorkbookV3LedgerEntry } from '../workbook/workbookV3';

// logisticsReadout() is a hook (it reads the crate atoms): one small component per side keeps it unconditional
const LogisticsReadoutSide: React.FC<{ side: 'left' | 'right' }> = ({ side }) => <>{logisticsReadout()[side]}</>;

declare const __APP_VERSION__: string;

// ---------------------------------------------------------------------------
// Shopify colour normalisation (Matrixify import safety)
//
// 'Metafield: shopify.color-pattern' is a list.metaobject_reference, so
// Matrixify rejects any row whose value is not one of the store's approved
// colour metaobjects. In the 142-product file sent to Rare Earth Gallery, 26
// products carried values that cannot exist as metaobjects -- "Green Talan"
// (15), "Pink Zebra" (3), "green talan/black" (2), "Tehuacan Amber",
// "Pink Serpentine", "ICE", "BLUE", "eMPEROR", "Multicolor" -- because the
// export passed the manually entered workbook value or the AI's generated
// value straight through without validating it.
//
// generatedType is already run through isAllowedProductType() before it
// reaches the sheet, precisely because an unvalidated value broke an earlier
// import on a different column. Colour now gets the same treatment.
// ---------------------------------------------------------------------------

// Derived locally from ALLOWED_SHOPIFY_COLORS rather than importing the
// ShopifyColor alias, so this file depends on one exported symbol only.
type AllowedShopifyColor = typeof ALLOWED_SHOPIFY_COLORS[number];

// PROVISIONAL -- stone variety -> approved colours.
//
// These keys are stone varieties, not colours, so they can never be written to
// the colour-pattern metafield as they stand. The colour sets below are our own
// reading of each stone and have NOT been confirmed by the client. Stefi
// Helfand at Rare Earth Gallery has been asked to confirm the mappings; revise
// this table when she answers, and treat any value here as a placeholder until
// then.
/**
 * What a stone variety looks like, for values colorVocabulary does not cover.
 *
 * Only BASE varieties belong here. A qualified name resolves by composition --
 * "Pink Zebra" is the colour Pink plus what Zebra looks like -- so a composite
 * entry would only be another place for the two to disagree. That is not
 * theoretical: the old 'pink zebra' entry said Pink/Cream/Brown while 'zebra'
 * said black and white, and the composite silently won.
 *
 * Palettes are ordered by how apparent the colour is, because the export keeps
 * only the first MAX_SHOPIFY_COLORS of them.
 */
const STONE_VARIETY_COLORS: Record<string, AllowedShopifyColor[]> = {
    'talan': ['Green', 'Brown', 'Tan'],
    // Black and white striped onyx. It does not carry brown, whatever a
    // qualifier in front of it may add.
    'zebra': ['Black', 'White'],
    'amber': ['Orange', 'Yellow', 'Brown'],
    // "Ambar" is the Spanish spelling and it is what staff actually type.
    // normalizeBrandTerms corrects it for the description and the title but is
    // deliberately not applied to the colour column, so it is matched as stored.
    'ambar': ['Orange', 'Yellow', 'Brown'],
    'emperor': ['Brown', 'Gray', 'Cream'],
    'ice': ['Clear', 'White', 'Gray'],
    'pearlescent': ['Iridescent', 'White', 'Cream'],
    'nacar': ['Iridescent', 'White', 'Cream'],
    'cristaline': ['Clear', 'White'],
    'galaxy': ['Black', 'Gray', 'Multicolor'],
    // Season 826 vocabulary, entered ahead of the stock so the first item to
    // arrive exports correctly instead of falling through to a guess. Revise
    // these against the real stone when it lands.
    'cloud': ['White', 'Gray', 'Cream'],
    'cosmic': ['Black', 'Gray', 'Multicolor'],
    // Querétaro is a place, but unlike Tehuacán its stone reads one way, so it
    // carries a palette rather than deferring to a qualifier.
    'queretaro': ['Green', 'Brown'],
};

/**
 * Variety words that do not determine a colour, so the qualifier beside them
 * has to. Two kinds end up here.
 *
 * PATTERNS. "Serpentine" names the serpent-like striping and is an umbrella
 * over several colour families: Aqua Serpentine is a tan-brown-yellow onyx with
 * one large aqua vein that gives it its name, while Pink Serpentine is mainly
 * pink with fine black, white and yellow veins. Nothing about the word predicts
 * either. "Zebra" is the exception that stays in the table above -- also a
 * pattern, but always black and white.
 *
 * PLACES. Varieties named after WHERE the stone is quarried. They are real variety
 * names and must be recognised as such, but the place alone does not say what
 * the stone looks like: Tehuacán ships white, amber, grey, green and mint. So
 * these resolve to nothing on their own and let the qualifier decide --
 * "Guatemala Zebra" is black and white -- while a bare one has to be settled by
 * a person, the way bare "Tehuacan" was settled as White.
 *
 * A place only belongs here when its stone genuinely varies. Querétaro is also
 * a place but reads green and brown consistently, so it sits in the table above
 * with a palette of its own.
 */
const COLOURLESS_VARIETIES = ['tehuacan', 'guatemala', 'serpentine'];

// Longest key first, so a longer variety name is never shadowed by a shorter
// one it happens to contain.
const STONE_VARIETY_KEYS = Object.keys(STONE_VARIETY_COLORS).sort((a, b) => b.length - a.length);

// The client asked for "the 2-3 most apparent colours".
const MAX_SHOPIFY_COLORS = 3;

// Case-insensitive match that emits the approved list's own casing, so "BLUE"
// becomes "Blue" and "white" becomes "White" instead of being dropped.
//
// SETTLED: the client's colour-options file spells one value "Mulicolor",
// missing the t. That is a typo in the file, not the name of their metaobject,
// which is spelled correctly -- confirmed by Ramses. We emit "Multicolor"
// exactly as ALLOWED_SHOPIFY_COLORS spells it, and there is no substitution
// anywhere between this list and the sheet.
const canonicalShopifyColor = (token: string): AllowedShopifyColor | null => {
    const needle = String(token || '').trim().toLowerCase();
    if (!needle) return null;
    return ALLOWED_SHOPIFY_COLORS.find(c => c.toLowerCase() === needle) || null;
};

const matchStoneVariety = (token: string): string | null => {
    const needle = String(token || '').trim().toLowerCase();
    if (!needle) return null;
    return STONE_VARIETY_KEYS.find(key => needle === key || needle.includes(key))
        || COLOURLESS_VARIETIES.find(key => needle === key || needle.includes(key))
        || null;
};

// Splits on commas and semicolons, then on slashes -- but only where the slash
// is actually a separator. "Turquoise/Aqua" is itself one of the approved
// colours, so a segment that already canonicalises is never split further;
// splitting it blindly would turn a perfectly valid value into nothing.
const splitColorTokens = (raw: string): string[] => {
    const tokens: string[] = [];
    // Always try the widest thing that resolves before breaking it up, at each
    // level. "Turquoise/Aqua" and "Rose Gold" are single approved colours that
    // contain a separator, so splitting them blindly turns a valid value into
    // nothing.
    const push = (segment: string, depth: number) => {
        const t = segment.trim();
        if (!t) return;
        if (canonicalShopifyColor(t) || matchStoneVariety(t) === t.toLowerCase()) {
            tokens.push(t);
            return;
        }
        if (depth === 0) { t.split('/').forEach(x => push(x, 1)); return; }
        // Last resort: words. This is what lets a qualified name compose --
        // "Pink Zebra" becomes Pink plus Zebra's own palette, and a variety that
        // arrives next season resolves the moment its base name is in the table
        // above, without an entry per qualifier.
        const words = t.split(/\s+/);
        if (words.length > 1) { words.forEach(w => push(w, 2)); return; }
        tokens.push(t);
    };
    String(raw || '').split(/[,;]+/).forEach(part => push(part, 0));
    return tokens;
};

/**
 * Turns a raw colour string into values the colour-pattern metafield accepts.
 *
 * Splits on commas, semicolons and slashes; resolves each token against
 * ALLOWED_SHOPIFY_COLORS first, then against the stone-variety table; drops
 * anything still unresolved (an unknown value fails the whole row, so a shorter
 * list is always better than a rejected import). De-duplicates preserving
 * order and caps the result at MAX_SHOPIFY_COLORS.
 *
 * Also reports the first stone variety it recognised, so the caller can put
 * that name in the custom.variety column instead of discarding it.
 */
// Colours the STORE cannot accept, mapped to the nearest one it can.
//
// "Turquoise/Aqua" is part of Shopify's standard colour taxonomy, so it is a
// legitimate value and the classifier is right to produce it. Rare Earth
// Gallery's store simply has no metaobject for it, and a
// list.metaobject_reference silently drops a value it cannot resolve -- the
// import reports success and the field comes through empty. Grant confirmed on
// 9 Sep that Blue resolves and Turquoise/Aqua does not.
//
// This is a fact about their store, not about the stone, so it is applied here
// at the export boundary. Everywhere else in the app aqua serpentine is still
// aqua: the swatches, the catalogue filters and the AI classifier are unchanged.
// If they add the metaobject later, deleting this entry is the whole rollback.
const STORE_COLOR_SUBSTITUTIONS: Partial<Record<AllowedShopifyColor, AllowedShopifyColor>> = {
    'Turquoise/Aqua': 'Teal',
};

/** Substitutes unsupported colours and drops the duplicate that creates -- an
 *  item already carrying Blue must not come out as "Blue, Blue". */
const applyStoreColorSubstitutions = (
    colors: readonly AllowedShopifyColor[],
): AllowedShopifyColor[] => {
    const out: AllowedShopifyColor[] = [];
    colors.forEach(c => {
        const mapped = STORE_COLOR_SUBSTITUTIONS[c] || c;
        if (out.indexOf(mapped) === -1) out.push(mapped);
    });
    return out;
};

const normalizeShopifyColors = (raw: string): { colors: AllowedShopifyColor[]; variety: string | null } => {
    const colors: AllowedShopifyColor[] = [];
    const varieties: string[] = [];

    // The whole value first. colorVocabulary covers every value the inventory
    // actually holds and is reviewed as a unit, so it beats reassembling an
    // answer token by token -- "Tehuacan" alone resolves to White there by a
    // decision nothing in the string itself could have told us, and a value
    // like "Cristaline Gray Amber" keeps the three colours that were reviewed
    // rather than whatever order its tokens happen to produce.
    const exact = lookupCanonicalColors(raw);
    if (exact) {
        return {
            colors: exact.slice(0, MAX_SHOPIFY_COLORS) as AllowedShopifyColor[],
            variety: matchStoneVariety(raw.trim().toLowerCase()),
        };
    }

    // Otherwise fall through: a value entered after the table was generated is
    // still worth resolving as far as its individual words allow.
    splitColorTokens(raw)
        .forEach(token => {
            const direct = canonicalShopifyColor(token);
            if (direct) {
                if (!colors.includes(direct)) colors.push(direct);
                return;
            }
            const key = matchStoneVariety(token);
            if (key) {
                varieties.push(key);
                // A place-name variety is recognised but has no palette of its
                // own, so there is nothing to add -- the qualifier beside it is
                // what carries the colour. Indexing blind here threw on the
                // first such value and took the whole export down with it.
                (STONE_VARIETY_COLORS[key] || []).forEach(c => {
                    if (!colors.includes(c)) colors.push(c);
                });
            }
            // Anything still unresolved is dropped on purpose.
        });

    return { colors: colors.slice(0, MAX_SHOPIFY_COLORS), variety: varieties[0] || null };
};

// Fluorite and Nacar were retired; lib/atoms.tsx folds a persisted value for
// either one back to the surviving theme of the same brightness, so nothing
// here needs to keep a placeholder for them.
const DEFAULT_THEMES = [
    { name: 'talan', swatch: null as string | null },
    { name: 'aqua', swatch: null as string | null },
];

const filterCycle: TrafficLightStatus[] = ['ALL', 'RED', 'YELLOW', 'GREEN'];
const filterConfig: Record<TrafficLightStatus, { icon: string; title: string }> = {
    ALL: { icon: '○', title: 'All items' },
    RED: { icon: '●', title: 'Approved, pending payment' },
    YELLOW: { icon: '●', title: 'Payment requested, unpaid' },
    GREEN: { icon: '●', title: 'Paid / Prepaid' },
};

const iconToLucide: Record<string, React.FC<any>> = {
    'store': ShoppingBag,
    'finance': CreditCard,
    'trucking': Truck,
    'upload': Upload,
    'shield': Shield,
    'search': Search,
    'refresh': RefreshCw,
    'logout': LogOut,
    'layout-grid': LayoutGrid,
    'layout-dashboard': LayoutDashboard,
    'list-bullet': List,
    'bookmark': Bookmark,
    'sun': Sun,
    'moon': Moon,
    'layers': Layers,
    'camera': Camera,
    'play': Play,
    'credit-card': CreditCard,
    'bank': Landmark,
    'wallet': Wallet,
    'package': Package,
    'boxes': Boxes,
    'package-open': PackageOpen,
    'package-plus': PackagePlus,
    'archive': Archive,
    'truck': Truck,
    'map-pin': MapPin,
    'download': Download,
    'history': History
};


const SubTabPills: React.FC<{
    tabs: { id: string; label: string; icon?: string }[];
    active: string;
    onSelect: (id: string) => void;
    accentColor?: string;
}> = ({ tabs, active, onSelect, accentColor = 'var(--main-color)' }) => (
    <div className="flex items-end gap-1">
        {tabs.map(t => {
            const TabIcon = t.icon ? iconToLucide[t.icon] : null;
            return (
                <div key={t.id} className="tool-cell flex flex-col items-center gap-1 shrink-0">
                    <button onClick={() => onSelect(t.id)}
                        aria-pressed={active === t.id}
                        title={t.label}
                        className="tool-btn flex items-center justify-center w-11 h-11 rounded-xl transition-all select-none"
                        style={active === t.id ? { color: accentColor } : {}}>
                        {TabIcon ? <TabIcon size={18} strokeWidth={2.2} /> : <span className="text-[10px] font-black">{t.label}</span>}
                    </button>
                    {TabIcon && (
                        <span className="tool-label text-[8px] font-black uppercase tracking-[0.14em] leading-none whitespace-nowrap">{t.label}</span>
                    )}
                </div>
            );
        })}
    </div>
);

const StudioAction: React.FC<{
    icon: any;
    label: string;
    onClick: () => void;
    active?: boolean;
    title?: string;
    color?: string;
    disabled?: boolean;
    className?: string;
}> = ({ icon: Icon, label, onClick, active, title, color = 'var(--main-color)', disabled, className = "" }) => (
    <div className="tool-cell flex flex-col items-center gap-1 shrink-0">
        <button
            onClick={onClick}
            disabled={disabled}
            title={title || label}
            aria-pressed={active}
            className={`tool-btn flex items-center justify-center w-11 h-11 rounded-xl transition-all select-none disabled:opacity-30 disabled:pointer-events-none ${className}`}
        >
            <Icon size={18} strokeWidth={2.2} style={{ color: active ? color : undefined }} />
        </button>
        <span className="tool-label text-[8px] font-black uppercase tracking-[0.14em] leading-none whitespace-nowrap">{label}</span>
    </div>
);

const DeployableSearch: React.FC<{
    value: string;
    onChange: (v: string) => void;
    isOpen: boolean;
    setIsOpen: (o: boolean) => void;
    placeholder?: string;
    accentColor?: string;
}> = ({ value, onChange, isOpen, setIsOpen, placeholder = "SEARCH...", accentColor = "var(--main-color)" }) => (
    <div className={`relative flex items-center transition-all duration-500 ease-out ${isOpen ? 'flex-1 max-w-xl' : 'w-auto'}`}>
        {!isOpen ? (
            <button onClick={() => setIsOpen(true)} className="p-4 text-(--text-color)/40 hover:text-(--text-color) hover:scale-110 transition-all">
                <Search size={32} strokeWidth={2} />
            </button>
        ) : (
            <div className="flex-1 flex items-center gap-4 animate-in fade-in slide-in-from-left-4 duration-500">
                <Search size={32} strokeWidth={2.5} style={{ color: accentColor }} className="shrink-0 opacity-80" />
                <input
                    autoFocus
                    type="text"
                    value={value}
                    onChange={e => onChange(e.target.value)}
                    onBlur={() => { if (!value) setIsOpen(false); }}
                    placeholder={placeholder}
                    className="flex-1 bg-transparent border-none text-[15px] font-black text-(--text-color) outline-none placeholder-(--text-color)/15 uppercase tracking-[0.25em] py-4"
                />
                {value && (
                    <button onClick={() => onChange('')} className="p-3 text-(--text-color)/30 hover:text-(--text-color) transition-colors">
                        <X size={32} strokeWidth={2.5} />
                    </button>
                )}
                <button onClick={() => setIsOpen(false)} className="p-3 text-(--text-color)/30 hover:text-(--text-color) transition-all hover:scale-125">
                    <X size={30} strokeWidth={3} />
                </button>
            </div>
        )}
    </div>
);




const ModuleBadge: React.FC<{ icon: string; label: string; color: string }> = ({ icon, label, color }) => {
    const BadgeIcon = iconToLucide[icon] || Store;
    return (
        <div className="hidden sm:flex items-center gap-4 pr-6 border-r border-white/5 shrink-0 truncate">
            <BadgeIcon size={32} strokeWidth={2} style={{ color }} />
        </div>
    );
};

const ShippingStats: React.FC = () => {
    const crates = useAtomValue(shippingCratesAtom);
    const truckDims = useAtomValue(shippingTruckDimsAtom);
    const maxWeight = useAtomValue(truckMaxWeightAtom);
    const loaded = crates.filter(c => c.location === 'truck');
    const weight = loaded.reduce((s, c) => s + c.weight, 0);
    const pct = Math.min(100, Math.round((weight / maxWeight) * 100));
    const vol = loaded.reduce((s, c) => s + c.w * c.h * c.d, 0);
    const truckVol = truckDims.length * truckDims.width * truckDims.height;
    const volPct = truckVol > 0 ? Math.round((vol / truckVol) * 100) : 0;

    return (
        <div className="hidden lg:flex items-center gap-6 text-[12px] font-mono text-(--text-color)/40">
            <span className="flex items-center gap-2"><span className="text-(--text-color)/70 font-black text-sm">{loaded.length}</span> crates</span>
            <div className="flex items-center gap-2.5">
                <div className="w-24 h-2 bg-(--text-color)/10 rounded-full overflow-hidden">
                    <div className="h-full bg-[#00AEEF] rounded-full transition-all" style={{ width: `${pct}%` }} />
                </div>
                <span>{pct}{tr("% wt")}</span>
            </div>
            <div className="flex items-center gap-1.5">
                <div className="w-20 h-1.5 bg-(--text-color)/10 rounded-full overflow-hidden">
                    <div className="h-full bg-[#6BCEBB] rounded-full transition-all" style={{ width: `${volPct}%` }} />
                </div>
                <span>{volPct}{tr("% vol")}</span>
            </div>
        </div>
    );
};


/**
 * The info notch: a readout indented into the top-centre edge of the header,
 * the way an instrument is let into a panel rather than sitting on it.
 *
 * It absorbed two controls that used to be separate buttons. Pressing the
 * figures runs the database sync — the readout is what that sync updates, so
 * the number you want refreshed is the thing you press. The user block moved
 * in beside it and still opens Settings; it stops the notch from being a bare
 * strip of digits and gives the right half of it a purpose.
 */
/** Writes the calculated fields of every item to the database (the old hidden click of the island figures). */
const useSyncCalculatedFields = () => {
    const items = useAtomValue(inventoryAtom);
    // Both hooks always run (a short-circuited hook breaks React's hook order).
    const storedRate = useAtomValue(exchangeRateAtom);
    const liveRate = useAtomValue(liveExchangeRateAtom);
    const exRate = storedRate || liveRate || DEFAULT_EXCHANGE_RATE;
    const db = useDatabase();
    const setInvVersion = useSetAtom(InventoryVersionAtom);
    const [isSyncing, setIsSyncing] = useState(false);

    const run = async () => {
        if (isSyncing) return;
        setIsSyncing(true);
        const tid = toast.loading(tr("Syncing calculated fields to database..."));
        try {
            const count = await syncAllCalculatedFieldsToDB(items, exRate, db, (pct, curr, tot) => {
                toast.loading(`Syncing calculated fields: ${curr}/${tot} items (${pct}%)`, { id: tid });
            });
            toast.success(`Successfully synced calculated fields to database! (${count} items)`, { id: tid });
            setInvVersion(v => v + 1);
        } catch (err: any) {
            console.error('[Sync Fields Error]', err);
            toast.error(`Sync failed: ${err.message || 'Unknown error'}`, { id: tid });
        } finally {
            setIsSyncing(false);
        }
    };
    return { run, isSyncing };
};

/** The "Sync fields" tool of the island, with a confirmation card (it writes to the database). */
const InventorySyncRegistrar: React.FC = () => {
    const { run, isSyncing } = useSyncCalculatedFields();
    const enabled = useAtomValue(islandCommandsEnabledAtom);
    const ask = () => {
        pushNotification({
            id: 'inventory-sync-confirm',
            kind: 'warning',
            message: '',
            duration: null,
            render: (ctx) => (
                <div className="isl-pane flex flex-col gap-2 p-1">
                    <div className="isl-title">{tr('Sync calculated fields?')}</div>
                    <div className="isl-caption">{tr('This writes the calculated fields of every item to the database.')}</div>
                    <div className="flex gap-2 pt-1">
                        <button type="button" className="isl-btn" onClick={ctx.dismiss}>{tr('Cancel')}</button>
                        <button type="button" className="isl-btn isl-btn--primary" onClick={() => { ctx.dismiss(); void run(); }}>{tr('Sync now')}</button>
                    </div>
                </div>
            ),
        });
    };
    useRegisterTools('inventory-sync', [
        { id: 'inventory.sync-fields', moduleId: 'inventory', label: tr('Sync fields'), title: tr('Write the calculated fields of every item to the database'), icon: RefreshCw, kind: 'action' as const, group: tr('Data'), order: 900, disabled: isSyncing, run: ask },
    ], enabled);
    return null;
};

const InfoNotch: React.FC<{ part?: 'stats' | 'user' | 'both' }> = ({ part = 'both' }) => {
    const typesCount = useAtomValue(filteredInventoryCountAtom);
    const totalQty = useAtomValue(filteredInventoryTotalQtyAtom);
    const totalValue = useAtomValue(filteredInventoryTotalValueAtom);
    const showFinancials = useAtomValue(showFinancialsAtom);
    const user = useAtomValue(userAtom);
    const openSettingsPortal = useSetAtom(isStudioSettingsOpenAtom);

    // Labels on row one, values on row two: grid-flow-col fills the first child
    // into row 1 and the second into row 2, so the value columns line up
    // regardless of how long each label is.
    // The island panel header shows these figures: 11 px sentence-case captions and ink from the island tokens
    // (never 7 px, never decorative colours). Outside the island the fallbacks keep the old look.
    const lbl = "text-[11px] font-semibold leading-none";
    const val = "text-[13px] font-bold leading-none tracking-tight tabular-nums";
    const lblStyle = { color: 'var(--isl-ink-3, color-mix(in srgb, currentColor 55%, transparent))' } as React.CSSProperties;
    const valStyle = { color: 'var(--isl-ink, var(--text-color))' } as React.CSSProperties;

    const displayName = (user?.name && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.name))
        ? user.name.split(' ')[0]
        : user?.email?.split('@')[0] || 'User';

    // Plain figures: a click used to write to the database from here. The sync is the explicit "Sync fields" tool
    // (InventorySyncRegistrar) with a confirmation.
    const statsBtn = (
        <div
            role="group"
            aria-label={tr("Inventory figures")}
            className="info-notch-stats grid grid-rows-2 grid-flow-col auto-cols-max items-center gap-x-3.5 gap-y-1 px-3.5 py-1.5"
        >
            <span className={lbl} style={lblStyle}>{tr("Types")}</span>
            <span className={val} style={valStyle}>{typesCount.toLocaleString()}</span>

            <span className={lbl} style={lblStyle}>{tr("Qty")}</span>
            <span className={val} style={valStyle}>{totalQty.toLocaleString()}</span>

            <span className={lbl} style={lblStyle}>{showFinancials ? tr("Total MXN") : tr("Total")}</span>
            <span className={val} style={valStyle}>
                {showFinancials ? `$${totalValue.toLocaleString()}` : '\u2022\u2022\u2022'}
            </span>
        </div>
    );

    const userBtn = (
        <button
            onClick={() => openSettingsPortal(true)}
            title={tr("Settings")}
            className="info-notch-user grid grid-rows-2 auto-cols-max items-center gap-y-1 px-3.5 py-1.5 text-left"
        >
            <span className={`${lbl} text-(--main-color)`} style={lblStyle}>{tr("Welcome")}</span>
            <span className="text-[12px] font-black leading-none tracking-tight capitalize text-(--text-color)">
                {displayName}
            </span>
        </button>
    );

    // Alone, each half is the content of one side of the Onyx Island pill (the island owns the glass).
    if (part === 'stats') return statsBtn;
    if (part === 'user') return userBtn;
    return (
        <div className="info-notch flex items-stretch gap-0 shrink-0 [text-shadow:none] [&_*]:[text-shadow:none]">
            {statsBtn}
            {userBtn}
        </div>
    );
};

const ControlInfoNotch: React.FC = () => {
    return (
        <div
            role="group"
            aria-label={tr("Control Center Telemetry")}
            className="info-notch-stats flex items-center gap-2.5 px-3 py-1 font-mono text-[11px]"
        >
            <span className="acc-dot acc-dot-cyan acc-pulse-cyan shrink-0" />
            <span className="font-bold text-(--main-color)">{ONYX_MESH_TOPOLOGY.g7.ip}</span>
            <span className="text-(--text-color-secondary) opacity-40">·</span>
            <span className="text-emerald-400 font-semibold text-[10px] uppercase tracking-wider">MoE Live</span>
        </div>
    );
};


/**
 * One switch per season workbook. This replaced a single "hide archive"
 * boolean that could only express 826-only or everything, which made it
 * impossible to look at 825 without 326 coming along.
 *
 * Each switch is a real toggle: a track pressed into the slab with a knob
 * resting in it, and aria-pressed so the ON styling and screen readers agree.
 */
/**
 * A tool cell: an icon-only control with its label sitting outside it, on the
 * panel. Keeping the text out of the button means the pressed surface is only
 * as large as the icon target, so the depth change reads as a discrete key
 * rather than a wide slab, and labels line up on a single baseline across the
 * whole bar regardless of how big each control is.
 */
const ToolButton: React.FC<{
    icon: any;
    label: string;
    onClick: () => void;
    active?: boolean;
    title?: string;
    disabled?: boolean;
    tone?: string;
}> = ({ icon: Icon, label, onClick, active, title, disabled, tone }) => (
    <div className="tool-cell flex flex-col items-center gap-1 shrink-0">
        <button
            onClick={onClick}
            disabled={disabled}
            aria-pressed={active}
            title={title || label}
            className="tool-btn flex items-center justify-center w-11 h-11 rounded-xl transition-all"
            style={active && tone ? { color: tone } : undefined}
        >
            <Icon size={18} strokeWidth={2.2} />
        </button>
        <span className="tool-label text-[8px] font-black uppercase tracking-[0.14em] leading-none whitespace-nowrap">
            {label}
        </span>
    </div>
);

/**
 * The two bulk-upload actions, lifted out of InventoryBar so they can sit in
 * the header's right-hand column beneath the workbook tools. Self-contained:
 * it owns the atoms and state both handlers need, so nothing has to be threaded
 * down. Role gating is unchanged — Sheets stays Admin/Developer only, the
 * database sync stays open to anyone who can reach it.
 */
/**
 * Add Entry, lifted out of the left tool cluster so it can sit beside the
 * export group. It is deliberately NOT inside the export disclosure: adding
 * an item is the most frequent action in this view and must never be one
 * click behind a toggle.
 */
const InventoryAddButton: React.FC = () => {
    const setView = useSetAtom(activeViewAtom);
    return (
        <ToolButton
            icon={Plus}
            label={tr("Add")}
            title={tr("Add Entry")}
            onClick={() => {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                setView('upload');
            }}
        />
    );
};

/** Legacy header Sheets button: MainHeader listens for triggerSheetsUpload and syncs Book 826 to Google Sheets. */
const SheetsUploadButton: React.FC = () => {
    const user = useAtomValue(userAtom);
    if (!(user?.role === 'Admin' || user?.role === 'Developer')) return null;

    return (
        <ToolButton
            icon={FileSpreadsheet}
            label={tr("Sheets")}
            title={tr("Sync Book 826 to Google Sheets and copy the link")}
            onClick={() => document.dispatchEvent(new CustomEvent('triggerSheetsUpload'))}
        />
    );
};

/** Sends a built XLSX to the Drive Apps Script, which replaces the Book 826 Google Sheet's tabs with it. Returns the sheet URL. */
const syncWorkbookToSheets = async (buffer: ArrayBuffer, fileName: string): Promise<string> => {
    const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(new Blob([buffer], { type: XLSX_MIME }));
    });
    // text/plain body (no Content-Type header) keeps the request simple, so Apps Script needs no CORS preflight.
    const base64 = dataUrl.split(',')[1];
    const res = await fetchScriptWithTimeout({
        method: 'POST',
        body: await scriptBody({ action: 'syncWorkbookToSheet', fileName, base64 }),
    }, base64.length);
    if (!res.ok) throw new Error(`Apps Script error: ${res.status}`);
    const result = await res.json();
    if (result.status !== 'success' || !result.data?.url) throw new Error(result.message || 'Apps Script did not return a sheet URL');
    return result.data.url;
};

/**
 * The column set of a vendor sheet in Workbook V2, in order. The Selected Items export uses the same list, so the two always match.
 * Quantity is column E, Total in Pesos column O and Total in US$ column Q: the totals formulas depend on those letters.
 */
const vendorSheetColumns = (maxImages: number): Array<{ header: string; key: string; width: number; style?: any }> => {
    const cols: Array<{ header: string; key: string; width: number; style?: any }> = [
        { header: 'Date', key: 'date', width: 12 },
        { header: 'Shape Type', key: 'shape_type', width: 20 },
        { header: 'Colo Material', key: 'color_material', width: 20 },
        { header: 'Tag - ID with LC', key: 'tag_id', width: 22 },
        { header: 'Quantity', key: 'quantity', width: 10 },
        { header: 'Weight', key: 'weight', width: 10 },
        { header: 'H Cm', key: 'height_cm', width: 12 },
        { header: 'W cm', key: 'width_cm', width: 12 },
        { header: 'D cm', key: 'depth_cm', width: 12 },
        { header: 'Pounds', key: 'pounds', width: 10 },
        { header: 'L inch', key: 'height_in', width: 12 },
        { header: 'W Inch', key: 'width_in', width: 12 },
        { header: 'D Inch', key: 'depth_in', width: 12 },
        { header: 'Per Piece Pesos', key: 'price_mxn', width: 18, style: { numFmt: '#,##0' } },
        { header: 'Total in Pesos', key: 'total_mxn', width: 18, style: { numFmt: '#,##0' } },
        { header: 'Per Piece US$', key: 'price_usd', width: 18, style: { numFmt: '#,##0.00' } },
        { header: 'Total in US$ Dollars', key: 'total_usd', width: 20, style: { numFmt: '#,##0.00' } },
        { header: 'ACQ Code', key: 'acq_code', width: 12 },
        { header: 'LND Code', key: 'landed_code', width: 12 },
        { header: 'RETAIL', key: 'retail', width: 15, style: { numFmt: '#,##0.00' } },
        { header: 'PACKED', key: 'trk', width: 15 }
    ];
    for (let k = 1; k <= maxImages; k++) {
        cols.push({ header: `Image ${k}`, key: `image_${k}`, width: 15 });
    }
    return cols;
};


const InventoryBar: React.FC = () => {
    const [search, setSearch] = useAtom(inventorySearchTermAtom);
    const [isFiltersOpen, setIsFiltersOpen] = useAtom(isInventoryFiltersPanelOpenAtom);
    const [isViewSliderOpen, setIsViewSliderOpen] = useAtom(isInventoryViewSliderOpenAtom);
    const [isSelectionMode, setIsSelectionMode] = useAtom(isInventorySelectionModeAtom);
    const [selectedIds, setSelectedIds] = useAtom(selectedInventoryIdsAtom);
    const [statusFilter, setStatusFilter] = useAtom(inventoryStatusFilterAtom);
    const setIsUploadWizardOpen = useSetAtom(isUploadWizardOpenAtom);
    const [isSearchOpen, setIsSearchOpen] = useAtom(isInventorySearchOpenAtom);
    const setView = useSetAtom(activeViewAtom);

    const handleToggleSelectionMode = () => {
        setIsSelectionMode(!isSelectionMode);
        if (isSelectionMode) setSelectedIds([]);
    };

    const [viewSlider] = useAtom(inventoryViewSliderAtom);
    const ViewIcon = LayoutTemplate; // Updated icon per request
    const [showTools, setShowTools] = useAtom(inventoryToolsOpenAtom);
    const [showSmart, setShowSmart] = useAtom(isInventorySmartFiltersOpenAtom);
    const user = useAtomValue(userAtom);


    return (
        <div className="flex items-center justify-between w-full gap-4 sm:gap-8">
            <div className="flex items-end gap-1 sm:gap-2 shrink-0 animate-in fade-in duration-300">
                {/* Named for what it does, not for the mode it enters. The key
                    turns the list into something you act ON — select rows, then
                    pack, pay, print or export them — and "Select" described only
                    the first half of that. The pointing hand carries the same
                    idea without needing the word. */}
                <ToolButton icon={Pointer} label={tr("Actions")} active={isSelectionMode}
                    title={tr("Select items to act on")}
                    onClick={handleToggleSelectionMode} />

                {/* TOOLS — a disclosure for the whole tool set. Off hides the
                    buttons AND any bars they deployed; on brings back every
                    button plus whichever bars were active. State is gated, not
                    cleared, so nothing is lost by collapsing the group. */}
                <ToolButton icon={Wrench} label={tr("Tools")} active={showTools}
                    onClick={() => setShowTools(!showTools)} />

                {showTools && (
                    <div className="flex items-end gap-1 sm:gap-2 animate-in fade-in slide-in-from-left-4 duration-300 ml-1">
                        <ToolButton icon={ViewIcon} label={tr("View")} active={isViewSliderOpen}
                            onClick={() => setIsViewSliderOpen(!isViewSliderOpen)} />
                        <ToolButton icon={Filter} label={tr("Filter")} active={isFiltersOpen}
                            onClick={() => setIsFiltersOpen(!isFiltersOpen)} />
                        <ToolButton icon={Search} label={tr("Search")} active={isSearchOpen || !!search}
                            onClick={() => setIsSearchOpen(!isSearchOpen)} />

                        {/* Smart filters: the auto-generated Type/Shape and
                            Material/Colour hierarchies. */}
                        <ToolButton icon={Tag} label={tr("Tags")} active={showSmart}
                            title={tr("Smart filters — type, shape, material, colour")}
                            onClick={() => setShowSmart(!showSmart)} />
                    </div>
                )}
            </div>
            
        </div>
    );
};


const StoreBar: React.FC = () => {
    const [search, setSearch] = useAtom(storeSearchTermAtom);
    const [vendorFilter, setVendorFilter] = useAtom(storeActiveVendorFilterAtom);
    const vendorOptions = useAtomValue(storeVendorOptionsAtom);
    const [viewMode, setViewMode] = useAtom(storeViewModeAtom);
    const [isSearchOpen, setIsSearchOpen] = useState(false);

    return (
        <div className={`flex flex-1 items-center gap-1 shrink-0 min-w-max ${isSearchOpen ? '' : 'sm:gap-2'}`}>
            <DeployableSearch 
                value={search} 
                onChange={setSearch} 
                isOpen={isSearchOpen} 
                setIsOpen={setIsSearchOpen} 
                accentColor="var(--color-store)"
                placeholder={tr("FIND ON STORE...")}
            />

            {!isSearchOpen && (
                <>
                    <div className="flex items-center gap-1.5 py-1 pr-2 border-r border-white/5 mr-1 shrink-0">
                        {vendorOptions.map(v => {
                            const vColor = vendors[v as keyof typeof vendors]?.color || 'var(--text-color)';
                            const isActive = vendorFilter === v;
                            return (
                                <button
                                    key={v}
                                    onClick={() => setVendorFilter(v)}
                                    className={`shrink-0 px-3.5 py-1.5 rounded-md text-[9px] font-black uppercase tracking-[0.2em] transition-all border
                                        ${isActive 
                                            ? 'text-black shadow-lg' 
                                            : 'bg-white/3 border-white/3 text-(--text-color)/30 hover:text-(--text-color) hover:bg-white/10'}`}
                                    style={{ 
                                        borderColor: isActive ? vColor : (v !== 'All' ? `${vColor}40` : ''),
                                        backgroundColor: isActive ? vColor : '',
                                        color: isActive ? 'black' : (v !== 'All' ? vColor : '')
                                    }}
                                >
                                    {v}
                                </button>
                            );
                        })}
                    </div>

                    <div className="flex items-center gap-0.5 px-2">
                        <StudioAction 
                            icon={viewMode === 'grid' ? LayoutGrid : viewMode === 'gallery' ? Layout : LayoutList}
                            label={viewMode.toUpperCase()}
                            active={true}
                            onClick={() => {
                                const modes: ('grid' | 'gallery' | 'list')[] = ['grid', 'gallery', 'list'];
                                const nextIdx = (modes.indexOf(viewMode) + 1) % modes.length;
                                setViewMode(modes[nextIdx]);
                            }}
                            color="var(--color-store)"
                        />
                    </div>
                </>
            )}
        </div>
    );
};

const FinanceBar: React.FC = () => {
    const [search, setSearch] = useAtom(financeSearchTermAtom);
    const [isSearchOpen, setIsSearchOpen] = useAtom(isPaymentsSearchOpenAtom);
    const [isFiltersOpen, setIsFiltersOpen] = useAtom(isPaymentFiltersOpenAtom);
    const [isActionOpen, setIsActionOpen] = useAtom(isPaymentActionPanelOpenAtom);
    const [currencyMode, setCurrencyMode] = useAtom(currencyModeAtom);
    const toggleCurrency = () => setCurrencyMode(prev => prev === 'MXN' ? 'USD' : 'MXN');
    const [isUpcomingOpen, setIsUpcomingOpen] = useAtom(isPaymentUpcomingOpenAtom);

    return (
        <div className="flex flex-1 items-center gap-1 sm:gap-4 ml-1">
            <button 
                onClick={() => setIsSearchOpen(!isSearchOpen)}
                className={`flex items-center justify-center transition-all duration-300 group hover:scale-110 ${isSearchOpen || search ? 'text-(--color-finance) drop-shadow-[0_0_10px_rgba(var(--color-finance-rgb),0.5)]' : 'text-white/50 hover:text-white'}`}
                title={tr("Search Payments")}
            >
                <Search size={32} strokeWidth={2} />
            </button>

            <div className="flex items-center gap-0.5 animate-in fade-in duration-300">
                <button 
                    onClick={() => setIsFiltersOpen(!isFiltersOpen)}
                    className={`flex items-center justify-center transition-all duration-300 group hover:scale-110 ${isFiltersOpen ? 'text-(--color-finance) drop-shadow-[0_0_10px_rgba(var(--color-finance-rgb),0.5)]' : 'text-white/50 hover:text-white'}`}
                    title={tr("Filter Payments")}
                >
                    <Filter size={32} strokeWidth={2} />
                </button>
                <button 
                    onClick={() => setIsActionOpen(!isActionOpen)}
                    className={`flex items-center justify-center transition-all duration-300 group hover:scale-110 ${isActionOpen ? 'text-(--color-finance) drop-shadow-[0_0_10px_rgba(var(--color-finance-rgb),0.5)]' : 'text-white/50 hover:text-white'}`}
                    title={tr("Settings & Logic")}
                >
                    <SlidersHorizontal size={32} strokeWidth={2} />
                </button>

                <button 
                    onClick={() => setIsUpcomingOpen(!isUpcomingOpen)}
                    className={`flex items-center justify-center transition-all duration-300 group hover:scale-110 ${isUpcomingOpen ? 'text-amber-400 drop-shadow-[0_0_10px_rgba(251,191,36,0.5)]' : 'text-white/50 hover:text-white'}`}
                    title={tr("Upcoming Payments")}
                >
                    <Hourglass size={32} strokeWidth={2} className={isUpcomingOpen ? 'animate-pulse' : ''} />
                </button>

                <div className="w-px h-5 bg-white/10 mx-1 shrink-0" />

                <button 
                    onClick={toggleCurrency}
                    className={`flex items-center justify-center transition-all duration-300 group hover:scale-110 text-white/50 hover:text-white`}
                    title={`Switch to ${currencyMode === 'MXN' ? 'USD' : 'MXN'}`}
                >
                    <DollarSign size={32} strokeWidth={2} className={currencyMode === 'USD' ? 'text-emerald-400' : 'text-sky-400'} />
                </button>
            </div>
        </div>
    );
};


const LogisticsBar: React.FC = () => {
    const [activeView] = useAtom(activeViewAtom);
    const [subTab, setSubTab] = useAtom(logisticsSubTabAtom);
    const [search, setSearch] = useAtom(TOP_BAR_SEARCH_ATOM);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [isPackingFiltersOpen, setIsPackingFiltersOpen] = useAtom(isPackingFiltersOpenAtom);
    const setTruckReady = useSetAtom(truckReadyTriggerAtom);
    const truckBusy = useAtomValue(truckIsBusyAtom);
    const [truckView, setTruckView] = useAtom(truckViewModeAtom);
    const [showPanels, setShowPanels] = useAtom(truckShowPanelsAtom);
    const [showSaveDraft, setShowSaveDraft] = useAtom(truckShowSaveDraftAtom);
    const [showOpenDraft, setShowOpenDraft] = useAtom(truckShowOpenDraftAtom);
    const [showExportModal, setShowExportModal] = useAtom(truckShowExportModalAtom);
    const setShowReadyWizard = useSetAtom(truckShowReadyWizardAtom);

    const setIsCrateModalOpen = useSetAtom(isCrateCreationModalOpenAtom);
    const [isWarehouseSearchOpen, setIsWarehouseSearchOpen] = useState(false);
    
    const [isWarehouseSelectionMode, setIsWarehouseSelectionMode] = useAtom(isWarehouseSelectionModeAtom);
    const warehouseSelectedIds = useAtomValue(warehouseSelectedIdsAtom);
    const setShowWarehouseExportWizard = useSetAtom(showWarehouseExportWizardAtom);

    useEffect(() => {
        if (activeView === 'warehouse' && (subTab === 'crates' || !['empty', 'packed', 'boxes', 'packing'].includes(subTab))) {
            setSubTab('empty');
        }
    }, [activeView, subTab, setSubTab]);

    const tabs = activeView === 'warehouse' ? [
        { id: 'empty', label: 'Empty', icon: 'package' },
        { id: 'packed', label: 'Packed', icon: 'boxes' },
        { id: 'packing', label: 'Packing', icon: 'package-open' },
    ] : activeView === 'trucking' ? [
        { id: 'shipping', label: 'PLAN', icon: 'truck' },
        { id: 'deployed', label: 'DPLYD', icon: 'history' },
    ] : [
        { id: 'empty', label: 'Empty', icon: 'package' },
        { id: 'packed', label: 'Packed', icon: 'boxes' },
        { id: 'packing', label: 'Packing', icon: 'package-open' },
        { id: 'shipping', label: 'TRK', icon: 'truck' },
    ];

    return (
        <div className="relative flex flex-1 items-center gap-1 sm:gap-4 ml-1">
            {(activeView !== 'warehouse' && activeView !== 'trucking') && (
                <DeployableSearch 
                    value={search} 
                    onChange={setSearch} 
                    isOpen={isSearchOpen} 
                    setIsOpen={setIsSearchOpen} 
                    accentColor="var(--color-logistics)"
                    placeholder={tr("FIND CRATES...")}
                />
            )}

            {(!isSearchOpen || activeView === 'warehouse' || activeView === 'trucking') && (
                <div className="flex items-center gap-4 animate-in fade-in duration-300">
                    <SubTabPills
                        tabs={tabs}
                        active={subTab}
                        onSelect={(id) => { setSubTab(id as any); if (id !== 'packing') setSearch(''); }}
                        accentColor="var(--color-logistics)"
                    />

                    {activeView === 'warehouse' && (
                        <>
                            <div className="w-px h-6 bg-white/5 mx-1" />
                            <button 
                                onClick={() => setIsCrateModalOpen(true)}
                                className="flex flex-col items-center justify-center w-16 h-16 text-(--main-color) hover:text-white transition-all cursor-pointer hover:bg-white/5 rounded-2xl group/action"
                                title={tr("Initialize Storage Protocol")}
                            >
                                <PackagePlus size={32} strokeWidth={2} className="group-hover/action:scale-110 transition-transform mb-1" />
                                <span className="text-[8px] font-black uppercase tracking-widest leading-none">{tr("New Unit")}</span>
                            </button>
                            <button 
                                onClick={() => setIsWarehouseSearchOpen(!isWarehouseSearchOpen)}
                                className={`flex flex-col items-center justify-center w-16 h-16 transition-all cursor-pointer hover:bg-white/5 rounded-2xl group/search ${isWarehouseSearchOpen || search ? 'text-(--main-color)' : 'text-white/20 hover:text-white'}`}
                                title={tr("Search Units")}
                            >
                                <Search size={32} strokeWidth={2} className="group-hover/search:scale-110 transition-transform mb-1" />
                                <span className="text-[8px] font-black uppercase tracking-widest leading-none">{tr("Search")}</span>
                            </button>

                            {subTab === 'packed' && (
                                <>
                                    <div className="w-px h-6 bg-white/5 mx-1" />
                                    <button 
                                        onClick={() => {
                                            if (isWarehouseSelectionMode) {
                                                // Clear selection when disabling
                                                setIsWarehouseSelectionMode(false);
                                                // In a real app we'd also clear the selected ids, but we only have a read-only view of it here.
                                                // Actually, let's just let the CratesInventoryView clear it if needed, or we can just hide it.
                                            } else {
                                                setIsWarehouseSelectionMode(true);
                                            }
                                        }}
                                        className={`flex flex-col items-center justify-center w-16 h-16 transition-all cursor-pointer hover:bg-white/5 rounded-2xl group/select ${isWarehouseSelectionMode ? 'text-amber-500' : 'text-white/20 hover:text-white'}`}
                                        title={isWarehouseSelectionMode ? 'Cancel Selection' : 'Select Crates'}
                                    >
                                        <FolderUp size={32} strokeWidth={2} className="group-hover/select:scale-110 transition-transform mb-1" />
                                        <span className="text-[8px] font-black uppercase tracking-widest leading-none">{tr("Select")}</span>
                                    </button>

                                    {isWarehouseSelectionMode && warehouseSelectedIds.size > 0 && (
                                        <button 
                                            onClick={() => setShowWarehouseExportWizard(true)}
                                            className="ml-2 flex items-center gap-2 px-6 py-2 rounded-xl transition-all font-black text-[10px] tracking-widest uppercase shadow-xl bg-amber-500 text-black hover:scale-105 active:scale-95 animate-in slide-in-from-left-4"
                                        >
                                            <Download size={24} strokeWidth={3} />
                                            <span>Start Exportation ({warehouseSelectedIds.size})</span>
                                        </button>
                                    )}
                                </>
                            )}

                            {isWarehouseSearchOpen && (
                                <div className="animate-in slide-in-from-left duration-300">
                                    <DeployableSearch 
                                        value={search} 
                                        onChange={setSearch} 
                                        isOpen={true} 
                                        setIsOpen={setIsWarehouseSearchOpen} 
                                        accentColor="var(--color-logistics)"
                                        placeholder={tr("FIND UNITS...")}
                                    />
                                </div>
                            )}
                        </>
                    )}

                    {subTab === 'packing' && (
                        <>
                            <div className="w-px h-6 bg-white/5 mx-1" />
                            <button 
                                onClick={() => setIsPackingFiltersOpen(!isPackingFiltersOpen)}
                                className={`flex items-center justify-center w-10 h-10 transition-all cursor-pointer ${isPackingFiltersOpen ? 'text-(--main-color)' : 'text-white/20 hover:text-white'}`}
                                title={tr("Configuration")}
                            >
                                <ListFilter size={32} />
                            </button>
                        </>
                    )}

                    {(subTab === 'shipping' || subTab === 'deployed') && (
                        <>
                            <div className="w-px h-6 bg-white/5 mx-1" />
                            <button
                                onClick={() => setShowPanels(s => !s)}
                                title={showPanels ? 'Hide all panels' : 'Show all panels'}
                                className={`flex items-center justify-center w-12 h-12 transition-all cursor-pointer rounded-2xl hover:bg-white/5 ${showPanels ? 'text-(--main-color)' : 'text-white/20 hover:text-white'}`}
                            >
                                {showPanels ? <PanelTopClose size={32} /> : <PanelTop size={32} />}
                            </button>
                        </>
                    )}

                    {activeView === 'trucking' && (
                        <>
                            <div className="flex items-center gap-2 px-4 border-l border-white/5">
                                <button onClick={() => setShowOpenDraft(true)} className="flex items-center gap-2 text-white/30 hover:text-white transition-all group" title={tr("Load Draft")}>
                                    <Archive size={22} className="group-hover:scale-110 transition-transform" />
                                    <span className="text-[9px] font-black uppercase tracking-widest hidden lg:block">{tr("Drafts")}</span>
                                </button>
                                <button onClick={() => setShowSaveDraft(true)} className="flex items-center gap-2 text-white/30 hover:text-white transition-all group px-2" title={tr("Save Draft")}>
                                    <Save size={22} className="group-hover:scale-110 transition-transform" />
                                    <span className="text-[9px] font-black uppercase tracking-widest hidden lg:block">{tr("Save")}</span>
                                </button>
                                <button onClick={() => setShowExportModal(true)} className="flex items-center gap-2 text-white/30 hover:text-(--main-color) transition-all group pr-2" title={tr("Export Manifest")}>
                                    <SlidersHorizontal size={22} className="group-hover:scale-110 transition-transform" />
                                    <span className="text-[9px] font-black uppercase tracking-widest hidden lg:block">{tr("Export")}</span>
                                </button>
                                <button 
                                    disabled={truckBusy} 
                                    onClick={() => setShowReadyWizard(true)} 
                                    className={`flex items-center gap-2 px-4 py-1.5 rounded-lg transition-all font-black text-[9px] tracking-widest uppercase shadow-xl
                                        ${truckBusy ? 'bg-white/5 text-white/20' : 'bg-(--main-color) text-black hover:scale-105 active:scale-95'}`}
                                >
                                    {truckBusy ? <Activity size={22} className="animate-spin" /> : <Truck size={22} strokeWidth={3} />}
                                    <span className="hidden sm:block">{truckBusy ? tr("Processing...") : tr("Ready Truck")}</span>
                                </button>
                            </div>

                            <div className="w-px h-6 bg-white/5 mx-1" />
                            <button
                                onClick={() => setSubTab('crates')}
                                title={tr("Deployed Crates Library")}
                                className={`flex flex-col items-center justify-center w-16 h-16 transition-all cursor-pointer rounded-2xl hover:bg-white/5 group/library ${subTab === 'crates' ? 'text-(--main-color)' : 'text-white/20 hover:text-white'}`}
                            >
                                <SquareLibrary size={32} strokeWidth={1.5} className="group-hover/library:scale-110 transition-transform" />
                                <span className="text-[7px] font-black tracking-widest mt-1 opacity-40 group-hover/library:opacity-100 uppercase">{tr("Library")}</span>
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

const PackingBar: React.FC = () => {
    const [search, setSearch] = useAtom(TOP_BAR_SEARCH_ATOM);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    
    const [viewMode, setViewMode] = useAtom(packingViewModeAtom);
    const [isPrintOpen, setIsPrintOpen] = useAtom(isPackingPrintWizardOpenAtom);
    const [isFiltersOpen, setIsFiltersOpen] = useAtom(isPackingFiltersOpenAtom);
    const setExportPDF = useSetAtom(packingExportPDFTriggerAtom);
    const setExportXLSX = useSetAtom(packingExportXLSXTriggerAtom);
    const setExportJSON = useSetAtom(packingExportJSONTriggerAtom);
    const setIsNFCWizardOpen = useSetAtom(isPackingNFCWizardOpenAtom);
    const [selectedIds, setSelectedIds] = useAtom(packingSelectedIdsAtom);

    const cycleView = () => setViewMode(v => v === 'list' ? 'grid' : 'list');
    const ViewIcon = viewMode === 'list' ? LayoutList : LayoutGrid;

    return (
        <div className="flex flex-1 items-center gap-1 sm:gap-4 ml-1">
            {selectedIds.size > 0 ? (
                <div className="flex items-center gap-6 animate-in slide-in-from-left duration-500 pr-4 border-r border-white/5 mr-2">
                    <div className="flex flex-col">
                        <span className="text-[10px] font-black uppercase tracking-[0.3em] text-(--main-color) whitespace-nowrap">
                            {selectedIds.size} {tr("ARTIFACTS SELECTED")}
                        </span>
                        <button 
                            onClick={() => setSelectedIds(new Set())} 
                            className="text-[9px] font-bold underline uppercase tracking-tighter opacity-40 hover:opacity-100 transition-opacity text-left"
                        >
                            {tr("Clear Selection")}
                        </button>
                    </div>
                </div>
            ) : (
                <DeployableSearch 
                    value={search} 
                    onChange={setSearch} 
                    isOpen={isSearchOpen} 
                    setIsOpen={setIsSearchOpen} 
                    accentColor="var(--main-color)"
                    placeholder={tr("FIND INVENTORY...")}
                />
            )}

            {!isSearchOpen && (
                <div className="flex items-center gap-0.5 animate-in fade-in duration-300">
                    <StudioAction 
                        icon={ViewIcon}
                        label={viewMode.toUpperCase()}
                        active={true}
                        onClick={cycleView}
                        title={tr("Toggle View Mode")}
                    />
                    <button 
                        onClick={() => setIsFiltersOpen(!isFiltersOpen)}
                        className={`flex items-center justify-center w-10 h-10 transition-all cursor-pointer ${isFiltersOpen ? 'text-(--main-color)' : 'text-white/20 hover:text-white'}`}
                        title={tr("Configuration")}
                    >
                        <ListFilter size={32} />
                    </button>

                    <div className="w-px h-5 bg-white/10 mx-2" />

                    <StudioAction icon={Printer} label={tr("PRINT")} onClick={() => setIsPrintOpen(true)} title={tr("Generate High-Fidelity Labels")} />
                    <StudioAction icon={QrCode} label="NFC" onClick={() => setIsNFCWizardOpen(true)} title={tr("Hardware Sync Handshake")} />
                    
                    <div className="w-px h-5 bg-white/10 mx-2" />
                    
                    <StudioAction icon={FileText} label="PDF" onClick={() => setExportPDF(1)} title={tr("Export PDF Catalog")} />
                    <StudioAction icon={Table} label="XLSX" onClick={() => setExportXLSX(1)} title={tr("Export Spreadsheet")} />
                    <StudioAction icon={Database} label="JSON" onClick={() => setExportJSON(1)} title={tr("Developer Data Dump")} />
                </div>
            )}
        </div>
    );
};

const ProcessBar: React.FC = () => {
    const [activeTab, setActiveTab] = useAtom(processActiveTabAtom);
    
    return (
        <div className="flex items-center gap-6 px-4 animate-in fade-in duration-500">
            <button 
                onClick={() => setActiveTab('workspace')}
                className={`flex items-center justify-center p-1 transition-all active:scale-90 group relative
                    ${activeTab === 'workspace' ? 'text-amber-400' : 'text-white/30 hover:text-white'}`}
                title={tr("Engine Workspace")}
            >
                <Target size={32} strokeWidth={1.5} className="group-hover:scale-110 transition-transform" />
                {activeTab === 'workspace' && <div className="absolute -bottom-1 w-1 h-1 rounded-full bg-amber-400 animate-pulse" />}
            </button>
            <button 
                onClick={() => setActiveTab('vault')}
                className={`flex items-center justify-center p-1 transition-all active:scale-90 group relative
                    ${activeTab === 'vault' ? 'text-amber-400' : 'text-white/30 hover:text-white'}`}
                title={tr("Inventory Vault")}
            >
                <Library size={32} strokeWidth={1.5} className="group-hover:scale-110 transition-transform" />
                {activeTab === 'vault' && <div className="absolute -bottom-1 w-1 h-1 rounded-full bg-amber-400 animate-pulse" />}
            </button>
            <button 
                onClick={() => setActiveTab('batch')}
                className={`flex items-center justify-center p-1 transition-all active:scale-90 group relative
                    ${activeTab === 'batch' ? 'text-amber-400' : 'text-white/30 hover:text-white'}`}
                title={tr("Batch Telemetry")}
            >
                <FolderKanban size={32} strokeWidth={1.5} className="group-hover:scale-110 transition-transform" />
                {activeTab === 'batch' && <div className="absolute -bottom-1 w-1 h-1 rounded-full bg-amber-400 animate-pulse" />}
            </button>
        </div>
    );
};

// The Single / Batch switch is the page's own (CreateItem's Segmented); a
// second copy here drove the same atom.
const UploadBar: React.FC = () => {
    const setItemData = useSetAtom(uploadItemDataAtom);
    const [, setUploadWizardOpen] = useAtom(isUploadWizardOpenAtom);
    const [aiEnabled, setAiEnabled] = useAtom(isAiProcessingEnabledAtom);

    // The Add Entry screen as a modal (UploadWizard), on a clean slate. It
    // takes every book; v326 is only the starting choice.
    const openEntryModal = () => {
        setItemData({ vendorId: '', workbook: 'v326' });
        setUploadWizardOpen(true);
    };

    return (
        <div className="flex items-center gap-4 w-full">
            <ModuleBadge icon="upload" label={tr("Add Entry")} color="var(--color-upload)" />
            
            <div className="flex items-center gap-1.5 ml-2">
                <StudioAction 
                    icon={FolderUp}
                    label={tr("Add Entry")}
                    active={false}
                    onClick={openEntryModal}
                />
                <div className="w-px h-6 bg-white/10 mx-2" />
                <StudioAction 
                    icon={Brain}
                    label={tr("AI PROCESSES")}
                    active={aiEnabled}
                    onClick={() => setAiEnabled(!aiEnabled)}
                    color={aiEnabled ? '#38bdf8' : '#777'}
                />
            </div>
        </div>
    );
};

const ControlBar: React.FC = () => (
    <>
        <ModuleBadge icon="shield" label={tr("Control")} color="var(--color-control)" />
        <div className="ml-auto">
            <span className="text-[11px] font-black text-(--text-color)/15 uppercase tracking-widest">{tr("Developer Only")}</span>
        </div>
    </>
);


export function MainHeader() {
    const [activeView, setView] = useAtom(activeViewAtom);
    const [sidebarState, setSidebarState] = useAtom(sidebarStateAtom);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [performanceMode, setPerformanceMode] = useAtom(performanceModeAtom);
    const [appLanguage, setAppLanguage] = useAtom(languageAtom);
    const [theme, setTheme] = useAtom(themeAtom);
    const [isBagOpen, setIsBagOpen] = useAtom(isStoreBagOpenAtom);
    const bagCount = useAtomValue(storeShoppingBagAtom).length;
    const [currencyMode, setCurrencyMode] = useAtom(currencyModeAtom);
    const [sentTruckId, setSentTruckId] = useAtom(sentTruckIdAtom);
    const [onyxApiKey, setOnyxApiKey] = useAtom(onyxApiKeyAtom);
    const [artifactConfig, setArtifactConfig] = useAtom(inventoryArtifactConfigAtom);
    const [isBotOrbOpen, setIsBotOrbOpen] = useAtom(isBotOrbOpenAtom);
    const statusSets = useAtomValue(inventoryStatusSetsAtom);

    const inventory = useAtomValue(inventoryAtom);
    const financeDocs = useAtomValue(financeDataAtom);
    const logisticsDocs = useAtomValue(logisticsDataAtom);
    const exchangeRate = useAtomValue(exchangeRateAtom);
    const liveExchangeRateValue = useAtomValue(liveExchangeRateAtom);
    const [isExporting, setIsExporting] = useState(false);
    const [isShopifyExporting, setIsShopifyExporting] = useState(false);
    const activeVendors = useAtomValue(activeVendorsAtom);
    const logout = useLogout();
    const user = useAtomValue(userAtom);
    const isSearchOpen = useAtomValue(isInventorySearchOpenAtom);
    const isFiltersOpen = useAtomValue(isInventoryFiltersPanelOpenAtom);
    const isViewSliderOpen = useAtomValue(isInventoryViewSliderOpenAtom);
    const selectedIds = useAtomValue(selectedInventoryIdsAtom);
    const exportSelectedTrigger = useAtomValue(inventoryExportSelectedXLSXTriggerAtom);

    useEffect(() => {
        if (exportSelectedTrigger > 0) {
            handleExportSelectedXLSX();
        }
    }, [exportSelectedTrigger]);

    // Statuses that are store/catalog items — excluded from the export
    const EXCLUDED_STATUSES = new Set(['available', 'avaiable', 'catalog', 'store']);

    // ─── SELECTED ITEMS EXPORT (Single Sheet) ─────────────────────────────────
    const handleExportSelectedXLSX = async () => trackDocumentJob({
        templateId: 'fmt-inventory-selected-xlsx',
        kind: 'xlsx',
        season: '826',
        getSnapshot: () => ({ selectedIds })
    }, async () => {
        if (selectedIds.length === 0) {
            toast.error(tr("No items selected"));
            return;
        }
        setIsExporting(true);
        try {
            const ExcelJS = (await import('exceljs')).default;
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'Onyx.mx Studio';
            workbook.lastModifiedBy = 'Onyx.mx Studio';
            workbook.created = new Date();

            const bookRate = exchangeRate || DEFAULT_EXCHANGE_RATE;

            const exportItems = inventory.filter(item => selectedIds.includes(item.row));

            // Payment state of each item: the same sets, built the same way, as the vendor sheets of Workbook V2 (they colour the Tag cell).
            const paidItemsSet = new Set<string>();
            const pendingItemsSet = new Set<string>();
            financeDocs.forEach(d => {
                const rel = d.related_ids || d.related_inventory_ids || '';
                let ids: string[] = [];
                if (Array.isArray(rel)) ids = rel.map((id: any) => String(id));
                else if (typeof rel === 'string') ids = rel.split(',').map(s => s.trim()).filter(Boolean);
                if (d.status === 'Paid') {
                    ids.forEach(id => paidItemsSet.add(id));
                } else if (d.status === 'Pending' || d.status === 'Requested' || d.status === 'Draft' || !d.status) {
                    ids.forEach(id => pendingItemsSet.add(id));
                }
            });

            // TRK column: the shipment each item travelled in (same lookup as Workbook V2).
            const itemTrkMap = new Map<string, string>();
            try {
                const shipRes = await supabase.from('shipments').select('*').order('timestamp', { ascending: true });
                const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                for (const ship of (shipRes.data || [])) {
                    const p = typeof ship.payload === 'string' ? JSON.parse(ship.payload) : ship.payload;
                    if (!p || !p.crates || p.crates.length === 0) continue;
                    const date = new Date(ship.timestamp || ship.updated_at || Date.now());
                    const trkDateName = `TRK-${monthsShort[date.getMonth()]}${date.getDate()}`;
                    p.crates.forEach((crate: any) => {
                        (crate.items || []).forEach((cItem: any) => {
                            if (cItem.row) itemTrkMap.set(String(cItem.row), trkDateName);
                            if (cItem.itemId) itemTrkMap.set(String(cItem.itemId).toUpperCase(), trkDateName);
                        });
                    });
                }
            } catch (e) {
                console.error('Shipments lookup failed for the Selected Items export (TRK column stays empty):', e);
            }

            const imageUrlsOf = (itemData: any): string[] => {
                let allUrls: string[] = [];
                if (itemData.generatedPngUrl) allUrls.push(itemData.generatedPngUrl);
                if (itemData.generated_png_url) allUrls.push(itemData.generated_png_url);
                if (itemData.image_url) allUrls.push(itemData.image_url);
                if (itemData.item_image) allUrls.push(itemData.item_image);
                if (itemData.mediaUrls) {
                    const arr = String(itemData.mediaUrls).split(',').map(s => s.trim()).filter(Boolean);
                    allUrls.push(...arr);
                }
                return Array.from(new Set(allUrls)).map(u => getCleanImageUrl(u));
            };

            // Order: by vendor, then the vendor sheet order (workbook 825 first, then 326, tag id descending with natural sort).
            const sortKey = (it: any) => {
                const d = it.data || {};
                const n = normalizeInventoryData(d);
                const calc = calculateCodesAndPrices(n, bookRate, '326');
                const tag = (calc.bookBarcode || d.book_barcode || d.itemId || d.item_id || it.label || '').toUpperCase();
                let wb = d.workbook ? parseInt(d.workbook, 10) : 0;
                if (!wb) {
                    const match = tag.match(/^[A-Z]+(\d{3})/);
                    if (match) wb = parseInt(match[1], 10) || 0;
                }
                const rawId = d.vendor_id || d.vendorId || it.label || d.itemId || d.item_id || d.tag_id || '';
                const vid = (typeof rawId === 'string' && rawId.length >= 2) ? rawId.substring(0, 2).toUpperCase() : 'Unknown';
                const wbScore = wb === 825 ? 2 : (wb === 326 ? 1 : 0);
                return { vid, wbScore, wb, tag };
            };
            const sortedItems = [...exportItems].sort((a: any, b: any) => {
                const ka = sortKey(a);
                const kb = sortKey(b);
                if (ka.vid !== kb.vid) return ka.vid.localeCompare(kb.vid);
                if (ka.wbScore !== kb.wbScore) return kb.wbScore - ka.wbScore;
                if (ka.wb !== kb.wb) return kb.wb - ka.wb;
                return kb.tag.localeCompare(ka.tag, undefined, { numeric: true, sensitivity: 'base' });
            });

            let maxImages = 1;
            sortedItems.forEach((it: any) => { maxImages = Math.max(maxImages, imageUrlsOf(it.data || {}).length); });
            if (maxImages > 10) maxImages = 10;

            const headerColor = 'FF4F46E5';
            const vSheet = workbook.addWorksheet('Selected Items', { properties: { tabColor: { argb: headerColor } } });

            // The same columns, in the same order, as the vendor sheets of Workbook V2.
            const baseCols = vendorSheetColumns(maxImages);
            vSheet.columns = baseCols;
            const totalCols = baseCols.length;
            const getColLetter = (c: number) => { let s = '', t; while (c > 0) { t = (c - 1) % 26; s = String.fromCharCode(65 + t) + s; c = (c - t) / 26 | 0; } return s || 'A'; };

            const headers = vSheet.getRow(1).values;   // the header written by `columns`, moved to row 5 below
            vSheet.getRow(1).values = [];

            // Top band, rows 1 to 4, like a vendor sheet.
            for (let i = 1; i <= 4; i++) {
                const row = vSheet.getRow(i);
                for (let col = 1; col <= totalCols; col++) {
                    const accent = col <= 2 && (i === 1 || i === 2);
                    row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accent ? headerColor : 'FFA6A6A6' } };
                }
            }
            vSheet.getRow(1).getCell(1).value = 'Selected Items';
            vSheet.getRow(1).getCell(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
            vSheet.getRow(2).getCell(1).value = `${sortedItems.length} items`;
            vSheet.getRow(2).getCell(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
            vSheet.getRow(3).getCell(1).value = new Date().toLocaleDateString('en-US');
            vSheet.getRow(3).getCell(1).font = { italic: true };

            // Row 5: headers
            vSheet.getRow(5).values = headers;
            vSheet.getRow(5).eachCell(cell => {
                cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerColor } };
                cell.alignment = { horizontal: 'center' };
                cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
            });
            vSheet.autoFilter = { from: 'A5', to: `${getColLetter(totalCols)}5` };

            const cmToIn = (cm: any) => {
                const val = parseFloat(cm);
                return isNaN(val) ? '' : (val / 2.54).toFixed(2);
            };
            const kgToLbs = (kg: any) => {
                const val = parseFloat(kg);
                return isNaN(val) ? '' : (val * 2.20462).toFixed(2);
            };

            let rowNo = 6;
            let sumQty = 0;
            let sumMxn = 0;
            let sumUsd = 0;
            sortedItems.forEach((item: any) => {
                const itemData = item.data || {};
                const norm = normalizeInventoryData(itemData);
                const calculated = calculateCodesAndPrices(norm, bookRate, '326');
                const tag = (calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || item.label || '').toUpperCase();
                const wbMatch = tag.match(/^[A-Z]+(\d{3})/);
                const is825 = (wbMatch ? parseInt(wbMatch[1], 10) : 0) === 825;

                const qty = parseInt(itemData.quantity || '1', 10) || 1;
                const priceMxn = parseFloat(itemData.price || itemData.acquisition_price_mxn || '0') || 0;
                const totalMxn = Math.round(priceMxn * qty);
                const priceUsd = priceMxn / bookRate;
                const totalUsd = totalMxn / bookRate;
                sumQty += qty;
                sumMxn += totalMxn;
                sumUsd += totalUsd;

                const rawDateVal = itemData.created_at || itemData.createdAt || item.created_at || item.createdAt || Date.now();
                const formattedDate = new Date(rawDateVal).toLocaleDateString('en-US');
                const urls = imageUrlsOf(itemData);

                const rowData: any = {
                    date: formattedDate,
                    shape_type: ((itemData.shape || '') + ' ' + (itemData.type || itemData.shortDescription || '')).trim().toUpperCase(),
                    color_material: ((itemData.color || '') + ' ' + (itemData.material || '')).trim().toUpperCase(),
                    tag_id: calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || item.label || '',
                    quantity: qty,
                    weight: itemData.WEIGHT || itemData.weightKg || itemData.weight_kg || itemData.weight || '',
                    height_cm: itemData.Height || itemData.height || itemData.heightCm || itemData.height_cm || '',
                    width_cm: itemData.Width || itemData.width || itemData.widthCm || itemData.width_cm || '',
                    depth_cm: itemData.depth || itemData.Depth || itemData.depthCm || itemData.depth_cm || itemData.lengthCm || itemData.length_cm || itemData.Length || itemData.length || '',
                    pounds: itemData.weightLbs || itemData.weight_lbs || kgToLbs(itemData.WEIGHT || itemData.weightKg || itemData.weight_kg || itemData.weight),
                    height_in: itemData.heightIn || itemData.height_in || cmToIn(itemData.Height || itemData.height || itemData.heightCm || itemData.height_cm),
                    width_in: itemData.widthIn || itemData.width_in || cmToIn(itemData.Width || itemData.width || itemData.widthCm || itemData.width_cm),
                    depth_in: itemData.depthIn || itemData.depth_in || cmToIn(itemData.depth || itemData.Depth || itemData.depthCm || itemData.depth_cm || itemData.lengthCm || itemData.length_cm || itemData.Length || itemData.length),
                    price_mxn: priceMxn,
                    total_mxn: totalMxn,
                    price_usd: priceUsd,
                    total_usd: totalUsd,
                    acq_code: calculated.bookAqCode || '-',
                    landed_code: calculated.bookLandCode || '-',
                    retail: calculated.bookRetail || 0,
                    trk: itemTrkMap.get(String(item.row)) || itemTrkMap.get(String(itemData.itemId || itemData.item_id || itemData.tag_id || '').toUpperCase()) || ''
                };
                for (let k = 0; k < maxImages; k++) {
                    const url = k < urls.length ? cleanExcelUrl(urls[k]) : '';
                    // A hyperlink value, not a HYPERLINK() formula: a quote or a long URL in a formula corrupts the sheet.
                    rowData[`image_${k + 1}`] = url ? { text: `View Image ${k + 1}`, hyperlink: url } : '';
                }

                const row = vSheet.addRow(rowData);

                const isOdd = rowNo % 2 !== 0;
                const itemDbId = String(itemData.id || item.id);
                const isPaidItem = paidItemsSet.has(itemDbId);
                const isPendingItem = pendingItemsSet.has(itemDbId);
                const zebra = isOdd ? 'FFD1D5DB' : 'FFFFFFFF';

                row.eachCell({ includeEmpty: true }, (cell, colNum) => {
                    if (colNum > totalCols) return;
                    let fill = zebra;
                    if (colNum === 4) {   // Tag column: blue = 825 (prepaid), green = paid, yellow = payment pending
                        if (is825) fill = 'FF38BDF8';
                        else if (isPaidItem) fill = 'FF92D050';
                        else if (isPendingItem) fill = 'FFFFFF00';
                    }
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
                    cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                    if (colNum > 21) cell.alignment = { horizontal: 'center', vertical: 'middle' };   // image columns
                });
                rowNo++;
            });

            // Totals at the bottom: SUM formulas over the item rows, with the computed value stored as the cached result so a viewer that does not recalculate (iPhone preview) still shows the figures.
            const lastItemRow = rowNo - 1;
            const hasRows = lastItemRow >= 6;
            const totalRow = vSheet.addRow({
                tag_id: `TOTAL (${sortedItems.length} items)`,
                quantity: hasRows ? { formula: `SUM(E6:E${lastItemRow})`, result: sumQty } : 0,
                total_mxn: hasRows ? { formula: `SUM(O6:O${lastItemRow})`, result: sumMxn } : 0,
                total_usd: hasRows ? { formula: `SUM(Q6:Q${lastItemRow})`, result: sumUsd } : 0
            });
            totalRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
                if (colNum > totalCols) return;
                cell.font = { bold: true };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1D5DB' } };
                cell.border = { top: { style: 'medium' }, left: { style: 'thin' }, bottom: { style: 'medium' }, right: { style: 'thin' } };
            });
            const noteRow = vSheet.addRow({ tag_id: `USD at ${bookRate} MXN per USD` });
            noteRow.getCell('tag_id').font = { italic: true, color: { argb: 'FF6B7280' } };
            vSheet.views = [{ state: 'frozen', ySplit: 5 }];

            { const repaired = sanitizeWorkbookForExcel(workbook); if (repaired.fixed) console.warn('Excel export: repaired', repaired.fixed, 'cells before writing', repaired.notes); }
            if (workbook.worksheets.length === 0) { toast.error(tr("Nothing to export: no sheets were created. Check your filters and selection.")); return; }
            const buffer = await workbook.xlsx.writeBuffer();
            const dateStr = new Date().toLocaleDateString('es-MX').replace(/\//g, '-');
            saveExportFile(new Blob([buffer], { type: XLSX_MIME }), `Onyx-mx_Selected_Items_${dateStr}.xlsx`);
            toast.success(tr("Selected Items WorkBook Ready"), { icon: '📦' });
        } catch (error) {
            console.error('Selected export failed:', error);
            toast.error(tr("Selected Items Export Failed"));
        } finally {
            setIsExporting(false);
        }
    });

    // ─── FULL WORKBOOK EXPORT (All Vendors, All Content) ─────────────────────
    const handleMasterExportXLSX = async () => trackDocumentJob({
        templateId: 'fmt-master-book-326-xlsx',
        kind: 'xlsx',
        season: 'legacy',
        workbook: 'v326'
    }, async () => {
        setIsExporting(true);
        try {
            const ExcelJS = (await import('exceljs')).default;
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'Onyx.mx Studio';
            workbook.lastModifiedBy = 'Onyx.mx Studio';
            workbook.created = new Date();

            const partialPayIds = new Set(statusSets.partialPayIds);
            const fullPayIds = new Set(statusSets.fullPayIds);
            const requestedAcqIds = new Set(statusSets.requestedAcqIds);
            const paymentDateMap = new Map<string, string>();

            const paidMap = new Map<string, number>();
            const requestedMap = new Map<string, number>();

            financeDocs.forEach(d => {
                const rel = d.related_ids || d.related_inventory_ids || '';
                let ids: string[] = [];
                if (Array.isArray(rel)) ids = rel.map((id: any) => String(id));
                else if (typeof rel === 'string') ids = rel.split(',').map(s => s.trim()).filter(Boolean);
                
                const amount = Number(d.amount || 0);
                if (amount <= 0) return;

                if (d.status === 'Paid') {
                    ids.forEach(id => paidMap.set(id, (paidMap.get(id) || 0) + amount));
                    const pDate = d.date || d.pay_date || d.created_at;
                    if (pDate) ids.forEach(id => paymentDateMap.set(id, pDate));
                } else if (d.status === 'Requested') {
                    ids.forEach(id => requestedMap.set(id, (requestedMap.get(id) || 0) + amount));
                }
            });

            // CRITICAL: Expand payment sets with alternate keys (tag_id, book_barcode, itemId)
            // so that TRK manifest items (keyed by tag_id) can be matched
            inventory.forEach(item => {
                const id = String(item.data.id || item.row);
                const norm = normalizeInventoryData(item.data);
                let targetSet: Set<string> | null = null;
                if (fullPayIds.has(id)) targetSet = fullPayIds;
                else if (partialPayIds.has(id)) targetSet = partialPayIds;
                else if (requestedAcqIds.has(id)) targetSet = requestedAcqIds;
                
                if (targetSet) {
                    // Add all known identifiers so manifest items can match
                    [String(item.row), norm.itemId, norm.tag_id, norm.book_barcode, norm.item_id,
                     item.data?.itemId, item.data?.book_barcode, item.data?.item_id
                    ].forEach(k => {
                        if (k && k !== '-' && k !== '' && k !== 'undefined' && k !== 'null') {
                            targetSet!.add(String(k));
                            targetSet!.add(String(k).toUpperCase());
                        }
                    });
                }
            });

            const internetRate = liveExchangeRateValue || exchangeRate;
            const bookRate = exchangeRate || DEFAULT_EXCHANGE_RATE;

            // 1. DATA PREPARATION (Fetch shipments and full registry early for filtering)
            let crateToTruck = new Map<string, string>();
            let shipments: any[] = [];
            let allInventory: any[] = [];
            let allProduction: any[] = [];

            try {
                // Helper to fetch all records using pagination
                const fetchAll = async (table: 'inventory' | 'production') => {
                    let all: any[] = [];
                    let page = 0;
                    const pageSize = SYNC_PAGE_SIZE;
                    while (true) {
                        const { data, error } = await supabase.from(table).select(syncSelect(table)).order('id').range(page * pageSize, (page + 1) * pageSize - 1);
                        if (error || !data || data.length === 0) break;
                        all = [...all, ...data];
                        if (data.length < pageSize) break;
                        page++;
                    }
                    return all;
                };

                const [invResData, prodResData, shipRes] = await Promise.all([
                    fetchAll('inventory'),
                    fetchAll('production'),
                    supabase.from('shipments').select('*').order('timestamp', { ascending: true })
                ]);

                allInventory = invResData || [];
                allProduction = prodResData || [];

                if (shipRes.error) console.warn('[Export] Shipments fetch error:', shipRes.error);
                else if (shipRes.data) shipments = shipRes.data;
                
                // Build current active crate map for status validation
                const activeCrates = new Map<string, any>();
                (logisticsDocs || []).forEach(d => activeCrates.set(String(d.id), d));

                shipments.forEach(s => {
                    try {
                        const p = typeof s.payload === 'string' ? JSON.parse(s.payload) : s.payload;
                        const date = new Date(s.timestamp || s.updated_at || Date.now());
                        const dateStr = !isNaN(date.getTime()) ? date.toISOString().split('T')[0] : 'N/A';
                        const trkName = s.manifest_id || `TRK-${dateStr}`;

                        if (p && p.crates) {
                            p.crates.forEach((c: any) => {
                                const cid = String(c.id);
                                if (!cid) return;

                                // VALIDATION: Only map if the crate is actually on a truck OR not in the warehouse anymore
                                // If it exists in active docs but its status is NOT deployed/shipped, ignore this old shipment mapping
                                const activeCrate = activeCrates.get(cid);
                                if (activeCrate) {
                                    const aStatus = (activeCrate.status || '').toLowerCase();
                                    if (aStatus !== 'deployed' && aStatus !== 'shipped' && aStatus !== 'in transit') {
                                        return; // This crate was cleared and is now being reused (e.g. for Production)
                                    }
                                }
                                
                                crateToTruck.set(cid, trkName);
                            });
                        }
                    } catch (e) { console.warn('[Export] Payload parse error:', e); }
                });
            } catch (err) {
                console.error('[Export] Critical pre-fetch failure:', err);
            }

            const exportItems = inventory.filter(item => {
                const status = (item.data.status || '').toLowerCase().trim();
                return !EXCLUDED_STATUSES.has(status);
            });

            // --- CRATE CATEGORIZATION ---
            const allCrates = (logisticsDocs || []).filter(d =>
                ['crate', 'pallet', 'cardboard'].includes((d.type || '').toLowerCase())
            );
            
            const juanCrates = allCrates.filter(c => (c.vendors || '').toLowerCase().includes('juan'));
            const simonaCrates = allCrates.filter(c => (c.vendors || '').toLowerCase().includes('simona'));
            const otherCrates = allCrates.filter(c => {
                const v = (c.vendors || '').toLowerCase();
                return !v.includes('juan') && !v.includes('simona') && v !== '' && v !== 'internal';
            });
            const internalCrates = allCrates.filter(c => {
                const v = (c.vendors || '').toLowerCase();
                return !v.includes('juan') && !v.includes('simona') && (v === '' || v === 'internal');
            });

            const vendorGroups: Record<string, any[]> = {};
            
            // Add Inventory Items
            exportItems.forEach(item => {
                const d = item.data as any;
                const rawId = d.vendor_id || d.vendorId || item.label || d.itemId || d.item_id || d.tag_id || '';
                const prefixId = (typeof rawId === 'string' && rawId.length >= 2) ? rawId.substring(0, 2).toUpperCase() : '';
                let vid = prefixId || 'Unknown';
                if (!vendorGroups[vid]) vendorGroups[vid] = [];
                vendorGroups[vid].push(item);
            });

            // Add Vendor Crates as items in vendor sheets
            otherCrates.forEach(c => {
                const vid = (c.vendors || 'Unknown').toUpperCase();
                if (!vendorGroups[vid]) vendorGroups[vid] = [];
                vendorGroups[vid].push({
                    row: c.id,
                    label: c.id,
                    data: {
                        id: c.id,
                        item_number: 'CRATE',
                        description: `${c.type || 'Crate'} - ${c.description || ''}`,
                        quantity: 1,
                        price: c.cost_mxn,
                        acquisition_price_mxn: c.cost_mxn,
                        status: c.status,
                        width_cm: c.width_cm,
                        height_cm: c.height_cm,
                        length_cm: c.length_cm,
                        weight_kg: c.weight_kg
                    }
                });
            });

            // 1. SUMMARY SHEET DASHBOARD
            const summarySheet = workbook.addWorksheet('Summary');
            summarySheet.columns = [
                { header: 'VENDOR / SECTION', key: 'vendor', width: 30 },
                { header: 'INV ITEMS (ACQ/PROD)', key: 'items', width: 22 },
                { header: 'TOTAL SPEND (MXN)', key: 'total_mxn', width: 22, style: { numFmt: '#,##0' } },
                { header: 'SPEND (USD - Inet Rate)', key: 'total_usd', width: 25, style: { numFmt: '#,##0' } },
                { header: 'PAID (MXN)', key: 'paid_mxn', width: 18, style: { numFmt: '#,##0' } },
                { header: 'PENDING (MXN)', key: 'pending_mxn', width: 18, style: { numFmt: '#,##0' } }
            ];

            // Apply Header Styling
            summarySheet.getRow(1).eachCell(cell => {
                cell.font = EXCEL_STYLES.fonts.header;
                cell.fill = EXCEL_STYLES.fills.header;
                cell.alignment = { horizontal: 'center' };
            });

            const totalAll = financeDocs.reduce((s, d) => s + (d.amount ?? 0) + (d.commission ?? 0), 0);
            const totalPaid = financeDocs.filter(d => d.status === 'Paid').reduce((s, d) => s + (d.amount ?? 0) + (d.commission ?? 0), 0);
            const totalPend = totalAll - totalPaid;
            
            summarySheet.addRow({ vendor: '── OVERVIEW ──' });
            summarySheet.addRow({ 
                vendor: 'Grand Total', 
                items: exportItems.filter(i => ['acquisition', 'production'].includes((i.data.status || '').toLowerCase())).length,
                total_mxn: totalAll, 
                total_usd: totalAll / internetRate,
                paid_mxn: totalPaid, 
                pending_mxn: totalPend
            });
            summarySheet.addRow({ vendor: 'Internet Exchange Rate', total_usd: internetRate });
            summarySheet.addRow({ vendor: 'Book Exchange Rate', total_usd: bookRate });
            summarySheet.addRow({}); // Spacer

            // Aggregate by Vendor
            const vendorRollup: Record<string, { total: number, paid: number, items: number }> = {};
            
            // From Finance
            financeDocs.forEach(d => {
                const v = d.vendor_id || 'Other';
                if (!vendorRollup[v]) vendorRollup[v] = { total: 0, paid: 0, items: 0 };
                const amt = (d.amount || 0) + (d.commission || 0);
                vendorRollup[v].total += amt;
                if (['Paid', 'Sent', 'Dispersed'].includes(d.status)) vendorRollup[v].paid += amt;
            });

            // From Crates (Juan/Simona/Other) - Only add if not already in finance
            const allCratesForSummary = [...juanCrates, ...simonaCrates, ...otherCrates];
            allCratesForSummary.forEach(c => {
                const v = (c.vendors || 'INTERNAL').toUpperCase();
                if (!vendorRollup[v]) vendorRollup[v] = { total: 0, paid: 0, items: 0 };
                
                // Check if this specific crate is already covered by a finance request
                const isRequested = financeDocs.some(d => 
                    (d.vendor_id === v || d.vendor_id === 'Crates') && 
                    (d.related_ids?.includes(c.id) || d.related_inventory_ids?.split(',').includes(c.id))
                );

                if (!isRequested) {
                    vendorRollup[v].total += (c.cost_mxn || 0);
                }
            });
            
            // From Inventory (only acquisition/production)
            exportItems.forEach(item => {
                const status = (item.data.status || '').toLowerCase();
                if (status === 'acquisition' || status === 'production') {
                    const d = item.data as any;
                    const rawId = d.vendor_id || d.vendorId || item.label || d.itemId || d.item_id || d.tag_id || '';
                    const prefixId = (typeof rawId === 'string' && rawId.length >= 2) ? rawId.substring(0, 2).toUpperCase() : '';
                    let vid = prefixId || 'Unknown';
                    if (!vendorRollup[vid]) vendorRollup[vid] = { total: 0, paid: 0, items: 0 };
                    vendorRollup[vid].items += 1;
                }
            });

            summarySheet.addRow({ vendor: '── BY VENDOR (Sorted by Count) ──' });
            Object.entries(vendorRollup)
                .filter(([vid]) => {
                    const vUpper = vid.toUpperCase();
                    return vUpper !== 'OTHER' && vUpper !== 'CRATE' && vUpper !== 'CRATES';
                })
                .sort((a, b) => b[1].items - a[1].items)
                .forEach(([vid, v]) => {
                const vColor = getVendorColor(vid);
                const contrastColor = getContrastColor(vColor);
                
                const row = summarySheet.addRow({
                    vendor: (vendors as any)[vid]?.name || vid,
                    items: v.items,
                    total_mxn: v.total,
                    total_usd: v.total / internetRate,
                    paid_mxn: v.paid,
                    pending_mxn: v.total - v.paid
                });
                row.getCell('vendor').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vColor } };
                row.getCell('vendor').font = { bold: true, color: { argb: contrastColor } };
            });
            summarySheet.addRow({});

            const catMap: Record<string, { total: number; paid: number }> = {};
            financeDocs.forEach(d => {
                const cat = d.subcategory || d.category || 'Other';
                if (!catMap[cat]) catMap[cat] = { total: 0, paid: 0 };
                const amt = (d.amount || 0) + (d.commission || 0);
                catMap[cat].total += amt;
                if (d.status === 'Paid') catMap[cat].paid += amt;
            });

            summarySheet.addRow({ vendor: '── BY CATEGORY ──' });
            Object.entries(catMap).sort((a,b) => b[1].total - a[1].total).forEach(([cat, v]) => {
                const row = summarySheet.addRow({
                    vendor: cat, 
                    total_mxn: v.total, 
                    total_usd: v.total / internetRate,
                    paid_mxn: v.paid, 
                    pending_mxn: v.total - v.paid
                });
                row.getCell('vendor').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: getCategoryColor(cat) } };
                row.getCell('vendor').font = { bold: true, color: { argb: 'FFFFFFFF' } };
            });
            summarySheet.addRow({});

            const destMap: Record<string, { total: number; paid: number }> = {};
            financeDocs.forEach(d => {
                const destId = d.destination;
                const destName = destinationsConfig[destId as keyof typeof destinationsConfig]?.name || destId || 'Other';
                if (!destMap[destName]) destMap[destName] = { total: 0, paid: 0 };
                const amt = (d.amount || 0) + (d.commission || 0);
                destMap[destName].total += amt;
                if (d.status === 'Paid') destMap[destName].paid += amt;
            });

            summarySheet.addRow({ vendor: '── BY DESTINATION ──' });
            Object.entries(destMap).sort((a,b) => b[1].total - a[1].total).forEach(([dest, v]) => {
                summarySheet.addRow({
                    vendor: dest,
                    total_mxn: v.total,
                    total_usd: v.total / internetRate,
                    paid_mxn: v.paid,
                    pending_mxn: v.total - v.paid
                });
            });
            summarySheet.addRow({});

            // 2. FINANCE LEDGER SHEET
            const ledgerSheet = workbook.addWorksheet('Finance Ledger');
            const ledgerCols = [
                { header: 'DATE', key: 'date', width: 12 },
                { header: 'DESCRIPTION', key: 'description', width: 35 },
                { header: 'CATEGORY', key: 'category', width: 15 },
                { header: 'VENDOR', key: 'vendor', width: 10 },
                { header: 'DESTINATION', key: 'destination', width: 18 },
                { header: 'AMOUNT (MXN)', key: 'amount', width: 15, style: { numFmt: '#,##0' } },
                { header: 'FEES (MXN)', key: 'commission', width: 15, style: { numFmt: '#,##0' } },
                { header: 'TOTAL (MXN)', key: 'total', width: 15, style: { numFmt: '#,##0' } },
                { header: 'STATUS', key: 'status', width: 12 },
                { header: 'PAY DATE', key: 'pay_date', width: 12 },
                { header: 'REFERENCE', key: 'reference', width: 20 }
            ];
            ledgerSheet.columns = ledgerCols;

            ledgerSheet.getRow(1).eachCell(cell => {
                cell.font = EXCEL_STYLES.fonts.header;
                cell.fill = EXCEL_STYLES.fills.header;
            });

            financeDocs.forEach((r, idx) => {
                const row = ledgerSheet.addRow({
                    date: r.date ? new Date(r.date).toLocaleDateString() : '',
                    description: r.description || '',
                    category: r.subcategory || r.category || '',
                    vendor: r.vendor_id || '',
                    destination: destinationsConfig[r.destination as keyof typeof destinationsConfig]?.name || r.destination || '',
                    amount: r.amount ?? 0,
                    commission: r.commission ?? 0,
                    total: (r.amount ?? 0) + (r.commission ?? 0),
                    status: r.status || 'Requested',
                    pay_date: r.pay_date ? new Date(r.pay_date).toLocaleDateString() : '',
                    reference: r.reference || ''
                });

                // Styling Ledger row
                const statusColor = getStatusColor(r.status || 'Requested');
                row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: statusColor } };
                row.getCell('status').font = { bold: true, color: { argb: 'FFFFFFFF' } };
                
                const vCode = r.vendor_id || '';
                if (vCode) {
                    const vColor = getVendorColor(vCode);
                    const contrast = getContrastColor(vColor);
                    row.getCell('vendor').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vColor } };
                    row.getCell('vendor').font = { bold: true, color: { argb: contrast } };
                }
                
                const catColor = getCategoryColor(r.subcategory || r.category || '');
                row.getCell('category').font = { color: { argb: catColor }, bold: true };

                if (idx % 2 === 0) row.eachCell(c => { if (!c.fill?.type) c.fill = EXCEL_STYLES.fills.zebra; });
            });

            // 3. CRATES & PALLETS DATABASE SHEET
            const getCrateBarcodes = (crateId: string, visited = new Set<string>()): string[] => {
                if (visited.size > 50 || visited.has(crateId)) return []; // Safety depth limit
                visited.add(crateId);
                
                const crate = (logisticsDocs || []).find(d => d.id === crateId);
                if (!crate) return [];
                
                let barcodes: string[] = [];
                if (crate.inventory_ids) {
                    const entries = crate.inventory_ids.split(',').filter(Boolean);
                    entries.forEach((entry: string) => {
                        const [id] = entry.split(':');
                        const inv = (inventory || []).find(i => String(i.row) === id);
                        if (inv) {
                            try {
                                const norm = normalizeInventoryData(inv.data);
                                // A stored barcode is what is printed on the item; compute one
                                // only when none is stored, and always at the book rate.
                                const calc = calculateCodesAndPrices(norm, DEFAULT_EXCHANGE_RATE, '326');
                                const tag = calc.bookBarcode || norm.itemId || String(inv.row);
                                if (tag) barcodes.push(tag);
                            } catch (e) { console.warn('Item barcode calculation failed:', e); }
                        }
                    });
                }
                
                const children = (logisticsDocs || []).filter(d => d.parent_id === crateId);
                children.forEach(child => {
                    barcodes = [...barcodes, ...getCrateBarcodes(child.id, visited)];
                });
                return barcodes;
            };

            const cratesSheet = workbook.addWorksheet('Crates & Pallets');
            cratesSheet.columns = [
                { header: 'ID', key: 'id', width: 22 },
                { header: 'TYPE', key: 'type', width: 14 },
                { header: 'DIMENSIONS (WxLxH)', key: 'dims', width: 28 },
                { header: 'WEIGHT (KG)', key: 'weight', width: 15, style: { numFmt: '#,##0.00' } },
                { header: 'SUPPLIER', key: 'supplier', width: 18 },
                { header: 'PRICE (MXN)', key: 'cost_mxn', width: 18, style: { numFmt: '#,##0' } },
                { header: 'CONTENTS SUMMARY', key: 'contents', width: 60 },
                { header: 'TRK', key: 'trk', width: 18 },
                { header: 'STATUS', key: 'status', width: 15 }
            ];

            cratesSheet.getRow(1).eachCell(cell => {
                cell.font = EXCEL_STYLES.fonts.header;
                cell.fill = EXCEL_STYLES.fills.header;
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
            });

            const exportCrates = (logisticsDocs || []).filter(d => 
                ['crate', 'pallet', 'cardboard'].includes((d.type || '').toLowerCase())
            );

            const groups = [
                { label: 'INTERNAL EMPTY INVENTORY', status: ['Empty'] },
                { label: 'INTERNAL PACKED INVENTORY', status: ['Packed', 'Partial'] },
                { label: 'INTERNAL DEPLOYED / IN TRANSIT', status: ['Deployed', 'In Transit'] }
            ];

            groups.forEach(group => {
                const groupItems = internalCrates.filter(c => group.status.includes(c.status || 'Empty'));
                if (groupItems.length === 0) return;

                // Add group header row
                const headerRow = cratesSheet.addRow({ id: group.label });
                cratesSheet.mergeCells(headerRow.number, 1, headerRow.number, cratesSheet.columns.length);
                headerRow.eachCell(cell => {
                    cell.font = { ...EXCEL_STYLES.fonts.header, size: 11, italic: true };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }; // Light gray divider
                    cell.alignment = { horizontal: 'left', indent: 1 };
                });

                groupItems.forEach((c, idx) => {
                    const allBarcodes = getCrateBarcodes(c.id);
                    const barcodeSummary = allBarcodes.length > 0 ? `[${allBarcodes.join(', ')}]` : '';
                    const contents = (c.contents_summary || '') + (barcodeSummary ? (c.contents_summary ? ' | ' : '') + barcodeSummary : '');

                    const row = cratesSheet.addRow({
                        id: String(c.id || '').toUpperCase(),
                        type: (c.type || 'Crate').toUpperCase(),
                        dims: `${c.width_cm || 0} x ${c.length_cm || 0} x ${c.height_cm || 0} CM`,
                        weight: parseFloat(String(c.weight_kg || '0')) || 0,
                        supplier: (c.vendors || 'INTERNAL').toUpperCase(),
                        cost_mxn: parseFloat(String(c.cost_mxn || '0')) || 0,
                        contents,
                        trk: crateToTruck.get(c.id) || '',
                        status: (c.status || 'Empty').toUpperCase()
                    });

                    if (idx % 2 === 0) row.eachCell(cell => { if (!cell.fill?.type) cell.fill = EXCEL_STYLES.fills.zebra; });
                    row.eachCell(cell => {
                        cell.alignment = { vertical: 'middle', wrapText: true };
                    });
                });
            });

            // 3.5 JUAN & SIMONA PROVIDER SHEETS
            [
                { name: 'JUAN', crates: juanCrates, color: 'FF3B82F6' },
                { name: 'SIMONA', crates: simonaCrates, color: 'FFF43F5E' }
            ].forEach(prov => {
                if (prov.crates.length === 0) return;
                const pSheet = workbook.addWorksheet(prov.name, { properties: { tabColor: { argb: prov.color } } });
                pSheet.columns = [
                    { header: 'ID / KEY', key: 'id', width: 25 },
                    { header: 'TYPE', key: 'type', width: 14 },
                    { header: 'DIMENSIONS', key: 'dims', width: 28 },
                    { header: 'QTY', key: 'qty', width: 8 },
                    { header: 'PRICE (MXN)', key: 'price', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'TOTAL (MXN)', key: 'total', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'STATUS', key: 'status', width: 15 },
                    { header: 'TRK', key: 'trk', width: 18 },
                    { header: 'CONTENTS', key: 'contents', width: 40 }
                ];

                pSheet.getRow(1).eachCell(cell => {
                    cell.font = EXCEL_STYLES.fonts.header;
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: prov.color } };
                    cell.font = { ...EXCEL_STYLES.fonts.header, color: { argb: 'FFFFFFFF' } };
                    cell.alignment = { horizontal: 'center' };
                });

                // Grouping Logic
                const emptyCrates = prov.crates.filter(c => c.status === 'Empty' || c.status === 'empty');
                const activeCrates = prov.crates.filter(c => c.status !== 'Empty' && c.status !== 'empty');

                // Add Empty Grouped
                if (emptyCrates.length > 0) {
                    const emptyGroups: Record<string, any> = {};
                    emptyCrates.forEach(c => {
                        // Group by type, dimensions, AND price
                        const key = `${c.type}-${c.width_cm}x${c.length_cm}x${c.height_cm}-${c.cost_mxn}`;
                        if (!emptyGroups[key]) {
                            emptyGroups[key] = { ...c, qty: 0 };
                        }
                        emptyGroups[key].qty += 1;
                    });

                    Object.values(emptyGroups).forEach(g => {
                        pSheet.addRow({
                            id: 'GROUPED EMPTY',
                            type: (g.type || 'Crate').toUpperCase(),
                            dims: `${g.width_cm}x${g.length_cm}x${g.height_cm} CM`,
                            qty: g.qty,
                            price: g.cost_mxn,
                            total: g.cost_mxn * g.qty,
                            status: 'EMPTY'
                        });
                    });
                }

                if (activeCrates.length > 0) {
                    const headerRow = pSheet.addRow({ id: '── PACKED / DEPLOYED ──' });
                    pSheet.mergeCells(headerRow.number, 1, headerRow.number, pSheet.columns.length);
                    headerRow.font = { italic: true, bold: true, size: 10 };
                    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };

                    activeCrates.forEach(c => {
                        const allBarcodes = getCrateBarcodes(c.id);
                        const contents = (c.contents_summary || '') + (allBarcodes.length > 0 ? ` [${allBarcodes.join(', ')}]` : '');
                        pSheet.addRow({
                            id: String(c.id).toUpperCase(),
                            type: (c.type || 'Crate').toUpperCase(),
                            dims: `${c.width_cm}x${c.length_cm}x${c.height_cm} CM`,
                            qty: 1,
                            price: c.cost_mxn,
                            total: c.cost_mxn,
                            status: (c.status || '').toUpperCase(),
                            trk: crateToTruck.get(c.id) || '',
                            contents
                        });
                    });
                }
            });

            // 4. DEPLOYED TRUCK CONSOLIDATED SHEETS
            const monthsShort = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
            
            // Enhanced Inventory Map (Super-Index)
            const invMap = new Map<string, any>();
            const normalizeKey = (k: any) => String(k || '').trim().toUpperCase();
            const stripKey = (k: any) => String(k || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
            
            const indexItem = (item: any) => {
                if (!item || !item.data) return;
                const d = item.data;
                const rawKeys = [
                    item.row,
                    d.id,
                    d.itemId,
                    d.item_id,
                    d.tag_id,
                    d.book_barcode,
                    d.bookBarcode,
                    d.item_number,
                    d.itemNumber,
                    d.description,
                    d.short_description,
                    d.shortDescription,
                    `${d.shape || d.type || ''} ${d.shortDescription || d.description || ''}`
                ];
                
                const finalKeys = new Set<string>();
                rawKeys.forEach(k => {
                    if (k) {
                        const nk = normalizeKey(k);
                        const sk = stripKey(k);
                        if (nk && nk !== 'UNDEFINED' && nk !== 'NULL') finalKeys.add(nk);
                        if (sk && sk !== 'UNDEFINED' && sk !== 'NULL') finalKeys.add(sk);
                    }
                });

                finalKeys.forEach(k => { 
                    const existing = invMap.get(k);
                    if (existing) {
                        existing.data = { ...existing.data, ...item.data };
                    } else {
                        invMap.set(k, { ...item }); 
                    }
                });
            };

            // DIRECT ROW MAP from inventory atom (same data source as working vendor sheets)
            // Key insight: pItem.itemId is a CALCULATED barcode like "AM32623NXM"
            // We must calculate each atom item's barcode and index by it
            const rowMap = new Map<string, any>();
            (inventory || []).forEach(item => {
                if (item && item.row != null) {
                    rowMap.set(String(item.row), item);
                    const d: Partial<InventoryItemData> = item.data || {};
                    // Index by all raw IDs
                    [d.itemId, d.item_id, d.book_barcode, d.bookBarcode].forEach(k => {
                        if (k && k !== '-' && k !== '') rowMap.set(String(k).toUpperCase(), item);
                    });
                    // CRITICAL: Also index by CALCULATED barcode (what shipment payloads store as itemId)
                    try {
                        const calcResult = calculateCodesAndPrices(d, bookRate || 1, '326');
                        if (calcResult.bookBarcode && calcResult.bookBarcode !== '-') {
                            rowMap.set(calcResult.bookBarcode.toUpperCase(), item);
                        }
                    } catch (e) {}
                }
            });

            // 1. Index from local atom (low priority fallback)
            (inventory || []).forEach(indexItem);
            (allProduction || []).forEach(indexItem);

            // 2. Index from Supabase Inventory (Acquisitions) - High Priority
            allInventory.forEach(dbItem => {
                const itemObj = { 
                    row: dbItem.id, 
                    data: {
                        ...dbItem,
                        id: dbItem.id,
                        itemId: dbItem.item_id || dbItem.item_number,
                        price: dbItem.price_mxn || dbItem.acquisition_price_mxn || dbItem.price,
                        acquisition_price_mxn: dbItem.acquisition_price_mxn || dbItem.price_mxn || dbItem.price,
                        weightKg: dbItem.weight_kg,
                        widthCm: dbItem.width_cm,
                        heightCm: dbItem.height_cm,
                        lengthCm: dbItem.length_cm,
                        bookBarcode: dbItem.book_barcode,
                        bookAqCode: dbItem.book_aq_code,
                        bookLanded: dbItem.book_landed,
                        bookRetail: dbItem.book_retail,
                        payDate: dbItem.pay_date
                    } 
                };
                indexItem(itemObj);
            });

            // 3. Index from Supabase Production (Work in Progress) - High Priority
            (allProduction || []).forEach(pItem => {
                const itemObj = {
                    row: pItem.id,
                    data: {
                        ...pItem,
                        id: pItem.id,
                        itemId: pItem.tag_id,
                        item_id: pItem.tag_id,
                        tag_id: pItem.tag_id,
                        price: pItem.price_unit,
                        acquisition_price_mxn: pItem.price_unit,
                        description: pItem.description,
                        quantity: pItem.quantity,
                        status: pItem.status
                    }
                };
                indexItem(itemObj);
            });

            // 4. DEEP RECOVERY for missing shipment items
            const allShipmentItems: any[] = [];
            (shipments || []).forEach(s => {
                try {
                    const p = typeof s.payload === 'string' ? JSON.parse(s.payload) : s.payload;
                    if (p && p.crates) {
                        p.crates.forEach((c: any) => {
                            if (c.items) allShipmentItems.push(...c.items);
                        });
                    }
                } catch (e) {}
            });

            const missingIds = new Set<string>();
            allShipmentItems.forEach(item => {
                const ik = normalizeKey(item.itemId || item.item_id || item.tag_id || item.row);
                if (ik && ik !== 'UNDEFINED' && !invMap.has(ik) && !invMap.has(stripKey(ik))) {
                    missingIds.add(ik);
                }
            });

            if (missingIds.size > 0) {
                const idList = Array.from(missingIds);
                console.log(`[Export] Deep Recovery: Fetching ${idList.length} missing items...`);
                
                // Chunk into groups of 100 to avoid URL length limits
                const chunkSize = 100;
                for (let i = 0; i < idList.length; i += chunkSize) {
                    const chunk = idList.slice(i, i + chunkSize);
                    // Quote values for PostgREST syntax: "ID1","ID2"
                    const quotedList = chunk.map(id => `"${id}"`).join(',');
                    
                    try {
                        const [invBatch, prodBatch] = await Promise.all([
                            supabase.from('inventory').select(INVENTORY_SYNC_COLUMNS).or(`item_id.in.(${quotedList}),book_barcode.in.(${quotedList}),tag_id.in.(${quotedList})`),
                            supabase.from('production').select('*').in('tag_id', chunk)
                        ]);

                        if (invBatch.data) {
                            invBatch.data.forEach(dbItem => {
                                indexItem({ row: dbItem.id, data: { ...dbItem, itemId: dbItem.item_id || dbItem.item_number } });
                            });
                        }
                        if (prodBatch.data) {
                            prodBatch.data.forEach(pItem => {
                                indexItem({ row: pItem.id, data: { ...pItem, itemId: pItem.tag_id, item_id: pItem.tag_id } });
                            });
                        }
                    } catch (e) { console.error('Deep recovery batch failed:', e); }
                }

                // After Deep Recovery, rebuild rowMap from invMap with calculated barcodes
                invMap.forEach((item, key) => {
                    if (!rowMap.has(key.toUpperCase())) rowMap.set(key.toUpperCase(), item);
                    const d = item.data || {};
                    try {
                        const calcResult = calculateCodesAndPrices(d, bookRate || 1, '326');
                        if (calcResult.bookBarcode && calcResult.bookBarcode !== '-') {
                            rowMap.set(calcResult.bookBarcode.toUpperCase(), item);
                        }
                    } catch (e) {}
                });
                console.log(`[Export] rowMap size after Deep Recovery: ${rowMap.size}`);
            }

            for (const ship of (shipments || [])) {
                try {
                    // Only include finalized shipments with a manifest ID
                    if (!ship.manifest_id) continue;
                    
                    const p = typeof ship.payload === 'string' ? JSON.parse(ship.payload) : ship.payload;
                    if (!p || !p.crates || p.crates.length === 0) continue;

                    const date = new Date(ship.timestamp || ship.updated_at || Date.now());
                    const fallbackName = `TRK-${monthsShort[date.getMonth()]}${date.getDate()}`;
                    const sheetName = ship.manifest_id || fallbackName;
                    
                    let finalSheetName = sheetName;
                    let counter = 1;
                    while (workbook.getWorksheet(finalSheetName)) {
                        finalSheetName = `${sheetName}_${counter++}`;
                    }

                    const tSheet = workbook.addWorksheet(finalSheetName, { properties: { tabColor: { argb: 'FF10B981' } } });
                    tSheet.columns = [
                        { header: 'PAY DATE', key: 'pay_date', width: 12 },
                        { header: 'BOOK BARCODE', key: 'tag_id', width: 22 },
                        { header: 'AQ CODE', key: 'aq_code', width: 12 },
                        { header: 'LD CODE', key: 'ld_code', width: 12 },
                        { header: 'DESCRIPTION', key: 'description', width: 45 },
                        { header: 'COLOR + MATERIAL', key: 'color_material', width: 35 },
                        { header: 'SIZES (CM)', key: 'sizes_metric', width: 20 },
                        { header: 'SIZES (IN)', key: 'sizes_imperial', width: 20 },
                        { header: 'WEIGHT (KG)', key: 'weight_metric', width: 15 },
                        { header: 'WEIGHT (LB)', key: 'weight_imperial', width: 15 },
                        { header: 'QTY', key: 'quantity', width: 8 },
                        { header: 'QTY TRK', key: 'qty_trk', width: 10 },
                        { header: 'ACQ COST $ (MXN)', key: 'cost_mxn', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'ACQ $ (USD)', key: 'acq_usd', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'T SHIPPED MXN', key: 'total_shipped_mxn', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'LANDED $ (MXN)', key: 'landed_mxn', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'LD $ (USD)', key: 'ld_usd', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'RETAIL $ (USD)', key: 'retail_usd', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'PAY STATUS', key: 'pay_status', width: 18 }
                    ];

                    tSheet.getRow(1).eachCell(cell => {
                        cell.font = { ...EXCEL_STYLES.fonts.header, color: { argb: 'FFFFFFFF' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
                        cell.alignment = { horizontal: 'center' };
                    });

                    let rowIndex = 0;
                    p.crates.forEach((c: any) => {
                        // Skip crates that are marked as draft or empty in this payload
                        if (c.status === 'Draft' || !c.items || c.items.length === 0) return;

                        (c.items || []).forEach((pItem: any) => {
                            try {
                                rowIndex++;

                                // PRIMARY LOOKUP: Direct row map from inventory atom
                                // This is the SAME data source that vendor sheets use successfully
                                let atomItem: any = rowMap.get(String(pItem.row));
                                if (!atomItem) atomItem = rowMap.get(String(pItem.itemId || '').toUpperCase());
                                if (!atomItem) {
                                    // Fallback to invMap (Supabase registry)
                                    for (const k of [pItem.row, pItem.itemId, pItem.item_id, pItem.tag_id]) {
                                        if (!k) continue;
                                        const found = invMap.get(normalizeKey(k)) || invMap.get(stripKey(k));
                                        if (found) { atomItem = found; break; }
                                    }
                                }

                                // === REPLICATE VENDOR SHEET APPROACH EXACTLY ===
                                // Vendor sheets use `item.data` directly. We do the same.
                                const atomData = atomItem?.data || {};
                                
                                // Price: EXACTLY like vendor sheets (line 1690)
                                // parseFloat(itemData.price || itemData.acquisition_price_mxn || '0')
                                const costMxn = parseFloat(
                                    atomData.price || atomData.acquisition_price_mxn || atomData.price_mxn || 
                                    pItem.price || pItem.acquisition_price_mxn || '0'
                                ) || 0;
                                
                                const qty = parseInt(String(atomData.quantity || pItem.qty || pItem.quantity || '1'), 10) || 1;
                                const qtyTrk = parseInt(String(pItem.qty || pItem.quantity || '1'), 10) || 1;

                                const onyxRound = (n: number) => {
                                    const floor = Math.floor(n);
                                    return (n - floor >= 0.4) ? floor + 1 : floor;
                                };

                                const costUsd = onyxRound(costMxn / (bookRate || 1));
                                const totalMxn = Math.round(costMxn * qty);
                                const landedUsd = onyxRound((costMxn / (bookRate || 1)) * 1.4);
                                const landedMxn = Math.round(costMxn * 1.4);
                                const retailUsd = onyxRound(landedUsd * 12);

                                // Normalize: same as vendor sheets (line 1703)
                                // Feed it the atom data + explicit price override
                                const normInput = { ...atomData, price: costMxn, price_mxn: costMxn };
                                const norm = normalizeInventoryData(normInput);

                                // Dimensions: use atom data directly (same fields vendor sheets use)
                                const wCm = atomData.width_cm || atomData.widthCm || atomData.width || pItem.width_cm || 0;
                                const hCm = atomData.height_cm || atomData.heightCm || atomData.height || pItem.height_cm || 0;
                                const lCm = atomData.length_cm || atomData.lengthCm || atomData.length || pItem.length_cm || 0;

                                const finalName = atomData.shortDescription || atomData.short_description || atomData.description || pItem.name || pItem.desc || 'Unit';
                                const finalMaterial = atomData.material || pItem.material || '';
                                const finalColor = atomData.color || pItem.color || '';

                                // Codes: same as vendor sheets (line 1704)
                                const calculated = calculateCodesAndPrices({ ...norm, price: costMxn, price_mxn: costMxn }, bookRate || 1, '326');

                                // TRACE: Log for first 3 items
                                if (rowIndex <= 3) {
                                    console.log(`[TRK-TRACE] Item #${rowIndex}:`, {
                                        pItemRow: pItem.row, pItemId: pItem.itemId,
                                        atomFound: !!atomItem, atomRow: atomItem?.row,
                                        atomDataKeys: Object.keys(atomData).slice(0, 15),
                                        atomPrice: atomData.price, atomPriceMxn: atomData.price_mxn, atomAcqPrice: atomData.acquisition_price_mxn,
                                        costMxn, costUsd, landedUsd, retailUsd,
                                        wCm, hCm, lCm,
                                        aqCode: calculated.bookAqCode, ldCode: calculated.bookLandCode, barcode: calculated.bookBarcode,
                                    });
                                }
                                
                                // Payment Status — use atom row ID that matches the payment sets
                                const statusLookupItem = { ...norm, id: String(atomItem?.row || pItem.row || norm.id || norm.itemId || '') };
                                const payStatusClass = getStatusClass(statusLookupItem, partialPayIds, fullPayIds, requestedAcqIds) || 'BLUE';
                                
                                const isProd = String(norm.status || atomItem?.status || '').toLowerCase().includes('production');
                                const payStatusText = payStatusClass === 'GREEN' ? 'PAID' : 
                                                    payStatusClass === 'YELLOW' ? 'REQUESTED' : 
                                                    payStatusClass === 'RED' ? (isProd ? 'ADVANCE' : 'PARTIAL') : 'NEW';

                                const payStatusColor = payStatusClass === 'GREEN' ? 'FF22C55E' : 
                                                     payStatusClass === 'YELLOW' ? 'FFFACC15' : 
                                                     payStatusClass === 'RED' ? 'FFEF4444' : 'FF38BDF8';

                                let formattedPayDate = 'N/A';
                                try {
                                    // Use atom row ID to match paymentDateMap keys
                                    const pId = atomItem?.row || pItem.row || atomData.id || pItem.itemId;
                                    const pDateVal = paymentDateMap.get(String(pId)) || paymentDateMap.get(String(atomData.itemId)) || paymentDateMap.get(String(pItem.itemId)) || atomData.pay_date || atomData.payDate || pItem.pay_date;
                                    if (pDateVal && pDateVal !== 'N/A' && pDateVal !== '') {
                                        const d = new Date(pDateVal);
                                        if (!isNaN(d.getTime())) formattedPayDate = d.toISOString().split('T')[0];
                                    }
                                } catch (e) {}

                                const row = tSheet.addRow({
                                    pay_date: formattedPayDate,
                                    tag_id: [
                                        calculated.bookBarcode,
                                        norm.book_barcode,
                                        pItem.itemId
                                    ].find(id => id && id !== '-' && id !== 'UNDEFINED' && id !== 'NULL') || '',
                                    aq_code: (calculated.bookAqCode && calculated.bookAqCode !== '-') ? calculated.bookAqCode : (norm.book_aq_code || '-'),
                                    ld_code: (calculated.bookLandCode && calculated.bookLandCode !== '-') ? calculated.bookLandCode : '-',
                                    description: `${atomData.shape || pItem.type || ''} ${finalName}`.trim(),
                                    color_material: `${finalColor} ${finalMaterial}`.trim(),
                                    sizes_metric: formatDimensionsMetricOnly(wCm, hCm, lCm),
                                    sizes_imperial: formatDimensionsImperialOnly(wCm, hCm, lCm),
                                    weight_metric: formatWeightMetricOnly(atomData.weight_kg || atomData.weightKg || pItem.weightKg || pItem.weight_kg),
                                    weight_imperial: formatWeightImperialOnly(atomData.weight_kg || atomData.weightKg || pItem.weightKg || pItem.weight_kg),
                                    quantity: qty,
                                    qty_trk: qtyTrk,
                                    cost_mxn: costMxn,
                                    acq_usd: costUsd,
                                    total_shipped_mxn: Math.round(costMxn * qtyTrk),
                                    landed_mxn: landedMxn,
                                    ld_usd: landedUsd,
                                    retail_usd: retailUsd,
                                    pay_status: payStatusText
                                });

                                if (rowIndex % 2 === 0) row.eachCell(cell => { cell.fill = EXCEL_STYLES.fills.zebra; });

                                const tagIdStr = String([
                                    calculated.bookBarcode,
                                    atomData.book_barcode,
                                    atomData.itemId || atomData.item_id,
                                    atomData.tag_id,
                                    pItem.itemId
                                ].find(id => id && id !== '-' && id !== 'UNDEFINED' && id !== 'NULL') || '');

                                const vColor = getVendorColor(tagIdStr);
                                const contrast = getContrastColor(vColor);

                                const tagCell = row.getCell('tag_id');
                                const vendorCode = tagIdStr.split('-')[0] || tagIdStr.substring(0, 2);
                                const tagColor = getVendorColor(vendorCode);
                                const rowFill: Fill = {type: 'pattern', pattern: 'solid', fgColor: { argb: tagColor } };
                                const rowFont = { color: { argb: getContrastColor(tagColor) }, bold: true };
                                
                                row.getCell('tag_id').fill = rowFill;
                                row.getCell('tag_id').font = rowFont;
                                row.getCell('tag_id').alignment = { horizontal: 'center' };

                                // Payment Status Styling
                                row.getCell('pay_status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: payStatusColor } };
                                row.getCell('pay_status').font = { bold: true, color: { argb: 'FFFFFFFF' } };
                                row.getCell('pay_status').alignment = { horizontal: 'center' };

                            } catch (e) { console.error('Row generation error:', e); }
                        });
                    });

                } catch (err) {
                    console.error('[Export] TRK sheet failure:', err);
                }
            }


            // 5. VENDOR WORKBOOKS (INDIVIDUAL SHEETS)
            Object.entries(vendorGroups).forEach(([vid, items]) => {
                // Full vendor names are confidential: exports use the vendor code (full names only in payments).
                const sheetName = vid.substring(0, 25);
                const vendorColor = getVendorColor(vid);
                const contrastColor = getContrastColor(vendorColor);

                const vSheet = workbook.addWorksheet(sheetName, { properties: { tabColor: { argb: vendorColor } } });
                
                vSheet.columns = [
                    { header: '#', key: 'item_number', width: 8 },
                    { header: 'PAY DATE', key: 'pay_date', width: 12 },
                    { header: 'BOOK BARCODE', key: 'tag_id', width: 22 },
                    { header: 'AQ CODE', key: 'aq_code', width: 12 },
                    { header: 'LD CODE', key: 'ld_code', width: 12 },
                    { header: 'DESCRIPTION', key: 'description', width: 45 },
                    { header: 'COLOR + MATERIAL', key: 'color_material', width: 35 },
                    { header: 'SIZES (CM)', key: 'sizes_metric', width: 20 },
                    { header: 'SIZES (IN)', key: 'sizes_imperial', width: 20 },
                    { header: 'WEIGHT (KG)', key: 'weight_metric', width: 15 },
                    { header: 'WEIGHT (LB)', key: 'weight_imperial', width: 15 },
                    { header: 'QTY', key: 'quantity', width: 8 },
                    { header: 'ACQ COST $ (MXN)', key: 'cost_mxn', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'ACQ $ (USD)', key: 'acq_usd', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'TOTAL MXN', key: 'total_mxn', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'LANDED $ (MXN)', key: 'landed_mxn', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'LD $ (USD)', key: 'ld_usd', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'RETAIL $ (USD)', key: 'retail_usd', width: 18, style: { numFmt: '#,##0' } },
                    { header: 'PAY STATUS', key: 'pay_status', width: 18 }
                ];

                // Header styling
                vSheet.getRow(1).eachCell(cell => {
                    cell.font = EXCEL_STYLES.fonts.header;
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vendorColor } };
                    cell.font = { ...EXCEL_STYLES.fonts.header, color: { argb: contrastColor } };
                    cell.alignment = { horizontal: 'center' };
                });

                // Sort items by item_number (numerical)
                const sortedItems = [...items].sort((a: any, b: any) => {
                    const numA = parseInt(a.data.itemNumber || a.data.item_number || '0', 10);
                    const numB = parseInt(b.data.itemNumber || b.data.item_number || '0', 10);
                    return numA - numB;
                });

                sortedItems.forEach((item: any, iIdx: number) => {
                    const itemData = item.data;
                    const qty = parseInt(itemData.quantity || '1', 10) || 1;
                    const costMxn = parseFloat(itemData.price || itemData.acquisition_price_mxn || '0') || 0;
                    
                    const onyxRound = (n: number) => {
                        const floor = Math.floor(n);
                        return (n - floor >= 0.4) ? floor + 1 : floor;
                    };

                    const costUsd = onyxRound(costMxn / bookRate);
                    const totalMxn = Math.round(costMxn * qty);
                    const landedUsd = onyxRound((costMxn / bookRate) * 1.4);
                    const landedMxn = Math.round(costMxn * 1.4);
                    const retailUsd = onyxRound(landedUsd * 12);

                    const norm = normalizeInventoryData(itemData);
                    const calculated = calculateCodesAndPrices(norm, bookRate, '326');
                    const payStatusClass = getStatusClass(norm, partialPayIds, fullPayIds, requestedAcqIds) || 'BLUE';
                    
                    const isProd = String(norm.status || item.status || '').toLowerCase().includes('production');
                    const payStatusText = payStatusClass === 'GREEN' ? 'PAID' : 
                                        payStatusClass === 'YELLOW' ? 'REQUESTED' : 
                                        payStatusClass === 'RED' ? (isProd ? 'ADVANCE' : 'PARTIAL') : 'NEW';

                    const payStatusColor = payStatusClass === 'GREEN' ? 'FF22C55E' : 
                                         payStatusClass === 'YELLOW' ? 'FFFACC15' : 
                                         payStatusClass === 'RED' ? 'FFEF4444' : 'FF38BDF8';

                    let formattedPayDate = 'N/A';
                    try {
                        const pDateVal = paymentDateMap.get(String(itemData.id)) || itemData.pay_date || itemData.payDate;
                        if (pDateVal) {
                            const d = new Date(pDateVal);
                            if (!isNaN(d.getTime())) {
                                formattedPayDate = d.toISOString().split('T')[0];
                            }
                        }
                    } catch (e) { console.error('Date error:', e); }

                    const itemNum = itemData.itemNumber || itemData.item_number || iIdx + 1;

                    const row = vSheet.addRow({
                        item_number: itemNum,
                        pay_date: formattedPayDate,
                        tag_id: calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || itemData.tag_id || item.label || '',
                        aq_code: calculated.bookAqCode || '-',
                        ld_code: calculated.bookLandCode || '-',
                        description: `${itemData.shape || ''} ${itemData.shortDescription || itemData.description || ''}`.trim(),
                        color_material: `${itemData.color || ''} ${itemData.material || ''}`.trim(),
                        sizes_metric: formatDimensionsMetricOnly(itemData.widthCm || itemData.width_cm, itemData.heightCm || itemData.height_cm, itemData.lengthCm || itemData.length_cm),
                        sizes_imperial: formatDimensionsImperialOnly(itemData.widthCm || itemData.width_cm, itemData.heightCm || itemData.height_cm, itemData.lengthCm || itemData.length_cm),
                        weight_metric: formatWeightMetricOnly(itemData.weightKg || itemData.weight_kg),
                        weight_imperial: formatWeightImperialOnly(itemData.weightKg || itemData.weight_kg),
                        quantity: qty,
                        cost_mxn: costMxn,
                        acq_usd: costUsd,
                        total_mxn: totalMxn,
                        landed_mxn: landedMxn,
                        ld_usd: landedUsd,
                        retail_usd: retailUsd,
                        pay_status: payStatusText
                    });

                    // Tag ID highlighting (Vendor Color)
                    const tagIdVal = calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || itemData.tag_id || item.label || '';
                    const vColorRow = getVendorColor(tagIdVal);
                    const contrastColorRow = getContrastColor(vColorRow);
                    
                    const tagCell = row.getCell('tag_id');
                    tagCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vColorRow } };
                    tagCell.font = { bold: true, color: { argb: contrastColorRow } };

                    // Pay Status highlighting
                    const payCell = row.getCell('pay_status');
                    payCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: payStatusColor } };
                    payCell.font = { bold: true, color: { argb: getContrastColor(payStatusColor) } };

                    // Zebra
                    if (iIdx % 2 === 0) row.eachCell(c => { if (!c.fill?.type) c.fill = EXCEL_STYLES.fills.zebra; });
                });
            });

            { const repaired = sanitizeWorkbookForExcel(workbook); if (repaired.fixed) console.warn('Excel export: repaired', repaired.fixed, 'cells before writing', repaired.notes); }
            if (workbook.worksheets.length === 0) { toast.error(tr("Nothing to export: no sheets were created. Check your filters and selection.")); return; }
            const buffer = await workbook.xlsx.writeBuffer();
            const dateStr = new Date().toLocaleDateString('es-MX').replace(/\//g, '-');
            saveExportFile(new Blob([buffer], { type: XLSX_MIME }), `Onyx-mx_Book-326_${dateStr}.xlsx`);
            toast.success(tr("WorkBook Ready"), { icon: '📊' });
        } catch (error) {
            console.error('Export failed:', error);
            toast.error(tr("Manifest Export Failed"));
        } finally {
            setIsExporting(false);
        }
    });

    // ─── WORKBOOK V2 EXPORT (Rare Earth Format) ──────────────────────────
    // The listener is registered once, so it must call the LATEST export function through a ref. Calling the function directly captured
    // the first render, when inventory, financeDocs and exchangeRate were still empty: an export started from the island (which fires this
    // event) wrote a workbook with no sheets at all, and Excel reported it as corrupted (5 KB files since 2026-10-09).
    const masterExportV2Ref = useRef<() => void>(() => {});
    useEffect(() => {
        const handler = () => masterExportV2Ref.current();
        document.addEventListener('triggerMasterExport', handler);
        return () => document.removeEventListener('triggerMasterExport', handler);
    }, []);

    const masterExportV3Ref = useRef<() => void>(() => {});
    useEffect(() => {
        const handler = () => masterExportV3Ref.current();
        document.addEventListener('triggerMasterExportV3', handler);
        return () => document.removeEventListener('triggerMasterExportV3', handler);
    }, []);

    // Sheets button (island and legacy header): Book 826 to Google Sheets, link to clipboard.
    const sheetsSyncRef = useRef<() => void>(() => {});
    useEffect(() => {
        const handler = () => sheetsSyncRef.current();
        document.addEventListener('triggerSheetsUpload', handler);
        return () => document.removeEventListener('triggerSheetsUpload', handler);
    }, []);

    const runMasterWorkbookExport = async (variant: 'v2' | 'v3', target: 'file' | 'sheets' = 'file', linkCopied: Promise<boolean> = Promise.resolve(false)) => {
        setIsExporting(true);
        try {
            const ExcelJS = (await import('exceljs')).default;
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'Onyx.mx Studio';
            workbook.lastModifiedBy = 'Onyx.mx Studio';
            workbook.created = new Date();
            
            let shipments: any[] = [];
            const shipRes = await supabase.from('shipments').select('*').order('timestamp', { ascending: true });
            if (shipRes.data) shipments = shipRes.data;

            const itemTrkMap = new Map<string, string>();
            const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            
            for (const ship of shipments) {
                const p = typeof ship.payload === 'string' ? JSON.parse(ship.payload) : ship.payload;
                if (!p || !p.crates || p.crates.length === 0) continue;

                const date = new Date(ship.timestamp || ship.updated_at || Date.now());
                const trkDateName = `TRK-${monthsShort[date.getMonth()]}${date.getDate()}`;
                
                p.crates.forEach((crate: any) => {
                    (crate.items || []).forEach((cItem: any) => {
                        if (cItem.row) itemTrkMap.set(String(cItem.row), trkDateName);
                        if (cItem.itemId) itemTrkMap.set(String(cItem.itemId).toUpperCase(), trkDateName);
                    });
                });
            }

            // Packing crates per item (TRK column and Crates sheet), by the label the app shows, plus its pallet when nested.
            const allLogistics = logisticsDocs || [];
            // Crate ID as on the Warehouse Packed cards, spaced: "Dec26 AM EM GE 1" (packed month, vendors, crate number incl. saved [IDX]).
            const crateIdCache = new Map<string, string>();
            const crateLabel = (c: any) => {
                if (!crateIdCache.has(c.id)) {
                    const p = getDynamicCrateIdComponents(c, allLogistics, inventory);
                    crateIdCache.set(c.id, p.seqNumber > 0 ? [p.date, ...p.vendors, String(p.seqNumber)].filter(Boolean).join(' ') : p.formatted);
                }
                return crateIdCache.get(c.id)!;
            };
            const crateDate = (c: any) => {
                const d = new Date(c.updated_at || c.date || '');
                return isNaN(d.getTime()) ? '' : `${monthsShort[d.getMonth()]} ${d.getDate()}`;
            };
            type CrateEntry = { crate: string; note: string; pallet: string; crateType: string; crateStatus: string; pieces: number; packedDate: string; qty: number };
            const itemCrates = new Map<string, CrateEntry[]>();
            allLogistics
                .filter(c => ['crate', 'pallet', 'cardboard'].includes(String(c.type || '').toLowerCase()) && c.inventory_ids)
                .forEach(c => {
                    const parent = c.parent_id ? allLogistics.find(p => p.id === c.parent_id) : null;
                    const entries = String(c.inventory_ids).split(',').filter(Boolean).map((entry: string) => {
                        const [rowId, qty] = entry.split(':');
                        return { rowId, qty: parseInt(qty, 10) || 1 };
                    });
                    const base = {
                        crate: crateLabel(c), note: String(c.description || '').trim(), pallet: parent ? crateLabel(parent) : '',
                        crateType: String(c.type || '').toUpperCase(), crateStatus: String(c.status || '').toUpperCase(),
                        pieces: entries.reduce((n, e) => n + e.qty, 0), packedDate: crateDate(c)
                    };
                    entries.forEach(({ rowId, qty }) => {
                        const list = itemCrates.get(rowId) || [];
                        list.push({ ...base, qty });
                        itemCrates.set(rowId, list);
                    });
                });
            // PACKED column, e.g. 'Dec26 EM 5 "Mirrors" (8 units, Dec 2)', with 'in <pallet ID>' when nested.
            const crateText = (rowId: string) => (itemCrates.get(rowId) || [])
                .map(e => `${e.crate}${e.note ? ` "${e.note}"` : ''}${e.pallet ? ` in ${e.pallet}` : ''} (${e.pieces} units${e.packedDate ? `, ${e.packedDate}` : ''})`)
                .join(', ');
            const crateSheetRows: any[] = [];

            const bookRate = exchangeRate || DEFAULT_EXCHANGE_RATE;

            const exportItems = inventory.filter(item => {
                const status = (item.data.status || '').toLowerCase().trim();
                if (EXCLUDED_STATUSES.has(status)) return false;
                // V3 = workbook 826 only; V2 = workbooks 825 and 326 (no 826)
                if (variant === 'v3' ? !isWorkbookV3Item(item) : isWorkbookV3Item(item)) return false;
                return true;
            });

            const paymentDateMap = new Map<string, string>();
            const paidItemsSet = new Set<string>();
            const pendingItemsSet = new Set<string>();
            
            financeDocs.forEach(d => {
                const rel = d.related_ids || d.related_inventory_ids || '';
                let ids: string[] = [];
                if (Array.isArray(rel)) ids = rel.map((id: any) => String(id));
                else if (typeof rel === 'string') ids = rel.split(',').map(s => s.trim()).filter(Boolean);
                
                if (d.status === 'Paid') {
                    ids.forEach(id => paidItemsSet.add(id));
                    // map pay dates
                    const pDate = d.pay_date || d.created_at || d.date;
                    ids.forEach(id => {
                        if (!paymentDateMap.has(id) || new Date(pDate) > new Date(paymentDateMap.get(id)!)) {
                            paymentDateMap.set(id, pDate);
                        }
                    });
                } else if (d.status === 'Pending' || d.status === 'Requested' || d.status === 'Draft' || !d.status) {
                    // For legacy support or explicit Requested/Pending statuses
                    ids.forEach(id => pendingItemsSet.add(id));
                }
            });

            const idToTagMap = new Map<string, string>();
            inventory.forEach(item => {
                const itemData = item.data as any;
                const norm = normalizeInventoryData(itemData);
                const calculated = calculateCodesAndPrices(norm, bookRate, '326');
                const tagId = calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || item.label || '';
                if (tagId) {
                    idToTagMap.set(String(item.id), tagId);
                    if (itemData.id) idToTagMap.set(String(itemData.id), tagId);
                }
            });

            // Replicate vendorGroups logic
            const vendorGroups: Record<string, any[]> = {};
            exportItems.forEach(item => {
                const d = item.data as any;
                const rawId = d.vendor_id || d.vendorId || item.label || d.itemId || d.item_id || d.tag_id || '';
                const prefixId = (typeof rawId === 'string' && rawId.length >= 2) ? rawId.substring(0, 2).toUpperCase() : '';
                let vid = prefixId || 'Unknown';
                if (!vendorGroups[vid]) vendorGroups[vid] = [];
                vendorGroups[vid].push(item);
            });

            Object.entries(vendorGroups).forEach(([vid, items]) => {
                // Find max images
                let maxImages = 1;
                items.forEach((item: any) => {
                    const itemData = item.data;
                    let allUrls: string[] = [];
                    if (itemData.generatedPngUrl) allUrls.push(itemData.generatedPngUrl);
                    if (itemData.generated_png_url) allUrls.push(itemData.generated_png_url);
                    if (itemData.image_url) allUrls.push(itemData.image_url);
                    if (itemData.item_image) allUrls.push(itemData.item_image);
                    if (itemData.mediaUrls) {
                        const arr = String(itemData.mediaUrls).split(',').map(s => s.trim()).filter(Boolean);
                        allUrls.push(...arr);
                    }
                    allUrls = Array.from(new Set(allUrls));
                    if (allUrls.length > maxImages) maxImages = allUrls.length;
                });
                if (maxImages > 10) maxImages = 10; // Cap at 10

                // Full vendor names are confidential: exports use the vendor code (full names only in payments).
                const sheetName = vid.substring(0, 25);
                const vendorColor = getVendorColor(vid);

                const vSheet = workbook.addWorksheet(sheetName, { properties: { tabColor: { argb: vendorColor } } });

                const baseCols = vendorSheetColumns(maxImages);
                vSheet.columns = baseCols;
                const totalCols = baseCols.length; // 19 + maxImages

                const headers = vSheet.getRow(1).values; // save headers
                vSheet.getRow(1).values = []; // clear row 1

                const getColLetter = (c: number) => { let s = '', t; while (c > 0) { t = (c - 1) % 26; s = String.fromCharCode(65 + t) + s; c = (c - t) / 26 | 0; } return s || 'A'; };

                // Top Section (Rows 1-4)
                for (let i = 1; i <= 4; i++) {
                    const row = vSheet.getRow(i);
                    for (let col = 1; col <= totalCols; col++) {
                        if (col <= 2 && (i === 1 || i === 2)) {
                            row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vendorColor } };
                        } else {
                            row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA6A6A6' } }; // Gray
                        }
                    }
                }
                
                vSheet.getRow(1).getCell(1).value = vid;
                vSheet.getRow(1).getCell(1).font = { bold: true };
                vSheet.getRow(2).getCell(1).value = vid;
                vSheet.getRow(2).getCell(1).font = { bold: true };

                // Row 5: Headers
                vSheet.getRow(5).values = headers;
                
                // Style Headers
                vSheet.getRow(5).eachCell(cell => {
                    cell.font = { bold: true };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vendorColor } };
                    cell.alignment = { horizontal: 'center' };
                    cell.border = {
                        top: { style: 'thin' },
                        left: { style: 'thin' },
                        bottom: { style: 'thin' },
                        right: { style: 'thin' }
                    };
                });
                
                vSheet.autoFilter = {
                    from: 'A5',
                    to: `${getColLetter(totalCols)}5`,
                };

                let startRow = 6;
                
                // Sort items by workbook (825 then 326) and tag id descending
                items.sort((a: any, b: any) => {
                    const getWbAndTag = (i: any) => {
                        const d = i.data || {};
                        const n = normalizeInventoryData(d);
                        const calc = calculateCodesAndPrices(n, bookRate, '326');
                        const tag = (calc.bookBarcode || d.book_barcode || d.itemId || d.item_id || i.label || '').toUpperCase();
                        let wb = d.workbook ? parseInt(d.workbook, 10) : 0;
                        if (!wb) {
                            const match = tag.match(/^[A-Z]+(\d{3})/);
                            if (match) wb = parseInt(match[1], 10) || 0;
                        }
                        const wbScore = wb === 825 ? 2 : (wb === 326 ? 1 : 0);
                        return { wbScore, wb, tag };
                    };
                    const ka = getWbAndTag(a);
                    const kb = getWbAndTag(b);
                    if (ka.wbScore !== kb.wbScore) return kb.wbScore - ka.wbScore;
                    if (ka.wb !== kb.wb) return kb.wb - ka.wb;
                    return kb.tag.localeCompare(ka.tag, undefined, { numeric: true, sensitivity: 'base' }); // DESCENDING tag id with natural sort
                });

                let first326Row = 6;
                items.forEach((i: any) => {
                    const d = i.data || {};
                    let wb = d.workbook ? parseInt(d.workbook, 10) : 0;
                    if (!wb) {
                        const tag = (d.book_barcode || d.itemId || d.item_id || i.label || '').toUpperCase();
                        const match = tag.match(/^[A-Z]+(\d{3})/);
                        if (match) wb = parseInt(match[1], 10) || 0;
                    }
                    if (wb === 825) first326Row++;
                });

                // Add Items
                items.forEach((item: any) => {
                    const itemData = item.data;
                    const norm = normalizeInventoryData(itemData);
                    const calculated = calculateCodesAndPrices(norm, bookRate, '326');
                    const tag = (calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || item.label || '').toUpperCase();
                    const match = tag.match(/^[A-Z]+(\d{3})/);
                    const wb = match ? parseInt(match[1], 10) : 0;
                    const is825 = wb === 825;
                    
                    const qty = parseInt(itemData.quantity || '1', 10) || 1;
                    const priceMxn = parseFloat(itemData.price || itemData.acquisition_price_mxn || '0') || 0;
                    const totalMxn = Math.round(priceMxn * qty);
                    const priceUsd = priceMxn / bookRate;
                    const totalUsd = totalMxn / bookRate;
                    
                    const rawDateVal = itemData.created_at || itemData.createdAt || item.created_at || item.createdAt || Date.now();
                    const formattedDate = new Date(rawDateVal).toLocaleDateString('en-US');

                    const cmToIn = (cm: any) => {
                        const val = parseFloat(cm);
                        return isNaN(val) ? '' : (val / 2.54).toFixed(2);
                    };

                    const kgToLbs = (kg: any) => {
                        const val = parseFloat(kg);
                        return isNaN(val) ? '' : (val * 2.20462).toFixed(2);
                    };
                    
                    let allUrls: string[] = [];
                    if (itemData.generatedPngUrl) allUrls.push(itemData.generatedPngUrl);
                    if (itemData.generated_png_url) allUrls.push(itemData.generated_png_url);
                    if (itemData.image_url) allUrls.push(itemData.image_url);
                    if (itemData.item_image) allUrls.push(itemData.item_image);
                    if (itemData.mediaUrls) {
                        const arr = String(itemData.mediaUrls).split(',').map(s => s.trim()).filter(Boolean);
                        allUrls.push(...arr);
                    }
                    allUrls = Array.from(new Set(allUrls)).map(u => getCleanImageUrl(u));

                    const rowData: any = {
                        date: formattedDate,
                        shape_type: ((itemData.shape || '') + ' ' + (itemData.type || itemData.shortDescription || '')).trim().toUpperCase(),
                        color_material: ((itemData.color || '') + ' ' + (itemData.material || '')).trim().toUpperCase(),
                        tag_id: calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || item.label || '',
                        quantity: qty,
                        weight: itemData.WEIGHT || itemData.weightKg || itemData.weight_kg || itemData.weight || '',
                        height_cm: itemData.Height || itemData.height || itemData.heightCm || itemData.height_cm || '',
                        width_cm: itemData.Width || itemData.width || itemData.widthCm || itemData.width_cm || '',
                        depth_cm: itemData.depth || itemData.Depth || itemData.depthCm || itemData.depth_cm || itemData.lengthCm || itemData.length_cm || itemData.Length || itemData.length || '',
                        pounds: itemData.weightLbs || itemData.weight_lbs || kgToLbs(itemData.WEIGHT || itemData.weightKg || itemData.weight_kg || itemData.weight),
                        height_in: itemData.heightIn || itemData.height_in || cmToIn(itemData.Height || itemData.height || itemData.heightCm || itemData.height_cm),
                        width_in: itemData.widthIn || itemData.width_in || cmToIn(itemData.Width || itemData.width || itemData.widthCm || itemData.width_cm),
                        depth_in: itemData.depthIn || itemData.depth_in || cmToIn(itemData.depth || itemData.Depth || itemData.depthCm || itemData.depth_cm || itemData.lengthCm || itemData.length_cm || itemData.Length || itemData.length),
                        price_mxn: priceMxn,
                        total_mxn: totalMxn,
                        price_usd: priceUsd,
                        total_usd: totalUsd,
                        acq_code: calculated.bookAqCode || '-',
                        landed_code: calculated.bookLandCode || '-',
                        retail: calculated.bookRetail || 0,
                        trk: [
                            crateText(String(item.row)),
                            itemTrkMap.get(String(item.row)) || itemTrkMap.get(String(itemData.itemId || itemData.item_id || itemData.tag_id || '').toUpperCase()) || ''
                        ].filter(Boolean).join(' | ')
                    };

                    // One Crates-sheet row per crate the item is packed in (a split item appears once per crate).
                    const truckTag = itemTrkMap.get(String(item.row)) || itemTrkMap.get(String(itemData.itemId || itemData.item_id || itemData.tag_id || '').toUpperCase()) || '';
                    (itemCrates.get(String(item.row)) || []).forEach(e => crateSheetRows.push({
                        crate: e.crate, notes: e.note, pallet: e.pallet, crate_type: e.crateType, crate_status: e.crateStatus, crate_pieces: e.pieces, packed_date: e.packedDate,
                        vendor: vid, tag_id: String(rowData.tag_id || ''), shape_type: rowData.shape_type, color_material: rowData.color_material,
                        qty: e.qty, weight: rowData.weight, height_cm: rowData.height_cm, width_cm: rowData.width_cm, depth_cm: rowData.depth_cm,
                        acq_code: rowData.acq_code, landed_code: rowData.landed_code, retail: rowData.retail, trk: truckTag
                    }));

                    for (let k = 0; k < maxImages; k++) {
                        if (k < allUrls.length) {
                            rowData[`image_${k+1}`] = { formula: `HYPERLINK("${allUrls[k]}", "View Image ${k+1}")` };
                        } else {
                            rowData[`image_${k+1}`] = '';
                        }
                    }

                    const row = vSheet.addRow(rowData);

                    // Style item row
                    const isOdd = startRow % 2 !== 0;
                    const itemDbId = String(itemData.id || item.id);
                    

                    const isPaidItem = paidItemsSet.has(itemDbId);
                    const isPendingItem = pendingItemsSet.has(itemDbId);

                    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
                        if (colNum <= totalCols) {
                            if (colNum === 4) { // Tag ID column
                                if (is825) {
                                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF38BDF8' } }; // Blue (Prepaid)
                                } else if (isPaidItem) {
                                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF92D050' } }; // Light Green
                                } else if (isPendingItem) {
                                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } }; // Yellow
                                } else {
                                    if (isOdd) {
                                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1D5DB' } };
                                    } else {
                                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
                                    }
                                }
                            } else {
                                if (isOdd) {
                                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1D5DB' } }; // Darker grey for better contrast
                                } else {
                                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
                                }
                            }
                            cell.border = {
                                top: { style: 'thin' },
                                left: { style: 'thin' },
                                bottom: { style: 'thin' },
                                right: { style: 'thin' }
                            };
                            if (colNum > 19) { // image column
                                cell.alignment = { horizontal: 'center', vertical: 'middle' };
                            }
                        }
                    });
                    startRow++;
                });

                // Sub-Total
                const sumStart = Math.min(first326Row, Math.max(startRow - 1, 6));
                const sumRangeAvailable = sumStart <= startRow - 1;
                
                const subTotalRow = vSheet.addRow({
                    tag_id: 'Sub-Total (326 Items Only)',
                    quantity: { formula: sumRangeAvailable ? `SUM(E${sumStart}:E${startRow-1})` : '0' },
                    total_mxn: { formula: sumRangeAvailable ? `SUM(O${sumStart}:O${startRow-1})` : '0' },
                    total_usd: { formula: sumRangeAvailable ? `SUM(Q${sumStart}:Q${startRow-1})` : '0' }
                });
                subTotalRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
                    if (colNum <= totalCols) {
                        cell.font = { bold: true };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1D5DB' } };
                        cell.border = {
                            top: { style: 'thin' },
                            left: { style: 'thin' },
                            bottom: { style: 'thin' },
                            right: { style: 'thin' }
                        };
                    }
                });
                startRow++;


                // Fetch Vendor Payments
                let vendorPayments = financeDocs.filter(pay => {
                    const pVid = String(pay.vendor_id || pay.vendor || '').trim();
                    const pVidPrefix = pVid.length >= 2 ? pVid.substring(0, 2).toUpperCase() : '';
                    if (pVidPrefix !== vid && pVid !== vid) return false;
                    
                    // Exclude payments that are strictly for 825 items
                    const rel = pay.related_ids || pay.related_inventory_ids || '';
                    let ids: string[] = [];
                    if (Array.isArray(rel)) ids = rel.map((id: any) => String(id));
                    else if (typeof rel === 'string') ids = rel.split(',').map(s => s.trim()).filter(Boolean);
                    
                    if (ids.length > 0) {
                        const relatedInThisExport = items.filter((it: any) => ids.includes(String(it.id || it.data?.id)));
                        if (relatedInThisExport.length > 0) {
                            const all825 = relatedInThisExport.every((it: any) => {
                                const tag = (it.data?.book_barcode || it.data?.itemId || it.data?.item_id || it.label || '').toUpperCase();
                                const match = tag.match(/^[A-Z]+(\d{3})/);
                                return match && parseInt(match[1], 10) === 825;
                            });
                            if (all825) return false;
                        }
                    } else if (pay.description && pay.description.match(/[A-Z]+825/)) {
                        return false;
                    }
                    
                    return true;
                });

                if (variant === 'v3') {
                    vendorPayments = vendorPayments.filter(isWorkbookV3LedgerEntry);
                }
                
                vendorPayments.sort((a, b) => {
                    const dateA = new Date(a.date || a.pay_date || a.created_at || 0).getTime();
                    const dateB = new Date(b.date || b.pay_date || b.created_at || 0).getTime();
                    return dateA - dateB;
                });

                let totPayMXN = 0;
                let totPayUSD = 0;
                let totChargesMXN = 0;
                let totChargesUSD = 0;
                
                vendorPayments.forEach(pay => {
                    const amt = parseFloat(pay.total || pay.amount || 0);
                    const comm = parseFloat(pay.commission || pay.fee || pay.tax || pay.iva || 0);
                    const isUSD = pay.currency === 'USD';
                    
                    const mxnAmt = isUSD ? (amt + comm) * bookRate : (amt + comm);
                    const usdAmt = isUSD ? (amt + comm) : (amt + comm) / bookRate;
                    
                    const mxnComm = isUSD ? comm * bookRate : comm;
                    const usdComm = isUSD ? comm : comm / bookRate;
                    
                    totPayMXN += mxnAmt;
                    totPayUSD += usdAmt;
                    totChargesMXN += mxnComm;
                    totChargesUSD += usdComm;
                });

                // Payments Details Section
                const payHeader = vSheet.addRow({
                    date: 'PAY DATE',
                    shape_type: 'CATEGORY',
                    color_material: 'CURRENCY',
                    tag_id: 'DESCRIPTION',
                    total_mxn: 'AMOUNT MXN',
                    total_usd: 'AMOUNT USD'
                });
                payHeader.eachCell({ includeEmpty: true }, (cell, colNum) => {
                    if (colNum <= 21) {
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vendorColor } };
                        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                    }
                    if ([1, 2, 3, 4, 15, 17].includes(colNum)) { // Matches columns based on keys mapped in addRow
                        cell.font = { bold: true };
                        cell.alignment = { horizontal: 'center' };
                    }
                });

                vendorPayments.forEach(pay => {
                    const amt = parseFloat(pay.total || pay.amount || 0);
                    const comm = parseFloat(pay.commission || pay.fee || pay.tax || pay.iva || 0);
                    const isUSD = pay.currency === 'USD';
                    
                    // The net payment row shows the total out-of-pocket (amount + commission)
                    const mxnAmt = isUSD ? (amt + comm) * bookRate : (amt + comm);
                    const usdAmt = isUSD ? (amt + comm) : (amt + comm) / bookRate;
                    
                    const d = new Date(pay.pay_date || pay.date || pay.created_at || Date.now());
                    
                    const rel = pay.related_ids || pay.related_inventory_ids || '';
                    let ids: string[] = [];
                    if (Array.isArray(rel)) ids = rel.map((id: any) => String(id));
                    else if (typeof rel === 'string') ids = rel.split(',').map(s => s.trim()).filter(Boolean);

                    const tagIds = ids.map(id => idToTagMap.get(id)).filter(Boolean);
                    const tagIdsStr = tagIds.length > 0 ? ` (Items: ${tagIds.join(', ')})` : '';
                    let desc = `${pay.description || pay.note || ''}${tagIdsStr}`.trim();
                    
                    if (comm > 0) {
                        const feeStr = isUSD ? `$${comm.toFixed(2)} USD` : `$${comm.toFixed(2)} MXN`;
                        desc += ` (Includes ${feeStr} Tax/Fee)`;
                    }

                    const payRow = vSheet.addRow({
                        date: !isNaN(d.getTime()) ? d.toLocaleDateString('en-US') : '',
                        shape_type: pay.subcategory || pay.category || '',
                        color_material: pay.currency || '',
                        tag_id: desc,
                        total_mxn: mxnAmt,
                        total_usd: usdAmt
                    });
                    
                    const isPayPaid = pay.status === 'Paid';
                    const isPayPending = pay.status === 'Pending' || pay.status === 'Requested' || pay.status === 'Draft' || !pay.status;

                    payRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
                        if (colNum <= 21) {
                            if (isPayPaid) {
                                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF92D050' } };
                            } else if (isPayPending) {
                                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
                            } else {
                                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } }; // White background for payments
                            }
                            cell.border = {
                                top: { style: 'thin' },
                                left: { style: 'thin' },
                                bottom: { style: 'thin' },
                                right: { style: 'thin' }
                            };
                        }
                    });
                });

                const addBorders = (r: any) => {
                    r.eachCell({ includeEmpty: true }, (cell: any, colNum: number) => {
                        if (colNum <= 21) {
                            cell.border = {
                                top: { style: 'thin' },
                                left: { style: 'thin' },
                                bottom: { style: 'thin' },
                                right: { style: 'thin' }
                            };
                        }
                    });
                };

                // Charges
                const chargesRow = vSheet.addRow({});
                chargesRow.getCell(14).value = 'CHARGES (Taxes/Fees)';
                chargesRow.getCell(14).alignment = { horizontal: 'right' };
                chargesRow.getCell(15).value = totChargesMXN;
                chargesRow.getCell(17).value = totChargesUSD;
                addBorders(chargesRow);

                // Totals
                const tpRow = vSheet.addRow({});
                tpRow.getCell(14).value = 'Total Payments';
                tpRow.getCell(14).alignment = { horizontal: 'right' };
                tpRow.getCell(15).value = totPayMXN;
                tpRow.getCell(17).value = totPayUSD;
                addBorders(tpRow);

                const balRow = vSheet.addRow({});
                balRow.getCell(14).value = 'Balance';
                balRow.getCell(14).alignment = { horizontal: 'right' };
                balRow.getCell(15).value = { formula: `O${subTotalRow.number}-O${tpRow.number}+O${chargesRow.number}`, date1904: false };
                balRow.getCell(17).value = { formula: `Q${subTotalRow.number}-Q${tpRow.number}+Q${chargesRow.number}`, date1904: false };
                addBorders(balRow);
            });

            // --- CRATES SHEET: every packed item of this book, sorted by crate ---
            if (crateSheetRows.length > 0) {
                const cSheet = workbook.addWorksheet('Crates', { properties: { tabColor: { argb: 'FFF97316' } } });
                cSheet.columns = [
                    { header: 'Crate', key: 'crate', width: 18 },
                    { header: 'Notes', key: 'notes', width: 24 },
                    { header: 'Pallet', key: 'pallet', width: 18 },
                    { header: 'Crate Type', key: 'crate_type', width: 12 },
                    { header: 'Crate Status', key: 'crate_status', width: 13 },
                    { header: 'Crate Units', key: 'crate_pieces', width: 12 },
                    { header: 'Packed Date', key: 'packed_date', width: 12 },
                    { header: 'Vendor', key: 'vendor', width: 8 },
                    { header: 'Tag - ID with LC', key: 'tag_id', width: 22 },
                    { header: 'Shape Type', key: 'shape_type', width: 22 },
                    { header: 'Colo Material', key: 'color_material', width: 20 },
                    { header: 'Qty in Crate', key: 'qty', width: 12 },
                    { header: 'Weight', key: 'weight', width: 10 },
                    { header: 'H Cm', key: 'height_cm', width: 10 },
                    { header: 'W cm', key: 'width_cm', width: 10 },
                    { header: 'D cm', key: 'depth_cm', width: 10 },
                    { header: 'ACQ Code', key: 'acq_code', width: 12 },
                    { header: 'LND Code', key: 'landed_code', width: 12 },
                    { header: 'RETAIL', key: 'retail', width: 12, style: { numFmt: '#,##0.00' } },
                    { header: 'TRK', key: 'trk', width: 14 }
                ];
                cSheet.getRow(1).eachCell(cell => {
                    cell.font = EXCEL_STYLES.fonts.header;
                    cell.fill = EXCEL_STYLES.fills.header;
                    cell.alignment = { horizontal: 'center', vertical: 'middle' };
                });
                cSheet.views = [{ state: 'frozen', ySplit: 1 }];
                cSheet.autoFilter = { from: 'A1', to: 'T1' };

                const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
                crateSheetRows.sort((a, b) => natural(a.crate, b.crate) || natural(a.tag_id, b.tag_id));
                // Shade alternate crates (not alternate rows) so each crate reads as one block.
                let lastCrate = '', shade = false;
                crateSheetRows.forEach(r => {
                    if (r.crate !== lastCrate) { shade = !shade; lastCrate = r.crate; }
                    const row = cSheet.addRow(r);
                    if (shade) row.eachCell({ includeEmpty: true }, c => { c.fill = EXCEL_STYLES.fills.zebra; });
                });
            }

            // --- CONSOLIDATED TRK SHEETS ---
            // Build rowMap for fast lookups
            const rowMap = new Map<string, any>();
            inventory.forEach(item => {
                rowMap.set(String(item.row), item);
                const d = item.data as any;
                [d.itemId, d.item_id, d.book_barcode, d.bookBarcode].forEach(k => {
                    if (k && k !== '-' && k !== '') rowMap.set(String(k).toUpperCase(), item);
                });
                const norm = normalizeInventoryData(d);
                const calc = calculateCodesAndPrices(norm, bookRate, '326');
                if (calc.bookBarcode && calc.bookBarcode !== '-') {
                    rowMap.set(calc.bookBarcode.toUpperCase(), item);
                }
            });

            for (const ship of (shipments || [])) {
                try {
                    if (!ship.manifest_id) continue;
                    const p = typeof ship.payload === 'string' ? JSON.parse(ship.payload) : ship.payload;
                    if (!p || !p.crates || p.crates.length === 0) continue;

                    const date = new Date(ship.timestamp || ship.updated_at || Date.now());
                    const trkDateName = `TRK-${monthsShort[date.getMonth()]}${date.getDate()}`;
                    
                    let finalSheetName = trkDateName;
                    let counter = 1;
                    while (workbook.getWorksheet(finalSheetName)) {
                        finalSheetName = `${trkDateName}_${counter++}`;
                    }

                    const truckItems: any[] = [];
                    p.crates.forEach((c: any) => {
                        if (c.status === 'Draft' || !c.items || c.items.length === 0) return;
                        (c.items || []).forEach((pItem: any) => {
                            let atomItem = rowMap.get(String(pItem.row));
                            if (!atomItem) atomItem = rowMap.get(String(pItem.itemId || '').toUpperCase());
                            
                            if (atomItem && (variant === 'v3') === isWorkbookV3Item(atomItem)) {
                                truckItems.push({ ...atomItem, _pItem: pItem });
                            }
                        });
                    });

                    if (truckItems.length === 0) continue;

                    truckItems.sort((a, b) => {
                        const dA = a.data || {};
                        const dB = b.data || {};
                        const vidA = (dA.vendor_id || dA.vendorId || a.label || dA.itemId || dA.item_id || '').substring(0, 2).toUpperCase();
                        const vidB = (dB.vendor_id || dB.vendorId || b.label || dB.itemId || dB.item_id || '').substring(0, 2).toUpperCase();
                        if (vidA !== vidB) return vidA.localeCompare(vidB);
                        
                        const getTagNum = (i: any) => {
                            const d = i.data || {};
                            const calc = calculateCodesAndPrices(normalizeInventoryData(d), bookRate, '326');
                            const tag = (calc.bookBarcode || d.book_barcode || d.itemId || d.item_id || i.label || '').toUpperCase();
                            const m = tag.match(/\d+/);
                            return m ? parseInt(m[0], 10) : 0;
                        };
                        return getTagNum(b) - getTagNum(a);
                    });

                    let maxImages = 1;
                    truckItems.forEach((item: any) => {
                        const itemData = item.data;
                        let allUrls: string[] = [];
                        if (itemData.generatedPngUrl) allUrls.push(itemData.generatedPngUrl);
                        if (itemData.generated_png_url) allUrls.push(itemData.generated_png_url);
                        if (itemData.image_url) allUrls.push(itemData.image_url);
                        if (itemData.item_image) allUrls.push(itemData.item_image);
                        if (itemData.mediaUrls) {
                            const arr = String(itemData.mediaUrls).split(',').map((s: string) => s.trim()).filter(Boolean);
                            allUrls.push(...arr);
                        }
                        allUrls = Array.from(new Set(allUrls));
                        if (allUrls.length > maxImages) maxImages = allUrls.length;
                    });
                    if (maxImages > 10) maxImages = 10;

                    const tSheet = workbook.addWorksheet(finalSheetName, { properties: { tabColor: { argb: 'FF10B981' } } });
                    
                    const baseCols = [
                        { header: 'Date', key: 'date', width: 12 },
                        { header: 'Shape Type', key: 'shape_type', width: 20 },
                        { header: 'Colo Material', key: 'color_material', width: 20 },
                        { header: 'Tag - ID with LC', key: 'tag_id', width: 22 },
                        { header: 'Quantity', key: 'quantity', width: 10 },
                        { header: 'Weight', key: 'weight', width: 10 },
                        { header: 'H Cm', key: 'height_cm', width: 12 },
                        { header: 'W cm', key: 'width_cm', width: 12 },
                        { header: 'D cm', key: 'depth_cm', width: 12 },
                        { header: 'Pounds', key: 'pounds', width: 10 },
                        { header: 'L inch', key: 'height_in', width: 12 },
                        { header: 'W Inch', key: 'width_in', width: 12 },
                        { header: 'D Inch', key: 'depth_in', width: 12 },
                        { header: 'Per Piece Pesos', key: 'price_mxn', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'Total in Pesos', key: 'total_mxn', width: 18, style: { numFmt: '#,##0' } },
                        { header: 'Per Piece US$', key: 'price_usd', width: 18, style: { numFmt: '#,##0.00' } },
                        { header: 'Total in US$ Dollars', key: 'total_usd', width: 20, style: { numFmt: '#,##0.00' } },
                        { header: 'ACQ Code', key: 'acq_code', width: 12 },
                        { header: 'LND Code', key: 'landed_code', width: 12 }
                    ];
                    for (let k = 1; k <= maxImages; k++) {
                        baseCols.push({ header: `Image ${k}`, key: `image_${k}`, width: 15 });
                    }
                    tSheet.columns = baseCols;
                    const totalCols = baseCols.length;

                    const headers = tSheet.getRow(1).values;
                    tSheet.getRow(1).values = [];
                    const getColLetter = (c: number) => { let s = '', t; while (c > 0) { t = (c - 1) % 26; s = String.fromCharCode(65 + t) + s; c = (c - t) / 26 | 0; } return s || 'A'; };

                    for (let i = 1; i <= 4; i++) {
                        const row = tSheet.getRow(i);
                        for (let col = 1; col <= totalCols; col++) {
                            if (col <= 2 && (i === 1 || i === 2)) {
                                row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
                            } else {
                                row.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA6A6A6' } };
                            }
                        }
                    }
                    tSheet.getRow(1).getCell(1).value = `TRK ${finalSheetName}`;
                    tSheet.getRow(1).getCell(1).font = { bold: true };
                    tSheet.getRow(2).getCell(1).value = 'CONSOLIDATED';
                    tSheet.getRow(2).getCell(1).font = { bold: true };

                    tSheet.getRow(5).values = headers;
                    tSheet.getRow(5).eachCell(cell => {
                        cell.font = { bold: true };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
                        cell.alignment = { horizontal: 'center' };
                        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
                    });
                    tSheet.autoFilter = { from: 'A5', to: `${getColLetter(totalCols)}5` };

                    truckItems.forEach((item: any, idx: number) => {
                        const itemData = item.data;
                        const pItem = item._pItem;
                        const norm = normalizeInventoryData(itemData);
                        const calculated = calculateCodesAndPrices(norm, bookRate, '326');
                        
                        const qty = parseInt(String(pItem.qty || pItem.quantity || itemData.quantity || '1'), 10) || 1;
                        const priceMxn = parseFloat(itemData.price || itemData.acquisition_price_mxn || '0') || 0;
                        const totalMxn = Math.round(priceMxn * qty);
                        const priceUsd = priceMxn / bookRate;
                        const totalUsd = totalMxn / bookRate;

                        const rawDateVal = itemData.created_at || itemData.createdAt || item.created_at || item.createdAt || Date.now();
                        const formattedDate = new Date(rawDateVal).toLocaleDateString('en-US');

                        const cmToIn = (cm: any) => { const val = parseFloat(cm); return isNaN(val) ? '' : (val / 2.54).toFixed(2); };
                        const kgToLbs = (kg: any) => { const val = parseFloat(kg); return isNaN(val) ? '' : (val * 2.20462).toFixed(2); };
                        
                        let allUrls: string[] = [];
                        if (itemData.generatedPngUrl) allUrls.push(itemData.generatedPngUrl);
                        if (itemData.generated_png_url) allUrls.push(itemData.generated_png_url);
                        if (itemData.image_url) allUrls.push(itemData.image_url);
                        if (itemData.item_image) allUrls.push(itemData.item_image);
                        if (itemData.mediaUrls) {
                            const arr = String(itemData.mediaUrls).split(',').map((s: string) => s.trim()).filter(Boolean);
                            allUrls.push(...arr);
                        }
                        allUrls = Array.from(new Set(allUrls)).map((u: string) => getCleanImageUrl(u));

                        const rowData: any = {
                            date: formattedDate,
                            shape_type: ((itemData.shape || '') + ' ' + (itemData.type || itemData.shortDescription || '')).trim().toUpperCase(),
                            color_material: ((itemData.color || '') + ' ' + (itemData.material || '')).trim().toUpperCase(),
                            tag_id: calculated.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || item.label || '',
                            quantity: qty,
                            weight: itemData.WEIGHT || itemData.weightKg || itemData.weight_kg || itemData.weight || '',
                            height_cm: itemData.Height || itemData.height || itemData.heightCm || itemData.height_cm || '',
                            width_cm: itemData.Width || itemData.width || itemData.widthCm || itemData.width_cm || '',
                            depth_cm: itemData.depth || itemData.Depth || itemData.depthCm || itemData.depth_cm || itemData.lengthCm || itemData.length_cm || itemData.Length || itemData.length || '',
                            pounds: itemData.weightLbs || itemData.weight_lbs || kgToLbs(itemData.WEIGHT || itemData.weightKg || itemData.weight_kg || itemData.weight),
                            height_in: itemData.heightIn || itemData.height_in || cmToIn(itemData.Height || itemData.height || itemData.heightCm || itemData.height_cm),
                            width_in: itemData.widthIn || itemData.width_in || cmToIn(itemData.Width || itemData.width || itemData.widthCm || itemData.width_cm),
                            depth_in: itemData.depthIn || itemData.depth_in || cmToIn(itemData.depth || itemData.Depth || itemData.depthCm || itemData.depth_cm || itemData.lengthCm || itemData.length_cm || itemData.Length || itemData.length),
                            price_mxn: priceMxn,
                            total_mxn: totalMxn,
                            price_usd: priceUsd,
                            total_usd: totalUsd,
                            acq_code: calculated.bookAqCode || '-',
                            landed_code: calculated.bookLandCode || '-',
                            retail: calculated.bookRetail || 0,
                            trk: trkDateName
                        };

                        for (let k = 0; k < maxImages; k++) {
                            if (k < allUrls.length) {
                                rowData[`image_${k+1}`] = { formula: `HYPERLINK("${allUrls[k]}", "View Image ${k+1}")` };
                            } else {
                                rowData[`image_${k+1}`] = '';
                            }
                        }

                        const r = tSheet.addRow(rowData);
                        const vid = (itemData.vendor_id || itemData.vendorId || item.label || itemData.itemId || itemData.item_id || '').substring(0, 2).toUpperCase();
                        const vendorColor = getVendorColor(vid);

                        r.eachCell((cell, colNum) => {
                            const key = tSheet.getColumn(colNum).key;
                            if (key === 'tag_id') {
                                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: vendorColor } };
                            } else if (idx % 2 === 0) {
                                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
                            }
                        });
                    });
                } catch (e) { console.error('Error TRK sheet V2:', e); }
            }

            // FINANCE LEDGER
            try {
                const ledgerDocs = variant === 'v3' ? financeDocs.filter(isWorkbookV3LedgerEntry) : financeDocs;
                if (ledgerDocs && ledgerDocs.length > 0) {
                    const ledgerSheet = workbook.addWorksheet('Finance Ledger');
                    const ledgerCols = [
                        { header: 'DATE', key: 'date', width: 12 },
                        { header: 'DESCRIPTION', key: 'description', width: 35 },
                        { header: 'CATEGORY', key: 'category', width: 15 },
                        { header: 'VENDOR', key: 'vendor', width: 10 },
                        { header: 'DESTINATION', key: 'destination', width: 18 },
                        { header: 'AMOUNT (MXN)', key: 'amount', width: 15, style: { numFmt: '#,##0' } },
                        { header: 'FEES (MXN)', key: 'commission', width: 15, style: { numFmt: '#,##0' } },
                        { header: 'TOTAL (MXN)', key: 'total', width: 15, style: { numFmt: '#,##0' } },
                        { header: 'STATUS', key: 'status', width: 12 },
                        { header: 'PAY DATE', key: 'pay_date', width: 12 },
                        { header: 'REFERENCE', key: 'reference', width: 20 }
                    ];
                    ledgerSheet.columns = ledgerCols;

                    ledgerSheet.addTable({
                        name: 'FinanceLedgerTable',
                        ref: 'A1',
                        headerRow: true,
                        style: {
                            theme: 'TableStyleMedium2',
                            showRowStripes: true,
                        },
                        columns: ledgerCols.map(c => ({ name: c.header })),
                        rows: ledgerDocs.map(r => [
                            r.date ? new Date(r.date).toLocaleDateString() : '',
                            r.description || '',
                            r.subcategory || r.category || '',
                            r.vendor_id || '',
                            destinationsConfig[r.destination as keyof typeof destinationsConfig]?.name || r.destination || '',
                            r.amount ?? 0,
                            r.commission ?? 0,
                            (r.amount ?? 0) + (r.commission ?? 0),
                            r.status || 'Requested',
                            r.pay_date ? new Date(r.pay_date).toLocaleDateString() : '',
                            r.reference || ''
                        ])
                    });
                    
                    ledgerSheet.getColumn('amount').numFmt = '#,##0';
                    ledgerSheet.getColumn('commission').numFmt = '#,##0';
                    ledgerSheet.getColumn('total').numFmt = '#,##0';
                }
            } catch (e) {
                console.error(`Error adding Finance Ledger to ${variant.toUpperCase()}:`, e);
            }

            { const repaired = sanitizeWorkbookForExcel(workbook); if (repaired.fixed) console.warn('Excel export: repaired', repaired.fixed, 'cells before writing', repaired.notes); }
            if (workbook.worksheets.length === 0) { toast.error(tr("Nothing to export: no sheets were created. Check your filters and selection.")); return; }
            const buffer = await workbook.xlsx.writeBuffer();
            const dateStr = new Date().toLocaleDateString('es-MX').replace(/\//g, '-');
            const d = new Date(), pad = (n: number) => String(n).padStart(2, '0');
            const shortDate = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(-2)}`;
            const fileName = `Onyx-Book${variant === 'v3' ? '826' : '326'}_${shortDate}.xlsx`;
            if (target === 'sheets') {
                const tid = toast.loading(tr("Syncing Book 826 to Google Sheets..."));
                try {
                    const url = await syncWorkbookToSheets(buffer as ArrayBuffer, fileName);
                    if (await linkCopied) toast.success(tr("Google Sheets updated, link copied"), { id: tid });
                    else toast.success(`${tr("Google Sheets updated")}: ${url}`, { id: tid, duration: 15000 });
                } catch (err: any) {
                    console.error('Google Sheets sync failed:', err);
                    toast.error(`${tr("Google Sheets sync failed")}: ${err?.message || err}`, { id: tid });
                }
                return;
            }
            saveExportFile(new Blob([buffer], { type: XLSX_MIME }), fileName);
            toast.success(variant === 'v3' ? tr("Book 826 Ready") : tr("Book 326 Ready"), { icon: '📊' });
        } catch (error) {
            console.error('Export failed:', error);
            toast.error(variant === 'v3' ? tr("V3 Export Failed") : tr("V2 Export Failed"));
        } finally {
            setIsExporting(false);
        }
    };

    const handleMasterExportXLSX_V2 = async () => trackDocumentJob({
        templateId: 'fmt-workbook-v2-xlsx',
        kind: 'xlsx',
        season: '826'
    }, async () => runMasterWorkbookExport('v2'));

    const handleMasterExportXLSX_V3 = async () => trackDocumentJob({
        templateId: 'fmt-workbook-v3-xlsx',
        kind: 'xlsx',
        season: '826'
    }, async () => runMasterWorkbookExport('v3'));

    masterExportV2Ref.current = handleMasterExportXLSX_V2;   // refreshed on every render
    masterExportV3Ref.current = handleMasterExportXLSX_V3;   // refreshed on every render
    sheetsSyncRef.current = () => {
        if (!(user?.role === 'Admin' || user?.role === 'Developer')) return;
        if (isExporting) return;
        // Copy now, still inside the click (dispatchEvent is synchronous): after the long upload the browser refuses clipboard writes.
        const linkCopied = navigator.clipboard
            ? navigator.clipboard.writeText(BOOK826_SHEET_URL).then(() => true, () => false)
            : Promise.resolve(false);
        void runMasterWorkbookExport('v3', 'sheets', linkCopied);
    };

    // 🛍️ SHOPIFY EXPORT 🛍️
    const handleShopifyExportXLSX = async () => trackDocumentJob({
        templateId: 'fmt-shopify-matrixify-main-xlsx',
        kind: 'xlsx',
        season: '826'
    }, async () => {
        setIsShopifyExporting(true);
        try {
            const ExcelJS = (await import('exceljs')).default;
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'Onyx Dashboard';
            workbook.lastModifiedBy = 'Onyx System';
            workbook.created = new Date();
            workbook.modified = new Date();

            // Two importable sheets, split by what the product actually ships
            // as its image. Both carry the identical Matrixify header row, so
            // either can be imported on its own -- the split is for review, not
            // a change of format. Items whose only image is the generated
            // axonometric icon are the ones still owed a photograph, and Grant
            // asked to see them apart from the finished ones.
            const sheet = workbook.addWorksheet('Shopify Export (Photos)');
            const iconSheet = workbook.addWorksheet('Shopify Export (Icon Only)', {
                properties: { tabColor: { argb: 'FFB45309' } }
            });

            // Shopify Headers (Matrixify Multi-Image Format)
            //
            // Matrixify matches columns by header TEXT, so a header that does
            // not match the client's template is silently ignored and the whole
            // column is dropped. Two names were taken from Shopify's generic
            // CSV docs rather than from Rare Earth Gallery's own template
            // ("revised import headers - added.xlsx") and are corrected here:
            //   'Body (HTML)' -> 'Body HTML'
            // The wholesale-catalog column is 'Included / Art Of Decor', plain
            // ASCII. An earlier change here spelled it with an accented e on the
            // belief that the client's template did; Ramses confirmed on
            // 8 Sep 2026 that it does not, after hand-correcting the header in a
            // generated file. Matrixify matches columns by header TEXT, so the
            // accent silently dropped the column that adds items to the
            // wholesale catalog -- not cosmetic. Header text only; the row
            // builder's value order is unchanged.
            const headers = [
                'Handle', 'Title', 'Body HTML', 'Vendor', 'Type', 'Option1 Name', 'Option1 Value', 'Variant Position', 'Variant SKU', 'Variant Barcode', 'Variant Cost',
                'Variant Price', 'Variant Grams', 'Image Src', 'Image Command', 'Image Position', 'Variant Image', 
                'Metafield: custom.product_weight [single_line_text_field]', 
                'Variant Metafield: Vendor_SKU', 'Variant Weight Unit', 
                'Variant Metafield: reg.variant_depth', 'Variant Metafield: reg.variant_width', 
                'Variant Metafield: reg.variant_height', 'Variant Metafield: reg.variant_measurements', 
                'Metafield: Measurements', 'Metafield: shopify.material [list.metaobject_reference]', 
                'Metafield: custom.variety [list.single_line_text_field]', 'Variant Country of Origin', 
                'Tags', 'Product Category', 'Metafield: shopify.color-pattern [list.metaobject_reference]', 
                'Metafield: custom.polish_type [list.single_line_text_field]', 
                'Metafield: custom.cut_type [list.single_line_text_field]', 
                'Metafield: shopify.age-group [list.metaobject_reference]', 
                'Metafield: shopify.target-gender [list.metaobject_reference]', 
                'Variant Metafield: mm-google-shopping.custom_label_1', 
                'Metafield: reg.designer', 'Status', 'Published', 'Published Scope', 
                'Variant Taxable', 'Variant Inventory Tracker', 'Variant Inventory Policy', 
                'Variant Fulfillment Service', 'Variant Requires Shipping',
                'Included / Art Of Decor', 'Included / Trade Partners - Fountains', 'Included / Trade Partners - Pendant Lights',
                // Multi-location inventory, per Grant on 9 Sep: Stefi found the
                // products imported with no quantity at all and only the REG
                // location stocked. Matrixify keys the location off the header
                // text after the colon, so this name has to match the Shopify
                // location exactly. Appended rather than inserted -- rowData is
                // positional, and inserting mid-array silently shifts every
                // column after it.
                'Inventory Available: Art Of Decor'
            ];

            sheet.addRow(sanitizeExcelRow(headers));
            sheet.getRow(1).font = { bold: true };
            iconSheet.addRow(sanitizeExcelRow(headers));
            iconSheet.getRow(1).font = { bold: true };

            // Helper for numbers
            const parseNum = (val: any) => {
                const num = parseFloat(val);
                return isNaN(num) ? 0 : num;
            };
            const cmToIn = (cm: any) => (parseNum(cm) / 2.54).toFixed(2);
            const kgToLbs = (kg: any) => (parseNum(kg) * 2.20462).toFixed(2);

            // Helper for Product Category mapping
            const getProductCategory = (shape: string, shortDesc: string) => {
                const combined = foldText(`${shape} ${shortDesc}`);
                if (hasWord(combined, 'wine rack')) return 'Furniture > Cabinets & Storage > Wine Racks';
                if (hasWord(combined, 'pendant')) return 'Home & Garden > Lighting > Lighting Fixtures > Pendant Light Fixtures';
                if (hasWord(combined, 'tower lamp') || hasWord(combined, 'floor lamp') || hasWord(combined, 'pillar')) return 'Home & Garden > Lighting > Lamps > Floor Lamps';
                if (hasWord(combined, 'table lamp') || hasWord(combined, 'desk lamp') || hasWord(combined, 'lamp')) return 'Home & Garden > Lighting > Lamps > Desk Lamps';
                if (hasWord(combined, 'wall panel') || hasWord(combined, 'luminarie') || hasWord(combined, 'panel pair') || hasWord(combined, 'onyx panel')) return 'Home & Garden > Lighting > Lighting Fixtures > Wall Light Fixtures';
                if (hasWord(combined, 'bowl')) return 'Home & Garden > Decor > Decorative Bowls';
                if (hasWord(combined, 'canoe')) return 'Home & Garden > Decor > Decorative Trays';
                if (hasWord(combined, 'fountain')) return 'Home & Garden > Decor > Fountains & Ponds > Fountains & Waterfalls > Fountains';
                if (hasWord(combined, 'mirror')) return 'Home & Garden > Decor > Mirrors';
                if (hasWord(combined, 'basin') || hasWord(combined, 'sink')) return 'Hardware > Plumbing > Plumbing Fixtures > Sinks';
                if (hasWord(combined, 'bathtub')) return 'Hardware > Plumbing > Plumbing Fixtures > Bathtubs';
                if (hasWord(combined, 'plate')) return 'Home & Garden > Decor > Decorative Plates';
                if (hasWord(combined, 'chess')) return 'Toys & Games > Games > Board Games';
                if (hasWord(combined, 'coaster')) return 'Home & Garden > Kitchen & Dining > Barware > Coasters';
                if (hasWord(combined, 'shot glass')) return 'Home & Garden > Kitchen & Dining > Tableware > Drinkware > Shot Glasses';
                
                return 'Home & Garden > Decor > Artwork > Sculptures & Statues';
            };

            const toTitleCase = (str: string) => {
                return str.toLowerCase().replace(/\b\w/g, s => s.toUpperCase());
            };
            
            const onyxRound = (n: number) => {
                const floor = Math.floor(n);
                return (n - floor >= 0.4) ? floor + 1 : floor;
            };

            // Export ONLY selected items
            if (selectedIds.length === 0) {
                toast.error(tr("No items selected"));
                setIsShopifyExporting(false);
                return;
            }
            
            const bookRate = exchangeRate || DEFAULT_EXCHANGE_RATE;
            const shippedItems = inventory.filter((item: any) => selectedIds.includes(item.row));

            // Split the selection: only items whose generated content is
            // complete go to Shopify. The rest are written to a Workbook V2
            // sheet in the same file, so nothing selected is silently dropped
            // and it is obvious what still needs a batch run.
            const readyItems: any[] = [];
            const notReadyItems: { item: any; missing: ShopifyField[] }[] = [];
            shippedItems.forEach((item: any) => {
                const n = normalizeInventoryData(item.data || item);
                const missing = missingShopifyFields(n);
                if (missing.length === 0) readyItems.push(item);
                else notReadyItems.push({ item, missing });
            });

            /**
             * Which picture this item actually ships with, reported rather than
             * inferred: the same two collectors the export itself uses are run,
             * and the answer is whichever one won.
             *
             *   processed  the hero was substituted out of processed_media_urls,
             *              so what goes to Shopify is the background-replaced shot
             *   uploaded   no substitution -- the original photograph ships
             *   icon       no photograph at all; the Image Src falls back to the
             *              rendered axonometric icon
             *   none       no photograph and no icon yet -- this item imports
             *              with an empty Image Src
             */
            const classifyMedia = (item: any): 'processed' | 'uploaded' | 'icon' | 'none' => {
                const nn = normalizeInventoryData(item.data || item);
                const shipped = collectExportImages(nn) || [];
                if (shipped.length === 0) {
                    return String(nn.axoIconUrl || nn.axo_icon_url || '').trim() ? 'icon' : 'none';
                }
                const originals = collectAllImages(nn, { dropVideos: true }) || [];
                // collectExportImages returns the same list with processed URLs
                // swapped in, so a hero that differs from the original hero is a
                // substitution and nothing else.
                return shipped[0] && originals[0] && shipped[0] !== originals[0] ? 'processed' : 'uploaded';
            };

            // Media class per emitted row, parallel to allExportRows. Recorded
            // as the rows are built rather than recomputed later, so the sheet
            // split and the Report's Media column can never disagree.
            const rowMedia: string[] = [];

            const allExportRows: any[][] = [];

            // Handle collision bookkeeping. One product spans several rows in the
            // multi-image format, so the unit here is the item, not the row: each
            // entry records the base handle, the SKU that disambiguates it, and
            // every row index that must be rewritten if it loses the base.
            const handleClaims: { base: string; sku: string; rows: number[] }[] = [];

            readyItems.forEach((item: any) => {
                const rawData = item.data || item;
                const norm = normalizeInventoryData(rawData);
                const calc = calculateCodesAndPrices(norm, bookRate, '326');
                const itemMedia = classifyMedia(item);
                
                const shape = norm.shape || '';
                const shortDesc = norm.shortDescription || norm.type || '';
                const color = norm.color || '';
                const material = norm.material || '';
                
                // Title, in falling order of quality. The AI title lives in
                // detailed_description ("Mexican Onyx Cylinder Pendant Light
                // Fixtures - Box Set"); it was written against Grant's brief and
                // reads far better than concatenating four columns. It was not
                // being used at all -- the sheet always carried the mechanical
                // fallback.
                //
                // formatProductTitle applies the three rules Grant gave on
                // 28 Jul (strip articles, capitalise every word, drop the
                // trailing period). It already existed in utils with no callers.
                const aiTitle = normalizeBrandTerms(String(norm.detailedDescription || norm.detailed_description || '').trim());
                const rawTitle = aiTitle || `${shape} ${shortDesc} ${color} ${material}`;
                let title = formatProductTitle(rawTitle.trim().replace(/\s+/g, ' '));
                // Grant also asked for 60-70 characters. The prompt now targets
                // that, but older rows were generated under the 80-char rule, so
                // trim on a word boundary rather than shipping an over-long title
                // or cutting mid-word.
                if (title.length > 70) {
                    const cut = title.slice(0, 70);
                    const lastSpace = cut.lastIndexOf(' ');
                    title = (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[\s\-,]+$/, '');
                }
                
                // Vendor names come from `vendors` in lib/consts, which is the only
                // list kept in step with the business. Two ad-hoc copies of this
                // mapping had drifted from it and from each other: this one had
                // JM as "Jose Manuel" (it is Jose Meza), ML as "Manuel" (Maria
                // Luisa), TE as "Tereso" (Tellez Taller), and no entry at all for
                // RF or IH -- 49 items between them, which fell back to printing
                // the bare two-letter code as the vendor name.
                const tagId = calc.bookBarcode || norm.book_barcode || norm.itemId || String(item.row) || '';
                
                const matchPrefix = tagId.match(/^[A-Za-z]+/);
                const extractedPrefix = matchPrefix ? matchPrefix[0] : '';
                
                const rawVendorId = String(norm.vendor_id || extractedPrefix || '').toUpperCase();
                
                // Full vendor names are confidential: exports use the vendor code (full names only in payments).
                const vendorName = rawVendorId;
                
                const cost = calc.bookLanded || '';
                
                const costMxn = parseFloat(norm.price || norm.acquisition_price_mxn || '0') || 0;
                const landedUsd = ((costMxn / bookRate) * 1.4) || 0;
                const retailUsd = (landedUsd * 12) || 0;
                
                const price = onyxRound(retailUsd);
                
                const weightKg = parseNum(norm.weightKg);
                const weightGrams = Math.round(weightKg * 1000);
                const weightLbs = kgToLbs(weightKg);
                
                const depthIn = cmToIn(norm.lengthCm);
                const widthIn = cmToIn(norm.widthCm);
                const heightIn = cmToIn(norm.heightCm);
                
                // collectExportImages, not collectAllImages: the background-replaced
                // photo where one exists, and never the generated .mp4, which
                // Shopify rejects in an Image Src column.
                const allImages = collectExportImages(norm);

                // Items with no photograph are still Shopify-ready -- the gate is
                // title, body, colour and type, and an image is not among them --
                // so without a fallback they import as products with no picture
                // at all. axo_icon_url holds the rendered axonometric icon the
                // Isometric catalogue already shows for these, uploaded by the
                // batch variation pass.
                const axoIconUrl = String(norm.axoIconUrl || norm.axo_icon_url || '').trim();
                const imageList = (allImages && allImages.length > 0)
                    ? allImages
                    : (axoIconUrl ? [axoIconUrl] : ['']);

                const vendorSku = calc.bookAqCode || tagId.replace(/^[A-Za-z]{2}[-]?\d{3}[-]?/, '') || tagId;
                const measurementsStr = `D${depthIn}xW${widthIn}xH${heightIn}`;
                
                const createdAtDate = norm.createdAt || item.created_at || item.createdAt;
                let monthYear = '';
                if (createdAtDate) {
                    const d = new Date(createdAtDate);
                    monthYear = d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
                }
                
                const heightCm = parseNum(norm.heightCm);
                const widthCm = parseNum(norm.widthCm);
                const tagsList = [tagId, toTitleCase(`${shape} ${shortDesc}`.trim()), `${heightCm}cm ${widthCm}cm`].filter(Boolean).join(', ');
                
                const productCategory = getProductCategory(shape, shortDesc);
                
                let polishType = 'Matte';
                const vId = rawVendorId;
                if (vId === 'JM') {
                    polishType = 'Fully Polished';
                } else if (['EM', 'ML', 'TE'].includes(vId)) {
                    polishType = 'Partially Polished';
                }

                const bodyHtml = normalizeBrandTerms(norm.generatedDescription || norm.generated_description || generateFallbackMarketingHtml(norm));

                // Colour, in falling order of how much we trust it: a manually
                // entered list, then the AI's extracted dominant colours, then
                // a guess from the material name. generatedColor was previously
                // ignored here, so the sheet fell through to the guess for every
                // item the batch had already measured.
                //
                // The first two sources used to be written to the sheet RAW --
                // the manual workbook value was never validated and neither was
                // the AI output. That is what put "Green Talan", "eMPEROR" and
                // "green talan/black" into a list.metaobject_reference column
                // and blocked the import on 26 products. Both now go through
                // normalizeShopifyColors() first; only the getStoneStyleColors
                // fallback is safe by construction (it is typed ShopifyColor[]).
                const rawColorSource = (norm.color && norm.color.includes(','))
                    ? String(norm.color)
                    : (norm.generatedColor && String(norm.generatedColor).trim())
                        ? String(norm.generatedColor).trim()
                        : '';
                const normalizedColor = normalizeShopifyColors(rawColorSource);
                // Applied to the RESULT rather than inside the normaliser, so it
                // also catches the getStoneStyleColors fallback -- that path
                // returns ["Turquoise/Aqua", "Brown", "Tan"] for every aqua stone
                // and is exactly where most of these values come from.
                const colorsStr = applyStoreColorSubstitutions(
                    normalizedColor.colors.length > 0
                        ? normalizedColor.colors
                        : getStoneStyleColors(material, `${shape} ${shortDesc}`, color)
                ).join(', ');

                // custom.variety is the same for every item by decision, not by
                // omission: everything in this catalogue is Mexican onyx and the
                // client wants the column to read that way. The stone variety the
                // colour normaliser recognises ("Green Talan", "Pink Zebra") is
                // still used -- it is what resolves the Shopify colours above --
                // it just does not get written to this column.
                const varietyStr = 'Mexican Onyx';

                const testStr = `${shape} ${shortDesc} ${productCategory} ${title} ${material}`;
                // Left blank on purpose. This column adds the item to the
                // wholesale catalogue, and it is the client's call which items
                // belong there -- an empty cell lets them set it per item before
                // importing, or fill the column in one go, whereas TRUE on every
                // row made that decision for them the moment the header name was
                // corrected and the column started taking effect.
                const artOfDecorVal = 'TRUE';
                const fountainsVal = /fountain|fuente|cascada/i.test(testStr) ? 'TRUE' : 'FALSE';
                const pendantsVal = /pendant|colgante|lámpara colgante|hanging/i.test(testStr) ? 'TRUE' : 'FALSE';
                // Handle is the product's identity key in Shopify and must be
                // unique per SKU. It used to be derived from the title alone,
                // so two inventory items whose generated titles matched
                // produced the same handle. Matrixify then reads those rows as
                // one product with several variants -- but every row in this
                // export sets Option1 Name 'Title' / Option1 Value
                // 'Default Title', so the variants collide on their option
                // value and only one survives. In the 142-product file that
                // silently lost ~11 items across 8 handles (the 5-SKU pendant
                // box set, five wine-rack titles, the squared tower luminary).
                //
                // The SKU is appended ALWAYS, not only when a collision happens
                // to occur: a handle whose shape depends on what else is in the
                // same export is unstable, and an unstable identity key creates
                // duplicate products on the next re-import.
                //
                // This deliberately does NOT implement Shopify variants. The
                // client has asked for same-design items to be grouped as
                // variants of one product, but that needs real Option1 values
                // (size, finish, ...) which this export does not yet produce;
                // merging rows that all share 'Default Title' loses them.
                // Uniqueness first -- variants are separate future work.
                const slugify = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                // Handle is the product title alone -- no tag id suffix.
                //
                // WARNING, measured 2026-09-07 across all 497 rows: the suffix was
                // what made handles unique. Without it 38 of the 208 items that
                // have an AI title share a handle with another item, and Matrixify
                // folds same-handle rows into ONE product with variants. Items
                // without an AI title collide far harder (159 of 289) because they
                // fall back to shape + description + colour + material.
                const titleSlug = slugify(title);
                const handle = titleSlug || tagId.toLowerCase();

                // Type: the AI classified this from the photograph against the
                // agreed vocabulary, which beats keyword-matching the shape and
                // description columns. Validated before use -- an unrecognised
                // value is exactly what made the polish_type import fail, so a
                // hallucinated type falls back to the keyword mapping instead of
                // reaching the sheet.
                const catAndType = getProductCategoryAndType(norm);
                const generatedType = norm.generatedType || norm.generated_type;
                const finalType = isAllowedProductType(generatedType)
                    ? String(generatedType).trim()
                    : catAndType.type;

                // Export 1 row per image
                const rowsForThisItem: number[] = [];
                imageList.forEach((imgRaw, idx) => {
                    const imageSrc = toDriveDownloadUrl(imgRaw);

                    const rowData = [
                        handle,
                        title,
                        bodyHtml,
                        vendorName,
                        finalType,
                        'Title',
                        'Default Title',
                        1,
                        tagId,
                        tagId,
                        cost,
                        price,
                        weightGrams,
                        imageSrc,
                        'MERGE',
                        idx + 1,
                        idx === 0 ? imageSrc : '',
                        weightLbs,
                        vendorSku,
                        'g',   // Variant Weight Unit -- was empty; Variant Grams carries grams
                        depthIn,
                        widthIn,
                        heightIn,
                        measurementsStr,
                        '',
                        toTitleCase(material),
                        varietyStr,
                        'MX',
                        tagsList,
                        productCategory,
                        colorsStr,
                        polishType,
                        '',
                        'Adults',
                        'Unisex',
                        'Rare Earth Gallery',
                        'Rare Earth Gallery',
                        'active',
                        'FALSE',
                        'global',
                        'true',
                        'shopify',
                        'deny',
                        'manual',
                        'true',
                        artOfDecorVal,
                        fountainsVal,
                        pendantsVal
                    ];

                    // The stock figure belongs to the variant, so it goes on the
                    // product row only -- see the blanking pass just below.
                    rowData.push(idx === 0 ? (Number(norm.quantity) || 1) : '');

                    // Matrixify reads ANY Variant... or Option... value on a row
                    // as a variant definition. Repeating them on the extra image
                    // rows made it try to add a second "Default Title" variant to
                    // a product that already had one, which is what failed 62 of
                    // 201 products in import job #742085718. An image row carries
                    // its Handle and its image columns and nothing else.
                    //
                    // Driven off the header names rather than a hand-kept list of
                    // indexes, so a column added later is covered automatically.
                    if (idx > 0) {
                        headers.forEach((h, i) => {
                            if (h.indexOf('Variant') === 0 ||
                                h.indexOf('Option') === 0 ||
                                h.indexOf('Inventory Available') === 0) {
                                rowData[i] = '';
                            }
                        });
                    }

                    allExportRows.push(rowData);
                    rowMedia.push(itemMedia);
                    rowsForThisItem.push(allExportRows.length - 1);
                });

                handleClaims.push({ base: handle, sku: tagId, rows: rowsForThisItem });
            });

            // Disambiguate handles that more than one PRODUCT claims.
            //
            // The handle is Shopify's product key, and Matrixify folds rows that
            // share one into a single product with variants. Dropping the tag-id
            // suffix made handles readable but no longer unique: measured across
            // all 497 rows, 38 of the 208 items carrying an AI title collide, and
            // 159 of the 289 without one, since those fall back to
            // shape + description + colour + material.
            //
            // First claimant keeps the clean handle; the rest take -2, -3, and so
            // on, which is what Shopify itself does.
            //
            // Order is by SKU, deliberately, NOT by the order items happen to be
            // selected -- otherwise the same item would get a different handle
            // from one export to the next and every re-import would create
            // duplicate products instead of updating the existing ones.
            //
            // The residual caveat, worth knowing: a NEW item whose SKU sorts
            // before an existing one takes the clean handle and pushes the
            // existing item to a suffix. SKUs are vendor-prefixed and sequential,
            // so within a vendor new items sort last and nothing moves; a new
            // vendor whose prefix sorts early is the case that can shift things.
            const byBase = new Map<string, typeof handleClaims>();
            handleClaims.forEach(claim => {
                if (!claim.base) return;
                const bucket = byBase.get(claim.base);
                if (bucket) bucket.push(claim);
                else byBase.set(claim.base, [claim]);
            });

            let collidedProducts = 0;
            byBase.forEach(claims => {
                if (claims.length < 2) return;
                collidedProducts += claims.length - 1;
                claims
                    .slice()
                    .sort((a, b) => a.sku.localeCompare(b.sku))
                    .forEach((claim, idx) => {
                        if (idx === 0) return; // keeps the clean handle
                        const suffixed = `${claim.base}-${idx + 1}`;
                        claim.rows.forEach(rowIndex => { allExportRows[rowIndex][0] = suffixed; });
                    });
            });

            if (collidedProducts > 0) {
                console.warn(
                    `[Shopify export] ${collidedProducts} product(s) shared a handle with another and were given a numeric suffix. ` +
                    `Without it Matrixify would have merged them into one product with variants.`
                );
            }
            
            // Vendor is index 3 and Product Category index 29, per the headers
            // array above. This read 2 and 22, which are Body HTML and the
            // variant height -- so the sheet came out ordered by description
            // text and then by inches, and had been doing so unnoticed because
            // rows of one product share a description and sort together anyway.
            const VENDOR_COL = 3;
            const CATEGORY_COL = 29;
            const key = (row: any[], col: number) => String(row[col] || '').toLowerCase();

            // Sort rows and their media class together. Sorting allExportRows on
            // its own would leave rowMedia pointing at the wrong rows, which is
            // the kind of bug that produces a plausible-looking file.
            const paired = allExportRows.map((row, i) => ({ row, media: rowMedia[i] }));
            paired.sort((a, b) =>
                key(a.row, VENDOR_COL).localeCompare(key(b.row, VENDOR_COL)) ||
                key(a.row, CATEGORY_COL).localeCompare(key(b.row, CATEGORY_COL))
            );

            // Handles were disambiguated across the whole selection above, before
            // this split -- a Shopify handle is unique per store, not per sheet,
            // so partitioning first would let a photo item and an icon item claim
            // the same handle and silently merge on import.
            const photoRows = paired.filter(p => p.media !== 'icon' && p.media !== 'none').map(p => p.row);
            const iconRows  = paired.filter(p => p.media === 'icon' || p.media === 'none').map(p => p.row);

            photoRows.forEach(r => sheet.addRow(sanitizeExcelRow(r)));
            iconRows.forEach(r => iconSheet.addRow(sanitizeExcelRow(r)));

            // --- SHEET 2: items not ready for Shopify, in Workbook V2 format ---
            // Flat: one sheet covering every vendor, unlike the V2 master export
            // which splits per vendor. This sheet answers a single question --
            // what is still missing -- and splitting it would only bury that.
            const v2Sheet = workbook.addWorksheet('Not Shopify Ready (V2)', {
                properties: { tabColor: { argb: 'FFF59E0B' } }
            });

            const v2MaxImages = notReadyItems.reduce((mx, entry) => {
                const urls = collectExportImages(normalizeInventoryData(entry.item.data || entry.item));
                return Math.max(mx, urls.length);
            }, 1);

            const v2Cols: any[] = [
                { header: 'Date', key: 'date', width: 12 },
                { header: 'Shape Type', key: 'shape_type', width: 20 },
                { header: 'Colo Material', key: 'color_material', width: 20 },
                { header: 'Tag - ID with LC', key: 'tag_id', width: 22 },
                { header: 'Quantity', key: 'quantity', width: 10 },
                { header: 'Weight', key: 'weight', width: 10 },
                { header: 'H Cm', key: 'height_cm', width: 12 },
                { header: 'W cm', key: 'width_cm', width: 12 },
                { header: 'D cm', key: 'depth_cm', width: 12 },
                { header: 'Pounds', key: 'pounds', width: 10 },
                { header: 'L inch', key: 'height_in', width: 12 },
                { header: 'W Inch', key: 'width_in', width: 12 },
                { header: 'D Inch', key: 'depth_in', width: 12 },
                { header: 'Per Piece Pesos', key: 'price_mxn', width: 18, style: { numFmt: '#,##0' } },
                { header: 'Total in Pesos', key: 'total_mxn', width: 18, style: { numFmt: '#,##0' } },
                { header: 'Per Piece US$', key: 'price_usd', width: 18, style: { numFmt: '#,##0.00' } },
                { header: 'Total in US$ Dollars', key: 'total_usd', width: 20, style: { numFmt: '#,##0.00' } },
                { header: 'ACQ Code', key: 'acq_code', width: 12 },
                { header: 'LND Code', key: 'landed_code', width: 12 },
                { header: 'Missing For Shopify', key: 'missing', width: 34 },
            ];
            for (let k = 1; k <= v2MaxImages; k++) {
                v2Cols.push({ header: 'Image ' + k, key: 'image_' + k, width: 15 });
            }
            v2Sheet.columns = v2Cols;
            v2Sheet.getRow(1).font = { bold: true };

            const labelFor = (keys: ShopifyField[]) =>
                keys.map(k => tr((SHOPIFY_REQUIRED_FIELDS.find(f => f.key === k) || { label: k }).label)).join(', ');

            notReadyItems.forEach((entry) => {
                const item = entry.item;
                const itemData = item.data || item;
                const n2 = normalizeInventoryData(itemData);
                const c2 = calculateCodesAndPrices(n2, bookRate, '326');

                const qty = parseInt(itemData.quantity || '1', 10) || 1;
                const priceMxn = parseFloat(itemData.price || itemData.acquisition_price_mxn || '0') || 0;
                const totalMxn = Math.round(priceMxn * qty);
                const rawDateVal = itemData.created_at || itemData.createdAt || item.created_at || Date.now();

                const hCm = itemData.Height || itemData.height || itemData.heightCm || itemData.height_cm || '';
                const wCm = itemData.Width || itemData.width || itemData.widthCm || itemData.width_cm || '';
                const dCm = itemData.depth || itemData.Depth || itemData.depthCm || itemData.depth_cm || itemData.lengthCm || itemData.length_cm || '';
                const kg  = itemData.WEIGHT || itemData.weightKg || itemData.weight_kg || itemData.weight;

                const v2Row: any = {
                    date: new Date(rawDateVal).toLocaleDateString('en-US'),
                    shape_type: ((itemData.shape || '') + ' ' + (itemData.type || itemData.shortDescription || '')).trim().toUpperCase(),
                    color_material: ((itemData.color || '') + ' ' + (itemData.material || '')).trim().toUpperCase(),
                    tag_id: c2.bookBarcode || itemData.book_barcode || itemData.itemId || itemData.item_id || item.label || '',
                    quantity: qty,
                    weight: kg || '',
                    height_cm: hCm,
                    width_cm: wCm,
                    depth_cm: dCm,
                    pounds: itemData.weightLbs || itemData.weight_lbs || kgToLbs(kg),
                    height_in: itemData.heightIn || itemData.height_in || cmToIn(hCm),
                    width_in: itemData.widthIn || itemData.width_in || cmToIn(wCm),
                    depth_in: itemData.depthIn || itemData.depth_in || cmToIn(dCm),
                    price_mxn: priceMxn,
                    total_mxn: totalMxn,
                    price_usd: priceMxn / bookRate,
                    total_usd: totalMxn / bookRate,
                    acq_code: c2.bookAqCode || '-',
                    landed_code: c2.bookLandCode || '-',
                    missing: labelFor(entry.missing),
                };

                // Sanitise the scalars BEFORE the hyperlinks go on. Item text
                // comes from free-typed inventory fields, and a stray control
                // or zero-width character produces a workbook Excel refuses to
                // open -- which would take sheet 1 down with it, not just this
                // one. Order matters: sanitizeExcelValue does String(val) on
                // anything that is not a number or boolean, so running it over
                // a { formula } cell would flatten it to "[object Object]".
                const v2Clean: any = sanitizeExcelRow(v2Row);
                const urls = collectExportImages(n2);
                for (let k = 0; k < v2MaxImages; k++) {
                    // Same download form as sheet 1. This sheet used to embed the
                    // lh3 URL straight from collectExportImages, so one workbook
                    // handed out the same photo under two different hosts.
                    // Quotes are stripped because the URL sits inside a quoted
                    // formula string -- one in a filename would end the argument
                    // early and corrupt the cell.
                    const href = toDriveDownloadUrl(urls[k]).replace(/"/g, '');
                    v2Clean['image_' + (k + 1)] = href
                        ? { formula: 'HYPERLINK("' + href + '", "View Image ' + (k + 1) + '")' }
                        : '';
                }
                v2Sheet.addRow(v2Clean);
            });

            // --- SHEET 3: report ---
            const repSheet = workbook.addWorksheet('Report', {
                properties: { tabColor: { argb: 'FF4F46E5' } }
            });
            repSheet.columns = [
                { header: '', key: 'a', width: 28 },
                { header: '', key: 'b', width: 42 },
                { header: '', key: 'c', width: 26 },
                { header: '', key: 'd', width: 42 },
                { header: '', key: 'e', width: 12 },
            ];

            const missingCounts = SHOPIFY_REQUIRED_FIELDS.map(f => ({
                label: tr(f.label),
                n: notReadyItems.filter(x => x.missing.indexOf(f.key) !== -1).length,
            }));

            const mediaMix = [...readyItems, ...notReadyItems.map((e: any) => e.item)]
                .reduce((acc: Record<string, number>, it: any) => {
                    const k = classifyMedia(it);
                    acc[k] = (acc[k] || 0) + 1;
                    return acc;
                }, {});

            const summary: any[][] = [
                ['Shopify Export Report', ''],
                ['Generated', new Date().toLocaleString('es-MX')],
                ['', ''],
                ['Items selected', shippedItems.length],
                ['Shopify ready', readyItems.length],
                ['Not ready (Workbook V2)', notReadyItems.length],
                ['Shopify rows written', allExportRows.length],
                ['  on Photos sheet', photoRows.length],
                ['  on Icon Only sheet', iconRows.length],
                ['', ''],
                ['', ''],
                ['Media', 'items'],
                ['Original uploaded photo', mediaMix['uploaded'] || 0],
                ['AI background-cleaned', mediaMix['processed'] || 0],
                ['Isometric icon only', mediaMix['icon'] || 0],
                ['No image at all', mediaMix['none'] || 0],
                ['', ''],
                ['Held back by', 'items'],
            ];
            missingCounts.forEach(m => summary.push([m.label, m.n]));

            summary.forEach((pair, i) => {
                const r = repSheet.addRow(sanitizeExcelRow({ a: pair[0], b: pair[1] }));
                if (i === 0) r.font = { bold: true, size: 14 };
                else if (pair[0] === 'Held back by' || pair[0] === 'Items selected') r.font = { bold: true };
            });

            repSheet.addRow({});
            const hdr = repSheet.addRow({ a: 'Tag ID', b: 'Shape / Type', c: 'Destination', d: 'Missing for Shopify', e: 'Media' });
            hdr.font = { bold: true };
            hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };

            const describeItem = (item: any) => {
                const d = item.data || item;
                const nn = normalizeInventoryData(d);
                const cc = calculateCodesAndPrices(nn, bookRate, '326');
                return {
                    tag: cc.bookBarcode || d.book_barcode || d.itemId || d.item_id || item.label || '',
                    shape: ((d.shape || '') + ' ' + (d.type || d.shortDescription || '')).trim(),
                };
            };
            readyItems.forEach((item: any) => {
                const info = describeItem(item);
                const media = classifyMedia(item);
                repSheet.addRow(sanitizeExcelRow({
                    a: info.tag,
                    b: info.shape,
                    // Name the sheet the item actually landed on, so the Report
                    // can be used to find a row rather than just to count them.
                    c: (media === 'icon' || media === 'none') ? 'Shopify Export (Icon Only)' : 'Shopify Export (Photos)',
                    d: '-',
                    e: media,
                }));
            });
            notReadyItems.forEach((entry) => {
                const info = describeItem(entry.item);
                repSheet.addRow(sanitizeExcelRow({
                    a: info.tag,
                    b: info.shape,
                    c: 'Not Shopify Ready (V2)',
                    d: labelFor(entry.missing),
                    e: classifyMedia(entry.item),
                }));
            });

            { const repaired = sanitizeWorkbookForExcel(workbook); if (repaired.fixed) console.warn('Excel export: repaired', repaired.fixed, 'cells before writing', repaired.notes); }
            if (workbook.worksheets.length === 0) { toast.error(tr("Nothing to export: no sheets were created. Check your filters and selection.")); return; }
            const buffer = await workbook.xlsx.writeBuffer();
            const dateStr = new Date().toLocaleDateString('es-MX').replace(/\//g, '-');
            saveExportFile(new Blob([buffer], { type: XLSX_MIME }), `Shopify_Export_${dateStr}.xlsx`);
            toast.success(`Shopify Export Ready — ${readyItems.length} ready, ${notReadyItems.length} to V2`, { icon: '🛍️' });
        } catch (error) {
            console.error('Shopify Export failed:', error);
            toast.error(tr("Shopify Export Failed"));
        } finally {
            setIsShopifyExporting(false);
        }
    });

    const handleRefresh = () => {
        window.location.reload();
    };

    const handleLogout = () => {
        logout();
    };

    const openSettingsPortal = useSetAtom(isStudioSettingsOpenAtom);
    const UserIcon = user ? userIcons[user.id as keyof typeof userIcons] : null;

    const [showExport, setShowExport] = useState(false);
    const isInventory = activeView === 'inventory';
    const isArchived = activeView === 'workbook' && (user?.role === 'Developer' || user?.role === 'Admin');
    const islandOn = useAtomValue(islandCommandsEnabledAtom);   // the island owns the tools of every migrated module
    const migratedView = islandOn;   // the island replaces the whole top bar: no header row in any view
    const isToolsBarOpen = isInventory && (isSearchOpen || isFiltersOpen || isViewSliderOpen);

    // Global tools: what the right-hand cluster of this bar used to hold, now in the island (every view).
    const MenuLogoIcon = PanelLeftOpen;   // a menu glyph: the Onyx mark is the face, a second logo beside it was redundant
    useRegisterTools('global', [
        ...(sentTruckId ? [{ id: 'global.crate', moduleId: 'global', label: tr('Crate'), title: tr('Active Crate Deployment'), icon: Truck, kind: 'action' as const, group: tr('Navigate'), order: 5, pinned: activeView !== 'welcome', badge: '•', run: () => setView('trucking') }] : []),
        ...(artifactConfig.itemIds.length > 0 ? [{ id: 'global.manifest', moduleId: 'global', label: tr('Manifest'), title: tr('Toggle Neural Manifest'), icon: Package, kind: 'toggle' as const, group: tr('Navigate'), order: 6, pinned: activeView !== 'welcome', pressed: artifactConfig.isOpen, run: () => setArtifactConfig(prev => ({ ...prev, isOpen: !prev.isOpen })) }] : []),
        ...(selectedIds.length > 0 ? [{ id: 'global.shopify', moduleId: 'global', label: tr('Shopify'), title: tr('Download Shopify XLSX'), icon: ShoppingBag, kind: 'action' as const, group: tr('Export'), order: 5, disabled: isShopifyExporting, run: handleShopifyExportXLSX }] : []),
        ...(activeView === 'onyx' ? [
            { id: 'onyx.language', moduleId: 'onyx', label: appLanguage.toUpperCase(), title: tr('Toggle Neural Language'), icon: Languages, kind: 'action' as const, group: tr('Onyx'), order: 10, run: () => setAppLanguage(prev => prev === 'en' ? 'es' : 'en') },
            { id: 'onyx.reset', moduleId: 'onyx', label: tr('Reset credentials'), title: tr('Reset Neural Credentials'), icon: RefreshCw, kind: 'action' as const, group: tr('Onyx'), order: 20, run: () => { if (confirm(tr('Reset Neural Link credentials to system default?'))) { localStorage.removeItem('onyxApiKey'); setOnyxApiKey(''); } } },
        ] : []),        
        { id: 'global.export.workbook', moduleId: 'global', label: tr('Book 326'), title: tr('Download Book 326 (workbooks 825 and 326, Rare Earth Format)'), icon: FileSpreadsheet, kind: 'action', group: tr('Export'), order: 10, disabled: isExporting, run: handleMasterExportXLSX_V2 },
        { id: 'global.export.workbookV3', moduleId: 'global', label: tr('Book 826'), title: tr('Download Book 826 (workbook 826, ledger from September 2026)'), icon: FileSpreadsheet, kind: 'action', group: tr('Export'), order: 11, disabled: isExporting, run: handleMasterExportXLSX_V3 },
    ], islandOn);

    return (
        <>
            {/* Double height, two-line tool grid. overflow-y-hidden is required, not
                cosmetic: with overflow-x:auto and overflow-y:visible the spec forces
                overflow-y to compute to auto, so the bar scrolled vertically too. */}
            {/* The collapsed readout is positioned against THIS wrapper, not
                against .main-header: the bar is a horizontal scroll container,
                so anything absolute inside it slides away with the content and
                is clipped by overflow-y-hidden. */}
            <div className="w-full shrink-0 relative">
            {/* Onyx Island: the face (free floating, centred), the toasts and the notification center, one element */}
            {activeView === 'inventory' && <InventoryToolsRegistrar widgets={{ DeployableSearch, InventoryAddButton }} />}
            {isArchived && <ArchivedToolsRegistrar />}
            {activeView === 'store' && <StoreToolsRegistrar widgets={{ DeployableSearch }} />}
            {activeView === 'finance' && <FinanceToolsRegistrar />}
            {(activeView === 'logistics' || activeView === 'warehouse' || activeView === 'trucking') && <LogisticsToolsRegistrar widgets={{ DeployableSearch, SubTabPills }} />}
            {activeView === 'packing' && <PackingToolsRegistrar widgets={{ DeployableSearch }} />}
            {activeView === 'process' && <ProcessToolsRegistrar />}
            {activeView === 'upload' && <UploadToolsRegistrar />}
            {activeView === 'control' && (
                <ControlToolsRegistrar handlers={{ handleShopifyExportXLSX, isShopifyExporting, handleMasterExportXLSX, isExporting, handleMasterExportXLSX_V2, handleMasterExportXLSX_V3 }} />
            )}
            <MiscViewToolsRouter activeView={activeView} handlers={{ handleMasterExportXLSX, isExporting }} />
            <PrintToolsRegistrar />
            {activeView === 'inventory' && <InventorySyncRegistrar />}
            <IslandBand
                readout={activeView === 'inventory'
                    ? { left: <InfoNotch part="stats" />, right: null }   // the greeting and the name are in the panel header now
                    : isArchived
                        ? { left: <ArchivedReadout part="stats" />, right: <ArchivedReadout part="scope" /> }
                        : (activeView === 'logistics' || activeView === 'warehouse' || activeView === 'trucking')
                            ? { left: <LogisticsReadoutSide side="left" />, right: <LogisticsReadoutSide side="right" /> }
                            : activeView === 'control'
                                ? { left: <ControlInfoNotch />, right: null }
                                : null}
            />

            {!migratedView && (
            <div className={`main-header h-20 max-h-20 flex items-end pl-6 pr-6 pt-2 pb-2 shrink-0 transition-all flex-nowrap w-full overflow-x-auto overflow-y-hidden no-scrollbar shadow-none`}>

                {/* Dynamic Module Bar — aligned left. Deliberately NOT its own
                    scroll container: when it was flex-1 + min-w-0 + overflow-x-auto
                    it absorbed all the overflow internally, so the right-hand group
                    (Workbook, Export, user) stayed pinned and could never be reached
                    by scrolling. The .main-header above is the single scroller now,
                    so every control in the bar scrolls as one row. */}
                <div className="flex items-center justify-start shrink-0">
                    {/* Two rows, flowing in columns, growing right — the only layout that
                        gives exactly two lines AND unbounded horizontal growth. The
                        [&>*] variants push the same grid one level down onto each Bar's
                        own root div (which stays a real positioned box, so its dropdowns
                        still anchor correctly), while nested groups like SubTabPills
                        remain a single grid item and keep their tabs on one line. */}
                    {/* One centred row. The two-row grid left row 2 empty once the
                        readout moved into the notch, which put this cluster on a
                        different baseline from the right-hand one and opened a band
                        of dead space under both. */}
                    <div className="flex items-end gap-2 sm:gap-6 flex-nowrap min-w-max pr-4">
                        {activeView === 'inventory' && !islandOn && <InventoryBar />}
                        {!islandOn && activeView === 'store' && <StoreBar />}
                        {!islandOn && activeView === 'finance' && <FinanceBar />}
                        {!islandOn && (activeView === 'logistics' || activeView === 'warehouse' || activeView === 'trucking') && <LogisticsBar />}
                        {!islandOn && activeView === 'packing' && <PackingBar />}
                        {!islandOn && activeView === 'upload' && <UploadBar />}
                        {!islandOn && activeView === 'process' && <ProcessBar />}
                        {!islandOn && activeView === 'control' && <ControlBar />}
                        {activeView === 'onyx' && <OnyxBar />}
                        {isArchived && !islandOn && <ArchivedBar />}
                        {activeView === 'overview' && (
                            <div className="flex items-center gap-1 sm:gap-4">
                                <ModuleBadge icon="layout-dashboard" label="" color="var(--main-color)" />
                                <StudioAction 
                                    icon={DollarSign}
                                    label={currencyMode}
                                    active={true}
                                    onClick={() => setCurrencyMode(prev => prev === 'MXN' ? 'USD' : 'MXN')}
                                    color={currencyMode === 'USD' ? '#10b981' : '#38bdf8'}
                                />
                                <StudioAction 
                                    icon={Download}
                                    label={tr("EXPORT")}
                                    onClick={handleMasterExportXLSX}
                                    disabled={isExporting}
                                    className={isExporting ? 'animate-bounce' : ''}
                                />
                            </div>
                        )}
                        {activeView === 'dashboard' && (
                            <div className="flex items-center gap-1 sm:gap-4">
                                <ModuleBadge icon="layout-grid" label={tr("Analytics")} color="var(--color-analytics)" />
                                <StudioAction 
                                    icon={DollarSign}
                                    label={currencyMode}
                                    active={true}
                                    onClick={() => setCurrencyMode(prev => prev === 'MXN' ? 'USD' : 'MXN')}
                                    color={currencyMode === 'USD' ? '#10b981' : '#38bdf8'}
                                />
                            </div>
                        )}
                        {(activeView === 'create' || !activeView) && (
                            <span className="text-[11px] font-black text-(--text-color) opacity-20 uppercase tracking-[0.4em]">ONYX.MX</span>
                        )}
                    </div>
                </div>

                {/* The inventory readout no longer lives in this row: it sits in the
                    Onyx Island pill above, beside the face (see IslandBand). */}
                <div className="flex items-end justify-end shrink-0 pl-2 sm:pl-4 ml-auto">
                    <div className="flex items-end gap-1 sm:gap-6">
                        {/* Onyx Neural Controls */}
                        <div className={`flex items-center gap-2 mr-6 border-r border-white/5 pr-6 ${islandOn ? 'hidden' : ''}`}>
                            {sentTruckId && (
                                <button 
                                    onClick={() => setView('trucking')}
                                    className="w-11 h-11 flex items-center justify-center text-[var(--main-color)] animate-pulse drop-shadow-[0_0_10px_var(--main-color)] hover:scale-110 transition-all"
                                    title={tr("Active Crate Deployment")}
                                >
                                    <Truck size={32} strokeWidth={2.5} />
                                </button>
                            )}

                            {artifactConfig.itemIds.length > 0 && (
                                <button 
                                    onClick={() => setArtifactConfig(prev => ({ ...prev, isOpen: !prev.isOpen }))}
                                    className={`w-11 h-11 flex items-center justify-center transition-all active:scale-90 hover:scale-110 ${artifactConfig.isOpen ? 'text-[var(--main-color)] drop-shadow-[0_0_10px_var(--main-color)]' : 'text-white/40 hover:text-white'}`}
                                    title={tr("Toggle Neural Manifest")}
                                >
                                    <Package size={30} strokeWidth={2.5} />
                                </button>
                            )}
                            
                            {activeView === 'onyx' && (
                                <>
                                    {/* Language Toggle */}
                                    <button 
                                        onClick={() => setAppLanguage(prev => prev === 'en' ? 'es' : 'en')}
                                        className="px-2 h-10 flex items-center justify-center text-[11px] font-black tracking-[0.3em] text-white/40 hover:text-white transition-all active:scale-95"
                                        title={tr("Toggle Neural Language")}
                                    >
                                        {appLanguage.toUpperCase()}
                                    </button>

                                    {/* Reset Neural Credentials */}
                                    <button 
                                        onClick={() => {
                                            if (confirm(tr("Reset Neural Link credentials to system default?"))) {
                                                localStorage.removeItem('onyxApiKey');
                                                setOnyxApiKey('');
                                            }
                                        }}
                                        className="w-11 h-11 flex items-center justify-center text-white/20 hover:text-red-500 transition-all active:scale-90 hover:scale-110"
                                        title={tr("Reset Neural Credentials")}
                                    >
                                        <RefreshCw size={26} strokeWidth={2.5} />
                                    </button>
                                </>
                            )}
                        </div>

                        {/* Full Color XLSX Download Button */}
                        <div className={`flex items-center gap-1.5 ${islandOn ? 'hidden' : ''}`}>
                            {selectedIds.length > 0 && (
                                <button
                                    onClick={handleShopifyExportXLSX}
                                    disabled={isShopifyExporting}
                                    className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all active:scale-95 bg-[#96bf48]/10 border border-[#96bf48]/20 hover:bg-[#96bf48]/20 group/shopify ${
                                        isShopifyExporting ? 'opacity-50 cursor-not-allowed' : ''
                                    }`}
                                    title={tr("Download Shopify XLSX")}
                                >
                                    <ShoppingBag size={30} strokeWidth={2.5} className={isShopifyExporting ? 'animate-bounce text-[#96bf48]' : 'group-hover/shopify:scale-110 transition-transform text-[#96bf48]/70 group-hover/shopify:text-[#96bf48]'} />
                                </button>
                            )}
                            
                            {!islandOn && showExport && (
                                <div className="flex items-center gap-3 animate-in fade-in slide-in-from-right-4 duration-300">
                                    <SeasonToggles />
                                    <SheetsUploadButton />
                                    <button
                                        onClick={handleMasterExportXLSX_V2}
                                        disabled={isExporting}
                                        className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all active:scale-95 shadow-xl hover:shadow-[var(--main-color)]/20 group/xlsx ${
                                            isExporting ? 'opacity-50 cursor-not-allowed' : ''
                                        }`}
                                        style={{ backgroundColor: 'var(--main-color)', color: '#000' }}
                                        title={tr("Download Book 326 (workbooks 825 and 326, Rare Earth Format)")}
                                    >
                                        <FileSpreadsheet size={30} strokeWidth={2.5} className={isExporting ? 'animate-bounce' : 'group-hover/xlsx:scale-110 transition-transform'} />
                                    </button>
                                    <button
                                        onClick={handleMasterExportXLSX_V3}
                                        disabled={isExporting}
                                        className={`relative flex items-center justify-center w-12 h-12 rounded-xl transition-all active:scale-95 shadow-xl hover:shadow-[var(--main-color)]/20 group/xlsx ${
                                            isExporting ? 'opacity-50 cursor-not-allowed' : ''
                                        }`}
                                        style={{ backgroundColor: 'var(--main-color)', color: '#000' }}
                                        title={tr("Download Book 826 (workbook 826, ledger from September 2026)")}
                                    >
                                        <FileSpreadsheet size={30} strokeWidth={2.5} className={isExporting ? 'animate-bounce' : 'group-hover/xlsx:scale-110 transition-transform'} />
                                        <span aria-hidden="true" className="absolute -bottom-1 -right-1 rounded-md px-1 text-[10px] leading-4 font-black" style={{ backgroundColor: '#000', color: 'var(--main-color)' }}>V3</span>
                                    </button>
                                </div>
                            )}

                            {!islandOn && activeView === 'inventory' && <InventoryAddButton />}

                            {!islandOn && (
                                <ToolButton icon={FolderUp} label={tr("Export")} active={showExport}
                                    title={tr("Export tools")} onClick={() => setShowExport(!showExport)} />
                            )}
                        </div>
                    </div>
                </div>

                {activeView === 'store' && (
                    <div className="flex items-center gap-1 mx-2 relative">
                        <button
                            onClick={() => setIsBagOpen(!isBagOpen)}
                            className="w-16 h-16 flex items-center justify-center text-[var(--main-color)] transition-all relative group/bag"
                        >
                            <ShoppingBag size={36} strokeWidth={1.5} className="group-hover/bag:scale-110 transition-transform drop-shadow-[0_0_8px_var(--main-color)]" />
                            {bagCount > 0 && (
                                <span className="absolute top-1 right-1 w-6 h-6 bg-[var(--main-color)] text-black text-[12px] font-black rounded-full flex items-center justify-center shadow-[0_0_15px_var(--main-color)] animate-in zoom-in duration-300">
                                    {bagCount}
                                </span>
                            )}
                        </button>
                    </div>
                )}
            </div>
            )}
            </div>
            <ShoppingBagDrawer isOpen={isBagOpen} onClose={() => setIsBagOpen(false)} />
        </>
    );
}

