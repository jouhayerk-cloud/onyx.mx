import React, { useMemo } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import {
    userAtom,
    activeViewAtom,
    sidebarStateAtom,
    logisticsSubTabAtom,
    inventoryVendorFilterAtom,
} from '../../lib/atoms';
import { canSee, type NavId } from '../../lib/navAccess';
import { type Area } from '../welcome/ChanMascotSprite';
import { FolderTray } from '../welcome/hairline/FolderTray';
import { AtmMachine } from '../welcome/hairline/AtmMachine';
import { PlusTowerLamp } from '../welcome/hairline/PlusTowerLamp';
import { LogisticsBand } from '../welcome/hairline/LogisticsBand';
import { ItemCargoTruck } from '../welcome/hairline/ItemCargoTruck';
import { tr } from '../../lib/i18n';
import {
    Package,
    Landmark,
    FilePlus,
    Warehouse,
    Truck,
    type LucideIcon,
} from 'lucide-react';
import { homeFocusedAreaAtom, homeSelectedVendorsAtom, homeActiveStageAtom } from './homeState';

interface DockModule {
    id: Area;
    navId: NavId;
    title: string;
    color: string;
    icon: LucideIcon;
    onOpen: () => void;
    renderFigure: (onRead: (text: string) => void, focused?: boolean) => React.ReactNode;
}

export interface HomeLauncherDockProps {
    focusedArea: Area | null;
    onFocusArea: (area: Area | null) => void;
    onReadText: (text: string) => void;
    onSelectVendorInHome?: (vendor: string) => void;
}

export const HomeLauncherDock: React.FC<HomeLauncherDockProps> = ({
    focusedArea,
    onFocusArea,
    onReadText,
    onSelectVendorInHome,
}) => {
    const user = useAtomValue(userAtom);
    const setActiveView = useSetAtom(activeViewAtom);
    const setSidebarState = useSetAtom(sidebarStateAtom);
    const setLogisticsSubTab = useSetAtom(logisticsSubTabAtom);
    const setVendorFilter = useSetAtom(inventoryVendorFilterAtom);
    const setHomeVendors = useSetAtom(homeSelectedVendorsAtom);
    const setHomeStage = useSetAtom(homeActiveStageAtom);
    const setGlobalFocusedArea = useSetAtom(homeFocusedAreaAtom);

    const role = user?.role as string | undefined;

    const handleAreaChange = (area: Area | null, title: string) => {
        onFocusArea(area);
        setGlobalFocusedArea(area);
        onReadText(title);
    };

    const navigateTo = (view: any) => {
        setActiveView(view);
        if (typeof window !== 'undefined' && window.innerWidth <= 768) {
            setSidebarState('hidden');
        }
    };

    const openInventory = (vendor: string | null) => {
        if (vendor && onSelectVendorInHome) {
            onSelectVendorInHome(vendor);
            return;
        }
        if (vendor) {
            setHomeVendors([vendor]);
            setHomeStage('search');
            return;
        }
        setVendorFilter(['All']);
        navigateTo('inventory');
    };

    const hairlineModules: DockModule[] = useMemo(() => {
        const list: DockModule[] = [];
        if (canSee(role, 'inventory')) {
            list.push({
                id: 'inv',
                navId: 'inventory',
                title: tr('Inventory'),
                color: '#00aeef',
                icon: Package,
                onOpen: () => openInventory(null),
                renderFigure: (onRead, focused) => <FolderTray onOpen={openInventory} onRead={onRead} focused={focused} />,
            });
        }
        if (canSee(role, 'finance')) {
            list.push({
                id: 'fin',
                navId: 'finance',
                title: tr('Finances'),
                color: '#f2b53c',
                icon: Landmark,
                onOpen: () => navigateTo('finance'),
                renderFigure: (onRead, focused) => <AtmMachine onOpen={() => navigateTo('finance')} onRead={onRead} focused={focused} />,
            });
        }
        if (canSee(role, 'add-entry')) {
            list.push({
                id: 'add',
                navId: 'add-entry',
                title: tr('Add Entry'),
                color: '#b85bf8',
                icon: FilePlus,
                onOpen: () => navigateTo('upload'),
                renderFigure: (onRead, focused) => <PlusTowerLamp onOpen={() => navigateTo('upload')} onRead={onRead} focused={focused} />,
            });
        }
        if (canSee(role, 'warehouse')) {
            list.push({
                id: 'log',
                navId: 'warehouse',
                title: tr('Warehouse'),
                color: '#35d0a2',
                icon: Warehouse,
                onOpen: () => {
                    setLogisticsSubTab('empty');
                    navigateTo('warehouse');
                },
                renderFigure: (onRead, focused) => (
                    <LogisticsBand
                        onOpen={() => {
                            setLogisticsSubTab('empty');
                            navigateTo('warehouse');
                        }}
                        onRead={onRead}
                        focused={focused}
                    />
                ),
            });
        }
        if (canSee(role, 'trucking')) {
            list.push({
                id: 'shp',
                navId: 'trucking',
                title: tr('Trucking'),
                color: '#ff7a45',
                icon: Truck,
                onOpen: () => {
                    setLogisticsSubTab('shipping');
                    navigateTo('trucking');
                },
                renderFigure: (onRead, focused) => (
                    <ItemCargoTruck
                        onOpen={() => {
                            setLogisticsSubTab('shipping');
                            navigateTo('trucking');
                        }}
                        onRead={onRead}
                        focused={focused}
                    />
                ),
            });
        }
        return list;
    }, [role]);

    if (hairlineModules.length === 0) return null;

    return (
        <nav className="onyx-chan-bubbles" aria-label={tr('Studio Launchers')}>
            {hairlineModules.map((mod) => {
                const IconComp = mod.icon;
                const isFocused = focusedArea === mod.id;
                return (
                    <div
                        key={mod.id}
                        className={`onyx-chan-bubble-unit ${isFocused ? 'is-focused' : ''}`}
                        style={{ ['--bubble-accent' as string]: mod.color }}
                        onMouseEnter={() => handleAreaChange(mod.id, mod.title)}
                        onMouseLeave={() => handleAreaChange(null, '')}
                    >
                        <div className="onyx-chan-bubble-orb">
                            <button
                                type="button"
                                onClick={mod.onOpen}
                                aria-label={mod.title}
                                className="onyx-chan-bubble-icon"
                            >
                                <IconComp size={22} strokeWidth={1.75} style={{ color: mod.color }} />
                            </button>
                            <div className="onyx-chan-bubble-fig" aria-hidden="true">
                                {mod.renderFigure(onReadText, isFocused)}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={mod.onOpen}
                            onFocus={() => handleAreaChange(mod.id, mod.title)}
                            onBlur={() => handleAreaChange(null, '')}
                            className="onyx-chan-bubble-label"
                        >
                            {mod.title}
                        </button>
                    </div>
                );
            })}
        </nav>
    );
};
