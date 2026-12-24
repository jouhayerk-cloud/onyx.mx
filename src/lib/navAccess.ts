/**
 * Onyx-mx v2 navigation map: which sidebar entries each role sees, and which view each entry opens.
 *
 * One table, read by the sidebar (IslandSidebar), by the Home tiles (WelcomeView) and by the view guard
 * (MainAppView), so the three can never drift apart. Owner direction, 11 Oct 2026:
 *
 *   Admin            Home, Dashboard, Finances, Inventory (Add entry, Print Center), Showroom, Warehouse, Trucking, Viewer
 *   Developer        everything Admin has, plus Archived
 *   Client Boss      Home (role-scoped), Dashboard, Finances, Inventory, Showroom
 *   Client Accounting Home (role-scoped), Dashboard, Finances, Inventory, Showroom
 *   Client           Home (limited), Inventory, Showroom, Viewer
 *   Vendor           Home, Add entry (limited to its own vendor), Inventory, Showroom
 *
 * Labs (Process, 3D and AR) is no longer in the sidebar: those views stay in the code as legacy examples only.
 * This table is visibility, not data access: what a role can read is still decided by its own rules (RLS, FINANCE_ROLES).
 */
import type { AdminViewMode } from './atoms';

export type NavId =
    | 'home' | 'dashboard' | 'finance' | 'inventory' | 'showroom' | 'add-entry'
    | 'warehouse' | 'trucking' | 'viewer'
    | 'control' | 'archived' | 'devices' | 'image-canvas';

/** The view each entry opens. */
export const NAV_VIEW: Record<NavId, string | null> = {
    home: 'welcome',
    dashboard: 'dashboard',
    finance: 'finance',
    inventory: 'inventory',
    showroom: 'showroom',
    'add-entry': 'upload',
    warehouse: 'warehouse',
    trucking: 'trucking',
    viewer: 'viewer',
    control: 'control',
    archived: 'workbook',
    devices: 'devices',
    'image-canvas': 'image-canvas',
};

const ADMIN_NAV: readonly NavId[] = ['home', 'dashboard', 'finance', 'inventory', 'showroom', 'add-entry', 'warehouse', 'trucking', 'viewer', 'image-canvas'];
/** 'control' and 'devices' are in no role's list since 24 Dec 2026: both are sections of the Dashboard (DASHBOARD_SECTION). */
const DEV_ONLY_NAV: readonly NavId[] = ['archived'];
const CLIENT_FINANCE_NAV: readonly NavId[] = ['home', 'dashboard', 'finance', 'inventory', 'showroom'];
const CLIENT_NAV: readonly NavId[] = ['home', 'inventory', 'showroom', 'viewer'];

export const NAV_BY_ROLE: Readonly<Record<string, readonly NavId[]>> = {
    Developer: [...ADMIN_NAV, ...DEV_ONLY_NAV],
    Admin: ADMIN_NAV,
    ClientBoss: CLIENT_FINANCE_NAV,
    ClientAccounting: CLIENT_FINANCE_NAV,
    ClientViewer: CLIENT_NAV,
    // The offline fallback tier ('Client') sees what a limited client sees.
    Client: CLIENT_NAV,
    Vendor: ['home', 'add-entry', 'inventory', 'showroom'],
};

/** Does this role see this sidebar entry? An unknown or missing role sees nothing. */
export const canSee = (role: string | null | undefined, id: NavId): boolean =>
    !!role && (NAV_BY_ROLE[role] ?? []).includes(id);

/** Who gets the Devices panel on the Dashboard and, by default, the live link to Chan and the Stick. */
export const hasDevices = (role: string | null | undefined): boolean => role === 'Developer';

/** The views that belong to a sidebar entry and so are only open to the roles that see it. */
const GUARDED: Record<string, NavId> = {
    welcome: 'home',
    dashboard: 'dashboard',
    overview: 'dashboard',
    finance: 'finance',
    inventory: 'inventory',
    showroom: 'showroom',
    store: 'showroom',
    warehouse: 'warehouse',
    logistics: 'warehouse',
    trucking: 'trucking',
    viewer: 'viewer',
    control: 'control',
    workbook: 'archived',
    devices: 'devices',
    'pico-bridge': 'devices',
    'image-canvas': 'image-canvas',
};

/** Old pages that are now sections of the Dashboard: a stored view, a link or the assistant that asks for one lands there. */
export const DASHBOARD_SECTION: Readonly<Record<string, AdminViewMode>> = {
    control: 'control',
    devices: 'active_devices',
    'pico-bridge': 'active_devices',
};

/** False when the view has a sidebar entry the role does not see. Views with no entry (Add entry flows, tags...) stay open as before. */
export const viewAllowed = (role: string | null | undefined, view: string): boolean => {
    if (!role) return true; // the role is not known yet: do not redirect
    const nav = GUARDED[view];
    return !nav || canSee(role, nav);
};

/** Where a role lands: Home when it has one, else the first entry it sees. */
export const homeViewFor = (role: string | null | undefined): string => {
    const list = (role && NAV_BY_ROLE[role]) || [];
    for (const id of list) {
        const v = NAV_VIEW[id];
        if (v) return v;
    }
    return 'welcome';
};
