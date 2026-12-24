import React, { useState, useRef, useEffect, useCallback, startTransition } from 'react';
import { useAtom, useSetAtom } from 'jotai/react';
import { m, AnimatePresence, LazyMotion, domAnimation } from 'framer-motion';
import {
    activeViewAtom,
    activeSubMenuAtom,
    sidebarStateAtom,
    userAtom,
    logisticsSubTabAtom,
    isStudioSettingsOpenAtom,
    SidebarState
} from '../../lib/atoms';
import {
    Shield, CreditCard, Truck, Package, MapPin,
    ChevronRight, Zap, BarChart3, LayoutDashboard, Pipette, Layers,
    Box, Cuboid, BadgeDollarSign, Rotate3d, Cpu, Shapes, Album, Printer,
    ChevronsLeft, ChevronsRight, House, FilePlus2, Store,
    Settings,
} from 'lucide-react';
import { OnyxLogo, OnyxMiniLogo } from '../../components/OnyxLogo';
import { SyncStatusBadge } from '../../components/SyncStatusBadge';
import { tr } from '../../lib/i18n';
import { canSee } from '../../lib/navAccess';
import { prefetchView } from './viewPrefetch';
import './islandSidebar.css';
import './islandSidebarRail.css';
import './islandSidebarDrawer.css';

const ICON_MAP: Record<string, React.FC<any>> = {
    truck: Truck,
    package: Package,
    'map-pin': MapPin,
    shield: Shield,
    'badge-dollar-sign': BadgeDollarSign,
    layers: Layers,
    box: Box,
    cuboid: Cuboid,
    zap: Zap,
    pipette: Pipette,
    'rotate-3d': Rotate3d,
    'bar-chart-3': BarChart3,
    'layout-dashboard': LayoutDashboard,
    'credit-card': CreditCard,
    'file-plus': FilePlus2,
    printer: Printer,
    home: House,
    album: Album,
    showroom: Store,
    store: Store
};

interface NavItemProps {
    icon: React.FC<any>;
    label: string;
    isActive: boolean;
    action: () => void;
    view: string;
    isCompact: boolean;
    isRail: boolean;
    isHoverPeek: boolean;
}

const NavItem: React.FC<NavItemProps> = ({ icon: Icon, label, isActive, action, view, isCompact, isRail, isHoverPeek }) => {
    const [isHovered, setIsHovered] = useState(false);
    
    const showExpanded = (!isCompact && !isRail) || isHoverPeek;
    const showRail = isRail && !isHoverPeek;
    const showCompact = isCompact && !isHoverPeek;

    return (
        <a 
            href="#" 
            className={`isb-item ${isActive ? 'isb-item-active' : ''}`}
            onClick={(e) => { e.preventDefault(); action(); }}
            onPointerEnter={() => prefetchView(view)}
            onTouchStart={() => prefetchView(view)}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            aria-current={isActive ? 'page' : undefined}
            role="button"
        >
            <div className={`isb-item-main ${showRail ? 'isb-item-main-rail' : ''}`}>
                <div className="isb-item-icon">
                    <Icon size={22} strokeWidth={isActive ? 2 : 1.75} />
                </div>
                <div className={`isb-label-wrap ${showExpanded ? 'isb-label-expanded' : showRail ? 'isb-label-rail' : 'isb-label-compact'}`}>
                    <div className={`isb-item-label ${showRail ? 'isb-item-label-rail' : ''}`}>{label}</div>
                </div>
            </div>
            
            <AnimatePresence>
                {showCompact && isHovered && (
                    <m.div 
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -10 }}
                        transition={{ duration: 0.15 }}
                        className="isb-tooltip"
                    >
                        {label}
                    </m.div>
                )}
            </AnimatePresence>
        </a>
    );
};

interface NavItemWithSubmenuProps {
    viewId: string;
    label: string;
    icon: string;
    subItems: {
        id: string;
        label: string;
        action: () => void;
        isActive: boolean;
        icon: string;
    }[];
    isCompact: boolean;
    isRail: boolean;
    isHoverPeek: boolean;
    onHideSidebarMobile: () => void;
    /** When given, a click on the parent opens its own view (and unfolds the sub items) instead of only folding them. */
    onParentClick?: () => void;
    /** Overrides "the active view is this entry's viewId". */
    parentActive?: boolean;
}

const NavItemWithSubmenuComponent: React.FC<NavItemWithSubmenuProps> = React.memo(({ viewId, label, icon, subItems, isCompact, isRail, isHoverPeek, onHideSidebarMobile, onParentClick, parentActive }) => {
    const [activeView] = useAtom(activeViewAtom);
    const [activeSubMenu, setActiveSubMenu] = useAtom(activeSubMenuAtom);
    
    const [isHovered, setIsHovered] = useState(false);
    const isOpen = activeSubMenu === viewId;
    const isParentActive = parentActive ?? activeView === viewId;

    const NavIcon = ICON_MAP[icon] || Truck;

    const handleToggle = () => {
        if (onParentClick) {
            // Opens the entry's own view and unfolds its sub items; a second click on the lit entry folds them.
            if (isOpen && isParentActive) { setActiveSubMenu(null); return; }
            onParentClick();
            setActiveSubMenu(viewId);
            return;
        }
        setActiveSubMenu(isOpen ? null : viewId);
    };

    const showExpanded = (!isCompact && !isRail) || isHoverPeek;
    const showRail = isRail && !isHoverPeek;
    const showCompact = isCompact && !isHoverPeek;
    
    const showFlyout = (showCompact || showRail) && isHovered;

    return (
        <div 
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            className="relative"
        >
            <a 
                href="#"
                className={`isb-item ${isParentActive ? 'isb-item-active' : ''}`} 
                onClick={(e) => { e.preventDefault(); handleToggle(); }}
                role="button"
                aria-expanded={isOpen}
            >
                <div className={`isb-item-main ${showRail ? 'isb-item-main-rail' : ''}`}>
                    <div className="isb-item-icon">
                        <NavIcon size={22} strokeWidth={isParentActive ? 2 : 1.75} />
                    </div>
                    <div className={`isb-label-wrap ${showExpanded ? 'isb-label-expanded' : showRail ? 'isb-label-rail' : 'isb-label-compact'}`}>
                        <div className={`isb-item-label ${showRail ? 'isb-item-label-rail' : ''}`}>{label}</div>
                    </div>
                </div>
                <div className={`isb-chevron-wrap ${showExpanded ? 'isb-label-expanded' : 'isb-label-compact'} ${showRail ? 'isb-chevron-wrap-rail' : ''}`}>
                    <div className={`isb-chevron ${isOpen ? 'isb-chevron-open' : ''}`}>
                        <ChevronRight size={16} strokeWidth={2} />
                    </div>
                </div>

                {showCompact && isHovered && !showFlyout && (
                    <div className="isb-tooltip">{label}</div>
                )}
            </a>

            <AnimatePresence>
                {showFlyout && (
                    <m.div 
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -10 }}
                        transition={{ duration: 0.15 }}
                        className="isb-flyout"
                    >
                        <div className="px-2 py-1 text-xs font-bold text-white/50 uppercase tracking-wider mb-1">{label}</div>
                        {subItems.map(item => {
                            const SubIcon = ICON_MAP[item.icon] || Package;
                            return (
                                <div 
                                    key={item.id} 
                                    className={`isb-flyout-item ${item.isActive ? 'isb-flyout-item-active' : ''}`}
                                    onClick={(e) => { e.stopPropagation(); item.action(); setIsHovered(false); onHideSidebarMobile(); }}
                                    role="button"
                                >
                                    <SubIcon size={16} strokeWidth={1.75} />
                                    <span>{item.label}</span>
                                </div>
                            );
                        })}
                    </m.div>
                )}
            </AnimatePresence>

            <AnimatePresence>
                {showExpanded && isOpen && (
                    <m.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="isb-submenu"
                    >
                        {subItems.map(item => {
                            const SubIcon = ICON_MAP[item.icon] || Package;
                            return (
                                <div 
                                    key={item.id} 
                                    className={`isb-submenu-item ${item.isActive ? 'isb-submenu-item-active' : ''}`}
                                    onClick={(e) => { e.stopPropagation(); item.action(); onHideSidebarMobile(); }}
                                    role="button"
                                >
                                    <SubIcon size={16} strokeWidth={1.75} />
                                    <span>{item.label}</span>
                                </div>
                            );
                        })}
                    </m.div>
                )}
            </AnimatePresence>
        </div>
    );
});

const SidebarSection: React.FC<{ title: string, show: boolean, isCompact: boolean, isRail: boolean, isHoverPeek: boolean, children: React.ReactNode }> = ({ title, show, isCompact, isRail, isHoverPeek, children }) => {
    const hasRenderableChildren = React.Children.toArray(children).some(child => !!child);
    if (!show || !hasRenderableChildren) return null;
    
    const showExpanded = (!isCompact && !isRail) || isHoverPeek;
    const showRail = isRail && !isHoverPeek;

    return (
        <div className="isb-section">
            {title && (
                <div className={`isb-section-title ${showExpanded ? 'isb-label-expanded' : showRail ? 'isb-label-rail' : 'isb-label-compact'}`}
                    title={showRail ? title : undefined}>
                    {title}
                </div>
            )}
            <div className="isb-section-items">
                {children}
            </div>
        </div>
    );
};

export const IslandSidebar: React.FC = () => {
    const [user] = useAtom(userAtom);
    const [activeView, setActiveView] = useAtom(activeViewAtom);
    // View switches are transitions: the tap's own feedback paints first, the new view renders after.
    const switchView = useCallback((view: Parameters<typeof setActiveView>[0]) => startTransition(() => setActiveView(view)), [setActiveView]);
    const [activeSubMenu] = useAtom(activeSubMenuAtom);
    const [sidebarState, setSidebarState] = useAtom(sidebarStateAtom);
    const setLogisticsSubTab = useSetAtom(logisticsSubTabAtom);
    const [isSettingsOpen, setIsSettingsOpen] = useAtom(isStudioSettingsOpenAtom);
    
    const [isHoverPeek, setIsHoverPeek] = useState(false);
    // the round toggle peeks in from the left edge; a tap makes it grow and slide into the page, then the sidebar opens
    const [toggleOpening, setToggleOpening] = useState(false);
    const handleToggleOpen = () => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setSidebarState('expanded'); return; }
        setToggleOpening(true);
        window.setTimeout(() => { setSidebarState('expanded'); setToggleOpening(false); }, 300);
    };
    const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const [scrollState, setScrollState] = useState({ top: false, bottom: false });

    // Phone / Drawer responsive state
    const [isPhone, setIsPhone] = useState<boolean>(() => {
        if (typeof window !== 'undefined') {
            return window.matchMedia('(max-width: 768px)').matches;
        }
        return false;
    });

    const [dragOffset, setDragOffset] = useState<number | null>(null);
    const dragStartRef = useRef<{
        startX: number;
        startY: number;
        startTime: number;
        isSwiping: boolean;
        isVertical: boolean;
        pointerId: number;
    } | null>(null);

    const panelRef = useRef<HTMLDivElement>(null);
    const toggleRef = useRef<HTMLButtonElement>(null);

    const isCompact = !isPhone && sidebarState === 'compact';
    const isRail = !isPhone && sidebarState === 'rail';
    const showExpanded = isPhone || (!isCompact && !isRail) || isHoverPeek;
    const isPhoneDrawerOpen = isPhone && sidebarState !== 'hidden';

    // matchMedia listener for phone breakpoint
    useEffect(() => {
        const mql = window.matchMedia('(max-width: 768px)');

        if (mql.matches) {
            setIsPhone(true);
            setSidebarState(current => (current === 'compact' || current === 'rail' ? 'hidden' : current));
        }

        const handleMediaChange = (e: MediaQueryListEvent) => {
            const matches = e.matches;
            setIsPhone(matches);
            setDragOffset(null);
            dragStartRef.current = null;
            if (matches) {
                setSidebarState('hidden');
            } else {
                setSidebarState(current => (current === 'hidden' ? 'expanded' : current));
            }
        };

        mql.addEventListener('change', handleMediaChange);
        return () => mql.removeEventListener('change', handleMediaChange);
    }, [setSidebarState]);

    // On phone only two states exist: hidden and expanded
    useEffect(() => {
        if (isPhone && (sidebarState === 'compact' || sidebarState === 'rail')) {
            setSidebarState('expanded');
        }
    }, [isPhone, sidebarState, setSidebarState]);

    // Phone: a rightward swipe from the bubble or the left screen edge opens the drawer (passive, so scrolling is untouched)
    useEffect(() => {
        if (!isPhone || sidebarState !== 'hidden') return;
        let start: { x: number; y: number } | null = null;
        const onStart = (e: TouchEvent) => {
            const { clientX: x, clientY: y } = e.touches[0];
            let el = e.target as HTMLElement | null;
            let ok = e.touches.length === 1 && !!el?.closest('.isb-toggle-circle');
            if (e.touches.length === 1 && !ok && x <= 24) {
                // scrollers that can still scroll back, fields, canvases and fixed overlays keep the swipe
                while (el && el.scrollLeft <= 0 && !el.matches('input, textarea, canvas')
                    && getComputedStyle(el).position !== 'fixed' && getComputedStyle(el).touchAction !== 'none') el = el.parentElement;
                ok = !el;
            }
            start = ok ? { x, y } : null;
        };
        const onMove = (e: TouchEvent) => {
            if (!start) return;
            const dx = e.touches[0].clientX - start.x;
            const dy = Math.abs(e.touches[0].clientY - start.y);
            if (dy > 8 && dy > Math.abs(dx)) start = null;
            else if (dx > 30 && dx > dy * 2) { start = null; setSidebarState('expanded'); }
        };
        const onEnd = () => { start = null; };
        const events = [['touchstart', onStart], ['touchmove', onMove], ['touchend', onEnd], ['touchcancel', onEnd]] as const;
        events.forEach(([n, h]) => window.addEventListener(n, h as EventListener, { passive: true }));
        return () => events.forEach(([n, h]) => window.removeEventListener(n, h as EventListener));
    }, [isPhone, sidebarState, setSidebarState]);

    // Phone drawer: focus moves into it on open and back to the round toggle on close
    const wasDrawerOpenRef = useRef(isPhoneDrawerOpen);
    useEffect(() => {
        if (wasDrawerOpenRef.current === isPhoneDrawerOpen) return;
        wasDrawerOpenRef.current = isPhoneDrawerOpen;
        (isPhoneDrawerOpen ? panelRef : toggleRef).current?.focus();
    }, [isPhoneDrawerOpen]);

    // the phone drawer is modal: the page behind it takes no focus and is not read out
    useEffect(() => {
        if (!isPhoneDrawerOpen) return;
        const page = document.querySelector('.app-content');
        page?.setAttribute('inert', '');
        return () => page?.removeAttribute('inert');
    }, [isPhoneDrawerOpen]);

    const handleMouseEnter = () => {
        if (isPhone || (!isCompact && !isRail)) return;
        if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
        hoverTimeoutRef.current = setTimeout(() => {
            setIsHoverPeek(true);
        }, 250);
    };

    const handleMouseLeave = () => {
        if (isPhone) return;
        if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
        setIsHoverPeek(false);
    };

    const handleSidebarStateToggle = useCallback(() => {
        setSidebarState(current => {
            const isMobile = window.matchMedia('(max-width: 768px)').matches;
            if (isMobile) {
                return current === 'hidden' ? 'expanded' : 'hidden';
            }
            const states: SidebarState[] = ['expanded', 'rail', 'compact', 'hidden'];
            const currentIndex = states.indexOf(current);
            const nextIndex = (currentIndex + 1) % states.length;
            return states[nextIndex];
        });
    }, [setSidebarState]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
            if (isInput) return;

            if (e.key === 'Escape') {
                if (isPhone && sidebarState !== 'hidden') {
                    e.preventDefault();
                    setSidebarState('hidden');
                    return;
                }
            }

            if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
                e.preventDefault();
                handleSidebarStateToggle();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleSidebarStateToggle, isPhone, sidebarState, setSidebarState]);

    const handleScroll = useCallback(() => {
        if (!listRef.current) return;
        const { scrollTop, scrollHeight, clientHeight } = listRef.current;
        setScrollState({
            top: scrollTop > 0,
            bottom: Math.ceil(scrollTop + clientHeight) < scrollHeight - 2
        });
    }, []);

    useEffect(() => {
        handleScroll();
        window.addEventListener('resize', handleScroll, { passive: true });
        return () => window.removeEventListener('resize', handleScroll);
    }, [handleScroll, sidebarState, isHoverPeek, isPhone]);

    useEffect(() => {
        if (!listRef.current) return;
        // Mutations can arrive in bursts; the layout read runs at most once per frame.
        let frameId: number | null = null;
        const ob = new MutationObserver(() => {
            if (frameId !== null) return;
            frameId = requestAnimationFrame(() => {
                frameId = null;
                handleScroll();
            });
        });
        ob.observe(listRef.current, { childList: true, subtree: true });
        return () => {
            ob.disconnect();
            if (frameId !== null) cancelAnimationFrame(frameId);
        };
    }, [handleScroll]);
    
    useEffect(() => {
        if (!listRef.current) return;
        const activeItem = listRef.current.querySelector('.isb-item-active');
        if (activeItem) {
            activeItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }, [activeView, activeSubMenu]);

    const handleMobileHide = useCallback(() => {
        if (isPhone || window.innerWidth <= 768) {
            setSidebarState('hidden');
        }
    }, [isPhone, setSidebarState]);

    // Swipe left gesture handlers (pointer events)
    const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (!e.isPrimary) return;
        dragStartRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            startTime: Date.now(),
            isSwiping: false,
            isVertical: false,
            pointerId: e.pointerId
        };
    }, []);

    const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragStartRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;
        if (drag.isVertical) return;

        const deltaX = e.clientX - drag.startX;
        const deltaY = e.clientY - drag.startY;

        if (!drag.isSwiping) {
            if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 8) {
                drag.isVertical = true;
                return;
            }
            if (deltaX < -8 && Math.abs(deltaX) > Math.abs(deltaY)) {
                drag.isSwiping = true;
                try {
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                } catch {
                    // Ignore pointer capture errors if unsupported
                }
            }
        }

        if (drag.isSwiping) {
            const offset = Math.min(0, deltaX);
            setDragOffset(offset);
        }
    }, []);

    const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragStartRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;

        if (drag.isSwiping && dragOffset !== null) {
            const distance = -dragOffset;
            const elapsed = Date.now() - drag.startTime;
            const velocity = distance / Math.max(1, elapsed);
            if (distance > 60 || (distance > 20 && velocity > 0.3)) {
                setSidebarState('hidden');
            }
        }

        setDragOffset(null);
        dragStartRef.current = null;
    }, [dragOffset, setSidebarState]);

    const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragStartRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;

        setDragOffset(null);
        dragStartRef.current = null;
    }, []);

    // Onyx-mx v2: what each role sees is one table (lib/navAccess.ts), shared with Home and the view guard.
    const role = user?.role;
    const see = (id: Parameters<typeof canSee>[1]) => canSee(role, id);

    const panelStyle: React.CSSProperties = {
        width: isPhone ? 'min(280px, 85vw)' : (isHoverPeek ? '240px' : 'calc(var(--sidebar-width) - 24px)'),
        transform: isPhone
            ? (dragOffset !== null
                ? `translateX(${dragOffset}px)`
                : (sidebarState === 'hidden' ? 'translateX(calc(-100% - 24px))' : 'translateX(0)'))
            : (sidebarState === 'hidden' ? 'translateX(-150%)' : 'translateX(0)'),
        opacity: sidebarState === 'hidden' ? 0 : 1,
        pointerEvents: sidebarState === 'hidden' ? 'none' : 'auto'
    };

    return (
        <>
        {sidebarState === 'hidden' && (
            <button
                ref={toggleRef}
                type="button"
                className={`isb-toggle-circle${toggleOpening ? ' is-opening' : ''}`}
                onClick={handleToggleOpen}
                aria-label={tr("Show sidebar")}
                title={tr("Onyx-mx Menu")}
            >
                <OnyxMiniLogo className="isb-toggle-logo" />
            </button>
        )}
        {isPhoneDrawerOpen && (
            <div 
                className="isb-scrim" 
                onClick={() => setSidebarState('hidden')}
                aria-hidden="true"
            />
        )}
        <LazyMotion features={domAnimation}>
        <div 
            ref={panelRef}
            // spread: React 19 knows `inert`, the installed @types/react 18 does not
            {...{ inert: sidebarState === 'hidden' }}
            className={`isb-panel ui-root ${isPhone ? 'isb-drawer' : ''} ${dragOffset !== null ? 'isb-dragging' : ''}`} 
            style={panelStyle}
            role={isPhoneDrawerOpen ? 'dialog' : undefined}
            aria-modal={isPhoneDrawerOpen ? true : undefined}
            aria-label={isPhoneDrawerOpen ? tr("Main menu") : undefined}
            tabIndex={isPhoneDrawerOpen ? -1 : undefined}
            onPointerDown={isPhoneDrawerOpen ? handlePointerDown : undefined}
            onPointerMove={isPhoneDrawerOpen ? handlePointerMove : undefined}
            onPointerUp={isPhoneDrawerOpen ? handlePointerUp : undefined}
            onPointerCancel={isPhoneDrawerOpen ? handlePointerCancel : undefined}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
        >
            <div className="isb-header relative flex-col">
                <div 
                    className="isb-top flex flex-col items-center justify-center cursor-pointer w-full"
                    onClick={handleSidebarStateToggle}
                    title={tr("Toggle Sidebar")}
                    role="button"
                >
                    {showExpanded ? (
                        <>
                            <OnyxLogo className="w-16 h-16 transition-transform duration-300 drop-shadow-[0_0_15px_rgba(255,255,255,0.1)] hover:scale-105 active:scale-95" />
                            <div className="isb-logo-text isb-height-aware mt-1 text-white opacity-80 font-bold tracking-widest text-sm">Onyx-mx</div>
                        </>
                    ) : (
                        <OnyxMiniLogo className="w-10 h-10 transition-transform duration-300 hover:scale-105 active:scale-95 mt-2" />
                    )}
                </div>
                <button
                    onClick={(e) => { e.stopPropagation(); handleSidebarStateToggle(); }}
                    className={`isb-collapse-btn ${showExpanded ? 'absolute right-3 top-3 isb-height-aware-collapse' : 'mt-2'} text-white/40 hover:text-white`}
                    aria-label={tr("Toggle Sidebar")}
                >
                    {sidebarState === 'expanded' ? <ChevronsLeft size={18} /> : <ChevronsRight size={18} />}
                </button>
            </div>

            <div 
                ref={listRef}
                onScroll={handleScroll}
                className={`isb-list isb-list--scrollable ${scrollState.top ? 'isb-list--more-top' : ''} ${scrollState.bottom ? 'isb-list--more-bottom' : ''}`}
            >
                <SidebarSection title="" show={true} isCompact={isCompact} isRail={isRail} isHoverPeek={isHoverPeek}>
                    {see('home') && (
                        <NavItem
                            icon={House}
                            label={tr("Home")}
                            isActive={activeView === 'welcome'}
                            view="welcome"
                            action={() => { switchView('welcome'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('dashboard') && (
                        <NavItem
                            icon={LayoutDashboard}
                            label={tr("Dashboard")}
                            isActive={activeView === 'dashboard' || activeView === 'overview'}
                            view="dashboard"
                            action={() => { switchView('dashboard'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('finance') && (
                        <NavItem
                            icon={BadgeDollarSign}
                            label={tr("Finances")}
                            isActive={activeView === 'finance'}
                            view="finance"
                            action={() => { switchView('finance'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('add-entry') && (
                        <NavItem
                            icon={FilePlus2}
                            label={tr("Add entry")}
                            isActive={activeView === 'upload'}
                            view="upload"
                            action={() => { switchView('upload'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('showroom') && (
                        <NavItem
                            icon={Store}
                            label={tr("Showroom")}
                            isActive={activeView === 'showroom' || activeView === 'store'}
                            view="showroom"
                            action={() => { switchView('showroom'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('inventory') && (
                        <NavItem
                            icon={Album}
                            label={tr("Inventory")}
                            isActive={activeView === 'inventory'}
                            view="inventory"
                            action={() => { switchView('inventory'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('warehouse') && (
                        <NavItem
                            icon={Package}
                            label={tr("Warehouse")}
                            isActive={activeView === 'warehouse'}
                            view="warehouse"
                            action={() => { switchView('warehouse'); setLogisticsSubTab('empty'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('trucking') && (
                        <NavItem
                            icon={Truck}
                            label={tr("Trucking")}
                            isActive={activeView === 'trucking'}
                            view="trucking"
                            action={() => { switchView('trucking'); setLogisticsSubTab('shipping'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {/* Viewer hidden from sidebar; view stays available via Home Item Viewer and direct links. */}
                </SidebarSection>

                {/* Developer only. Labs (Process, 3D and AR) is hidden: those views stay in the code as legacy examples. */}
                <SidebarSection title={tr("Developer")} show={see('control') || see('archived') || see('devices')} isCompact={isCompact} isRail={isRail} isHoverPeek={isHoverPeek}>
                    {see('control') && (
                        <NavItem
                            icon={Shield}
                            label={tr("Admin Control Center")}
                            isActive={activeView === 'control'}
                            view="control"
                            action={() => { switchView('control'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('archived') && (
                        <NavItem
                            icon={Layers}
                            label={tr("Archived")}
                            isActive={activeView === 'workbook'}
                            view="workbook"
                            action={() => { switchView('workbook'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {see('devices') && (
                        <NavItem
                            icon={Cpu}
                            label={tr("Devices")}
                            isActive={activeView === 'devices'}
                            view="devices"
                            action={() => { switchView('devices'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                    {/* Type Audit Board (826 prompts, axo icons, hairline figures): dev server only, Developer section */}
                    {import.meta.env.DEV && see('devices') && (
                        <NavItem
                            icon={Shapes}
                            label={tr("Type Board")}
                            isActive={activeView === 'typeboard'}
                            view="typeboard"
                            action={() => { switchView('typeboard'); handleMobileHide(); }}
                            isCompact={isCompact}
                            isRail={isRail}
                            isHoverPeek={isHoverPeek}
                        />
                    )}
                </SidebarSection>
            </div>

            <div className={`isb-footer isb-footer-height-aware ${isSettingsOpen ? 'isb-footer-active' : ''}`}>
                <button
                    type="button"
                    className="isb-settings-btn"
                    onClick={() => { setIsSettingsOpen(true); handleMobileHide(); }}
                    aria-label={tr("Settings")}
                    title={tr("Studio Settings & Manifesto")}
                >
                    <Settings size={showExpanded ? 28 : 24} strokeWidth={1.75} aria-hidden="true" className={`transition-all duration-500 ${isSettingsOpen ? 'rotate-90' : 'opacity-80'}`} />
                </button>
                <div className={`isb-footer-sync ${showExpanded ? 'mt-4' : 'mt-3 scale-75 origin-center'}`}>
                    <SyncStatusBadge />
                </div>
            </div>
        </div>
        </LazyMotion>
        </>
    );
};
