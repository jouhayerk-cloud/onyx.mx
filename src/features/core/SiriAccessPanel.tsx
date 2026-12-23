import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { languageAtom, userAtom, inventoryAtom, storeInventoryAtom } from '../../lib/atoms';
import { supabase } from '../../lib/supabase';
import { tr, trf } from '../../lib/i18n';
import {
    AlertCircle,
    X,
    Check,
    Copy,
    Loader2,
    Mic,
    ChevronRight,
    Globe,
    Terminal,
    Smartphone,
    LayoutGrid,
    Sparkles,
    ArrowUpRight,
    RefreshCw,
} from 'lucide-react';
import { buildSiriSetupPrompt, resolveSiriEndpoint } from './siriPrompt';
import { siriTokenPendingAtom } from './siriState';
import { isCompanionAvailable } from '../../lib/ai/providers/companion';
import {
    getSiriSyncStatus,
    getNativeSiriStatus,
    configureNativeSiriCloud,
    openNativeShortcutsSheet,
    syncSiriNow,
    type NativeSiriStatus,
} from '../../lib/companionSiri';
import { getWidgetSyncStatus, syncWidgetNow } from '../../lib/companionWidget';

interface SiriTokenItem {
    id: string;
    label: string;
    prefix: string;
    created_at: string;
    last_used_at: string | null;
    expires_at: string;
    revoked_at: string | null;
}

export const SiriAccessPanel: React.FC = () => {
    const [tokens, setTokens] = useState<SiriTokenItem[]>([]);
    const [label, setLabel] = useState<string>('iPhone');
    const [createdToken, setCreatedToken] = useState<string | null>(null);
    const setTokenPending = useSetAtom(siriTokenPendingAtom);
    const [user] = useAtom(userAtom);
    const canCopyLogin = user?.role === 'Developer' || user?.role === 'Admin';

    const loginTokenRef = useRef<string | null>(null);
    const [loginCopied, setLoginCopied] = useState<boolean>(false);

    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [isCreating, setIsCreating] = useState<boolean>(false);
    const [isAutoConfiguring, setIsAutoConfiguring] = useState<boolean>(false);
    const [isSyncingNative, setIsSyncingNative] = useState<boolean>(false);
    const [autoConfigMessage, setAutoConfigMessage] = useState<string | null>(null);
    const [nativeStatus, setNativeStatus] = useState<NativeSiriStatus | null>(null);
    const autoSyncedRef = useRef<boolean>(false);
    const inventory = useAtomValue(inventoryAtom);
    const storeInventory = useAtomValue(storeInventoryAtom);
    const allRecords = useMemo(
        () => [...inventory, ...storeInventory],
        [inventory, storeInventory]
    );
    const [revokingId, setRevokingId] = useState<string | null>(null);
    const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const [copiedToken, setCopiedToken] = useState<boolean>(false);
    const [copiedEndpoint, setCopiedEndpoint] = useState<boolean>(false);
    const [promptCopied, setPromptCopied] = useState<boolean>(false);
    const [showFallback, setShowFallback] = useState<string | null>(null);
    const fallbackRef = useRef<HTMLTextAreaElement>(null);

    const [language] = useAtom(languageAtom);
    const isBusy = isLoading || isCreating || revokingId !== null;
    const siriEndpoint = resolveSiriEndpoint(import.meta.env.VITE_SUPABASE_URL);
    const inCompanion = isCompanionAvailable();
    const siriSync = inCompanion ? getSiriSyncStatus() : null;
    const widgetSync = inCompanion ? getWidgetSyncStatus() : null;

    const copyText = async (text: string, onSuccess: () => void) => {
        try {
            await navigator.clipboard.writeText(text);
            onSuccess();
            setShowFallback(null);
        } catch {
            setShowFallback(text);
        }
    };

    const fetchTokens = useCallback(async () => {
        setIsLoading(true);
        try {
            const { data, error } = await supabase.functions.invoke<{
                ok: boolean;
                tokens?: SiriTokenItem[];
                error?: string;
            }>('siri-token', {
                body: { action: 'list' },
            });

            if (error) {
                setErrorMessage(error.message || tr("Failed to load tokens."));
                return;
            }
            if (data?.ok && Array.isArray(data.tokens)) {
                setTokens(data.tokens);
            } else if (data?.error) {
                setErrorMessage(data.error);
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : tr("Failed to load tokens.");
            setErrorMessage(msg);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchTokens();
    }, [fetchTokens]);

    const refreshNativeStatus = useCallback(async () => {
        if (!inCompanion) return;
        const status = await getNativeSiriStatus();
        if (status) setNativeStatus(status);
    }, [inCompanion]);

    useEffect(() => {
        void refreshNativeStatus();
    }, [refreshNativeStatus]);

    const handleSyncNow = useCallback(async () => {
        if (!inCompanion || isSyncingNative) return;
        setIsSyncingNative(true);
        setErrorMessage(null);
        setAutoConfigMessage(null);
        try {
            const widgetCount = syncWidgetNow(allRecords);
            const siriRes = await syncSiriNow(allRecords);
            if (!siriRes.ok) {
                setErrorMessage(siriRes.error || tr("Failed to sync Siri index."));
                return;
            }
            // Give the detached native indexing/thumbnail task a brief moment to persist.
            await new Promise((resolve) => setTimeout(resolve, 650));
            await refreshNativeStatus();
            setAutoConfigMessage(
                `${tr("Synced")} ${siriRes.count} ${tr("items")} · ${widgetCount} ${tr("widget cards")}`
            );
        } finally {
            setIsSyncingNative(false);
        }
    }, [inCompanion, isSyncingNative, allRecords, refreshNativeStatus]);

    useEffect(() => {
        if (!inCompanion || autoSyncedRef.current || allRecords.length === 0 || !nativeStatus) return;
        if (nativeStatus.indexedCount === 0 || nativeStatus.widgetCount === 0) {
            autoSyncedRef.current = true;
            void handleSyncNow();
        }
    }, [inCompanion, allRecords.length, nativeStatus, handleSyncNow]);

    const handleAutoConfigure = async () => {
        if (isBusy || isAutoConfiguring) return;
        setIsAutoConfiguring(true);
        setErrorMessage(null);
        setAutoConfigMessage(null);
        try {
            const { data, error } = await supabase.functions.invoke<{
                ok: boolean;
                token?: string;
                error?: string;
            }>('siri-token', {
                body: { action: 'create', label: 'iOS Companion (Auto)' },
            });

            if (error) {
                const anyErr = error as { status?: number; context?: { status?: number }; message?: string };
                const is409 =
                    anyErr.status === 409 ||
                    anyErr.context?.status === 409 ||
                    Boolean(anyErr.message && anyErr.message.includes('409'));
                setErrorMessage(
                    is409
                        ? tr("Max 5 active tokens reached. Revoke one below first, then tap Auto-configure.")
                        : error.message || tr("Failed to create Siri token.")
                );
                return;
            }
            if (!data?.ok || !data.token) {
                setErrorMessage(data?.error || tr("Failed to create Siri token."));
                return;
            }

            const ok = await configureNativeSiriCloud({
                token: data.token,
                endpoint: siriEndpoint,
                lang: language === 'es' ? 'es' : 'en',
            });
            if (!ok) {
                setErrorMessage(tr("Could not save token to iOS Keychain. Install the latest Companion IPA."));
                return;
            }

            setAutoConfigMessage(tr("Siri shortcuts auto-configured. No copy-pasting needed."));
            await Promise.all([fetchTokens(), refreshNativeStatus()]);
        } catch (err: unknown) {
            setErrorMessage(err instanceof Error ? err.message : tr("Auto-configuration failed."));
        } finally {
            setIsAutoConfiguring(false);
        }
    };

    useEffect(() => {
        if (!confirmRevokeId) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                e.preventDefault();
                setConfirmRevokeId(null);
            }
        };
        document.addEventListener('keydown', handleKeyDown, true);
        return () => document.removeEventListener('keydown', handleKeyDown, true);
    }, [confirmRevokeId]);

    useEffect(() => {
        setTokenPending(createdToken !== null);
    }, [createdToken, setTokenPending]);

    useEffect(() => {
        return () => setTokenPending(false);
    }, [setTokenPending]);

    useEffect(() => {
        if (!canCopyLogin) return;
        let active = true;
        void supabase.auth.getSession().then(({ data }) => {
            if (active) loginTokenRef.current = data.session?.access_token ?? null;
        });
        const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
            loginTokenRef.current = session?.access_token ?? null;
        });
        return () => {
            active = false;
            sub.subscription.unsubscribe();
        };
    }, [canCopyLogin]);

    const handleCreate = async () => {
        const trimmedLabel = label.trim();
        if (!trimmedLabel || isBusy || createdToken !== null) return;

        setIsCreating(true);
        setErrorMessage(null);

        try {
            const { data, error } = await supabase.functions.invoke<{
                ok: boolean;
                token?: string;
                error?: string;
                status?: number;
            }>('siri-token', {
                body: { action: 'create', label: trimmedLabel },
            });

            if (error) {
                const anyErr = error as { status?: number; context?: { status?: number }; message?: string };
                const is409 =
                    anyErr.status === 409 ||
                    anyErr.context?.status === 409 ||
                    Boolean(anyErr.message && anyErr.message.includes('409'));
                setErrorMessage(
                    is409
                        ? tr("Max 5 active tokens reached. Revoke one first.")
                        : error.message || tr("Failed to create token.")
                );
                return;
            }

            if (data?.ok && data.token) {
                setCreatedToken(data.token);
                setLabel('iPhone');
                await fetchTokens();
            } else {
                setErrorMessage(data?.error || tr("Failed to create token."));
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : tr("Failed to create token.");
            setErrorMessage(msg);
        } finally {
            setIsCreating(false);
        }
    };

    const handleRevoke = async (id: string) => {
        if (isBusy) return;
        setRevokingId(id);
        setErrorMessage(null);

        try {
            const { data, error } = await supabase.functions.invoke<{
                ok: boolean;
                error?: string;
            }>('siri-token', {
                body: { action: 'revoke', id },
            });

            if (error) {
                setErrorMessage(error.message || tr("Failed to revoke token."));
                return;
            }
            if (data?.ok) {
                setConfirmRevokeId(null);
                await fetchTokens();
            } else {
                setErrorMessage(data?.error || tr("Failed to revoke token."));
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : tr("Failed to revoke token.");
            setErrorMessage(msg);
        } finally {
            setRevokingId(null);
        }
    };

    const formatDate = (isoString?: string | null): string => {
        if (!isoString) return tr("never");
        try {
            const d = new Date(isoString);
            if (isNaN(d.getTime())) return isoString;
            return d.toLocaleDateString(language === 'es' ? 'es-MX' : 'en-US', {
                month: 'short',
                day: 'numeric',
            });
        } catch {
            return isoString;
        }
    };

    const promptText = buildSiriSetupPrompt({
        endpoint: siriEndpoint,
        lang: language === 'es' ? 'es' : 'en',
    });

    const handleCopyPrompt = async () => {
        await copyText(promptText, () => {
            setPromptCopied(true);
            setTimeout(() => setPromptCopied(false), 1800);
        });
    };

    const handleCopyToken = async () => {
        if (!createdToken) return;
        await copyText(createdToken, () => {
            setCopiedToken(true);
            setTimeout(() => setCopiedToken(false), 1800);
        });
    };

    const handleCopyLogin = () => {
        const t = loginTokenRef.current;
        if (!t) return;
        void copyText(t, () => {
            setLoginCopied(true);
            setTimeout(() => setLoginCopied(false), 1800);
        });
    };

    const activeTokens = tokens.filter(
        (t) => !t.revoked_at && (!t.expires_at || new Date(t.expires_at).getTime() > Date.now())
    );
    const pastTokens = tokens.filter(
        (t) => Boolean(t.revoked_at) || (Boolean(t.expires_at) && new Date(t.expires_at).getTime() <= Date.now())
    );
    const hasActiveToken = activeTokens.length > 0;

    return (
        <>
            {errorMessage && (
                <div className="sk-group">
                    <div className="sk-row" role="alert">
                        <AlertCircle size={14} className="sk-row-icon" style={{ color: 'var(--ss-danger)' }} />
                        <div className="sk-row-label">
                            <span className="sk-row-title" style={{ color: 'var(--ss-danger)' }}>
                                {errorMessage}
                            </span>
                        </div>
                        <div className="sk-row-value">
                            <button
                                type="button"
                                className="sk-btn"
                                data-icon-only
                                aria-label={tr("Dismiss")}
                                onClick={() => setErrorMessage(null)}
                            >
                                <X size={12} />
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Built-in On-Device Siri, Shortcuts & Widget (shown only inside iOS Companion) */}
            {inCompanion && (
                <section className="sk-section">
                    <div className="sk-section-head">
                        <span className="sk-eyebrow">{tr("On-device (built-in)")}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <button
                                type="button"
                                className="sk-btn"
                                onClick={() => void handleSyncNow()}
                                disabled={isSyncingNative || allRecords.length === 0}
                                title={tr("Sync Siri index & widget now")}
                            >
                                <RefreshCw size={11} className={isSyncingNative ? 'animate-spin' : undefined} />
                                <span>{tr("Sync now")}</span>
                            </button>
                            <span className="sk-badge" data-tone={nativeStatus?.cloudConfigured ? 'ok' : undefined}>
                                {nativeStatus?.cloudConfigured ? tr("Auto-configured") : tr("9 shortcuts ready")}
                            </span>
                        </div>
                    </div>
                    <div className="sk-group">
                        {/* One-tap auto-configuration & Apple Shortcuts sheet */}
                        <div className="sk-row" style={{ flexWrap: 'wrap', rowGap: 8 }}>
                            <div className="sk-row-icon">
                                <Sparkles size={14} />
                            </div>
                            <div className="sk-row-label">
                                <span className="sk-row-title">{tr("Zero-copy Siri setup")}</span>
                                <span className="sk-row-sub">
                                    {nativeStatus?.cloudConfigured
                                        ? tr("Live cloud Ask Onyx & all shortcuts linked in Keychain")
                                        : tr("Auto-link live Siri answers directly into iOS Keychain")}
                                </span>
                            </div>
                            <div className="sk-row-value" style={{ flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    className="sk-btn"
                                    data-variant="primary"
                                    onClick={() => void handleAutoConfigure()}
                                    disabled={isBusy || isAutoConfiguring}
                                >
                                    {isAutoConfiguring ? (
                                        <Loader2 size={12} className="animate-spin" />
                                    ) : (
                                        <Sparkles size={12} />
                                    )}
                                    <span>
                                        {nativeStatus?.cloudConfigured
                                            ? tr("Re-link Siri")
                                            : tr("Auto-configure Siri")}
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    className="sk-btn"
                                    onClick={() => void openNativeShortcutsSheet()}
                                >
                                    <span>{tr("Open in Shortcuts")}</span>
                                    <ArrowUpRight size={12} />
                                </button>
                            </div>
                        </div>

                        {autoConfigMessage && (
                            <div className="sk-row" role="status">
                                <span className="sk-dot" data-state="ok" />
                                <div className="sk-row-label">
                                    <span className="sk-row-sub" style={{ color: 'var(--ss-ok)' }}>
                                        {autoConfigMessage}
                                    </span>
                                </div>
                            </div>
                        )}

                        <div className="sk-row">
                            <div className="sk-row-icon">
                                <Smartphone size={14} />
                            </div>
                            <div className="sk-row-label">
                                <span className="sk-row-title">{tr("Siri & Spotlight index")}</span>
                                <span className="sk-row-sub">
                                    {(() => {
                                        const count = nativeStatus?.indexedCount ?? siriSync?.count ?? 0;
                                        if (count > 0) {
                                            return `${count} ${tr("items")}${siriSync?.syncedAt ? ` · ${formatDate(siriSync.syncedAt)}` : ''}`;
                                        }
                                        return tr("Waiting for inventory sync");
                                    })()}
                                </span>
                            </div>
                            <span
                                className="sk-badge"
                                data-tone={(nativeStatus?.indexedCount ?? siriSync?.count ?? 0) > 0 ? 'ok' : undefined}
                            >
                                {(nativeStatus?.indexedCount ?? siriSync?.count ?? 0) > 0 ? tr("Ready") : tr("Syncing")}
                            </span>
                        </div>
                        <div className="sk-row">
                            <div className="sk-row-icon">
                                <LayoutGrid size={14} />
                            </div>
                            <div className="sk-row-label">
                                <span className="sk-row-title">{tr("Home Screen Widget")}</span>
                                <span className="sk-row-sub">
                                    {(() => {
                                        const count = nativeStatus?.widgetCount ?? widgetSync?.count ?? 0;
                                        const base = count > 0
                                            ? `${tr("Onyx Latest")}: ${count} ${tr("cards")}`
                                            : tr("Onyx Latest (Small, Medium, Large)");
                                        if (!nativeStatus) return base;
                                        return `${base} · ${
                                            nativeStatus.hasAppGroup
                                                ? tr("App Group OK")
                                                : tr("No App Group — Free Apple ID")
                                        }`;
                                    })()}
                                </span>
                            </div>
                            <span
                                className="sk-badge"
                                data-tone={(nativeStatus?.widgetCount ?? widgetSync?.count ?? 0) > 0 ? 'ok' : undefined}
                            >
                                {(nativeStatus?.widgetCount ?? widgetSync?.count ?? 0) > 0
                                    ? `${nativeStatus?.widgetCount ?? widgetSync?.count ?? 0}`
                                    : tr("Pending")}
                            </span>
                        </div>
                        <details className="sk-disclosure">
                            <summary className="sk-row">
                                <span className="sk-row-label">
                                    <span className="sk-row-title">{tr("Voice phrases (EN / ES)")}</span>
                                </span>
                                <ChevronRight size={14} className="sk-chevron" />
                            </summary>
                            <div className="sk-row">
                                <div className="sk-row-label">
                                    <span className="sk-row-title">{language === 'es' ? 'Preguntar a Onyx' : 'Ask Onyx'}</span>
                                    <span className="sk-row-sub sk-mono">
                                        {language === 'es'
                                            ? '"Pregunta a Onyx Companion"'
                                            : '"Ask Onyx Companion"'}
                                    </span>
                                </div>
                            </div>
                            <div className="sk-row">
                                <div className="sk-row-label">
                                    <span className="sk-row-title">{language === 'es' ? 'Buscar inventario' : 'Search Inventory'}</span>
                                    <span className="sk-row-sub sk-mono">
                                        {language === 'es'
                                            ? '"Busca en el inventario en Onyx Companion"'
                                            : '"Search inventory in Onyx Companion"'}
                                    </span>
                                </div>
                            </div>
                            <div className="sk-row">
                                <div className="sk-row-label">
                                    <span className="sk-row-title">{language === 'es' ? 'Contar artículos' : 'Count Items'}</span>
                                    <span className="sk-row-sub sk-mono">
                                        {language === 'es'
                                            ? '"Cuántos artículos hay en Onyx Companion"'
                                            : '"Count items in Onyx Companion"'}
                                    </span>
                                </div>
                            </div>
                            <div className="sk-row">
                                <div className="sk-row-label">
                                    <span className="sk-row-title">{language === 'es' ? 'Últimos artículos' : 'Latest Items'}</span>
                                    <span className="sk-row-sub sk-mono">
                                        {language === 'es'
                                            ? '"Qué hay de nuevo en Onyx Companion"'
                                            : '"What is new in Onyx Companion"'}
                                    </span>
                                </div>
                            </div>
                            <div className="sk-row">
                                <div className="sk-row-label">
                                    <span className="sk-row-title">{language === 'es' ? 'Estado y búsqueda' : 'Item Status & Lookup'}</span>
                                    <span className="sk-row-sub sk-mono">
                                        {language === 'es'
                                            ? '"Estado de [artículo] en Onyx Companion"'
                                            : '"Status of [item] in Onyx Companion"'}
                                    </span>
                                </div>
                            </div>
                        </details>
                    </div>
                </section>
            )}

            {/* 1. Cloud Siri Shortcuts overview & endpoint */}
            <section className="sk-section">
                <div className="sk-section-head">
                    <span className="sk-eyebrow">{tr("Apple Shortcuts (Cloud)")}</span>
                    {inCompanion && <span className="sk-badge">{tr("Optional")}</span>}
                </div>
                <div className="sk-group">
                    <div className="sk-row">
                        <span className="sk-dot" data-state={hasActiveToken ? 'ok' : undefined} />
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Onyx Siri Webhook")}</span>
                            <span className="sk-row-sub">
                                {tr("Voice search, counts, and item details via Apple Shortcuts")}
                            </span>
                        </div>
                        <span className="sk-badge" data-tone={hasActiveToken ? 'ok' : undefined}>
                            {hasActiveToken
                                ? (activeTokens.length > 1
                                    ? trf("{n} active", { n: activeTokens.length })
                                    : tr("1 active"))
                                : tr("No token")}
                        </span>
                    </div>
                    <div className="sk-row">
                        <div className="sk-row-icon">
                            <Globe size={14} />
                        </div>
                        <div className="sk-row-label" style={{ minWidth: 0 }}>
                            <span className="sk-row-title">{tr("Endpoint")}</span>
                            <span className="sk-row-sub sk-mono sk-truncate" title={siriEndpoint}>
                                {siriEndpoint}
                            </span>
                        </div>
                        <div className="sk-row-value">
                            <button
                                type="button"
                                className="sk-btn"
                                data-icon-only
                                aria-label={tr("Copy URL")}
                                title={tr("Copy URL")}
                                onClick={() =>
                                    copyText(siriEndpoint, () => {
                                        setCopiedEndpoint(true);
                                        setTimeout(() => setCopiedEndpoint(false), 1800);
                                    })
                                }
                            >
                                {copiedEndpoint ? <Check size={14} /> : <Copy size={14} />}
                            </button>
                        </div>
                    </div>
                </div>
            </section>

            {/* 2. Access tokens — active visible directly */}
            <section className="sk-section">
                <div className="sk-section-head">
                    <span className="sk-eyebrow">{tr("Access tokens")}</span>
                    <span
                        className="sk-badge sk-mono"
                        data-tone={activeTokens.length >= 5 ? 'warn' : undefined}
                    >
                        {activeTokens.length}/5
                    </span>
                </div>
                <div className="sk-group">
                    <div className="sk-create-row">
                        <div className="sk-field">
                            <input
                                type="text"
                                maxLength={40}
                                placeholder={tr("Device (e.g. Ramses iPhone)")}
                                value={label}
                                onChange={(e) => setLabel(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void handleCreate();
                                    }
                                }}
                                disabled={isBusy || createdToken !== null}
                                aria-label={tr("Token label")}
                            />
                        </div>
                        <button
                            type="button"
                            className="sk-btn"
                            data-variant="primary"
                            onClick={() => void handleCreate()}
                            disabled={isBusy || createdToken !== null || !label.trim() || activeTokens.length >= 5}
                            title={activeTokens.length >= 5 ? tr("Max 5 active tokens reached. Revoke one first.") : undefined}
                        >
                            {isCreating ? <Loader2 size={12} className="animate-spin" /> : null}
                            <span>{hasActiveToken ? tr("New token") : tr("Create token")}</span>
                        </button>
                    </div>

                    {createdToken && (
                        <div
                            className="sk-row-editor sk-row-editor--stack"
                            role="status"
                            style={{ gap: 8 }}
                        >
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: 8,
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                    <span className="sk-badge" data-tone="ok">
                                        {tr("New token")}
                                    </span>
                                    <span className="sk-row-sub">
                                        {tr("Copy now — shown once")}
                                    </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <button
                                        type="button"
                                        className="sk-btn"
                                        data-variant="primary"
                                        onClick={() => void handleCopyToken()}
                                    >
                                        {copiedToken ? <Check size={12} /> : <Copy size={12} />}
                                        <span>{copiedToken ? tr("Copied") : tr("Copy token")}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="sk-btn"
                                        onClick={() => setCreatedToken(null)}
                                    >
                                        {tr("Done")}
                                    </button>
                                </div>
                            </div>
                            <div className="sk-field sk-mono">
                                <input
                                    type="text"
                                    readOnly
                                    value={createdToken}
                                    className="sk-mono"
                                    onFocus={(e) => e.currentTarget.select()}
                                    aria-label={tr("Generated token")}
                                />
                            </div>
                        </div>
                    )}

                    {activeTokens.length === 0 ? (
                        <div className="sk-row">
                            <div className="sk-row-label">
                                <span className="sk-row-sub">
                                    {isLoading ? tr("Loading...") : tr("No active tokens yet.")}
                                </span>
                            </div>
                        </div>
                    ) : (
                        activeTokens.map((token) => (
                            <div key={token.id} className="sk-row">
                                <span className="sk-dot" data-state="ok" />
                                <div className="sk-row-label">
                                    <span className="sk-row-title">{token.label}</span>
                                    <span
                                        className="sk-row-sub sk-mono"
                                        style={{ fontVariantNumeric: 'tabular-nums' }}
                                    >
                                        {token.prefix ? `${token.prefix}… · ` : ''}{formatDate(token.created_at)}
                                    </span>
                                </div>
                                <div className="sk-row-value">
                                    {confirmRevokeId === token.id ? (
                                        <>
                                            <button
                                                type="button"
                                                className="sk-btn"
                                                data-variant="danger"
                                                onClick={() => void handleRevoke(token.id)}
                                                disabled={isBusy}
                                            >
                                                {revokingId === token.id ? (
                                                    <Loader2 size={12} className="animate-spin" />
                                                ) : (
                                                    tr("Confirm")
                                                )}
                                            </button>
                                            <button
                                                type="button"
                                                className="sk-btn"
                                                data-variant="plain"
                                                onClick={() => setConfirmRevokeId(null)}
                                                disabled={isBusy}
                                            >
                                                {tr("Cancel")}
                                            </button>
                                        </>
                                    ) : (
                                        <button
                                            type="button"
                                            className="sk-btn"
                                            data-variant="danger"
                                            onClick={() => setConfirmRevokeId(token.id)}
                                            disabled={isBusy}
                                        >
                                            {tr("Revoke")}
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))
                    )}

                    {pastTokens.length > 0 && (
                        <details className="sk-disclosure">
                            <summary className="sk-row">
                                <span className="sk-row-label">
                                    <span className="sk-row-sub">
                                        {tr("Past tokens")} ({pastTokens.length})
                                    </span>
                                </span>
                                <ChevronRight size={14} className="sk-chevron" />
                            </summary>
                            {pastTokens.map((token) => {
                                const isExpired =
                                    !token.revoked_at &&
                                    Boolean(token.expires_at) &&
                                    new Date(token.expires_at).getTime() <= Date.now();
                                return (
                                    <div key={token.id} className="sk-row">
                                        <div className="sk-row-label">
                                            <span className="sk-row-title">{token.label}</span>
                                            <span className="sk-row-sub sk-mono">
                                                {token.prefix ? `${token.prefix}… · ` : ''}{formatDate(token.created_at)}
                                            </span>
                                        </div>
                                        <span className="sk-badge" data-tone={isExpired ? 'warn' : undefined}>
                                            {isExpired ? tr("Expired") : tr("Revoked")}
                                        </span>
                                    </div>
                                );
                            })}
                        </details>
                    )}
                </div>
            </section>

            {/* 3. Quick setup with numbered steps — collapsed on iOS Companion where one-tap auto-config is primary */}
            <section className="sk-section">
                {inCompanion ? (
                    <div className="sk-group">
                        <details className="sk-disclosure">
                            <summary className="sk-row">
                                <span className="sk-row-label">
                                    <span className="sk-row-title">{tr("Manual setup (other devices)")}</span>
                                    <span className="sk-row-sub">{tr("Copy-paste prompt for Shortcuts without the app")}</span>
                                </span>
                                <ChevronRight size={14} className="sk-chevron" />
                            </summary>
                            <div className="sk-row">
                                <div className="sk-row-icon">
                                    <Mic size={14} />
                                </div>
                                <div className="sk-row-label" style={{ minWidth: 0 }}>
                                    <span className="sk-row-title">{tr("Shortcuts setup prompt")}</span>
                                    <span className="sk-row-sub">
                                        {tr("Builds search, count, and item shortcuts")}
                                    </span>
                                </div>
                                <div className="sk-row-value">
                                    <button
                                        type="button"
                                        className="sk-btn"
                                        data-variant="primary"
                                        onClick={() => void handleCopyPrompt()}
                                    >
                                        {promptCopied ? <Check size={12} /> : <Copy size={12} />}
                                        <span>{promptCopied ? tr("Copied") : tr("Copy prompt")}</span>
                                    </button>
                                </div>
                            </div>
                            {canCopyLogin && (
                                <div className="sk-row">
                                    <div className="sk-row-icon">
                                        <Terminal size={14} />
                                    </div>
                                    <div className="sk-row-label" style={{ minWidth: 0 }}>
                                        <span className="sk-row-title">{tr("Session JWT")}</span>
                                        <span className="sk-row-sub">{tr("Copy Developer login token")}</span>
                                    </div>
                                    <div className="sk-row-value">
                                        <button
                                            type="button"
                                            className="sk-btn"
                                            onClick={handleCopyLogin}
                                            title={tr("Copy Developer Session JWT")}
                                            aria-label={tr("Copy Developer Session JWT")}
                                        >
                                            {loginCopied ? <Check size={12} /> : <Copy size={12} />}
                                            <span>{loginCopied ? tr("Copied") : tr("Copy")}</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </details>
                    </div>
                ) : (
                    <>
                        <div className="sk-section-head">
                            <span className="sk-eyebrow">{tr("Quick setup")}</span>
                        </div>
                        <div className="sk-group">
                            <div className="sk-row">
                                <div className="sk-row-icon">
                                    <Mic size={14} />
                                </div>
                                <div className="sk-row-label" style={{ minWidth: 0 }}>
                                    <span className="sk-row-title">{tr("Shortcuts setup prompt")}</span>
                                    <span className="sk-row-sub">
                                        {tr("Builds search, count, and item shortcuts")}
                                    </span>
                                </div>
                                <div className="sk-row-value">
                                    <button
                                        type="button"
                                        className="sk-btn"
                                        data-variant="primary"
                                        onClick={() => void handleCopyPrompt()}
                                    >
                                        {promptCopied ? <Check size={12} /> : <Copy size={12} />}
                                        <span>{promptCopied ? tr("Copied") : tr("Copy prompt")}</span>
                                    </button>
                                </div>
                            </div>

                            <div className="sk-step-list" style={{ borderTop: '1px solid var(--lq-rim-subtle, var(--ss-sep))' }}>
                                <div className="sk-step-item">
                                    <span className="sk-step-num">1</span>
                                    <span>
                                        <strong>{tr("Create token")}</strong> — {tr("generate a Siri token above and copy it.")}
                                    </span>
                                </div>
                                <div className="sk-step-item">
                                    <span className="sk-step-num">2</span>
                                    <span>
                                        <strong>{tr("Copy prompt")}</strong> — {tr("tap Copy prompt above (never includes your token).")}
                                    </span>
                                </div>
                                <div className="sk-step-item">
                                    <span className="sk-step-num">3</span>
                                    <span>
                                        <strong>{tr("Build in Shortcuts")}</strong> — {tr("create the shortcut actions on your iPhone.")}
                                    </span>
                                </div>
                                <div className="sk-step-item">
                                    <span className="sk-step-num">4</span>
                                    <span>
                                        <strong>{tr("Paste token")}</strong> — {tr("replace the Bearer placeholder by hand on device.")}
                                    </span>
                                </div>
                            </div>

                            {canCopyLogin && (
                                <details className="sk-disclosure">
                                    <summary className="sk-row">
                                        <span className="sk-row-label">
                                            <span className="sk-row-sub">{tr("Developer tools")}</span>
                                        </span>
                                        <ChevronRight size={14} className="sk-chevron" />
                                    </summary>
                                    <div className="sk-row">
                                        <div className="sk-row-icon">
                                            <Terminal size={14} />
                                        </div>
                                        <div className="sk-row-label" style={{ minWidth: 0 }}>
                                            <span className="sk-row-title">{tr("Session JWT")}</span>
                                            <span className="sk-row-sub">{tr("Copy Developer login token")}</span>
                                        </div>
                                        <div className="sk-row-value">
                                            <button
                                                type="button"
                                                className="sk-btn"
                                                onClick={handleCopyLogin}
                                                title={tr("Copy Developer Session JWT")}
                                                aria-label={tr("Copy Developer Session JWT")}
                                            >
                                                {loginCopied ? <Check size={12} /> : <Copy size={12} />}
                                                <span>{loginCopied ? tr("Copied") : tr("Copy")}</span>
                                            </button>
                                        </div>
                                    </div>
                                </details>
                            )}
                        </div>
                    </>
                )}
            </section>

            {showFallback && (
                <div className="sk-group">
                    <div className="sk-row-editor">
                        <textarea
                            ref={fallbackRef}
                            readOnly
                            value={showFallback}
                            className="sk-mono"
                            style={{
                                width: '100%',
                                height: '48px',
                                padding: '6px',
                                fontSize: '11px',
                                background: 'transparent',
                                border: '1px solid var(--ss-sep)',
                                borderRadius: '6px',
                                color: 'var(--ss-fg)',
                            }}
                            onFocus={(e) => e.currentTarget.select()}
                        />
                    </div>
                </div>
            )}
        </>
    );
};
