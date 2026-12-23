import React, { useState, useEffect, useCallback } from 'react';
import { useAtom } from 'jotai';
import { themeAtom, userAtom } from '../../lib/atoms';
import { tr } from '../../lib/i18n';
import {
    RefreshCw,
    Laptop,
    Network,
    ChevronRight,
    X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { colibriProvider, isColibriAvailable, COLIBRI_DEFAULT_BASE_URL, COLIBRI_TAILSCALE_URL } from '../../lib/ai/providers/colibri';
import { COLIBRI_MODELS, COLIBRI_MODEL_SPECS } from '../../lib/ai/models';
import {
    getProviderConfig,
    setProviderConfig,
    AI_CONFIG_EVENT,
} from '../../lib/ai/providerKeys';
import { getRoute, setRoute } from '../../lib/ai/routing';
import { getSegLocal, setSegLocal, segServiceHealth, SEG_LOCAL_EVENT, type SegLocalSwitch } from '../../lib/ai/providers/segService';
import { CloudVisionSettingsCard } from './CloudVisionSettingsCard';
import type { ProviderConfig } from '../../lib/ai/providers/types';
import {
    MESH_NODES,
    pingMeshNode,
} from '../../lib/network/localMeshMap';

interface TestStatus {
    ok: boolean;
    message: string;
}

type ConnectionMode = 'localhost' | 'tailscale';

interface TransportModeItem {
    id: ConnectionMode;
    label: string;
    fullName: string;
    icon: LucideIcon;
}

function detectDefaultUrl(): string {
    return COLIBRI_DEFAULT_BASE_URL;
}

function resolveMode(url: string): ConnectionMode {
    return url.replace(/\/+$/, '') === COLIBRI_TAILSCALE_URL ? 'tailscale' : 'localhost';
}

export const ColibriSettingsCard: React.FC<{ showVision?: boolean }> = ({ showVision = true }) => {
    const [theme] = useAtom(themeAtom);
    const [user] = useAtom(userAtom);
    const isDevOrAdmin = user?.role === 'Developer' || user?.role === 'Admin';

    const [endpoint, setEndpoint] = useState<string>(() => {
        return getProviderConfig('colibri').baseUrl || detectDefaultUrl();
    });
    const [model, setModel] = useState<string>(() => {
        return getProviderConfig('colibri').model || 'auto';
    });

    const [isChanActive, setIsChanActive] = useState<boolean>(() => {
        return getRoute('chat').provider === 'colibri';
    });

    const [onlineStatus, setOnlineStatus] = useState<boolean | null>(null);
    const [telemetry, setTelemetry] = useState<string | null>(null);
    const [isTesting, setIsTesting] = useState<boolean>(false);
    const [testResult, setTestResult] = useState<TestStatus | null>(null);

    const [relayDrawerOpen, setRelayDrawerOpen] = useState<boolean>(false);

    const [nodePings, setNodePings] = useState<
        Record<string, { ok: boolean; latencyMs: number; status: string }>
    >({});
    const [pingingNodes, setPingingNodes] = useState<boolean>(false);

    const [activeMode, setActiveMode] = useState<ConnectionMode>(() => resolveMode(endpoint));

    const refreshConfig = useCallback(() => {
        const cfg = getProviderConfig('colibri');
        const ep = cfg.baseUrl || detectDefaultUrl();
        setEndpoint(ep);
        setActiveMode(resolveMode(ep));
        setModel(cfg.model || 'auto');
        setIsChanActive(getRoute('chat').provider === 'colibri');
    }, []);

    const pingDaemon = useCallback(async (targetUrl: string) => {
        try {
            const ok = await isColibriAvailable(targetUrl);
            setOnlineStatus(ok);
            if (ok) {
                const res = await fetch(`${targetUrl.replace(/\/+$/, '')}/health`, {
                    headers: { Accept: 'application/json' },
                }).catch(() => null);
                if (res && res.ok) {
                    const data = await res.json().catch(() => ({}));
                    if (data.telemetry?.nvmeReadMBps) {
                        const tps = data.telemetry.tokensPerSecond;
                        setTelemetry(
                            typeof tps === 'number' && tps > 0
                                ? `${data.telemetry.nvmeReadMBps} MB/s • ${tps} t/s`
                                : `${data.telemetry.nvmeReadMBps} MB/s`
                        );
                    } else if (data.relayGateway?.active) {
                        setTelemetry(`Relay ${data.relayGateway.upstreamHost}`);
                    } else {
                        setTelemetry('NVMe Direct');
                    }
                } else {
                    setTelemetry('NVMe Ready');
                }
            } else {
                setTelemetry(null);
            }
        } catch {
            setOnlineStatus(false);
            setTelemetry(null);
        }
    }, []);

    const [segSwitch, setSegSwitch] = useState<SegLocalSwitch>(getSegLocal);
    const [segState, setSegState] = useState<'ok' | 'warn' | 'error'>('warn');
    const refreshSeg = useCallback(async () => {
        const h = await segServiceHealth(true);
        setSegState(!h ? 'error' : h.models.birefnet && h.models.sam2 ? 'ok' : 'warn');
    }, []);
    useEffect(() => {
        void refreshSeg();
        const sync = () => setSegSwitch(getSegLocal());
        window.addEventListener(SEG_LOCAL_EVENT, sync);
        return () => window.removeEventListener(SEG_LOCAL_EVENT, sync);
    }, [refreshSeg]);

    const handlePingAllNodes = useCallback(async () => {
        setPingingNodes(true);
        const results: Record<string, { ok: boolean; latencyMs: number; status: string }> = {};
        for (const node of MESH_NODES) {
            results[node.id] = await pingMeshNode(node);
        }
        setNodePings(results);
        setPingingNodes(false);
    }, []);

    // Load the saved config on open and when another screen changes it. This used to depend on `endpoint`,
    // so every keystroke in the Custom field reloaded the saved URL over the typed one and flipped the mode back.
    useEffect(() => {
        refreshConfig();
        window.addEventListener(AI_CONFIG_EVENT, refreshConfig);
        return () => {
            window.removeEventListener(AI_CONFIG_EVENT, refreshConfig);
        };
    }, [refreshConfig]);

    // Ping the address being edited, after typing pauses
    useEffect(() => {
        const t = setTimeout(() => pingDaemon(endpoint), 600);
        return () => clearTimeout(t);
    }, [pingDaemon, endpoint]);

    const handleSave = (newEndpoint?: string, newModel?: string) => {
        const ep = (newEndpoint ?? endpoint).trim() || detectDefaultUrl();
        const mod = (newModel ?? model).trim() || 'auto';
        const patch: Partial<ProviderConfig> = {
            baseUrl: ep,
            model: mod,
        };
        setProviderConfig('colibri', patch);
        pingDaemon(ep);
    };

    const handleSelectMode = (mode: ConnectionMode) => {
        const newUrl = mode === 'tailscale' ? COLIBRI_TAILSCALE_URL : COLIBRI_DEFAULT_BASE_URL;
        setActiveMode(mode);
        setEndpoint(newUrl);
        handleSave(newUrl, undefined);
    };

    const handleToggleChanChat = (active: boolean) => {
        setIsChanActive(active);
        if (active) {
            setRoute('chat', { provider: 'colibri', model: model || 'auto' });
        } else {
            setRoute('chat', null);
        }
    };

    const handleTestConnection = async () => {
        setIsTesting(true);
        setTestResult(null);
        try {
            const cfg: ProviderConfig = {
                key: '',
                baseUrl: endpoint.trim() || detectDefaultUrl(),
                model: model || 'auto',
            };
            const res = await colibriProvider.test(cfg);
            setTestResult(res);
            setOnlineStatus(res.ok);
            if (res.ok) {
                pingDaemon(cfg.baseUrl || detectDefaultUrl());
            }
        } catch (err: any) {
            setTestResult({
                ok: false,
                message: err?.message || tr("Unreachable"),
            });
            setOnlineStatus(false);
        } finally {
            setIsTesting(false);
        }
    };

    const transportModes: TransportModeItem[] = [
        { id: 'localhost', label: tr("Local"), fullName: tr("This PC (127.0.0.1:8000)"), icon: Laptop },
        { id: 'tailscale', label: tr("Tailscale"), fullName: tr("Tailscale (g7.tail2a809e.ts.net)"), icon: Network },
    ];

    return (
        <>
            <section className="sk-section" data-theme={theme}>
                {/* Section head with eyebrow and Ping action */}
                <div className="sk-section-head">
                    <span className="sk-eyebrow">{tr("Local engine")}</span>
                    <button
                        type="button"
                        onClick={handleTestConnection}
                        disabled={isTesting}
                        className="sk-btn"
                        aria-label={tr("Ping")}
                    >
                        <RefreshCw size={12} className={isTesting ? 'animate-spin' : ''} />
                        <span>{tr("Ping")}</span>
                    </button>
                </div>

                <div className="sk-group">
                    {/* Row 1: Colibrì status dot + telemetry subtitle + explicit chat action */}
                    <div className="sk-row">
                        <span
                            className="sk-dot"
                            data-state={
                                isTesting || onlineStatus === null
                                    ? 'warn'
                                    : onlineStatus
                                    ? 'ok'
                                    : 'error'
                            }
                        />
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Colibri MoE")}</span>
                            <span
                                className="sk-row-sub"
                                style={{ fontVariantNumeric: 'tabular-nums' }}
                            >
                                {isTesting
                                    ? tr("Connecting")
                                    : onlineStatus === true
                                    ? telemetry || tr("Online")
                                    : onlineStatus === false
                                    ? tr("Offline")
                                    : tr("Standby")}
                            </span>
                        </div>
                        <div className="sk-row-value">
                            {isChanActive ? (
                                <button
                                    type="button"
                                    onClick={() => handleToggleChanChat(false)}
                                    className="sk-btn"
                                    title={tr("Switch back to Gemini")}
                                >
                                    <span className="sk-dot" data-state="ok" />
                                    <span>{tr("Active for chat")}</span>
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => handleToggleChanChat(true)}
                                    className="sk-btn"
                                >
                                    {tr("Use for chat")}
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Row 2 (conditional): Ping connection result row */}
                    {testResult && (
                        <div className="sk-row" role="status">
                            <span
                                className="sk-dot"
                                data-state={testResult.ok ? 'ok' : 'error'}
                            />
                            <div className="sk-row-label">
                                <span className="sk-row-title">
                                    {testResult.ok ? tr("Connected") : tr("Connection failed")}
                                </span>
                                <span className="sk-row-sub" title={testResult.message}>
                                    {testResult.message}
                                </span>
                            </div>
                            <div className="sk-row-value">
                                <button
                                    type="button"
                                    onClick={() => setTestResult(null)}
                                    className="sk-btn"
                                    data-icon-only=""
                                    aria-label={tr("Dismiss")}
                                >
                                    <X size={12} />
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Row 3: Link transport mode radiogroup */}
                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Link")}</span>
                        </div>
                        <div className="sk-row-value">
                            <div className="sk-seg" role="radiogroup" aria-label={tr("Transport mode")}>
                                {transportModes.map((item) => {
                                    const Icon = item.icon;
                                    const isChecked = activeMode === item.id;
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            role="radio"
                                            aria-checked={isChecked}
                                            aria-label={item.fullName}
                                            title={item.fullName}
                                            onClick={() => handleSelectMode(item.id)}
                                            className="sk-seg-btn"
                                        >
                                            <Icon size={13} />
                                            <span className="sk-seg-label">{item.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Row 4: Model selector */}
                    <div className="sk-row">
                        <div className="sk-row-label">
                            <span className="sk-row-title">{tr("Model")}</span>
                        </div>
                        <div className="sk-row-value">
                            <div className="sk-field" style={{ flex: '0 1 220px' }}>
                                <select
                                    value={model}
                                    onChange={(e) => {
                                        const newModel = e.target.value;
                                        setModel(newModel);
                                        handleSave(undefined, newModel);
                                        if (isChanActive) {
                                            setRoute('chat', { provider: 'colibri', model: newModel });
                                        }
                                    }}
                                    aria-label={tr("Model")}
                                    className="sk-mono"
                                >
                                    <option value="auto">{tr("Auto (Task / MoE Routing)")}</option>
                                    {COLIBRI_MODELS.filter((id) => id !== 'auto').map((id) => (
                                        <option key={id} value={id}>{COLIBRI_MODEL_SPECS[id].name}</option>
                                    ))}
                                    {model !== 'auto' && !(COLIBRI_MODELS as readonly string[]).includes(model) && (
                                        <option value={model}>{model}</option>
                                    )}
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Row 5: Local segmentation service (SAM 2) — shown here only when showVision is true */}
                    {showVision && (
                        <div className="sk-row">
                            <span className="sk-dot" data-state={segState} />
                            <div className="sk-row-label">
                                <span className="sk-row-title">{tr("Local segmentation (SAM 2)")}</span>
                                <span className="sk-row-sub">
                                    {segState === 'ok' ? tr("Ready") : segState === 'warn' ? tr("Loading") : tr("Offline")}
                                </span>
                            </div>
                            <div className="sk-row-value">
                                <div className="sk-seg" role="radiogroup" aria-label={tr("Local segmentation (SAM 2)")}>
                                    {(['auto', 'off'] as const).map((v) => (
                                        <button
                                            key={v}
                                            type="button"
                                            role="radio"
                                            aria-checked={segSwitch === v}
                                            onClick={() => { setSegLocal(v); setSegSwitch(v); void refreshSeg(); }}
                                            className="sk-seg-btn"
                                        >
                                            <span className="sk-seg-label">{v === 'auto' ? tr("Auto") : tr("Off")}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Row 6 (Dev/Admin): Collapsed Mesh nodes disclosure */}
                    {isDevOrAdmin && (
                        <details
                            className="sk-disclosure"
                            open={relayDrawerOpen}
                            onToggle={(e) => {
                                const isOpen = e.currentTarget.open;
                                setRelayDrawerOpen(isOpen);
                                if (isOpen) {
                                    void handlePingAllNodes();
                                }
                            }}
                        >
                            <summary className="sk-row">
                                <span className="sk-row-label">
                                    <span className="sk-row-title">{tr("Mesh nodes")}</span>
                                </span>
                                <span className="sk-row-value">
                                    <span
                                        className="sk-badge sk-mono"
                                        style={{ fontVariantNumeric: 'tabular-nums' }}
                                    >
                                        {MESH_NODES.length}
                                    </span>
                                    <ChevronRight size={14} className="sk-chevron" />
                                </span>
                            </summary>

                            <div className="sk-row">
                                <div className="sk-row-label">
                                    <span className="sk-row-sub">{tr("Mesh nodes")}</span>
                                </div>
                                <div className="sk-row-value">
                                    <button
                                        type="button"
                                        onClick={handlePingAllNodes}
                                        disabled={pingingNodes}
                                        className="sk-btn"
                                        aria-label={tr("Ping mesh nodes")}
                                    >
                                        <RefreshCw size={12} className={pingingNodes ? 'animate-spin' : ''} />
                                        <span>{tr("Ping nodes")}</span>
                                    </button>
                                </div>
                            </div>

                            {MESH_NODES.map((node) => {
                                const ping = nodePings[node.id];
                                const dotState = ping === undefined ? 'warn' : ping.ok ? 'ok' : 'error';
                                return (
                                    <div key={node.id} className="sk-row">
                                        <span className="sk-dot" data-state={dotState} />
                                        <div className="sk-row-label">
                                            <span className="sk-row-title">{node.name}</span>
                                            <span className="sk-row-sub sk-mono">{node.ip}:{node.colibriPort}</span>
                                        </div>
                                        <div className="sk-row-value">
                                            {ping ? (
                                                <span className="sk-mono">
                                                    {ping.ok ? `${ping.latencyMs} ms` : ping.status}
                                                </span>
                                            ) : (
                                                <span className="sk-row-sub sk-mono">:{node.colibriPort}</span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </details>
                    )}
                </div>
            </section>

            {showVision && <CloudVisionSettingsCard />}
        </>
    );
};
