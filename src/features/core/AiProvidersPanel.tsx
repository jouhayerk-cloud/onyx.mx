import React, { useState, useEffect, useCallback } from 'react';
import { useAtom } from 'jotai';
import { userAtom } from '../../lib/atoms';
import { tr } from '../../lib/i18n';
import {
    AlertCircle,
    Check,
    ChevronRight,
    ExternalLink,
    RefreshCw,
    Trash2,
    X,
} from 'lucide-react';
import { geminiKeyStatus } from '../../lib/ai/keyPrompt';
import { PROVIDER_INFOS, getProvider, isCompanionAvailable } from '../../lib/ai/providers';
import { COLIBRI_DEFAULT_BASE_URL } from '../../lib/ai/providers/colibri';
import { COLIBRI_MODELS, GEMINI_4_HYDROGEN, GEMINI_SELECTABLE_MODELS } from '../../lib/ai/models';
import type { ProviderConfig, ProviderId } from '../../lib/ai/providers/types';
import {
    getProviderConfig,
    setProviderConfig,
    hasProviderKey,
    listConfigured,
    AI_CONFIG_EVENT,
} from '../../lib/ai/providerKeys';
import {
    getRoute,
    setRoute,
    providerAllowedForJob,
    type RouteJob,
    type Route,
} from '../../lib/ai/routing';
import './settingsKit.css';

interface TestStatus {
    ok: boolean;
    message: string;
}

const SHORT_NAMES: Record<ProviderId, string> = {
    gemini: 'Gemini',
    anthropic: 'Claude',
    openai: 'OpenAI',
    compat: 'Compat',
    companion: 'iOS A17',
    colibri: 'Colibrì',
};

const JOB_META: Partial<Record<RouteJob, { label: string; tag: string }>> = {
    chat: { label: 'Chan chat', tag: 'Tools' },
    content: { label: 'Content', tag: 'Copy' },
    translate: { label: 'Translate', tag: 'ES/EN' },
    segmentation: { label: 'Segment', tag: 'Vision' },
};

export const AiProvidersPanel: React.FC = () => {
    const [user] = useAtom(userAtom);
    const isDevOrAdmin = user?.role === 'Developer' || user?.role === 'Admin';

    const [configuredKeys, setConfiguredKeys] = useState<Record<ProviderId, boolean>>(() => ({
        gemini: hasProviderKey('gemini'),
        anthropic: hasProviderKey('anthropic'),
        openai: hasProviderKey('openai'),
        compat: hasProviderKey('compat'),
        companion: hasProviderKey('companion'),
        colibri: hasProviderKey('colibri'),
    }));

    const [draftKeys, setDraftKeys] = useState<Record<ProviderId, string>>({
        gemini: '',
        anthropic: '',
        openai: '',
        compat: '',
        companion: '',
        colibri: '',
    });

    const [draftBaseUrls, setDraftBaseUrls] = useState<Record<ProviderId, string>>(() => ({
        gemini: '',
        anthropic: '',
        openai: '',
        compat: getProviderConfig('compat').baseUrl || '',
        companion: '',
        colibri: getProviderConfig('colibri').baseUrl || COLIBRI_DEFAULT_BASE_URL,
    }));

    const [draftModels, setDraftModels] = useState<Record<ProviderId, string>>(() => ({
        gemini: getProviderConfig('gemini').model || '',
        anthropic: getProviderConfig('anthropic').model || '',
        openai: getProviderConfig('openai').model || '',
        compat: getProviderConfig('compat').model || '',
        companion: getProviderConfig('companion').model || 'auto',
        colibri: getProviderConfig('colibri').model || 'auto',
    }));

    const [savedModels, setSavedModels] = useState<Record<ProviderId, string>>(() => ({
        gemini: getProviderConfig('gemini').model || GEMINI_4_HYDROGEN,
        anthropic: getProviderConfig('anthropic').model || '',
        openai: getProviderConfig('openai').model || '',
        compat: getProviderConfig('compat').model || '',
        companion: getProviderConfig('companion').model || 'auto',
        colibri: getProviderConfig('colibri').model || 'auto',
    }));

    const [replacingKey, setReplacingKey] = useState<Record<ProviderId, boolean>>({
        gemini: false,
        anthropic: false,
        openai: false,
        compat: false,
        companion: false,
        colibri: false,
    });

    const [availableModels, setAvailableModels] = useState<Record<ProviderId, string[]>>(() => ({
        gemini: [...GEMINI_SELECTABLE_MODELS],
        anthropic: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
        openai: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
        compat: [],
        companion: isCompanionAvailable() ? [] : ['apple-on-device'],
        colibri: [...COLIBRI_MODELS],
    }));

    const [loadingModels, setLoadingModels] = useState<Record<ProviderId, boolean>>({
        gemini: false,
        anthropic: false,
        openai: false,
        compat: false,
        companion: false,
        colibri: false,
    });

    const [testing, setTesting] = useState<Record<ProviderId, boolean>>({
        gemini: false,
        anthropic: false,
        openai: false,
        compat: false,
        companion: false,
        colibri: false,
    });

    const [testStatus, setTestStatus] = useState<Record<ProviderId, TestStatus | null>>({
        gemini: null,
        anthropic: null,
        openai: null,
        compat: null,
        companion: null,
        colibri: null,
    });

    const [routes, setRoutes] = useState<Partial<Record<RouteJob, Route>>>(() => ({
        content: getRoute('content'),
        segmentation: getRoute('segmentation'),
        translate: getRoute('translate'),
        chat: getRoute('chat'),
    }));

    const [selectedProvider, setSelectedProvider] = useState<ProviderId | null>(null);

    const refreshState = useCallback(() => {
        setConfiguredKeys({
            gemini: hasProviderKey('gemini'),
            anthropic: hasProviderKey('anthropic'),
            openai: hasProviderKey('openai'),
            compat: hasProviderKey('compat'),
            companion: hasProviderKey('companion'),
            colibri: hasProviderKey('colibri'),
        });

        setRoutes({
            content: getRoute('content'),
            segmentation: getRoute('segmentation'),
            translate: getRoute('translate'),
            chat: getRoute('chat'),
        });

        const compatCfg = getProviderConfig('compat');
        const colibriCfg = getProviderConfig('colibri');
        setDraftBaseUrls((prev) => ({
            ...prev,
            compat: prev.compat || compatCfg.baseUrl || '',
            colibri: colibriCfg.baseUrl || COLIBRI_DEFAULT_BASE_URL,
        }));

        const geminiCfg = getProviderConfig('gemini');
        const anthropicCfg = getProviderConfig('anthropic');
        const openaiCfg = getProviderConfig('openai');
        const companionCfg = getProviderConfig('companion');
        setDraftModels((prev) => ({
            ...prev,
            gemini: prev.gemini || geminiCfg.model || '',
            anthropic: prev.anthropic || anthropicCfg.model || '',
            openai: prev.openai || openaiCfg.model || '',
            compat: prev.compat || compatCfg.model || '',
            companion: prev.companion || companionCfg.model || 'auto',
            colibri: prev.colibri || colibriCfg.model || 'auto',
        }));

        setSavedModels({
            gemini: getProviderConfig('gemini').model || GEMINI_4_HYDROGEN,
            anthropic: getProviderConfig('anthropic').model || '',
            openai: getProviderConfig('openai').model || '',
            compat: getProviderConfig('compat').model || '',
            companion: getProviderConfig('companion').model || 'auto',
            colibri: getProviderConfig('colibri').model || 'auto',
        });
    }, []);

    useEffect(() => {
        refreshState();
        window.addEventListener(AI_CONFIG_EVENT, refreshState);
        return () => window.removeEventListener(AI_CONFIG_EVENT, refreshState);
    }, [refreshState]);

    useEffect(() => {
        if (!isCompanionAvailable()) return;
        let alive = true;
        setLoadingModels((prev) => ({ ...prev, companion: true }));
        const impl = getProvider('companion');
        const cfg = getProviderConfig('companion');
        const isIncompatibleCompanionModel = (id: string) => /qwen2\.5-1\.5b|gemma-2-2b/i.test(id);
        impl?.listModels?.(cfg)
            .then((list) => {
                if (!alive || !Array.isArray(list)) return;
                const compatible = list.filter((m) => m && !isIncompatibleCompanionModel(m));
                setAvailableModels((prev) => ({ ...prev, companion: compatible }));
                const saved = getProviderConfig('companion').model?.trim() || '';
                if (
                    saved &&
                    saved !== 'auto' &&
                    (isIncompatibleCompanionModel(saved) || (compatible.length > 0 && !compatible.includes(saved)))
                ) {
                    setProviderConfig('companion', { model: '' });
                    setDraftModels((prev) => ({ ...prev, companion: 'auto' }));
                    setSavedModels((prev) => ({ ...prev, companion: 'auto' }));
                }
            })
            .catch(() => {
                /* ignore */
            })
            .finally(() => {
                if (alive) setLoadingModels((prev) => ({ ...prev, companion: false }));
            });
        return () => {
            alive = false;
        };
    }, []);

    const handleSave = (id: ProviderId) => {
        const info = PROVIDER_INFOS.find((p) => p.id === id);
        const keyVal = (draftKeys[id] ?? '').trim();
        const baseVal = (draftBaseUrls[id] ?? '').trim();
        const modelVal = (draftModels[id] ?? '').trim();

        const patch: Partial<ProviderConfig> = {};
        if (keyVal) patch.key = keyVal;
        if (info?.needsBaseUrl || id === 'colibri') {
            patch.baseUrl = baseVal || (id === 'colibri' ? COLIBRI_DEFAULT_BASE_URL : '');
        }
        if (id === 'colibri') {
            patch.model = modelVal || 'auto';
        } else if (id === 'companion') {
            patch.model = modelVal === 'auto' ? '' : modelVal;
        } else {
            patch.model = modelVal;
        }

        setProviderConfig(id, patch);
        if (routes.chat?.provider === id && routes.chat?.model) {
            setRoute('chat', { provider: id });
        }
        setDraftKeys((prev) => ({ ...prev, [id]: '' }));
        setReplacingKey((prev) => ({ ...prev, [id]: false }));
        setTestStatus((prev) => ({ ...prev, [id]: { ok: true, message: tr("Saved") } }));

        const savedModelVal =
            id === 'gemini'
                ? (getProviderConfig('gemini').model || GEMINI_4_HYDROGEN)
                : id === 'colibri'
                ? (modelVal || 'auto')
                : id === 'companion'
                ? (modelVal || 'auto')
                : modelVal;
        setSavedModels((prev) => ({ ...prev, [id]: savedModelVal }));
    };

    const handleTest = async (id: ProviderId) => {
        setTesting((prev) => ({ ...prev, [id]: true }));
        setTestStatus((prev) => ({ ...prev, [id]: null }));

        try {
            if (id === 'gemini') {
                const hasKey = hasProviderKey('gemini');
                setTestStatus((prev) => ({
                    ...prev,
                    gemini: hasKey
                        ? { ok: true, message: tr("Gemini key active") }
                        : { ok: false, message: tr("Using default env key / none saved") },
                }));
                return;
            }

            const impl = getProvider(id);
            if (!impl) {
                setTestStatus((prev) => ({
                    ...prev,
                    [id]: { ok: false, message: tr("Unavailable") },
                }));
                return;
            }

            const currentCfg = getProviderConfig(id);
            const cfg: ProviderConfig = {
                key: (draftKeys[id] ?? '').trim() || currentCfg.key,
                baseUrl:
                    (draftBaseUrls[id] ?? '').trim() ||
                    currentCfg.baseUrl ||
                    (id === 'colibri' ? COLIBRI_DEFAULT_BASE_URL : undefined),
                model:
                    (draftModels[id] ?? '').trim() ||
                    currentCfg.model ||
                    (id === 'colibri' ? 'auto' : undefined),
            };

            const res = await impl.test(cfg);
            setTestStatus((prev) => ({
                ...prev,
                [id]: {
                    ok: res.ok,
                    message: res.message || (res.ok ? tr("Connected") : tr("Failed")),
                },
            }));
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : tr("Failed");
            setTestStatus((prev) => ({ ...prev, [id]: { ok: false, message: msg } }));
        } finally {
            setTesting((prev) => ({ ...prev, [id]: false }));
        }
    };

    const handleLoadModels = async (id: ProviderId) => {
        setLoadingModels((prev) => ({ ...prev, [id]: true }));
        try {
            const impl = getProvider(id);
            if (!impl?.listModels) return;
            const currentCfg = getProviderConfig(id);
            const cfg: ProviderConfig = {
                key: (draftKeys[id] ?? '').trim() || currentCfg.key,
                baseUrl:
                    (draftBaseUrls[id] ?? '').trim() ||
                    currentCfg.baseUrl ||
                    (id === 'colibri' ? COLIBRI_DEFAULT_BASE_URL : undefined),
                model: (draftModels[id] ?? '').trim() || currentCfg.model,
            };
            const list = await impl.listModels(cfg);
            if (Array.isArray(list)) {
                if (list.length > 0 || id === 'companion') {
                    setAvailableModels((prev) => ({ ...prev, [id]: list }));
                }
                if (list.length > 0) {
                    setTestStatus((prev) => ({ ...prev, [id]: { ok: true, message: `${list.length} models` } }));
                } else if (id === 'companion') {
                    setTestStatus((prev) => ({ ...prev, [id]: { ok: false, message: tr("No on-device models found") } }));
                }
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : tr("Load error");
            setTestStatus((prev) => ({ ...prev, [id]: { ok: false, message: msg } }));
        } finally {
            setLoadingModels((prev) => ({ ...prev, [id]: false }));
        }
    };

    const handleRemove = (id: ProviderId) => {
        setProviderConfig(id, null);
        setDraftKeys((prev) => ({ ...prev, [id]: '' }));
        setDraftBaseUrls((prev) => ({ ...prev, [id]: '' }));
        setDraftModels((prev) => ({ ...prev, [id]: '' }));
        setReplacingKey((prev) => ({ ...prev, [id]: false }));
        setTestStatus((prev) => ({ ...prev, [id]: null }));
        setSavedModels((prev) => ({
            ...prev,
            [id]: id === 'gemini'
                ? GEMINI_4_HYDROGEN
                : id === 'colibri'
                ? 'auto'
                : id === 'companion'
                ? 'auto'
                : '',
        }));
    };

    const configuredProviderIds = listConfigured();
    const otherConfigured = configuredProviderIds.filter((p) => p !== 'gemini');
    const activeChatRoute = routes.chat || { provider: 'gemini' };
    const activeChatProvider = activeChatRoute.provider;
    const companionAvailable = isCompanionAvailable();

    const secondaryJobs: RouteJob[] = ['content', 'translate', 'segmentation'];
    const customOverrideCount = secondaryJobs.filter(
        (j) => (routes[j]?.provider || 'gemini') !== 'gemini'
    ).length;

    const providerList = PROVIDER_INFOS.filter((p) => {
        if (p.id === 'colibri') return false;
        if (p.id === 'companion' && !companionAvailable) return false;
        return true;
    }).sort((a, b) => {
        if (companionAvailable) {
            if (a.id === 'companion') return -1;
            if (b.id === 'companion') return 1;
        }
        return 0;
    });

    const activeSavedModel =
        activeChatProvider === 'gemini'
            ? (savedModels.gemini || GEMINI_4_HYDROGEN)
            : activeChatProvider === 'companion'
            ? (draftModels.companion?.trim() || savedModels.companion || 'auto')
            : activeChatProvider === 'colibri'
            ? (savedModels.colibri || 'auto')
            : (draftModels[activeChatProvider] ?? savedModels[activeChatProvider] ?? '');

    const activeHasKey = configuredKeys[activeChatProvider];
    const activeTestResult = testStatus[activeChatProvider];
    const activeIsTesting = testing[activeChatProvider];
    const activeLoadingModels = loadingModels[activeChatProvider];

    const activeStatusText = activeTestResult
        ? activeTestResult.message
        : activeChatProvider === 'companion'
        ? tr("On-device native bridge")
        : activeChatProvider === 'colibri'
        ? tr("Local / Tailscale engine (see Local tab)")
        : activeHasKey
        ? (activeChatProvider === 'gemini' ? geminiKeyStatus() : tr("API key saved"))
        : tr("No API key saved yet");

    const activeDotState = activeTestResult
        ? (activeTestResult.ok ? 'ok' : 'warn')
        : (activeHasKey || activeChatProvider === 'companion')
        ? 'ok'
        : undefined;

    const fieldRowStyle: React.CSSProperties = {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
    };

    const fieldLabelStyle: React.CSSProperties = {
        flex: '0 0 68px',
        fontSize: 12,
        fontWeight: 500,
        color: 'var(--ss-fg2)',
    };

    return (
        <>
            {/* 1. Active chat — single source of truth */}
            <section className="sk-section">
                <div className="sk-section-head">
                    <span className="sk-eyebrow">{tr("Active chat")}</span>
                    <span className="sk-badge" data-tone={activeDotState === 'ok' ? 'ok' : undefined}>
                        {SHORT_NAMES[activeChatProvider] || activeChatProvider}
                    </span>
                </div>
                <div className="sk-group">
                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Provider")}</span>
                        </div>
                        <div className="sk-row-value">
                            <div className="sk-field" style={{ flex: '0 0 auto', minWidth: 164 }}>
                                <select
                                    value={activeChatProvider}
                                    onChange={(e) => {
                                        const nextProv = e.target.value as ProviderId;
                                        if (nextProv === 'gemini') {
                                            setRoute('chat', null);
                                        } else {
                                            setRoute('chat', { provider: nextProv });
                                        }
                                    }}
                                    aria-label={tr("Active chat provider")}
                                >
                                    <option value="gemini">Gemini</option>
                                    {companionAvailable && (
                                        <option value="companion">{tr("iOS On-Device")}</option>
                                    )}
                                    <option value="colibri">Colibrì MoE</option>
                                    {otherConfigured
                                        .filter((p) => p !== 'colibri' && p !== 'companion')
                                        .map((pId) => (
                                            <option key={pId} value={pId}>
                                                {SHORT_NAMES[pId] || pId}
                                            </option>
                                        ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Model")}</span>
                        </div>
                        <div className="sk-row-value" style={{ flex: '1 1 200px' }}>
                            <div className="sk-field" style={{ flex: '1 1 160px', maxWidth: 260 }}>
                                {activeChatProvider === 'companion' ? (
                                    <select
                                        value={activeSavedModel || 'auto'}
                                        onChange={(e) => {
                                            const nextVal = e.target.value;
                                            setDraftModels((prev) => ({ ...prev, companion: nextVal }));
                                            setProviderConfig('companion', {
                                                model: nextVal === 'auto' ? '' : nextVal,
                                            });
                                            setSavedModels((prev) => ({ ...prev, companion: nextVal }));
                                            setRoute('chat', { provider: 'companion' });
                                        }}
                                        aria-label={tr("Active chat model")}
                                        className="sk-mono"
                                    >
                                        <option value="auto">{tr("Auto (best on-device)")}</option>
                                        {(availableModels.companion || [])
                                            .filter((mItem) => mItem !== 'auto' && !/qwen2\.5-1\.5b|gemma-2-2b/i.test(mItem))
                                            .map((mItem) => (
                                                <option key={mItem} value={mItem}>
                                                    {mItem}
                                                </option>
                                            ))}
                                    </select>
                                ) : activeChatProvider === 'gemini' ? (
                                    <select
                                        value={savedModels.gemini || GEMINI_4_HYDROGEN}
                                        onChange={(e) => {
                                            const nextVal = e.target.value;
                                            setDraftModels((prev) => ({ ...prev, gemini: nextVal }));
                                            setProviderConfig('gemini', { model: nextVal });
                                            setSavedModels((prev) => ({ ...prev, gemini: nextVal }));
                                        }}
                                        aria-label={tr("Active chat model")}
                                        className="sk-mono"
                                    >
                                        {GEMINI_SELECTABLE_MODELS.map((mItem) => (
                                            <option key={mItem} value={mItem}>
                                                {mItem}
                                            </option>
                                        ))}
                                    </select>
                                ) : activeChatProvider === 'colibri' ? (
                                    <select
                                        value={savedModels.colibri || 'auto'}
                                        onChange={(e) => {
                                            const nextVal = e.target.value;
                                            setDraftModels((prev) => ({ ...prev, colibri: nextVal }));
                                            setProviderConfig('colibri', { model: nextVal });
                                            setSavedModels((prev) => ({ ...prev, colibri: nextVal }));
                                            setRoute('chat', { provider: 'colibri', model: nextVal });
                                        }}
                                        aria-label={tr("Active chat model")}
                                        className="sk-mono"
                                    >
                                        <option value="auto">{tr("Auto (Task / MoE)")}</option>
                                        {COLIBRI_MODELS.filter((mItem) => mItem !== 'auto').map((mItem) => (
                                            <option key={mItem} value={mItem}>
                                                {mItem}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <>
                                        <input
                                            list={`ap-active-${activeChatProvider}`}
                                            value={draftModels[activeChatProvider] ?? ''}
                                            onChange={(e) =>
                                                setDraftModels((prev) => ({
                                                    ...prev,
                                                    [activeChatProvider]: e.target.value,
                                                }))
                                            }
                                            onBlur={() => handleSave(activeChatProvider)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    handleSave(activeChatProvider);
                                                }
                                            }}
                                            placeholder={tr("Model ID")}
                                            aria-label={tr("Active chat model")}
                                            className="sk-mono"
                                        />
                                        <datalist id={`ap-active-${activeChatProvider}`}>
                                            {(availableModels[activeChatProvider] || []).map((mItem) => (
                                                <option key={mItem} value={mItem} label={mItem} />
                                            ))}
                                        </datalist>
                                    </>
                                )}
                                {activeChatProvider === 'companion' && (
                                    <button
                                        type="button"
                                        onClick={() => handleLoadModels('companion')}
                                        disabled={activeLoadingModels}
                                        title={tr("Refresh models")}
                                        aria-label={tr("Refresh models")}
                                        className="sk-btn"
                                        data-variant="plain"
                                        data-icon-only
                                        style={{ width: 22, height: 22 }}
                                    >
                                        <RefreshCw
                                            size={12}
                                            className={activeLoadingModels ? 'animate-spin' : undefined}
                                        />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="sk-row">
                        <span className="sk-dot" data-state={activeDotState} />
                        <div className="sk-row-label">
                            <span
                                className="sk-row-sub"
                                style={{
                                    color: activeTestResult
                                        ? (activeTestResult.ok ? 'var(--ss-ok)' : 'var(--ss-warn)')
                                        : 'var(--ss-fg2)',
                                }}
                                title={activeStatusText}
                            >
                                {activeStatusText}
                            </span>
                        </div>
                        <div className="sk-row-value">
                            <button
                                type="button"
                                onClick={() => handleTest(activeChatProvider)}
                                disabled={activeIsTesting}
                                className="sk-btn"
                            >
                                {activeIsTesting ? '…' : tr("Test")}
                            </button>
                        </div>
                    </div>
                </div>
            </section>

            {/* 2. Clean Providers list — one status badge per row, model on subtitle line */}
            <section className="sk-section">
                <div className="sk-section-head">
                    <span className="sk-eyebrow">{tr("Providers")}</span>
                    <span className="sk-footnote" style={{ padding: 0 }}>
                        {tr("Tap to configure keys")}
                    </span>
                </div>
                <div className="sk-group">
                    {providerList.map((p, idx) => {
                        const isSelected = selectedProvider === p.id;
                        const isLast = idx === providerList.length - 1;
                        const hasKey = configuredKeys[p.id];
                        const isKeylessAvailable =
                            (p.id === 'companion' && hasProviderKey('companion')) ||
                            (p.id === 'compat' && hasProviderKey('compat') && !draftKeys[p.id]);
                        const isOk = Boolean(hasKey || isKeylessAvailable);
                        const isActiveForChat = activeChatProvider === p.id;

                        const savedModel = savedModels[p.id];
                        const modelDraft = draftModels[p.id] ?? '';

                        const isReplacing = replacingKey[p.id];
                        const keyDraft = draftKeys[p.id] ?? '';
                        const baseUrlDraft = draftBaseUrls[p.id] ?? '';
                        const isTesting = testing[p.id];
                        const isLoadingMods = loadingModels[p.id];
                        const testResult = testStatus[p.id];
                        const models = availableModels[p.id] || [];

                        const badgeText = isActiveForChat
                            ? tr("Active")
                            : p.id === 'companion'
                            ? tr("On device")
                            : hasKey
                            ? tr("Ready")
                            : tr("Not set");
                        const badgeTone = isActiveForChat
                            ? 'accent'
                            : isOk
                            ? 'ok'
                            : undefined;

                        return (
                            <React.Fragment key={p.id}>
                                <button
                                    type="button"
                                    className="sk-row sk-row-button"
                                    aria-expanded={isSelected}
                                    onClick={() =>
                                        setSelectedProvider((prev) => (prev === p.id ? null : p.id))
                                    }
                                >
                                    <span
                                        className="sk-dot"
                                        data-state={isOk ? 'ok' : undefined}
                                    />
                                    <span className="sk-row-label">
                                        <span className="sk-row-title">
                                            {SHORT_NAMES[p.id] || p.label}
                                        </span>
                                        <span className={`sk-row-sub${savedModel ? ' sk-mono' : ''}`}>
                                            {savedModel || (p.id === 'companion' ? tr("Auto (best on-device)") : tr("No model set"))}
                                        </span>
                                    </span>
                                    <span className="sk-row-value">
                                        <span className="sk-badge" data-tone={badgeTone}>
                                            {badgeText}
                                        </span>
                                        <ChevronRight
                                            size={14}
                                            className="sk-chevron"
                                            style={{
                                                transform: isSelected ? 'rotate(90deg)' : undefined,
                                            }}
                                        />
                                    </span>
                                </button>

                                {isSelected && (
                                    <div
                                        className="sk-row-editor"
                                        style={{
                                            flexDirection: 'column',
                                            alignItems: 'stretch',
                                            gap: 10,
                                            borderBottom: isLast ? undefined : '1px solid var(--ss-sep)',
                                        }}
                                    >
                                        {/* API key row */}
                                        <div style={fieldRowStyle}>
                                            <span style={fieldLabelStyle}>{tr("API key")}</span>
                                            {p.id === 'companion' ? (
                                                <div className="sk-field sk-mono" style={{ flex: '1 1 180px' }}>
                                                    <Check
                                                        size={12}
                                                        style={{ color: 'var(--ss-ok)', flex: 'none' }}
                                                    />
                                                    <span className="sk-truncate">
                                                        {tr("iOS A17 Native Bridge")}
                                                    </span>
                                                </div>
                                            ) : hasKey && !isReplacing ? (
                                                <div className="sk-field" style={{ flex: '1 1 180px' }}>
                                                    <span
                                                        className="sk-mono sk-truncate"
                                                        style={{
                                                            flex: '1 1 auto',
                                                            color: 'var(--ss-ok)',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: 6,
                                                        }}
                                                    >
                                                        <Check size={12} style={{ flex: 'none' }} />
                                                        <span className="sk-truncate">
                                                            {p.id === 'gemini' ? geminiKeyStatus() : '••••••••'}
                                                        </span>
                                                    </span>
                                                    <button
                                                        type="button"
                                                        className="sk-btn"
                                                        data-variant="plain"
                                                        style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                                                        onClick={() =>
                                                            setReplacingKey((prev) => ({
                                                                ...prev,
                                                                [p.id]: true,
                                                            }))
                                                        }
                                                    >
                                                        {tr("Change")}
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="sk-field" style={{ flex: '1 1 180px' }}>
                                                    <input
                                                        type="password"
                                                        autoComplete="off"
                                                        placeholder={
                                                            p.id === 'gemini'
                                                                ? `${geminiKeyStatus()} - ${p.keyHint || tr("API key")}`
                                                                : (p.keyHint || tr("API key"))
                                                        }
                                                        value={keyDraft}
                                                        onChange={(e) =>
                                                            setDraftKeys((prev) => ({
                                                                ...prev,
                                                                [p.id]: e.target.value,
                                                            }))
                                                        }
                                                        aria-label={tr("API key")}
                                                    />
                                                    {isReplacing && (
                                                        <button
                                                            type="button"
                                                            className="sk-btn"
                                                            data-variant="plain"
                                                            data-icon-only
                                                            style={{ width: 20, height: 20 }}
                                                            onClick={() =>
                                                                setReplacingKey((prev) => ({
                                                                    ...prev,
                                                                    [p.id]: false,
                                                                }))
                                                            }
                                                            aria-label={tr("Cancel")}
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {/* Base URL row (Compat / needsBaseUrl) */}
                                        {p.needsBaseUrl && (
                                            <div style={fieldRowStyle}>
                                                <span style={fieldLabelStyle}>{tr("Base URL")}</span>
                                                <div className="sk-field" style={{ flex: '1 1 180px' }}>
                                                    <input
                                                        type="url"
                                                        value={baseUrlDraft}
                                                        onChange={(e) =>
                                                            setDraftBaseUrls((prev) => ({
                                                                ...prev,
                                                                [p.id]: e.target.value,
                                                            }))
                                                        }
                                                        placeholder={
                                                            p.defaultBaseUrl || 'http://localhost:11434/v1'
                                                        }
                                                        aria-label={tr("Base URL")}
                                                        className="sk-mono"
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        {/* Model row */}
                                        <div style={fieldRowStyle}>
                                            <span style={fieldLabelStyle}>{tr("Model")}</span>
                                            <div className="sk-field" style={{ flex: '1 1 180px' }}>
                                                {p.id === 'companion' ? (
                                                    <select
                                                        value={modelDraft.trim() || 'auto'}
                                                        onChange={(e) => {
                                                            const nextVal = e.target.value;
                                                            setDraftModels((prev) => ({
                                                                ...prev,
                                                                companion: nextVal,
                                                            }));
                                                            setProviderConfig('companion', {
                                                                model: nextVal === 'auto' ? '' : nextVal,
                                                            });
                                                            setSavedModels((prev) => ({
                                                                ...prev,
                                                                companion: nextVal,
                                                            }));
                                                            if (routes.chat?.provider === 'companion') {
                                                                setRoute('chat', { provider: 'companion' });
                                                            }
                                                        }}
                                                        aria-label={tr("Model ID")}
                                                        className="sk-mono"
                                                    >
                                                        <option value="auto">{tr("Auto (best on-device)")}</option>
                                                        {modelDraft.trim() &&
                                                            modelDraft.trim() !== 'auto' &&
                                                            !models.includes(modelDraft.trim()) && (
                                                                <option value={modelDraft.trim()}>
                                                                    {modelDraft.trim()}
                                                                </option>
                                                            )}
                                                        {models
                                                            .filter((mItem) => mItem !== 'auto')
                                                            .map((mItem) => (
                                                                <option key={mItem} value={mItem}>
                                                                    {mItem}
                                                                </option>
                                                            ))}
                                                    </select>
                                                ) : (
                                                    <>
                                                        <input
                                                            list={`ap-models-${p.id}`}
                                                            value={modelDraft}
                                                            onChange={(e) =>
                                                                setDraftModels((prev) => ({
                                                                    ...prev,
                                                                    [p.id]: e.target.value,
                                                                }))
                                                            }
                                                            placeholder={
                                                                p.id === 'gemini'
                                                                    ? tr("gemini-4-hydrogen (Auto)")
                                                                    : tr("Model ID")
                                                            }
                                                            aria-label={tr("Model ID")}
                                                            className="sk-mono"
                                                        />
                                                        <datalist id={`ap-models-${p.id}`}>
                                                            {models.map((mItem) => (
                                                                <option
                                                                    key={mItem}
                                                                    value={mItem}
                                                                    label={mItem}
                                                                />
                                                            ))}
                                                        </datalist>
                                                    </>
                                                )}
                                                {getProvider(p.id)?.listModels && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleLoadModels(p.id)}
                                                        disabled={isLoadingMods}
                                                        title={tr("Fetch models")}
                                                        aria-label={tr("Fetch models")}
                                                        className="sk-btn"
                                                        data-variant="plain"
                                                        data-icon-only
                                                        style={{ width: 22, height: 22 }}
                                                    >
                                                        <RefreshCw
                                                            size={12}
                                                            className={
                                                                isLoadingMods ? 'animate-spin' : undefined
                                                            }
                                                        />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Bottom action bar */}
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                flexWrap: 'wrap',
                                                gap: 8,
                                                paddingTop: 2,
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleSave(p.id)}
                                                    className="sk-btn"
                                                    data-variant="primary"
                                                >
                                                    {tr("Save")}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleTest(p.id)}
                                                    disabled={isTesting}
                                                    className="sk-btn"
                                                >
                                                    {isTesting ? '…' : tr("Test")}
                                                </button>
                                            </div>

                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                {p.docsUrl && (
                                                    <a
                                                        href={p.docsUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="sk-btn"
                                                        data-variant="plain"
                                                    >
                                                        <span>{tr("Get key")}</span>
                                                        <ExternalLink size={11} />
                                                    </a>
                                                )}
                                                {hasKey && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemove(p.id)}
                                                        className="sk-btn"
                                                        data-variant="danger"
                                                        data-icon-only
                                                        aria-label={tr("Delete key")}
                                                        title={tr("Delete key")}
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Test Status Feedback */}
                                        {testResult && (
                                            <div
                                                className="sk-footnote"
                                                role="status"
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: 6,
                                                    padding: 0,
                                                    color: testResult.ok
                                                        ? 'var(--ss-ok)'
                                                        : 'var(--ss-warn)',
                                                }}
                                            >
                                                {testResult.ok ? (
                                                    <Check size={12} style={{ flex: 'none' }} />
                                                ) : (
                                                    <AlertCircle size={12} style={{ flex: 'none' }} />
                                                )}
                                                <span className="sk-truncate">
                                                    {testResult.message}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </React.Fragment>
                        );
                    })}
                </div>
            </section>

            {/* 3. Advanced task overrides — collapsed by default */}
            {isDevOrAdmin && (
                <section className="sk-section">
                    <div className="sk-group">
                        <details className="sk-disclosure">
                            <summary className="sk-row">
                                <span className="sk-row-label">
                                    <span className="sk-row-title">{tr("Advanced routing")}</span>
                                    <span className="sk-row-sub">
                                        {tr("Content, Translate, Segmentation overrides")}
                                    </span>
                                </span>
                                <span className="sk-row-value">
                                    <span
                                        className="sk-badge"
                                        data-tone={customOverrideCount > 0 ? 'accent' : undefined}
                                    >
                                        {customOverrideCount > 0
                                            ? `${customOverrideCount} ${tr("custom")}`
                                            : tr("Default")}
                                    </span>
                                    <ChevronRight size={14} className="sk-chevron" />
                                </span>
                            </summary>

                            {secondaryJobs.map((job) => {
                                const currentRoute = routes[job] || { provider: 'gemini' };
                                const meta = JOB_META[job] || { label: job, tag: '' };

                                return (
                                    <div key={job} className="sk-row">
                                        <div className="sk-row-label">
                                            <span className="sk-row-title">{tr(meta.label)}</span>
                                            {meta.tag && (
                                                <span className="sk-row-sub">{tr(meta.tag)}</span>
                                            )}
                                        </div>
                                        <div className="sk-row-value">
                                            <div
                                                className="sk-field"
                                                style={{ flex: '0 0 auto', minWidth: 140 }}
                                            >
                                                <select
                                                    value={currentRoute.provider}
                                                    onChange={(e) => {
                                                        const nextProv = e.target.value as ProviderId;
                                                        if (nextProv === 'gemini') {
                                                            setRoute(job, null);
                                                        } else {
                                                            setRoute(job, { provider: nextProv });
                                                        }
                                                    }}
                                                    aria-label={tr(meta.label)}
                                                >
                                                    <option value="gemini">Gemini</option>
                                                    {providerAllowedForJob('colibri', job) && (
                                                        <option value="colibri">Colibrì MoE</option>
                                                    )}
                                                    {providerAllowedForJob('companion', job) && (
                                                        <option value="companion">iOS A17</option>
                                                    )}
                                                    {otherConfigured
                                                        .filter((p) => p !== 'colibri' && p !== 'companion')
                                                        .map((pId) => (
                                                            <option key={pId} value={pId}>
                                                                {SHORT_NAMES[pId] || pId}
                                                            </option>
                                                        ))}
                                                </select>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </details>
                    </div>
                </section>
            )}
        </>
    );
};
