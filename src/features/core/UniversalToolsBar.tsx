import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { islandCommandsEnabledAtom } from '../../lib/toolRegistry';
import {
    InventorySearchPanel,
    InventoryViewPanel,
    InventoryFiltersPanel,
    InventoryPanelsRegistrar,
    readableOn
} from './inventoryPanels';
import { InventorySelectionPanel } from './InventorySelectionPanel';
import { useAtom, useAtomValue, useSetAtom } from 'jotai/react';
import { SubmenuDock, SubmenuCard, usePhoneTray } from './SubmenuDock';
import {
    activeViewAtom,
    isInventorySelectionModeAtom,
    logisticsSubTabAtom,
    isInventoryViewSliderOpenAtom,
    isInventoryFiltersPanelOpenAtom,
    inventoryAtom,
    inventoryCategoryFilterAtom,
    inventoryMaterialFilterAtom,
    InventoryVersionAtom,
    isUploadWizardOpenAtom,
    isPaymentsSearchOpenAtom,
    financeSearchTermAtom,
    isPaymentFiltersOpenAtom,
    paymentStatusFilterAtom,
    paymentCategoryFilterAtom,
    paymentDestinationFilterAtom,
    paymentsOverviewModeAtom,
    currencyModeAtom,
    isPaymentActionPanelOpenAtom,
    isPaymentUpcomingOpenAtom,
    isPaymentPendingBarOpenAtom,
    isFinanceScrolledAtom,
    financeTotalsAtom,
    financeDataAtom,
    paymentsArtifactConfigAtom,
    exchangeRateAtom,
    liveExchangeRateAtom,
    logisticsDocsAtom,
    isInventorySearchOpenAtom,
    inventoryToolsOpenAtom,
    filteredInventoryCountAtom,
    isInventorySmartFiltersOpenAtom,
    inventoryArtifactConfigAtom,
    isPackingCrateWizardOpenAtom,
    isCratePackingManagerOpenAtom
} from '../../lib/atoms';
import {
    Box, X, Search, DollarSign, Cpu, Calendar, Activity, Archive, Users, LayoutGrid, Truck, Filter
} from 'lucide-react';
import { vendors } from '../../lib/consts';
import { destinationsConfig } from '../../lib/paymentConfig';
// Lazy load logistics cards to prevent bundling 400KB+ of trucking/inventory modules into main
const CompactDockCard = React.lazy(() => import('../logistics/TruckingModule').then(m => ({ default: m.CompactDockCard })));
const DeployedTrailerCard = React.lazy(() => import('../logistics/TruckingModule').then(m => ({ default: m.DeployedTrailerCard })));
import { normalizeInventoryData } from '../../lib/utils';
import { tr, trf } from '../../lib/i18n';
// ── Helpers ──────────────────────────────────────────────────────────────────

const fmtMXN = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n || 0);
const fmtUSD = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n || 0);

// ── Components ───────────────────────────────────────────────────────────────

interface PaymentRowData { id: string; code: string; label: string; type: string; amount: number; paid?: number; total?: number; onClick: () => void }

/** Requested and Upcoming payments: one readable row each, amount on the right. */
const PaymentList: React.FC<{ rows: PaymentRowData[]; empty: string; money: (n: number) => string }> = ({ rows, empty, money }) => (
    rows.length === 0 ? <p className="utb-pay-empty">{empty}</p> : (
        <div className="utb-pay-list">
            {rows.map(r => {
                const color = vendors[r.code as keyof typeof vendors]?.color || '#888888';
                const partial = r.type?.toLowerCase().includes('prod') && !!r.total && !!r.paid;
                return (
                    <button key={r.id} type="button" className="utb-pay-row" onClick={r.onClick}>
                        <span className="utb-pay-code" style={{ ['--vc' as string]: color, ['--vt' as string]: readableOn(color) } as React.CSSProperties}>{r.code}</span>
                        <span className="utb-pay-text">
                            <span className="utb-pay-label">{r.label}</span>
                            <span className="utb-pay-type">
                                {tr(r.type || 'General')}
                                {partial && ` · ${trf('{paid} of {total} paid', { paid: money(r.paid!), total: money(r.total!) })}`}
                            </span>
                        </span>
                        <span className="utb-pay-amount tabular-nums">{money(r.amount)}</span>
                    </button>
                );
            })}
        </div>
    )
);

// ── Main Component ───────────────────────────────────────────────────────────



export const UniversalToolsBar: React.FC = () => {
    const activeView = useAtomValue(activeViewAtom);
    const setView = useSetAtom(activeViewAtom);
    const logisticsSubTab = useAtomValue(logisticsSubTabAtom);
    const islandEnabled = useAtomValue(islandCommandsEnabledAtom);
    
    // Inventory States
    const [isInvViewSliderOpen, setIsInvViewSliderOpen] = useAtom(isInventoryViewSliderOpenAtom);
    const [isInvFiltersOpen, setIsInvFiltersOpen] = useAtom(isInventoryFiltersPanelOpenAtom);
    const [isInvSearchOpen, setIsInvSearchOpen] = useAtom(isInventorySearchOpenAtom);
    const toolsOpen = useAtomValue(inventoryToolsOpenAtom);
    const filteredCount = useAtomValue(filteredInventoryCountAtom);
    const [smartOpen, setSmartOpen] = useAtom(isInventorySmartFiltersOpenAtom);
    
    // Both hierarchies are derived from the live rows, so a new material,
    // colour or shape appears as a filter the moment an item using it is
    // saved — nothing to configure and nothing to keep in sync with the data.
    const [isSelectionMode, setIsSelectionMode] = useAtom(isInventorySelectionModeAtom);

    // Pack modal state check (hides inline batch bar while packing wizard is open)
    const isPackOpen = useAtomValue(isPackingCrateWizardOpenAtom);
    const isCratePackingManagerOpen = useAtomValue(isCratePackingManagerOpenAtom);
    const isPackModalActive = isPackOpen || isCratePackingManagerOpen;
    const [isDesktopLg, setIsDesktopLg] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
    useEffect(() => {
        const mq = window.matchMedia('(min-width: 1024px)');
        const update = () => setIsDesktopLg(mq.matches);
        update();
        mq.addEventListener('change', update);
        return () => mq.removeEventListener('change', update);
    }, []);
    // Finance States
    const [isFinSearchOpen, setIsFinSearchOpen] = useAtom(isPaymentsSearchOpenAtom);
    const [finSearchTerm, setFinSearchTerm] = useAtom(financeSearchTermAtom);
    const [isFinFiltersOpen, setIsFinFiltersOpen] = useAtom(isPaymentFiltersOpenAtom);
    const [isFinActionOpen, setIsFinActionOpen] = useAtom(isPaymentActionPanelOpenAtom);
    const [isFinUpcomingOpen, setIsFinUpcomingOpen] = useAtom(isPaymentUpcomingOpenAtom);
    
    const [finCategoryFilter, setFinCategoryFilter] = useAtom(paymentCategoryFilterAtom);
    const [finDestFilter, setFinDestFilter] = useAtom(paymentDestinationFilterAtom);
    const [currencyMode, setCurrencyMode] = useAtom(currencyModeAtom);
    const financeTotals = useAtomValue(financeTotalsAtom);
    const financeDocs = useAtomValue(financeDataAtom);
    const setPaymentsArtifactConfig = useSetAtom(paymentsArtifactConfigAtom);
    const setInvArtifactConfig = useSetAtom(inventoryArtifactConfigAtom);
    const liveEx = useAtomValue(liveExchangeRateAtom);
    const fixedEx = useAtomValue(exchangeRateAtom);
    const exRate = liveEx || fixedEx;

    const allLogistics = useAtomValue(logisticsDocsAtom);
    const allInventory = useAtomValue(inventoryAtom);

    // Inventory Atoms for Filtering

    const activeQueueRecords = useMemo(() => 
        financeDocs.filter(r => r.status === 'Requested'), 
    [financeDocs]);

    const activeQueueTotal = useMemo(() => 
        activeQueueRecords.reduce((s, r) => s + (r.amount || 0) + (r.commission || 0), 0),
    [activeQueueRecords]);

    const upcomingRecords = useMemo(() => 
        financeDocs.filter(r => String(r.status || '').toLowerCase() === 'upcoming' || String(r.status || '').toLowerCase() === 'pending'), 
    [financeDocs]);

    const upcomingTotal = useMemo(() => 
        upcomingRecords.reduce((s, r) => s + (r.amount || 0) + (r.commission || 0), 0),
    [upcomingRecords]);

    const autoGenPayments = useMemo(() => {
        // 1. Identify all potentially unpaid items
        const targetStatuses = ['acquired', 'acquisition', 'acquisitions', 'production', 'new', 'scheduled', 'ready'];
        const targetInventory = allInventory.filter(i => {
            const norm = normalizeInventoryData(i.data);
            const status = (norm.status || '').toLowerCase();
            const payReqStr = String(norm.payReq || '').toLowerCase();
            const workbook = String(norm.workbook || '').toLowerCase();
            
            if (workbook === '825' || workbook === 'v825' || payReqStr === 'prepaid') return false;
            const isUnpaid = !['true', 'paid'].includes(payReqStr);
            return targetStatuses.includes(status) && isUnpaid;
        });

        // 2. Group by Vendor AND Type (Production vs Acquisition)
        const groups: Record<string, { vendor: string, type: 'Acq' | 'Prod' | 'Crate', items: any[], total: number }> = {};
        
        targetInventory.forEach(item => {
            const norm = normalizeInventoryData(item.data);
            const v = norm.vendorId || 'Unknown';
            const status = (norm.status || '').toLowerCase();
            const type = (status === 'production' || status === 'packing') ? 'Prod' : 'Acq';
            const gKey = `${v}-${type}`;

            if (!groups[gKey]) {
                groups[gKey] = { vendor: v, type, items: [], total: 0 };
            }
            const price = parseFloat(norm.price) || 0;
            const qty = parseInt(norm.quantity) || 1;
            groups[gKey].items.push(item);
            groups[gKey].total += (price * qty);
        });

        // 3. Add ALL pending Logistic Units (Crates/Pallets/etc)
        const supplierLogistics = (allLogistics || []).filter(c => {
            const payReqStr = String(c.pay_req || '').toLowerCase();
            const isUnpaid = !['true', 'paid'].includes(payReqStr);
            const isLogisticUnit = ['crate', 'pallet', 'cardboard'].includes(String(c.type || '').toLowerCase());
            return isLogisticUnit && isUnpaid && (c.cost_mxn || 0) > 0;
        });

        supplierLogistics.forEach(crate => {
            // Robust vendor detection for logistics
            const searchStr = `${crate.vendors || ''} ${crate.description || ''} ${crate.vendor_id || ''}`.toUpperCase();
            let v = 'CRATES';
            if (searchStr.includes('JUAN')) v = 'JUAN';
            else if (searchStr.includes('SIMONA')) v = 'SIMONA';
            else v = (crate.vendors || crate.vendor_id || 'CRATES').toUpperCase();

            const gKey = `${v}-Crate`;
            if (!groups[gKey]) {
                groups[gKey] = { vendor: v, type: 'Crate', items: [], total: 0 };
            }
            groups[gKey].items.push(crate);
            const crateQty = parseFloat(String(crate.quantity || crate.qty || '1')) || 1;
            groups[gKey].total += ((crate.cost_mxn || 0) * crateQty);
        });

        // 4. Calculate paid offsets for each group to get true balance
        return Object.entries(groups).map(([gKey, group]) => {
            const itemIds = new Set(group.items.map(i => String(i.id || i.data?.id || i.row)));
            
            // Sum all expenses related to these items/crates
            const paidTotal = financeDocs.reduce((sum, exp) => {
                if (!['Requested', 'Paid', 'Sent', 'Dispersed'].includes(exp.status)) return sum;
                
                const relIds = Array.isArray(exp.related_ids) ? exp.related_ids : (typeof exp.related_inventory_ids === 'string' ? exp.related_inventory_ids.split(',') : []);
                const isRel = relIds.some((id: any) => itemIds.has(String(id)));
                
                // For packing suppliers, also match against generic vendor IDs
                const isPackingVendor = ['JUAN', 'SIMONA', 'PACK', 'CRATES'].includes(group.vendor.toUpperCase());
                const expVendor = (exp.vendor_id || '').toUpperCase();
                const vendorMatch = expVendor === group.vendor.toUpperCase() || (isPackingVendor && ['PACK', 'CRATES', 'JUAN', 'SIMONA'].includes(expVendor));

                return isRel && (vendorMatch || !exp.vendor_id) ? sum + (exp.amount || 0) : sum;
            }, 0);

            const balance = group.total - paidTotal;

            if (balance <= 0.5) return null; // Skip if basically paid

            return {
                id: `auto-${gKey}`,
                vendor_id: group.vendor,
                description: group.type === 'Crate' ? `${group.items.length} Logistic Units` : `${group.items.length} ${group.type === 'Acq' ? 'Acquisition' : 'Production'} Items`,
                amount: Math.round(balance),
                paidAmount: Math.round(paidTotal),
                totalAmount: Math.round(group.total),
                status: 'Upcoming',
                subcategory: group.type === 'Crate' ? 'Logistics' : (group.type === 'Acq' ? 'Acquisition' : 'Production'),
                related_inventory_ids: Array.from(itemIds),
                is_auto_gen: true
            };
        }).filter(Boolean);
    }, [allInventory, allLogistics, financeDocs]);

    const combinedUpcoming = useMemo(() => [...upcomingRecords, ...autoGenPayments], [upcomingRecords, autoGenPayments]);
    const combinedUpcomingTotal = useMemo(() => combinedUpcoming.reduce((s, r) => s + (r.amount || 0), 0), [combinedUpcoming]);


    // Phone: one tool at a time, the island's buttons switch between them. What a closed tool applied stays applied.
    const phoneTray = usePhoneTray();
    const lastTool = useRef('');
    useLayoutEffect(() => {
        if (!phoneTray || !islandEnabled) return;
        const tools: [string, boolean, () => void][] = activeView === 'inventory' ? [
            ['search', isInvSearchOpen, () => setIsInvSearchOpen(false)],
            ['view', isInvViewSliderOpen, () => setIsInvViewSliderOpen(false)],
            ['filters', isInvFiltersOpen || smartOpen, () => { setIsInvFiltersOpen(false); setSmartOpen(false); }],
        ] : activeView === 'finance' ? [
            ['fin-search', isFinSearchOpen, () => setIsFinSearchOpen(false)],
            ['fin-filters', isFinFiltersOpen, () => setIsFinFiltersOpen(false)],
            ['fin-action', isFinActionOpen, () => setIsFinActionOpen(false)],
            ['fin-upcoming', isFinUpcomingOpen, () => setIsFinUpcomingOpen(false)],
        ] : [];
        const open = tools.filter(t => t[1]);
        const keep = open.find(t => t[0] !== lastTool.current) ?? open[0];   // the one just opened
        lastTool.current = keep?.[0] ?? '';
        open.forEach(t => { if (t !== keep) t[2](); });
    }, [phoneTray, islandEnabled, activeView, isInvSearchOpen, isInvViewSliderOpen, isInvFiltersOpen, smartOpen, isFinSearchOpen, isFinFiltersOpen, isFinActionOpen, isFinUpcomingOpen]);

    if (!activeView) return null;

    const isInventory = activeView === 'inventory';
    const isFinance = activeView === 'finance';
    const isTrucking = activeView === 'trucking';

    if (!isInventory && !isFinance && !isTrucking) return null;

    // Elements
    
    // The real panels own the state and the handlers (inventorySearchTermAtom, the view slider and sort atoms, the filter atoms): the bars only restyle them
    const renderInvSearch = () => <InventorySearchPanel />;
    const renderInvView = () => <InventoryViewPanel />;
    const renderInvFilters = () => <InventoryFiltersPanel />;

    const renderFinSearch = () => (
        <div className="utb-row">
            <div className="utb-search-container">
                <Search size={16} strokeWidth={3} className="utb-search-icon" />
                <input autoFocus type="text" value={finSearchTerm} onChange={(e) => setFinSearchTerm(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} placeholder={tr("Search payments")} enterKeyHint="search" autoComplete="off" autoCorrect="off" className="utb-search-input" aria-label={tr("Search")} />
                {finSearchTerm && <button onClick={() => setFinSearchTerm('')} className="utb-control utb-clear-btn utb-icon-only" aria-label={tr("Clear")} title={tr("Clear")}><X size={16} strokeWidth={3}/></button>}
            </div>
        </div>
    );


    const renderFinFilters = (className = "") => (
        <div className={`utb-row utb-fin-filters ${className}`}>
            <div className="utb-filter-badge tabular-nums">
                <Filter size={16} strokeWidth={2.5} />
                {financeDocs.length}
            </div>
            <div className="utb-scrollable">
                {[
                    { id: 'All', icon: LayoutGrid, color: '#888' },
                    { id: 'Acq', label: 'Acquisition', icon: DollarSign, color: '#10b981' },
                    { id: 'Prod', label: 'Production', icon: Cpu, color: '#6366f1' },
                    { id: 'Monthly', icon: Calendar, color: '#38bdf8' },
                    { id: 'Supplies', icon: Box, color: '#f59e0b' },
                    { id: 'Labor', icon: Users, color: '#ec4899' },
                    { id: 'Packing', icon: Archive, color: '#a855f7' },
                    { id: "Operations", icon: Activity, color: '#ef4444' },
                    { id: "Logistics", icon: Truck, color: '#06b6d4' }
                ].map(s => {
                    const Icon = s.icon;
                    const isActive = finCategoryFilter === s.id;
                    const label = tr(s.label ?? s.id);
                    return (
                        <button key={s.id} aria-pressed={isActive} title={label} onClick={() => setFinCategoryFilter(s.id as any)} className="utb-control" aria-label={label} style={{ ['--sc' as string]: s.color } as React.CSSProperties}>
                            <Icon size={16} strokeWidth={2.5} style={{ color: isActive ? 'var(--main-color)' : s.color }} />
                            <span className="utb-label-desktop">{label}</span>
                        </button>
                    );
                })}
            </div>
            <button className="utb-control utb-clear-btn utb-icon-only" onClick={() => setFinCategoryFilter('All')} aria-label={tr("Clear Filters")} title={tr("Clear Filters")}>
                <X size={18} strokeWidth={2.5} />
            </button>
        </div>
    );

    const money = (n: number) => currencyMode === 'MXN' ? fmtMXN(n) : fmtUSD((n || 0) / exRate);
    const finSummary = (count: number, total: number) => `${count} · ${money(total)} ${currencyMode}`;

    const renderFinAction = () => (
        <PaymentList money={money} empty={tr("No payments requested")} rows={activeQueueRecords.map(r => {
            const v = r.vendor_id || tr("Unknown");
            return {
                id: String(r.id), code: v, label: r.description || v, type: r.subcategory, amount: r.amount,
                onClick: () => setPaymentsArtifactConfig({ isOpen: true, paymentIds: [r.id], title: `Detail: ${v}` })
            };
        })} />
    );

    const renderFinUpcoming = () => (
        <PaymentList money={money} empty={tr("No upcoming payments")} rows={combinedUpcoming.map((r: any) => {
            const v = r.vendor_id || tr("Unknown");
            return {
                id: String(r.id), code: v, label: r.description || v, type: r.subcategory, amount: r.amount, paid: r.paidAmount, total: r.totalAmount,
                onClick: () => {
                    if (r.is_auto_gen) {
                        setInvArtifactConfig({
                            isOpen: true,
                            itemIds: r.related_inventory_ids || [],
                            title: `Batch Items: ${v}`,
                            displayMode: 'gallery'
                        });
                    } else {
                        setPaymentsArtifactConfig({
                            isOpen: true,
                            paymentIds: Array.isArray(r.related_inventory_ids) ? r.related_inventory_ids : [r.id],
                            title: `Detail: ${v}`
                        });
                    }
                }
            };
        })} />
    );

    const isDesktopInventoryRibbon = isInventory && islandEnabled && isDesktopLg;
    const docks: React.ReactNode[] = [];

    if (islandEnabled) {
        if (isInventory && !isDesktopInventoryRibbon && isInvSearchOpen) docks.push(<SubmenuCard key="inv-search" id="inv-search" title={tr("Search")} hideTitle onClose={() => setIsInvSearchOpen(false)}>{renderInvSearch()}</SubmenuCard>);
        if (isInventory && !isDesktopInventoryRibbon && isInvViewSliderOpen) docks.push(<SubmenuCard key="inv-view" id="inv-view" title={tr("View")} hideTitle onClose={() => setIsInvViewSliderOpen(false)}>{renderInvView()}</SubmenuCard>);
        // Smart filters live inside the Filters card (its Smart toggle), so opening them from elsewhere opens that card.
        if (isInventory && !isDesktopInventoryRibbon && (isInvFiltersOpen || smartOpen)) docks.push(<SubmenuCard key="inv-filters" id="inv-filters" title={tr("Filters")} hideTitle detail={trf('{n} items', { n: filteredCount })} onClose={() => { setIsInvFiltersOpen(false); setSmartOpen(false); }}><InventoryFiltersPanel /></SubmenuCard>);
        if (isInventory && !isDesktopInventoryRibbon && isSelectionMode && !isPackModalActive) docks.push(<SubmenuCard key="inv-select" id="inv-select" title={tr("Batch Management")} headless onClose={() => setIsSelectionMode(false)}><InventorySelectionPanel /></SubmenuCard>);
        if (isFinance && isFinSearchOpen) docks.push(<SubmenuCard key="fin-search" id="fin-search" title={tr("Search payments")} onClose={() => setIsFinSearchOpen(false)}>{renderFinSearch()}</SubmenuCard>);
        if (isFinance && isFinFiltersOpen) docks.push(<SubmenuCard key="fin-filters" id="fin-filters" title={tr("Filters")} onClose={() => setIsFinFiltersOpen(false)}>{renderFinFilters()}</SubmenuCard>);
        if (isFinance && isFinActionOpen) docks.push(<SubmenuCard key="fin-action" id="fin-action" title={tr("Requested payments")} detail={finSummary(activeQueueRecords.length, activeQueueTotal)} onClose={() => setIsFinActionOpen(false)}>{renderFinAction()}</SubmenuCard>);
        if (isFinance && isFinUpcomingOpen) docks.push(<SubmenuCard key="fin-upcoming" id="fin-upcoming" title={tr("Upcoming payments")} detail={finSummary(combinedUpcoming.length, combinedUpcomingTotal)} onClose={() => setIsFinUpcomingOpen(false)}>{renderFinUpcoming()}</SubmenuCard>);
    }

    return (
        <div className="flex flex-col w-full z-50">
            <InventoryPanelsRegistrar />
            
            {islandEnabled && docks.length > 0 && (
                <SubmenuDock>{docks}</SubmenuDock>
            )}

            {!islandEnabled && ((isInventory && toolsOpen && (isInvSearchOpen || isInvViewSliderOpen)) || (isFinance && isFinSearchOpen)) && (
                <div className="w-full animate-in slide-in-from-top duration-500 overflow-hidden pr-4 pl-4">
                    <div className="w-full mx-auto px-6 py-3 flex flex-col gap-4">
                        {isInventory && isInvSearchOpen && renderInvSearch()}
                        {isInventory && isInvViewSliderOpen && renderInvView()}
                        {isFinance && isFinSearchOpen && renderFinSearch()}
                    </div>
                </div>
            )}

            {!islandEnabled && isInventory && isSelectionMode && !isPackModalActive && (
                <div className="w-full border-t border-white/5 animate-in slide-in-from-top duration-500 overflow-hidden px-4 bg-white/[0.02]">
                    <InventorySelectionPanel />
                </div>
            )}

            {!islandEnabled && isFinance && (
                <div className="flex flex-col w-full min-h-0 border-t border-white/5">
                    {isFinFiltersOpen && renderFinFilters("animate-in slide-in-from-top-4 duration-500")}
                    {isFinActionOpen && <div className="px-4 py-3">{tr("Requested payments")} · {finSummary(activeQueueRecords.length, activeQueueTotal)}{renderFinAction()}</div>}
                </div>
            )}

            {!islandEnabled && isFinUpcomingOpen && isFinance && <div className="px-4 py-3">{tr("Upcoming payments")} · {finSummary(combinedUpcoming.length, combinedUpcomingTotal)}{renderFinUpcoming()}</div>}

            {!islandEnabled && isInventory && (isInvFiltersOpen || smartOpen) && (
                renderInvFilters()
            )}


        </div>
    );
};








