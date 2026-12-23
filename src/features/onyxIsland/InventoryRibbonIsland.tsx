import React, { useEffect, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai/react';
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import {
  ChevronsUp,
  DollarSign,
  Download,
  FileSpreadsheet,
  Filter,
  LayoutTemplate,
  MoreHorizontal,
  Plus,
  Search,
  SquareCheckBig,
} from 'lucide-react';
import {
  activeViewAtom,
  inventoryContentFilterAtom,
  inventoryHexRangeAtom,
  inventoryMaterialColorFilterAtom,
  inventorySearchTermAtom,
  inventoryShapeFilterAtom,
  inventoryStatusFilterAtom,
  inventoryVendorFilterAtom,
  isCratePackingManagerOpenAtom,
  isInventoryFiltersPanelOpenAtom,
  isInventorySearchOpenAtom,
  isInventorySelectionModeAtom,
  isInventorySmartFiltersOpenAtom,
  isInventoryViewSliderOpenAtom,
  isPackingCrateWizardOpenAtom,
  isPaymentWizardOpenAtom,
  selectedInventoryIdsAtom,
  userAtom,
} from '../../lib/atoms';
import { tr } from '../../lib/i18n';
import { InventoryFiltersPanel, InventoryViewPanel } from '../core/inventoryPanels';
import { InventorySelectionPanel } from '../core/InventorySelectionPanel';
import { isFinanceRole } from '../core/miscViewTools';
import { IslandShelf } from './IslandShelf';

export interface InventoryRibbonIslandProps {
  faceNode: React.ReactNode;
  faceBtnRef: React.RefObject<HTMLButtonElement | null>;
  unread: number;
  readoutFigures: React.ReactNode;
  greetingText: string;
  name: string;
  meta: string;
  isShelfVisible: boolean;
  onFaceClick: () => void;
  onFaceEnter: () => void;
  onFaceLeave: () => void;
  onOpenShelf: () => void;
  onCloseShelf: () => void;
  onAskChan: (text: string) => void;
  /** Opens the panel on All tools. */
  onMore: () => void;
}

/**
 * Desktop (>= 1024px) compact Liquid Glass Ribbon Large Island for Inventory.
 * Unifies Search & Ask Chan shelf, View, Filter, and Batch inside one dense borderless-at-rest glass shell.
 */
export const InventoryRibbonIsland: React.FC<InventoryRibbonIslandProps> = ({
  faceNode,
  faceBtnRef,
  unread,
  readoutFigures,
  greetingText,
  name,
  meta,
  isShelfVisible,
  onFaceClick,
  onFaceEnter,
  onFaceLeave,
  onOpenShelf,
  onCloseShelf,
  onAskChan,
  onMore,
}) => {
  const isReduced = useReducedMotion();
  const user = useAtomValue(userAtom) as { role?: string } | null;
  const setActiveView = useSetAtom(activeViewAtom);

  const searchTerm = useAtomValue(inventorySearchTermAtom);
  const [isSearchOpen, setIsSearchOpen] = useAtom(isInventorySearchOpenAtom);
  const [focusShelfInput, setFocusShelfInput] = useState(false);
  const [isViewSliderOpen, setIsViewSliderOpen] = useAtom(isInventoryViewSliderOpenAtom);
  const [isFiltersOpen, setIsFiltersOpen] = useAtom(isInventoryFiltersPanelOpenAtom);
  const [smartOpen, setSmartOpen] = useAtom(isInventorySmartFiltersOpenAtom);
  const [isSelectionMode, setIsSelectionMode] = useAtom(isInventorySelectionModeAtom);
  const [selectedIds, setSelectedIds] = useAtom(selectedInventoryIdsAtom);

  const invStatusFilter = useAtomValue(inventoryStatusFilterAtom);
  const contentSel = useAtomValue(inventoryContentFilterAtom);
  const invVendorFilter = useAtomValue(inventoryVendorFilterAtom);
  const typeSel = useAtomValue(inventoryShapeFilterAtom);
  const materialColorSel = useAtomValue(inventoryMaterialColorFilterAtom);
  const hexRange = useAtomValue(inventoryHexRangeAtom);

  const isPackOpen = useAtomValue(isPackingCrateWizardOpenAtom);
  const isCratePackingManagerOpen = useAtomValue(isCratePackingManagerOpenAtom);
  const setPayOpen = useSetAtom(isPaymentWizardOpenAtom);

  useEffect(() => {
    if (isSearchOpen) {
      setFocusShelfInput(true);
      onOpenShelf();
      setIsSearchOpen(false);
    }
  }, [isSearchOpen, onOpenShelf, setIsSearchOpen]);

  useEffect(() => {
    if (!isShelfVisible && focusShelfInput) {
      setFocusShelfInput(false);
    }
  }, [isShelfVisible, focusShelfInput]);

  const activeFilterCount =
    (invStatusFilter !== 'All' ? 1 : 0)
    + (contentSel?.length || 0)
    + (!invVendorFilter.includes('All') ? invVendorFilter.length : 0)
    + (typeSel?.length || 0)
    + (materialColorSel?.length || 0)
    + (hexRange ? 1 : 0);

  const isPackModalActive = isPackOpen || isCratePackingManagerOpen;
  const showViewBand = isViewSliderOpen;
  const showFilterBand = isFiltersOpen || smartOpen;
  const showBatchBand = isSelectionMode && !isPackModalActive;
  const openBandCount = Number(showViewBand) + Number(showFilterBand) + Number(showBatchBand) + Number(isShelfVisible);

  const handleToggleSearchShelf = () => {
    if (isShelfVisible) {
      setFocusShelfInput(false);
      onCloseShelf();
    } else {
      setFocusShelfInput(true);
      onOpenShelf();
    }
  };

  const handleToggleFilters = () => {
    if (showFilterBand) {
      setIsFiltersOpen(false);
      setSmartOpen(false);
    } else {
      setIsFiltersOpen(true);
    }
  };

  const handleToggleSelect = () => {
    const next = !isSelectionMode;
    setIsSelectionMode(next);
    if (!next) setSelectedIds([]);
  };

  const handleCollapseSections = () => {
    setFocusShelfInput(false);
    onCloseShelf();
    setIsSearchOpen(false);
    setIsViewSliderOpen(false);
    setIsFiltersOpen(false);
    setSmartOpen(false);
    setIsSelectionMode(false);
    setSelectedIds([]);
  };

  const bandMotion = isReduced
    ? { initial: { opacity: 1 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : {
        initial: { height: 0, opacity: 0 },
        animate: { height: 'auto', opacity: 1 },
        exit: { height: 0, opacity: 0 },
        transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const },
      };

  const isAdminOrDev = user?.role === 'Admin' || user?.role === 'Developer';

  return (
    <div className="rib-shell">
      <div className="rib-bar" role="toolbar" aria-label={tr('Inventory controls')}>
        <div className="rib-left">
          <div className="rib-tabs" role="group" aria-label={tr('Tools')}>
            <button
              type="button"
              className="rib-tab"
              aria-pressed={isShelfVisible}
              onClick={handleToggleSearchShelf}
              title={tr('Search inventory & ask Chan...')}
            >
              <Search size={16} strokeWidth={2} aria-hidden="true" />
              <span>{tr('Search')}</span>
              {searchTerm.trim().length > 0 && (
                <span className="rib-dot" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="rib-tab"
              aria-pressed={showViewBand}
              onClick={() => setIsViewSliderOpen((v) => !v)}
              title={tr('View')}
            >
              <LayoutTemplate size={16} strokeWidth={2} aria-hidden="true" />
              <span>{tr('View')}</span>
            </button>

            <button
              type="button"
              className="rib-tab"
              aria-pressed={showFilterBand}
              onClick={handleToggleFilters}
              title={tr('Filters')}
            >
              <Filter size={16} strokeWidth={2} aria-hidden="true" />
              <span>{tr('Filter')}</span>
              {activeFilterCount > 0 && (
                <span className="rib-badge tabular-nums">{activeFilterCount}</span>
              )}
            </button>
          </div>
        </div>

        <div className="rib-center">
          <button
            ref={faceBtnRef}
            type="button"
            className="rib-face-btn"
            aria-label={tr('Open Onyx panel: tools, selected item, Chan and inbox')}
            aria-expanded="false"
            onClick={onFaceClick}
            onPointerEnter={onFaceEnter}
            onPointerLeave={onFaceLeave}
          >
            {faceNode}
            {unread > 0 && <span className="onyx-island-unread" aria-hidden="true" />}
          </button>
        </div>

        <div className="rib-right">
          <button
            type="button"
            className="rib-action rib-action--primary"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              setActiveView('upload');
            }}
            title={tr('Add Entry')}
            aria-label={tr('Add Entry')}
          >
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
            <span>{tr('Add')}</span>
          </button>

          {selectedIds.length > 0 && isFinanceRole(user?.role) && (
            <button
              type="button"
              className="rib-action"
              onClick={() => setPayOpen(true)}
              title={tr('Request payment for the selected items')}
              aria-label={tr('Pay')}
            >
              <DollarSign size={16} strokeWidth={2} aria-hidden="true" />
              <span className="rib-action-label">{tr('Pay')}</span>
            </button>
          )}

          <button
            type="button"
            className="rib-action"
            onClick={() => document.dispatchEvent(new CustomEvent('openMasterExportPicker'))}
            title={tr('Global Export')}
            aria-label={tr('Export')}
          >
            <Download size={16} strokeWidth={2} aria-hidden="true" />
            <span className="rib-action-label">{tr('Export')}</span>
          </button>

          {isAdminOrDev && (
            <button
              type="button"
              className="rib-action"
              onClick={() => document.dispatchEvent(new CustomEvent('triggerSheetsUpload'))}
              title={tr('Sync Book 826 to Google Sheets and copy the link')}
              aria-label={tr('Sheets')}
            >
              <FileSpreadsheet size={16} strokeWidth={2} aria-hidden="true" />
              <span className="rib-action-label">{tr('Sheets')}</span>
            </button>
          )}

          <button
            type="button"
            className="rib-tab"
            aria-pressed={isSelectionMode}
            onClick={handleToggleSelect}
            title={tr('Select items to act on')}
          >
            <SquareCheckBig size={16} strokeWidth={2} aria-hidden="true" />
            <span>{tr('Select')}</span>
            {selectedIds.length > 0 && (
              <span className="rib-badge rib-badge--accent tabular-nums">{selectedIds.length}</span>
            )}
          </button>

          <button
            type="button"
            className="rib-action"
            onClick={onMore}
            title={tr('More tools')}
            aria-label={tr('More tools')}
          >
            <MoreHorizontal size={16} strokeWidth={2} aria-hidden="true" />
            <span className="rib-action-label">{tr('More')}</span>
          </button>

          {openBandCount > 0 && (
            <button
              type="button"
              className="rib-shelf-btn"
              onClick={handleCollapseSections}
              title={tr('Collapse sections')}
              aria-label={tr('Collapse sections')}
            >
              <ChevronsUp size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="rib-sections custom-scrollbar">
        <AnimatePresence initial={false}>
          {isShelfVisible && (
            <m.div key="rib-shelf" className="rib-band-wrap" {...bandMotion}>
              <div className="rib-band rib-band--shelf" role="region" aria-label={tr('Chan')}>
                <IslandShelf
                  compactRibbon
                  greeting={greetingText}
                  name={name}
                  meta={meta}
                  figures={readoutFigures}
                  onAsk={onAskChan}
                  autoFocusInput={focusShelfInput}
                />
              </div>
            </m.div>
          )}

          {showViewBand && (
            <m.div key="rib-view" className="rib-band-wrap" {...bandMotion}>
              <div className="rib-band" role="region" aria-label={tr('View')}>
                <div className="rib-band-body">
                  <InventoryViewPanel />
                </div>
              </div>
            </m.div>
          )}

          {showFilterBand && (
            <m.div key="rib-filter" className="rib-band-wrap" {...bandMotion}>
              <div className="rib-band" role="region" aria-label={tr('Filters')}>
                <div className="rib-band-body">
                  <InventoryFiltersPanel />
                </div>
              </div>
            </m.div>
          )}

          {showBatchBand && (
            <m.div key="rib-batch" className="rib-band-wrap" {...bandMotion}>
              <div className="rib-band" role="region" aria-label={tr('Batch')}>
                <div className="rib-band-body">
                  <InventorySelectionPanel />
                </div>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
