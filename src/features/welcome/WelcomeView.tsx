import React from 'react';
import { Landmark, FilePlus, Package, Truck, Warehouse, type LucideIcon } from 'lucide-react';
import type { Area } from './ChanMascotSprite';
import { HomeView } from '../home/HomeView';

export const MODULE_ICON_MAP: Record<Area, LucideIcon> = {
    inv: Package,
    fin: Landmark,
    add: FilePlus,
    log: Warehouse,
    shp: Truck,
};

export function WelcomeView() {
    return <HomeView />;
}
