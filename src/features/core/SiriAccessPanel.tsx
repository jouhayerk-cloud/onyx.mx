import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import { languageAtom, userAtom } from '../../lib/atoms';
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
} from 'lucide-react';
import { buildSiriSetupPrompt, resolveSiriEndpoint } from './siriPrompt';
import { siriTokenPendingAtom } from './siriState';
import { isCompanionAvailable } from '../../lib/ai/providers/companion';
import { getSiriSyncStatus } from '../../lib/companionSiri';
import { getWidgetSyncStatus } from '../../lib/companionWidget';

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
    const hasActiveToken = activeTokens.length > 0;

    return (
        <>
            {inCompanion && (
                <div className="sk-group" style={{ marginBottom: 12 }}>
                    <div className="sk-row">
                        <div className="sk-row-icon">
                            <Smartphone size={14} />
                        </div>
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("On-Device Siri, Shortcuts & Widget")}</span>
                            <span className="sk-row-sub">
                                {tr("Local Spotlight index & App Intents (no cloud token required)")}
                            </span>
                        </div>
                        <div className="sk-row-value">
                            <span className="sk-badge" data-tone={siriSync && siriSync.count > 0 ? 'ok' : undefined}>
                                {siriSync && siriSync.count > 0
                                    ? `${siriSync.count} ${tr("items")}`
                                    : tr("Syncing...")}
                            </span>
                        </div>
                    </div>
                    <div className="sk-row">
                        <div className="sk-row-icon">
                            <Mic size={14} />
                        </div>
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Siri index")}</span>
                            <span className="sk-row-sub">
                                {siriSync?.syncedAt
                                    ? `${tr("Last synced")}: ${formatDate(siriSync.syncedAt)}`
                                    : tr("Waiting for inventory sync")}
                            </span>
                        </div>
                        <div className="sk-row-value">
                            <span className="sk-badge" data-tone={siriSync && siriSync.count > 0 ? 'ok' : undefined}>
                                {siriSync && siriSync.count > 0 ? tr("Ready") : tr("Pending")}
                            </span>
                        </div>
                    </div>
                    <div className="sk-row">
                        <div className="sk-row-icon">
                            <LayoutGrid size={14} />
                        </div>
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Home Screen Widget")}</span>
                            <span className="sk-row-sub">
                                {widgetSync?.syncedAt
                                    ? `${tr("Onyx Latest")}: ${widgetSync.count} ${tr("cards synced")}`
                                    : tr("Onyx Latest (Small, Medium, Large)")}
                            </span>
                        </div>
                        <div className="sk-row-value">
                            <span className="sk-badge" data-tone={widgetSync && widgetSync.count > 0 ? 'ok' : undefined}>
                                {widgetSync && widgetSync.count > 0 ? `${widgetSync.count}` : tr("Pending")}
                            </span>
                        </div>
                    </div>
                    <details className="sk-disclosure">
                        <summary className="sk-row">
                            <ChevronRight size={14} className="sk-chevron" />
                            <span className="sk-row-label">
                                <span className="sk-row-title">{tr("Voice phrases (Siri & Shortcuts)")}</span>
                                <span className="sk-row-sub">{tr("Ready-to-say EN / ES phrases")}</span>
                            </span>
                        </summary>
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
            )}
            <div className="sk-group">
                {errorMessage && (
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
                )}

                {/* 1. Endpoint row */}
                <div className="sk-row">
                    <div className="sk-row-icon">
                        <Globe size={14} />
                    </div>
                    <div className="sk-row-label">
                        <span className="sk-row-title">{tr("Endpoint")}</span>
                    </div>
                    <div className="sk-row-value">
                        <span className="sk-mono sk-truncate" title={siriEndpoint}>
                            {siriEndpoint}
                        </span>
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

                {/* 2. Token creation row */}
                <div className="sk-row" style={{ flexWrap: 'wrap', rowGap: 8 }}>
                    <div className="sk-row-label" style={{ flex: '0 0 auto' }}>
                        <span className="sk-row-title">{tr("Token")}</span>
                        <span className="sk-row-sub" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {hasActiveToken
                                ? (activeTokens.length > 1 ? trf("{n} active", { n: activeTokens.length }) : tr("1 active"))
                                : tr("No active token")}
                        </span>
                    </div>
                    <div
                        className="sk-row-value"
                        style={{ flex: '1 1 200px', flexWrap: 'nowrap' }}
                    >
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
                            data-variant={hasActiveToken ? undefined : 'primary'}
                            onClick={() => void handleCreate()}
                            disabled={isBusy || createdToken !== null || !label.trim() || activeTokens.length >= 5}
                            title={activeTokens.length >= 5 ? tr("Max 5 active tokens reached. Revoke one first.") : undefined}
                        >
                            {isCreating ? <Loader2 size={12} className="animate-spin" /> : null}
                            <span>{hasActiveToken ? tr("New token") : tr("Create")}</span>
                        </button>
                    </div>
                </div>

                {/* One-time token reveal flow */}
                {createdToken && (
                    <div
                        className="sk-row-editor"
                        role="status"
                        style={{
                            flexDirection: 'column',
                            alignItems: 'stretch',
                            gap: 8,
                        }}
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
                                    {tr("Copy now — will not be shown again")}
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
                        <div className="sk-field sk-mono" style={{ flex: '1 1 auto' }}>
                            <input
                                type="text"
                                readOnly
                                value={createdToken}
                                className="sk-mono"
                                onFocus={(e) => e.currentTarget.select()}
                                aria-label={tr("Generated token")}
                            />
                        </div>
                        <div className="sk-footnote" style={{ padding: 0 }}>
                            {tr("Copy your token before closing. It is shown only once.")}
                        </div>
                    </div>
                )}

                {/* 3. Token history disclosure */}
                <details className="sk-disclosure">
                    <summary className="sk-row">
                        <ChevronRight size={14} className="sk-chevron" />
                        <span className="sk-row-label">
                            <span className="sk-row-title">{tr("Tokens")}</span>
                            <span className="sk-row-sub">{tr("Active and past tokens")}</span>
                        </span>
                        <span className="sk-row-value">
                            <span
                                className="sk-badge sk-mono"
                                data-tone={activeTokens.length >= 5 ? 'warn' : undefined}
                            >
                                {activeTokens.length}/5
                            </span>
                        </span>
                    </summary>
                    {tokens.length === 0 ? (
                        <div className="sk-row">
                            <div className="sk-row-label">
                                <span className="sk-row-sub">
                                    {isLoading ? tr("Loading...") : tr("No tokens")}
                                </span>
                            </div>
                        </div>
                    ) : (
                        tokens.map((token) => {
                            const isRevoked = Boolean(token.revoked_at);
                            const isExpired =
                                !isRevoked &&
                                Boolean(token.expires_at) &&
                                new Date(token.expires_at).getTime() <= Date.now();
                            const isActive = !isRevoked && !isExpired;

                            return (
                                <div key={token.id} className="sk-row">
                                    <div className="sk-row-label">
                                        <span className="sk-row-title">{token.label}</span>
                                        <span
                                            className="sk-row-sub"
                                            style={{ fontVariantNumeric: 'tabular-nums' }}
                                        >
                                            {token.prefix ? `${token.prefix}… · ` : ''}{formatDate(token.created_at)}
                                        </span>
                                    </div>
                                    <div className="sk-row-value">
                                        <span
                                            className="sk-badge"
                                            data-tone={isActive ? 'ok' : isExpired ? 'warn' : undefined}
                                        >
                                            {isActive ? tr("Active") : isExpired ? tr("Expired") : tr("Revoked")}
                                        </span>
                                        {isActive && (
                                            confirmRevokeId === token.id ? (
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
                                                    <span>{tr("Revoke")}</span>
                                                </button>
                                            )
                                        )}
                                    </div>
                                </div>
                            );
                        })
                    )}
                </details>

                {/* 4. Client setup disclosure */}
                <details className="sk-disclosure">
                    <summary className="sk-row">
                        <ChevronRight size={14} className="sk-chevron" />
                        <span className="sk-row-label">
                            <span className="sk-row-title">{tr("Client setup")}</span>
                            <span className="sk-row-sub">{tr("4 steps to configure iOS Shortcuts")}</span>
                        </span>
                    </summary>
                    <div className="sk-row">
                        <div className="sk-row-icon">
                            <Mic size={14} />
                        </div>
                        <div className="sk-row-label" style={{ minWidth: 0 }}>
                            <span className="sk-row-title">{tr("Setup prompt")}</span>
                            <span className="sk-row-sub">
                                {tr("Voice inventory search & spec lookup")}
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
                                <span>{promptCopied ? tr("Copied") : tr("Copy")}</span>
                            </button>
                        </div>
                    </div>
                    {canCopyLogin && (
                        <div className="sk-row">
                            <div className="sk-row-icon">
                                <Terminal size={14} />
                            </div>
                            <div className="sk-row-label" style={{ minWidth: 0 }}>
                                <span className="sk-row-title">{tr("Copy login token")}</span>
                                <span className="sk-row-sub">
                                    {tr("Copy Developer Session JWT")}
                                </span>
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
                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("1. Generate token")}</span>
                            <span className="sk-row-sub">{tr("Create a Siri token above and copy it.")}</span>
                        </div>
                    </div>
                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("2. Copy setup prompt")}</span>
                            <span className="sk-row-sub">{tr("Tap 'Copy prompt' to get shortcut actions.")}</span>
                        </div>
                    </div>
                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("3. Open Shortcuts")}</span>
                            <span className="sk-row-sub">{tr("In Apple Shortcuts, create shortcut from prompt.")}</span>
                        </div>
                    </div>
                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("4. Paste token")}</span>
                            <span className="sk-row-sub">{tr("Replace the auth placeholder with your token.")}</span>
                        </div>
                    </div>
                </details>

                {showFallback && (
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
                )}
            </div>
        </>
    );
};
