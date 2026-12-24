import React, { useState, useEffect, useCallback } from 'react';
import { useAtom } from 'jotai';
import { X } from 'lucide-react';
import { Drawer, Field, Input, Key } from '../../../components/ui';
import { localStatusOpenAtom } from '../../../lib/atoms';
import {
    ONYX_MESH_TOPOLOGY,
    MESH_NODES,
    MESH_NODES_EVENT,
    getMeshNodeConfigs,
    isMeshNodeConfigured,
    pingMeshNode,
    saveMeshNodeConfigs,
    type MeshNodeConfig,
    type MeshNodeId,
    type MeshNodeRole,
} from '../../../lib/network/localMeshMap';
import { getColibriStatus, type ColibriStatus } from '../../../lib/ai/providers/colibri';
import { getProviderConfig, AI_CONFIG_EVENT } from '../../../lib/ai/providerKeys';
import { tr, trf } from '../../../lib/i18n';
import '../localAi.css';

type Ping = Awaited<ReturnType<typeof pingMeshNode>>;

export interface LayaStatus {
    ok: boolean;
    latencyMs?: number;
    modelId?: string;
    baseUrl: string;
    message?: string;
}

export async function probeLayaStatus(timeoutMs = 2000): Promise<LayaStatus> {
    const baseUrl = 'http://127.0.0.1:8001';
    const start = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(`${baseUrl}/health`, { method: 'GET', signal: controller.signal });
        const latencyMs = Math.round(performance.now() - start);
        if (res.ok) {
            const data = await res.json().catch(() => ({}));
            return { ok: true, latencyMs, baseUrl, modelId: data.model || data.modelId, message: tr('Online') };
        }
        return { ok: false, baseUrl, message: tr('Offline') };
    } catch {
        return { ok: false, baseUrl, message: tr('Offline') };
    } finally {
        clearTimeout(timer);
    }
}

const ROLE_ROWS: Array<{ role: MeshNodeRole; id: MeshNodeId; label: string }> = [
    { role: 'primary_host', id: 'g7', label: 'Colibrì host' },
    { role: 'relay_node', id: 'second_laptop', label: 'Relay node' },
    { role: 'mobile_client', id: 'phone', label: 'Mobile client' },
];

/** One model or node: dot and name, what is known about it, then its state and latency. */
const StatusRow: React.FC<{ on?: boolean; name: string; lines: Array<string | false | undefined>; state?: string; ms?: number }> = ({ on, name, lines, state, ms }) => (
    <li>
        <div className="gb-row">
            <span className="gb-dot" data-on={on ? 'yes' : undefined} aria-hidden="true" />
            <span className="gb-row__main">
                <b>{name}</b>
                {lines.filter(Boolean).map((line, i) => <span key={i} className="gb-dim gb-num">{line}</span>)}
            </span>
            <span className="gb-row__end">
                <span className="fleet-state">{state}</span>
                {ms !== undefined && <span>{ms} ms</span>}
            </span>
        </div>
    </li>
);

/** Small form for the mesh list. The list lives in this browser only (localStorage); nothing is sent anywhere. */
const MeshNodeEditor: React.FC<{ onSaved: () => void }> = ({ onSaved }) => {
    const [rows, setRows] = useState<Record<MeshNodeRole, { name: string; ip: string; port: string }>>(() => {
        const saved = getMeshNodeConfigs();
        const pick = (role: MeshNodeRole) => {
            const c = saved.find(x => x.role === role);
            return { name: c?.name || '', ip: c?.ip || '', port: c?.colibriPort ? String(c.colibriPort) : '' };
        };
        return { primary_host: pick('primary_host'), relay_node: pick('relay_node'), mobile_client: pick('mobile_client') };
    });

    const save = () => {
        const list: MeshNodeConfig[] = [];
        for (const { role } of ROLE_ROWS) {
            const r = rows[role];
            if (!r.ip.trim()) continue;
            const port = Number(r.port);
            list.push({ role, name: r.name, ip: r.ip.trim(), colibriPort: Number.isFinite(port) && port > 0 ? port : undefined });
        }
        saveMeshNodeConfigs(list);
        onSaved();
    };

    const set = (role: MeshNodeRole, key: 'name' | 'ip' | 'port') => (e: React.ChangeEvent<HTMLInputElement>) => {
        const { value } = e.target;
        setRows(prev => ({ ...prev, [role]: { ...prev[role], [key]: value } }));
    };

    return (
        <details className="lai-editor">
            <summary>{tr('Configure mesh nodes')}</summary>
            <p className="gb-dim">{tr('Optional. Addresses stay in this browser only. Leave the address empty to skip a node.')}</p>
            {ROLE_ROWS.map(({ role, label }) => (
                <fieldset key={role}>
                    <legend className="gb-sub">{tr(label)}</legend>
                    <Field label={tr('Name')}>
                        <Input aria-label={`${tr(label)}: ${tr('Name')}`} value={rows[role].name} onChange={set(role, 'name')} />
                    </Field>
                    <Field label={tr('IP or hostname')}>
                        <Input aria-label={`${tr(label)}: ${tr('IP or hostname')}`} autoCapitalize="none" autoCorrect="off" value={rows[role].ip} onChange={set(role, 'ip')} />
                    </Field>
                    <Field label={tr('Port')}>
                        <Input aria-label={`${tr(label)}: ${tr('Port')}`} placeholder="8000" inputMode="numeric" value={rows[role].port} onChange={set(role, 'port')} />
                    </Field>
                </fieldset>
            ))}
            <Key variant="go" onClick={save}>{tr('Save nodes')}</Key>
        </details>
    );
};

/** Mounted only while the drawer is open, so nothing is probed until someone looks. */
const LocalAiPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const [pingResults, setPingResults] = useState<Record<string, Ping>>({});
    const [isPingingAll, setIsPingingAll] = useState(false);
    const [relayTest, setRelayTest] = useState<{ testing: boolean; message?: string; ok?: boolean } | null>(null);
    const [, setMeshTick] = useState(0);
    const [colibri, setColibri] = useState<ColibriStatus | null>(null);
    const [laya, setLaya] = useState<LayaStatus | null>(null);

    const refreshLocalModels = useCallback(async () => {
        try {
            const [c, l] = await Promise.all([
                getColibriStatus(getProviderConfig('colibri')).catch(() => null),
                probeLayaStatus().catch(() => null),
            ]);
            setColibri(c);
            setLaya(l);
        } catch {
            setColibri(null);
            setLaya(null);
        }
    }, []);

    const handlePingAllMeshNodes = useCallback(async () => {
        setIsPingingAll(true);
        const results: Record<string, Ping> = {};
        for (const node of MESH_NODES) {
            results[node.id] = await pingMeshNode(node);
        }
        setPingResults(results);
        await refreshLocalModels();
        setIsPingingAll(false);
    }, [refreshLocalModels]);

    const handleTestRelay = useCallback(async () => {
        const relayNode = ONYX_MESH_TOPOLOGY.second_laptop;
        if (!isMeshNodeConfigured(relayNode)) {
            setRelayTest({ testing: false, ok: false, message: tr('No relay node is configured') });
            return;
        }
        setRelayTest({ testing: true });
        try {
            const res = await pingMeshNode(relayNode);
            setRelayTest(res.ok
                ? { testing: false, ok: true, message: trf('Relay online • {ms}ms', { ms: res.latencyMs }) }
                : { testing: false, ok: false, message: trf('Relay unreachable ({status}) • start it on {ip}', { status: res.status, ip: relayNode.ip }) });
        } catch (err: any) {
            setRelayTest({ testing: false, ok: false, message: `${tr('Relay test error')}: ${err?.message || tr('Connection refused')}` });
        }
    }, []);

    useEffect(() => {
        void handlePingAllMeshNodes();
    }, [handlePingAllMeshNodes]);

    useEffect(() => {
        const onChange = () => { setMeshTick(t => t + 1); void handlePingAllMeshNodes(); };
        window.addEventListener(MESH_NODES_EVENT, onChange);
        window.addEventListener(AI_CONFIG_EVENT, onChange);
        return () => {
            window.removeEventListener(MESH_NODES_EVENT, onChange);
            window.removeEventListener(AI_CONFIG_EVENT, onChange);
        };
    }, [handlePingAllMeshNodes]);

    const stateOf = (s: { ok: boolean } | null) => (s === null ? '…' : s.ok ? tr('Online') : tr('Offline'));
    const address = (url?: string) => url?.replace(/^https?:\/\//, '');

    return (
        <Drawer
            variant="overlay"
            className="lai-drawer"
            title={tr('Local AI & Mesh')}
            onClose={onClose}
            footer={
                <>
                    <Key busy={isPingingAll} onClick={() => void handlePingAllMeshNodes()}>{tr('Check again')}</Key>
                    <Key busy={relayTest?.testing} onClick={() => void handleTestRelay()}>{tr('Test relay')}</Key>
                </>
            }
        >
            <section>
                <h3 className="gb-sub">{tr('Local models')}</h3>
                <ul className="gb-list">
                    <StatusRow
                        on={colibri?.ok}
                        name="Colibrì"
                        lines={[
                            colibri?.modelId,
                            address(colibri?.baseUrl),
                            colibri?.inputModalities?.join(', '),
                            colibri?.active !== undefined && colibri.queued !== undefined && trf('{active} active, {queued} queued', { active: colibri.active, queued: colibri.queued }),
                            colibri?.completed !== undefined && trf('{n} served', { n: colibri.completed }),
                        ]}
                        state={stateOf(colibri)}
                        ms={colibri?.latencyMs}
                    />
                    <StatusRow
                        on={laya?.ok}
                        name="Laya"
                        lines={[laya?.modelId, address(laya?.baseUrl)]}
                        state={stateOf(laya)}
                        ms={laya?.latencyMs}
                    />
                </ul>
            </section>

            <section>
                <h3 className="gb-sub">{tr('Mesh nodes')}</h3>
                <ul className="gb-list">
                    {ROLE_ROWS.map(({ id, label }) => {
                        const node = ONYX_MESH_TOPOLOGY[id];
                        const configured = isMeshNodeConfigured(node);
                        const ping = configured ? pingResults[id] : undefined;
                        return (
                            <StatusRow
                                key={id}
                                on={ping?.ok}
                                name={configured ? node.name : tr(node.name)}
                                lines={configured ? [tr(label), `${node.ip}:${node.colibriPort}`] : [tr('Not configured')]}
                                state={!configured ? '—' : ping ? tr(ping.status) : tr('Not checked yet')}
                                ms={ping?.ok ? ping.latencyMs : undefined}
                            />
                        );
                    })}
                </ul>
                {/* The live region stays mounted so the result is announced. */}
                <div role="status">
                    {relayTest && !relayTest.testing && (
                        <div className="lai-notice">
                            <span className="gb-dot" data-on={relayTest.ok ? 'yes' : 'wait'} aria-hidden="true" />
                            <span>{relayTest.message}</span>
                            <Key iconOnly variant="quiet" icon={<X size={14} />} label={tr('Dismiss')} onClick={() => setRelayTest(null)} />
                        </div>
                    )}
                </div>
            </section>

            <MeshNodeEditor onSaved={() => { setMeshTick(t => t + 1); void handlePingAllMeshNodes(); }} />
        </Drawer>
    );
};

/** Local models and the LAN mesh, opened by the "Local AI" controls. */
export const LocalAiDrawer: React.FC = () => {
    const [open, setOpen] = useAtom(localStatusOpenAtom);
    return open ? <LocalAiPanel onClose={() => setOpen(false)} /> : null;
};
