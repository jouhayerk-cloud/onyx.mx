import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAtom, useAtomValue } from 'jotai';
import {
    isStudioSettingsOpenAtom,
    studioSettingsViewModeAtom,
    themeAtom,
    appStyleAtom,
    performanceModeAtom,
    userAtom,
    languageAtom,
    isOfflineModeAtom,
    glassTransparencyAtom,
} from '../../lib/atoms';
import { applyGlassTransparency } from '../../lib/glassTransparency';
import { useSyncEngine } from '../../lib/syncEngine';
import {
    X,
    AlertCircle,
    LogOut,
    Shield,
    SlidersHorizontal,
    Palette,
    Zap,
    Wifi,
    WifiOff,
    Languages,
    Check,
    ChevronRight,
    ChevronLeft,
    Cpu,
    Laptop,
    ScanEye,
    Mic,
    Plug,
    ScrollText,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { LazyMotion, domMax, m, AnimatePresence, MotionConfig } from 'framer-motion';
import { OnyxMiniLogo } from '../../components/OnyxLogo';
import { THEME_ASSETS } from '../../lib/themes-assets';
import { useTranslation, useLogout } from '../../lib/hooks';
import changelogText from '../../assets/BUILDLOG.md?raw';
import { SiriAccessPanel } from './SiriAccessPanel';
import { McpAccessPanel } from './McpAccessPanel';
import { AiProvidersPanel } from './AiProvidersPanel';
import { ColibriSettingsCard } from './ColibriSettingsCard';
import { CloudVisionSettingsCard } from './CloudVisionSettingsCard';
import { siriTokenPendingAtom } from './siriState';
import { tr } from '../../lib/i18n';
import './settingsKit.css';
import './studioSettings.css';

import { APP_VERSION_LABEL } from '../../lib/appVersion';

const parseChangelog = (text: string) => {
    const lines = text.replace(/<!--[\s\S]*?-->/g, '').split('\n');
    const versions: {
        version: string;
        date: string;
        sections: { title: string; items: { lead: string; body: string }[] }[];
    }[] = [];
    let currentVersion: {
        version: string;
        date: string;
        sections: { title: string; items: { lead: string; body: string }[] }[];
    } | null = null;
    let currentSection: { title: string; items: { lead: string; body: string }[] } | null = null;

    for (let line of lines) {
        line = line.trim();
        if (!line || line.startsWith('# ')) continue;

        if (line.startsWith('## [')) {
            const match = line.match(/## \[([^\]]+)\](?: - (.*))?/);
            if (match) {
                currentVersion = { version: match[1], date: match[2] || '', sections: [] };
                versions.push(currentVersion);
                currentSection = null;
            }
        } else if (line.startsWith('### ')) {
            if (currentVersion) {
                currentSection = { title: line.replace('### ', ''), items: [] };
                currentVersion.sections.push(currentSection);
            }
        } else if (line.startsWith('- ')) {
            if (currentSection) {
                let body = line.replace('- ', '');
                let lead = '';
                const boldMatch = body.match(/^\*\*([^*]+)\*\*:\s*(.*)/);
                if (boldMatch) {
                    lead = boldMatch[1];
                    body = boldMatch[2];
                }
                currentSection.items.push({ lead, body });
            }
        }
    }
    return versions;
};

export type SettingsTab = 'general' | 'appearance' | 'ai' | 'connectors';

const SETTINGS_TAB_STORAGE_KEY = 'onyx_settings_tab';
const VALID_TABS: readonly SettingsTab[] = ['general', 'appearance', 'ai', 'connectors'];

function readStoredSettingsTab(): SettingsTab {
    if (typeof window === 'undefined') return 'general';
    try {
        const raw = window.sessionStorage.getItem(SETTINGS_TAB_STORAGE_KEY);
        if (raw && (VALID_TABS as readonly string[]).includes(raw)) {
            return raw as SettingsTab;
        }
    } catch {
        // sessionStorage may be unavailable in restricted contexts
    }
    return 'general';
}

function writeStoredSettingsTab(tab: SettingsTab) {
    if (typeof window === 'undefined') return;
    try {
        window.sessionStorage.setItem(SETTINGS_TAB_STORAGE_KEY, tab);
    } catch {
        // ignore storage quota / access errors
    }
}

function useDeviceContext() {
    return useMemo(() => {
        if (typeof window === 'undefined') {
            return { isIOS: false };
        }
        const ua = navigator.userAgent || '';
        const isIOS = /iPhone|iPad|iPod/i.test(ua);
        return { isIOS };
    }, []);
}

export const StudioSettingsPortal: React.FC = () => {
    const [isOpen, setIsOpen] = useAtom(isStudioSettingsOpenAtom);
    const [viewMode, setViewMode] = useAtom(studioSettingsViewModeAtom);
    const [activeTab, setActiveTab] = useState<SettingsTab>(readStoredSettingsTab);
    const [aiSubTab, setAiSubTab] = useState<'chat' | 'local' | 'vision'>('chat');
    const [connectorMode, setConnectorMode] = useState<'mcp' | 'siri'>('mcp');
    const [theme, setTheme] = useAtom(themeAtom);
    const appStyle = useAtomValue(appStyleAtom);
    const [performanceMode, setPerf] = useAtom(performanceModeAtom);
    const [user] = useAtom(userAtom);
    const [isOffline] = useAtom(isOfflineModeAtom);
    const [language, setLanguage] = useAtom(languageAtom);
    const [transparency, setTransparency] = useAtom(glassTransparencyAtom);

    const { goOffline, goOnline } = useSyncEngine();
    const logout = useLogout();
    useTranslation();
    const deviceCtx = useDeviceContext();

    const [selectedColor, setSelectedColor] = useState<string>('--accent-color');
    const [colorsOpen, setColorsOpen] = useState(false);
    const [colorValues, setColorValues] = useState<Record<string, string>>({});

    const colorTokens = useMemo(
        () => [
            { label: tr("Surface"), key: '--app-bg-solid' },
            { label: tr("Neural"), key: '--main-color' },
            { label: tr("Static"), key: '--secondary-color' },
            { label: tr("Text P"), key: '--text-color-primary' },
            { label: tr("Text S"), key: '--text-color-secondary' },
            { label: tr("Border"), key: '--border-color' },
            { label: tr("Input"), key: '--input-color' },
            { label: tr("Sidebar"), key: '--sidebar-bg' },
            { label: tr("Portal"), key: '--app-bg' },
            { label: tr("Glass"), key: '--glass-bg' },
            { label: tr("Base"), key: '--bg-color' },
            { label: tr("Accent"), key: '--accent-color' },
        ],
        [language]
    );

    const handleSelectColorToken = (tokenKey: string) => {
        setSelectedColor(tokenKey);
        const val =
            colorValues[tokenKey] ||
            getComputedStyle(document.documentElement).getPropertyValue(tokenKey).trim();
        if (val) {
            document.documentElement.style.setProperty('--accent-color', val);
            setColorValues((prev) => ({ ...prev, '--accent-color': val }));
        }
    };

    const [logsExpanded, setLogsExpanded] = useState<Record<string, boolean>>({});
    const [showAllLogs, setShowAllLogs] = useState(false);

    const themeRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const sheetRef = useRef<HTMLDivElement | null>(null);
    const siriTokenPending = useAtomValue(siriTokenPendingAtom);
    const [closeWarn, setCloseWarn] = useState(false);

    const versions = useMemo(() => parseChangelog(changelogText), []);

    // Persist active tab for session restore (Apple HIG Settings)
    useEffect(() => {
        writeStoredSettingsTab(activeTab);
    }, [activeTab]);

    // Smart device-aware default connector sub-tab (Siri on iOS, MCP on desktop)
    useEffect(() => {
        if (deviceCtx.isIOS) {
            setConnectorMode('siri');
        }
    }, [deviceCtx.isIOS]);

    useEffect(() => {
        if (versions.length > 0 && Object.keys(logsExpanded).length === 0) {
            setLogsExpanded({ [versions[0].version]: true });
        }
    }, [versions]);

    useEffect(() => {
        const style = getComputedStyle(document.documentElement);
        setColorValues({
            '--app-bg-solid': style.getPropertyValue('--app-bg-solid').trim(),
            '--main-color': style.getPropertyValue('--main-color').trim(),
            '--secondary-color': style.getPropertyValue('--secondary-color').trim(),
            '--text-color-primary': style.getPropertyValue('--text-color-primary').trim(),
            '--text-color-secondary': style.getPropertyValue('--text-color-secondary').trim(),
            '--border-color': style.getPropertyValue('--border-color').trim(),
            '--input-color': style.getPropertyValue('--input-color').trim(),
            '--sidebar-bg': style.getPropertyValue('--sidebar-bg').trim(),
            '--app-bg': style.getPropertyValue('--app-bg').trim(),
            '--glass-bg': style.getPropertyValue('--glass-bg').trim(),
            '--bg-color': style.getPropertyValue('--bg-color').trim(),
            '--accent-color': style.getPropertyValue('--accent-color').trim(),
        });
    }, [colorsOpen, theme, appStyle]);

    useEffect(() => {
        if (!isOpen) return;
        const opener = document.activeElement as HTMLElement | null;
        sheetRef.current?.focus();
        return () => {
            opener?.focus?.();
        };
    }, [isOpen]);

    useEffect(() => {
        if (!siriTokenPending) setCloseWarn(false);
    }, [siriTokenPending]);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (e.defaultPrevented) return;
                if (siriTokenPending) {
                    setCloseWarn(true);
                    return;
                }
                setIsOpen(false);
                return;
            }
            if (e.key === 'Tab' && sheetRef.current) {
                const nodes = Array.from(
                    sheetRef.current.querySelectorAll<HTMLElement>(
                        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
                    )
                );
                if (nodes.length === 0) {
                    e.preventDefault();
                    return;
                }
                const first = nodes[0];
                const last = nodes[nodes.length - 1];
                const active = document.activeElement;
                if (!sheetRef.current.contains(active)) {
                    e.preventDefault();
                    first.focus();
                } else if (e.shiftKey && (active === first || active === sheetRef.current)) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && active === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, setIsOpen, siriTokenPending]);

    if (!isOpen) return null;

    const handleClose = () => {
        if (siriTokenPending) {
            setCloseWarn(true);
            return;
        }
        setIsOpen(false);
    };

    const handleThemeKeyDown = (e: React.KeyboardEvent, index: number) => {
        let nextIndex = index;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            nextIndex = (index + 1) % 2;
            e.preventDefault();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            nextIndex = (index - 1 + 2) % 2;
            e.preventDefault();
        }
        if (nextIndex !== index) {
            themeRefs.current[nextIndex]?.focus();
            setTheme(nextIndex === 0 ? 'talan' : 'aqua');
        }
    };

    const initials = user?.name ? user.name.substring(0, 2).toUpperCase() : '';
    const isDevOrAdmin = user?.role === 'Developer' || user?.role === 'Admin';
    const displayedVersions = showAllLogs ? versions : versions.slice(0, 6);

    const tabs: { id: SettingsTab; label: string; icon: LucideIcon }[] = [
        { id: 'general', label: tr("General"), icon: SlidersHorizontal },
        { id: 'appearance', label: tr("Appearance"), icon: Palette },
        { id: 'ai', label: tr("AI & Models"), icon: Cpu },
        { id: 'connectors', label: tr("MCP & Siri"), icon: Plug },
    ];

    const activeTabMeta = tabs.find((t) => t.id === activeTab) ?? tabs[0];
    const headerTitle = viewMode === 'about' ? tr("System logs") : activeTabMeta.label;
    const selectedSwatchColor = colorValues[selectedColor] || `var(${selectedColor})`;

    return createPortal(
        <LazyMotion features={domMax}>
            <MotionConfig reducedMotion="user">
                <div className="fixed inset-0 z-[5000] flex items-center justify-center p-0 md:p-6">
                    <m.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="ss-scrim absolute inset-0"
                        onClick={handleClose}
                    />
                    <m.div
                        initial={{ opacity: 0, y: 12, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="ss-title"
                        tabIndex={-1}
                        ref={sheetRef}
                        className={`ui-root ss-sheet ${viewMode === 'about' ? 'ss-sheet--logs' : ''}`}
                    >
                        {/* Desktop Split-View Sidebar */}
                        {viewMode === 'settings' && (
                            <nav aria-label={tr("Settings sections")} className="ss-sidebar">
                                <div className="ss-brand-header" aria-hidden="true">
                                    <OnyxMiniLogo className="ss-brand-logo" />
                                    <div className="ss-brand-text">
                                        <span className="ss-brand-name">Onyx</span>
                                        <span className="ss-brand-version">V{APP_VERSION_LABEL}</span>
                                    </div>
                                </div>

                                <div role="tablist" aria-orientation="vertical" className="ss-sidebar-nav">
                                    {tabs.map((tab) => {
                                        const Icon = tab.icon;
                                        const isActive = activeTab === tab.id;
                                        return (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                role="tab"
                                                id={`ss-sidebar-tab-${tab.id}`}
                                                aria-selected={isActive}
                                                aria-controls={`ss-panel-${tab.id}`}
                                                className={`ss-sidebar-item ${isActive ? 'is-active' : ''}`}
                                                onClick={() => setActiveTab(tab.id)}
                                            >
                                                <Icon size={15} className="ss-sidebar-icon" />
                                                <span className="ss-sidebar-label">{tab.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="ss-sidebar-footer">
                                    <div className="ss-sync-status">
                                        <span
                                            className="sk-dot"
                                            data-state={isOffline ? 'warn' : 'ok'}
                                        />
                                        <span>{isOffline ? tr("Offline") : tr("Synced")}</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('about')}
                                        className="ss-sidebar-logs-btn"
                                        title={tr("Changelog & System Logs")}
                                    >
                                        <ScrollText size={13} />
                                        <span>{tr("System logs")}</span>
                                    </button>
                                </div>
                            </nav>
                        )}

                        {/* Main Column: Header, Mobile Tab Bar, Close Guard, Content */}
                        <div className="ss-main">
                            <header className="ss-header">
                                <div className="ss-header-left">
                                    {viewMode === 'about' ? (
                                        <button
                                            type="button"
                                            onClick={() => setViewMode('settings')}
                                            className="ss-back-btn"
                                        >
                                            <ChevronLeft size={16} />
                                            <span>{tr("Settings")}</span>
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            aria-label={tr("System logs")}
                                            onClick={() => setViewMode('about')}
                                            className="ss-mobile-logs-btn"
                                            title={tr("Changelog & System Logs")}
                                        >
                                            <ScrollText size={14} />
                                            <span>{tr("Logs")}</span>
                                        </button>
                                    )}
                                </div>

                                <h2 id="ss-title" className="ss-header-title">
                                    {headerTitle}
                                </h2>

                                <div className="ss-header-right">
                                    <button
                                        type="button"
                                        aria-label={tr("Close")}
                                        onClick={handleClose}
                                        className="ss-icon-btn"
                                    >
                                        <X size={18} className="text-(--ss-fg)" />
                                    </button>
                                </div>
                            </header>

                            {closeWarn && (
                                <div role="alert" className="ss-closewarn">
                                    {tr("Copy your token before closing. It is shown only once.")}
                                </div>
                            )}

                            {/* Settings View */}
                            {viewMode === 'settings' && (
                                <>
                                    {/* Mobile Compact 4-Tab Pill Bar */}
                                    <div className="ss-top-segmented-wrap">
                                        <div
                                            className="ss-top-segmented"
                                            role="tablist"
                                            aria-label={tr("Settings category")}
                                        >
                                            {tabs.map((tab) => {
                                                const Icon = tab.icon;
                                                const isActive = activeTab === tab.id;
                                                return (
                                                    <button
                                                        key={tab.id}
                                                        type="button"
                                                        role="tab"
                                                        id={`ss-tab-${tab.id}`}
                                                        aria-selected={isActive}
                                                        aria-controls={`ss-panel-${tab.id}`}
                                                        className={`ss-top-tab ${isActive ? 'is-active' : ''}`}
                                                        onClick={() => setActiveTab(tab.id)}
                                                    >
                                                        {isActive && (
                                                            <m.span
                                                                layoutId="ss-top-tab-pill"
                                                                className="ss-top-tab-pill"
                                                                transition={{
                                                                    type: 'spring',
                                                                    stiffness: 420,
                                                                    damping: 34,
                                                                }}
                                                            />
                                                        )}
                                                        <Icon size={13} className="relative z-10 shrink-0" />
                                                        <span className="relative z-10 ss-top-tab-label">{tab.label}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="ss-scroll sk-scroll custom-scrollbar">
                                        <div className="ss-content-col">
                                            <AnimatePresence mode="wait">
                                                {/* ── PANE 1: GENERAL ── */}
                                                {activeTab === 'general' && (
                                                    <m.div
                                                        key="tab-general"
                                                        id="ss-panel-general"
                                                        role="tabpanel"
                                                        aria-labelledby="ss-sidebar-tab-general"
                                                        initial={{ opacity: 0, y: 4 }}
                                                        animate={{ opacity: 1, y: 0 }}
                                                        exit={{ opacity: 0, y: -4 }}
                                                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                                        className="sk-stack"
                                                    >
                                                        {/* Account Section */}
                                                        <section className="sk-section">
                                                            <div className="sk-section-head">
                                                                <span className="sk-eyebrow">{tr("Account")}</span>
                                                            </div>
                                                            <div className="sk-group">
                                                                <div className="sk-row">
                                                                    <div className="ss-avatar" aria-hidden="true">
                                                                        {initials || <Shield size={15} />}
                                                                    </div>
                                                                    <div className="sk-row-label">
                                                                        <div className="flex items-center gap-1.5 min-w-0">
                                                                            <span className="sk-row-title font-medium">
                                                                                {user?.name || tr("ROOT")}
                                                                            </span>
                                                                            {user?.role && (
                                                                                <span className="sk-badge" data-tone="accent">
                                                                                    {user.role}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        {user?.email && (
                                                                            <span className="sk-row-sub sk-mono">
                                                                                {user.email.toLowerCase()}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="sk-row-value">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => logout()}
                                                                            className="sk-btn"
                                                                            data-variant="danger"
                                                                        >
                                                                            <LogOut size={13} />
                                                                            <span>{tr("Sign out")}</span>
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </section>

                                                        {/* System Section */}
                                                        <section className="sk-section">
                                                            <div className="sk-section-head">
                                                                <span className="sk-eyebrow">{tr("System")}</span>
                                                            </div>
                                                            <div className="sk-group">
                                                                {/* Language Row */}
                                                                <div className="sk-row">
                                                                    <span className="sk-row-icon">
                                                                        <Languages size={14} />
                                                                    </span>
                                                                    <div className="sk-row-label">
                                                                        <span className="sk-row-title">
                                                                            {tr("Language")}
                                                                        </span>
                                                                    </div>
                                                                    <div className="sk-row-value">
                                                                        <div
                                                                            className="sk-seg sk-seg-keep"
                                                                            role="radiogroup"
                                                                            aria-label={tr("Language")}
                                                                        >
                                                                            <button
                                                                                type="button"
                                                                                role="radio"
                                                                                aria-checked={language === 'en'}
                                                                                aria-label={tr("English")}
                                                                                className="sk-seg-btn"
                                                                                onClick={() => setLanguage('en')}
                                                                            >
                                                                                <span className="sk-seg-label">EN</span>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                role="radio"
                                                                                aria-checked={language === 'es'}
                                                                                aria-label={tr("Spanish")}
                                                                                className="sk-seg-btn"
                                                                                onClick={() => setLanguage('es')}
                                                                            >
                                                                                <span className="sk-seg-label">ES</span>
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </div>

                                                                {/* Performance Row */}
                                                                <div className="sk-row">
                                                                    <span className="sk-row-icon">
                                                                        <Zap size={14} />
                                                                    </span>
                                                                    <div className="sk-row-label">
                                                                        <span className="sk-row-title">
                                                                            {tr("Performance")}
                                                                        </span>
                                                                    </div>
                                                                    <div className="sk-row-value">
                                                                        <span className="sk-mono text-[12px]">
                                                                            {performanceMode
                                                                                ? tr("Max")
                                                                                : tr("Std")}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            role="switch"
                                                                            aria-checked={performanceMode}
                                                                            className="sk-switch"
                                                                            onClick={() => setPerf(!performanceMode)}
                                                                            aria-label={tr("Performance")}
                                                                        />
                                                                    </div>
                                                                </div>

                                                                {/* Offline Mode Row */}
                                                                <div className="sk-row">
                                                                    <span className="sk-row-icon">
                                                                        {isOffline ? (
                                                                            <WifiOff size={14} />
                                                                        ) : (
                                                                            <Wifi size={14} />
                                                                        )}
                                                                    </span>
                                                                    <div className="sk-row-label">
                                                                        <span className="sk-row-title">
                                                                            {tr("Offline mode")}
                                                                        </span>
                                                                    </div>
                                                                    <div className="sk-row-value">
                                                                        <span className="sk-mono text-[12px]">
                                                                            {isOffline
                                                                                ? tr("Local")
                                                                                : tr("Live Sync")}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            role="switch"
                                                                            aria-checked={isOffline}
                                                                            className="sk-switch"
                                                                            onClick={() =>
                                                                                isOffline
                                                                                    ? goOnline()
                                                                                    : goOffline()
                                                                            }
                                                                            aria-label={tr("Offline mode")}
                                                                        />
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="sk-footnote">
                                                                {tr("Offline changes are stored locally and will sync when reconnected.")}
                                                            </div>
                                                        </section>
                                                    </m.div>
                                                )}

                                                {/* ── PANE 2: APPEARANCE ── */}
                                                {activeTab === 'appearance' && (
                                                    <m.div
                                                        key="tab-appearance"
                                                        id="ss-panel-appearance"
                                                        role="tabpanel"
                                                        aria-labelledby="ss-sidebar-tab-appearance"
                                                        initial={{ opacity: 0, y: 4 }}
                                                        animate={{ opacity: 1, y: 0 }}
                                                        exit={{ opacity: 0, y: -4 }}
                                                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                                        className="sk-stack"
                                                    >
                                                        <section className="sk-section">
                                                            <div className="sk-section-head">
                                                                <span className="sk-eyebrow">{tr("Appearance")}</span>
                                                            </div>
                                                            <div className="sk-group">
                                                                {/* Theme Row with Preview Cards */}
                                                                <div className="sk-row ss-row-theme">
                                                                    <div className="sk-row-label">
                                                                        <span className="sk-row-title">{tr("Theme")}</span>
                                                                        <span className="sk-row-sub">
                                                                            {theme === 'talan'
                                                                                ? tr("Talan Obsidian")
                                                                                : tr("Aqua Daylight")}
                                                                        </span>
                                                                    </div>
                                                                    <div
                                                                        className="ss-theme-group"
                                                                        role="radiogroup"
                                                                        aria-label={tr("Theme")}
                                                                    >
                                                                        <button
                                                                            type="button"
                                                                            className="ss-theme-btn"
                                                                            role="radio"
                                                                            aria-checked={theme === 'talan'}
                                                                            aria-pressed={theme === 'talan'}
                                                                            aria-label={tr("Talan Obsidian")}
                                                                            onClick={() => setTheme('talan')}
                                                                            ref={(el) => {
                                                                                themeRefs.current[0] = el;
                                                                            }}
                                                                            onKeyDown={(e) => handleThemeKeyDown(e, 0)}
                                                                        >
                                                                            <div
                                                                                className="ss-theme-miniature"
                                                                                style={{
                                                                                    backgroundImage: `url(${THEME_ASSETS.talan.swatch})`,
                                                                                }}
                                                                            >
                                                                                <div className="ss-theme-rail ss-theme-rail--dark" />
                                                                                {theme === 'talan' && (
                                                                                    <div className="ss-theme-badge">
                                                                                        <Check size={10} strokeWidth={3} />
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                            <span className="ss-theme-caption">
                                                                                {tr("Talan")}
                                                                            </span>
                                                                        </button>

                                                                        <button
                                                                            type="button"
                                                                            className="ss-theme-btn"
                                                                            role="radio"
                                                                            aria-checked={theme === 'aqua'}
                                                                            aria-pressed={theme === 'aqua'}
                                                                            aria-label={tr("Aqua Daylight")}
                                                                            onClick={() => setTheme('aqua')}
                                                                            ref={(el) => {
                                                                                themeRefs.current[1] = el;
                                                                            }}
                                                                            onKeyDown={(e) => handleThemeKeyDown(e, 1)}
                                                                        >
                                                                            <div
                                                                                className="ss-theme-miniature"
                                                                                style={{
                                                                                    backgroundImage: `url(${THEME_ASSETS.aqua.swatch})`,
                                                                                }}
                                                                            >
                                                                                <div className="ss-theme-rail ss-theme-rail--light" />
                                                                                {theme === 'aqua' && (
                                                                                    <div className="ss-theme-badge">
                                                                                        <Check size={10} strokeWidth={3} />
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                            <span className="ss-theme-caption">
                                                                                {tr("Aqua")}
                                                                            </span>
                                                                        </button>
                                                                    </div>
                                                                </div>

                                                                {/* Glass Transparency Controller */}
                                                                <div className="sk-row ss-row-slider">
                                                                    <div className="ss-slider-head">
                                                                        <div className="sk-row-label">
                                                                            <span className="sk-row-title">{tr("Glass Transparency")}</span>
                                                                            <span className="sk-row-sub">
                                                                                {transparency === 100
                                                                                    ? tr("Full Glass")
                                                                                    : transparency === 50
                                                                                    ? tr("High Opacity")
                                                                                    : tr("Liquid density factor")}
                                                                            </span>
                                                                        </div>
                                                                        <span className="ss-value-pill">
                                                                            {transparency}%
                                                                        </span>
                                                                    </div>
                                                                    <input
                                                                        type="range"
                                                                        min={50}
                                                                        max={100}
                                                                        step={1}
                                                                        value={transparency}
                                                                        onChange={(e) => {
                                                                            const val = Number(e.target.value);
                                                                            setTransparency(val);
                                                                            applyGlassTransparency(val);
                                                                        }}
                                                                        className="ss-glass-slider"
                                                                        aria-label={tr("Glass Transparency")}
                                                                    />
                                                                </div>

                                                                {/* Accent Color Disclosure (single swatch set) */}
                                                                <details
                                                                    className="sk-disclosure"
                                                                    open={colorsOpen}
                                                                    onToggle={(e) => setColorsOpen(e.currentTarget.open)}
                                                                >
                                                                    <summary className="sk-row">
                                                                        <div className="sk-row-label">
                                                                            <span className="sk-row-title">
                                                                                {tr("Accent color")}
                                                                            </span>
                                                                        </div>
                                                                        <div className="sk-row-value">
                                                                            <span
                                                                                className="ss-swatch-preview"
                                                                                style={{ backgroundColor: selectedSwatchColor }}
                                                                                aria-hidden="true"
                                                                            />
                                                                            <ChevronRight size={14} className="sk-chevron" />
                                                                        </div>
                                                                    </summary>
                                                                    <div
                                                                        className="ss-swatch-grid"
                                                                        role="radiogroup"
                                                                        aria-label={tr("Accent color")}
                                                                    >
                                                                        {colorTokens.map((t) => {
                                                                            const isSelected = selectedColor === t.key;
                                                                            return (
                                                                                <button
                                                                                    key={t.key}
                                                                                    type="button"
                                                                                    role="radio"
                                                                                    aria-checked={isSelected}
                                                                                    aria-pressed={isSelected}
                                                                                    aria-label={t.label}
                                                                                    title={`${t.label} (${t.key})`}
                                                                                    className="ss-swatch-cell"
                                                                                    onClick={() => handleSelectColorToken(t.key)}
                                                                                >
                                                                                    <span
                                                                                        className={`ss-accent-swatch ${isSelected ? 'is-selected' : ''}`}
                                                                                        style={{
                                                                                            backgroundColor:
                                                                                                colorValues[t.key] ||
                                                                                                `var(${t.key})`,
                                                                                        }}
                                                                                    >
                                                                                        {isSelected && (
                                                                                            <Check
                                                                                                size={12}
                                                                                                strokeWidth={3}
                                                                                                className="ss-swatch-check"
                                                                                            />
                                                                                        )}
                                                                                    </span>
                                                                                    <span className="ss-swatch-label">
                                                                                        {t.label}
                                                                                    </span>
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </details>
                                                            </div>
                                                        </section>
                                                    </m.div>
                                                )}

                                                {/* ── PANE 3: AI & MODELS ── */}
                                                {activeTab === 'ai' && (
                                                    <m.div
                                                        key="tab-ai"
                                                        id="ss-panel-ai"
                                                        role="tabpanel"
                                                        aria-labelledby="ss-sidebar-tab-ai"
                                                        initial={{ opacity: 0, y: 4 }}
                                                        animate={{ opacity: 1, y: 0 }}
                                                        exit={{ opacity: 0, y: -4 }}
                                                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                                        className="sk-stack"
                                                    >
                                                        <div className="sk-sub-switcher">
                                                            <div
                                                                className="sk-seg sk-seg-keep"
                                                                role="radiogroup"
                                                                aria-label={tr("AI & Models")}
                                                            >
                                                                <button
                                                                    type="button"
                                                                    role="radio"
                                                                    aria-checked={aiSubTab === 'chat'}
                                                                    className="sk-seg-btn"
                                                                    onClick={() => setAiSubTab('chat')}
                                                                    aria-label={tr("Models")}
                                                                >
                                                                    <Cpu size={13} />
                                                                    <span className="sk-seg-label">{tr("Models")}</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    role="radio"
                                                                    aria-checked={aiSubTab === 'local'}
                                                                    className="sk-seg-btn"
                                                                    onClick={() => setAiSubTab('local')}
                                                                    aria-label={tr("Local")}
                                                                >
                                                                    <Laptop size={13} />
                                                                    <span className="sk-seg-label">{tr("Local")}</span>
                                                                </button>
                                                                {isDevOrAdmin && (
                                                                    <button
                                                                        type="button"
                                                                        role="radio"
                                                                        aria-checked={aiSubTab === 'vision'}
                                                                        className="sk-seg-btn"
                                                                        onClick={() => setAiSubTab('vision')}
                                                                        aria-label={tr("Vision")}
                                                                    >
                                                                        <ScanEye size={13} />
                                                                        <span className="sk-seg-label">{tr("Vision")}</span>
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <AnimatePresence mode="wait">
                                                            {aiSubTab === 'local' ? (
                                                                <m.div
                                                                    key="ai-local"
                                                                    initial={{ opacity: 0, y: 3 }}
                                                                    animate={{ opacity: 1, y: 0 }}
                                                                    exit={{ opacity: 0, y: -3 }}
                                                                    transition={{ duration: 0.14 }}
                                                                    className="sk-stack"
                                                                >
                                                                    <ColibriSettingsCard showVision={false} />
                                                                </m.div>
                                                            ) : aiSubTab === 'vision' && isDevOrAdmin ? (
                                                                <m.div
                                                                    key="ai-vision"
                                                                    initial={{ opacity: 0, y: 3 }}
                                                                    animate={{ opacity: 1, y: 0 }}
                                                                    exit={{ opacity: 0, y: -3 }}
                                                                    transition={{ duration: 0.14 }}
                                                                    className="sk-stack"
                                                                >
                                                                    <CloudVisionSettingsCard includeLocalSeg />
                                                                </m.div>
                                                            ) : (
                                                                <m.div
                                                                    key="ai-chat"
                                                                    initial={{ opacity: 0, y: 3 }}
                                                                    animate={{ opacity: 1, y: 0 }}
                                                                    exit={{ opacity: 0, y: -3 }}
                                                                    transition={{ duration: 0.14 }}
                                                                    className="sk-stack"
                                                                >
                                                                    <AiProvidersPanel />
                                                                </m.div>
                                                            )}
                                                        </AnimatePresence>
                                                    </m.div>
                                                )}

                                                {/* ── PANE 4: MCP & SIRI ── */}
                                                {activeTab === 'connectors' && (
                                                    <m.div
                                                        key="tab-connectors"
                                                        id="ss-panel-connectors"
                                                        role="tabpanel"
                                                        aria-labelledby="ss-sidebar-tab-connectors"
                                                        initial={{ opacity: 0, y: 4 }}
                                                        animate={{ opacity: 1, y: 0 }}
                                                        exit={{ opacity: 0, y: -4 }}
                                                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                                                        className="sk-stack"
                                                    >
                                                        <div className="ss-connector-switcher">
                                                            <div
                                                                className="sk-seg sk-seg-keep"
                                                                role="radiogroup"
                                                                aria-label={tr("Connectors")}
                                                            >
                                                                <button
                                                                    type="button"
                                                                    role="radio"
                                                                    aria-checked={connectorMode === 'mcp'}
                                                                    className="sk-seg-btn"
                                                                    onClick={() => setConnectorMode('mcp')}
                                                                    aria-label={tr("MCP")}
                                                                >
                                                                    <Plug size={13} />
                                                                    <span className="sk-seg-label">{tr("MCP")}</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    role="radio"
                                                                    aria-checked={connectorMode === 'siri'}
                                                                    className="sk-seg-btn"
                                                                    onClick={() => setConnectorMode('siri')}
                                                                    aria-label={tr("Siri & iOS")}
                                                                >
                                                                    <Mic size={13} />
                                                                    <span className="sk-seg-label">{tr("Siri & iOS")}</span>
                                                                </button>
                                                            </div>
                                                        </div>

                                                        <AnimatePresence mode="wait">
                                                            {connectorMode === 'mcp' ? (
                                                                <m.div
                                                                    key="conn-mcp"
                                                                    initial={{ opacity: 0, y: 3 }}
                                                                    animate={{ opacity: 1, y: 0 }}
                                                                    exit={{ opacity: 0, y: -3 }}
                                                                    transition={{ duration: 0.14 }}
                                                                    className="sk-stack"
                                                                >
                                                                    <McpAccessPanel />
                                                                </m.div>
                                                            ) : (
                                                                <m.div
                                                                    key="conn-siri"
                                                                    initial={{ opacity: 0, y: 3 }}
                                                                    animate={{ opacity: 1, y: 0 }}
                                                                    exit={{ opacity: 0, y: -3 }}
                                                                    transition={{ duration: 0.14 }}
                                                                    className="sk-stack"
                                                                >
                                                                    <SiriAccessPanel />
                                                                </m.div>
                                                            )}
                                                        </AnimatePresence>
                                                    </m.div>
                                                )}
                                            </AnimatePresence>
                                        </div>
                                    </div>

                                    {/* Mobile Footer */}
                                    <footer className="ss-mobile-footer">
                                        <div className="ss-sync-status">
                                            <span
                                                className="sk-dot"
                                                data-state={isOffline ? 'warn' : 'ok'}
                                            />
                                            <span>{isOffline ? tr("Offline") : tr("Synced")}</span>
                                        </div>
                                        <div className="sk-mono text-[11px] text-(--ss-fg2)">
                                            V{APP_VERSION_LABEL}
                                        </div>
                                    </footer>
                                </>
                            )}

                            {/* System Logs View */}
                            {viewMode === 'about' && (
                                <div className="ss-scroll sk-scroll custom-scrollbar">
                                    <div className="ss-content-col">
                                        {versions.length === 0 ? (
                                            <div className="flex flex-col items-center justify-center py-16 gap-3 text-(--ss-fg3)">
                                                <AlertCircle size={32} strokeWidth={1.2} />
                                                <p className="text-[12px] font-medium">
                                                    {tr("Documentation Offline")}
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="ss-card">
                                                {displayedVersions.map((v, i) => {
                                                    const isOpenVer = logsExpanded[v.version];
                                                    return (
                                                        <div key={v.version}>
                                                            {i > 0 && <div className="ss-separator ml-0" />}
                                                            <button
                                                                type="button"
                                                                className="ss-row ss-row-clickable justify-between w-full text-left"
                                                                aria-expanded={!!isOpenVer}
                                                                onClick={() =>
                                                                    setLogsExpanded({
                                                                        ...logsExpanded,
                                                                        [v.version]: !isOpenVer,
                                                                    })
                                                                }
                                                            >
                                                                <span className="text-[13.5px] font-semibold text-(--ss-fg) sk-mono">
                                                                    {v.version}
                                                                </span>
                                                                <span className="flex items-center gap-2">
                                                                    <span className="text-[11.5px] text-(--ss-fg2) sk-mono">
                                                                        {v.date}
                                                                    </span>
                                                                    <ChevronRight
                                                                        size={14}
                                                                        className={`text-(--ss-fg3) transition-transform ${
                                                                            isOpenVer ? 'rotate-90' : ''
                                                                        }`}
                                                                    />
                                                                </span>
                                                            </button>
                                                            {isOpenVer && (
                                                                <div className="px-4 pb-3.5">
                                                                    {v.sections.map((sec, si) => (
                                                                        <div
                                                                            key={si}
                                                                            className="mt-3 first:mt-1"
                                                                        >
                                                                            <span className="block text-[11.5px] text-(--ss-fg2) mb-1.5 font-semibold">
                                                                                {sec.title}
                                                                            </span>
                                                                            <ul className="space-y-1.5">
                                                                                {sec.items.map((item, ii) => (
                                                                                    <li
                                                                                        key={ii}
                                                                                        className="text-[12px] leading-[1.45] text-(--ss-fg2) flex"
                                                                                    >
                                                                                        <span className="text-(--ss-fg3) mr-2 mt-[1px] shrink-0">
                                                                                            •
                                                                                        </span>
                                                                                        <span>
                                                                                            {item.lead && (
                                                                                                <strong className="text-(--ss-accent) font-semibold mr-1">
                                                                                                    {item.lead}:
                                                                                                </strong>
                                                                                            )}
                                                                                            {item.body}
                                                                                        </span>
                                                                                    </li>
                                                                                ))}
                                                                            </ul>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        {!showAllLogs && versions.length > 6 && (
                                            <button
                                                type="button"
                                                className="w-full mt-3 text-[13px] text-(--ss-accent) h-[38px] hover:bg-(--ss-fill) rounded-xl transition-colors font-semibold"
                                                onClick={() => setShowAllLogs(true)}
                                            >
                                                {tr("Show older versions")}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    </m.div>
                </div>
            </MotionConfig>
        </LazyMotion>,
        document.body
    );
};
