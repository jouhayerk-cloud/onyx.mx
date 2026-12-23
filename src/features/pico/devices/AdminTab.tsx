import React, { useState, useEffect } from 'react';
import { useAtomValue } from 'jotai/react';
import { useReducedMotion } from 'framer-motion';
import { ThinkingOrb } from 'thinking-orbs';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  Key,
  Printer,
  RefreshCw,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  ShieldBan,
  User,
} from 'lucide-react';
import { tr } from '../../../lib/i18n';
import type { DeviceState } from '../surfaces/types';
import { relativeTime } from '../surfaces/format';
import { useNow } from '../surfaces/useDeviceFleet';
import { useDeviceAdmin, type AdminDevice, type Assignment } from './useDeviceAdmin';
import { supabase } from '../../../lib/supabase';
import { INVENTORY_SYNC_COLUMNS } from '../../../lib/database';
import { themeAtom, userAtom, inventoryAtom } from '../../../lib/atoms';
import { isCompanionAvailable } from '../../../lib/ai/embeddings';
import { syncItemEmbeddingsToSupabase, type SyncProgressUpdate } from '../../../lib/embeddings/syncToSupabase';

const ConfirmActionDialog: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children: React.ReactNode;
}> = ({ isOpen, onClose, onConfirm, title, children }) => {
  if (!isOpen) return null;
  return (
    <div className="dev-scrim fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="dev-card max-w-md w-full p-5 gap-4">
        <h3 className="text-[15px] font-bold m-0" style={{ color: 'var(--ui-ink)' }}>{title}</h3>
        <div className="text-[13px] dev-dim">{children}</div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="dev-chip">{tr('Cancel')}</button>
          <button type="button" onClick={onConfirm} className="dev-chip dev-chip--go">{tr('Confirm')}</button>
        </div>
      </div>
    </div>
  );
};

interface AdminTabProps {
  devices: DeviceState[];
}

function getTokenState(dev: AdminDevice, now: number) {
  if (!dev.token_issued_at) return { key: 'No token', pillClass: '' };
  if (dev.revoked_at || dev.token_revoked_at) return { key: 'Revoked', pillClass: 'dev-pill--bad' };
  if (dev.expires_at) {
    const exp = Date.parse(dev.expires_at);
    if (!Number.isNaN(exp)) {
      if (exp <= now) return { key: 'Expired', pillClass: '' };
      if (exp - now <= 7 * 24 * 3600 * 1000) return { key: 'Expiring within 7 days', pillClass: 'dev-pill--warn' };
    }
  }
  return { key: 'Active', pillClass: 'dev-pill--ok' };
}

const ExpandableRow: React.FC<{
  device: AdminDevice;
  assignment?: Assignment;
  now: number;
  onChanged: () => void;
}> = ({ device, assignment, now, onChanged }) => {
  const [expanded, setExpanded] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'issue' | 'rotate' | 'revoke' | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [newToken, setNewToken] = useState('');
  const [copied, setCopied] = useState(false);

  const tokenState = getTokenState(device, now);
  const hasToken = !!device.token_issued_at && !device.token_revoked_at && !device.revoked_at;

  const onConfirm = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    setBusy(true);
    setActionError('');
    try {
      if (action === 'revoke') {
        const { error } = await (supabase as any).rpc('revoke_device_token', { p_device_id: device.device_id });
        if (error) throw error;
      } else {
        const { data, error } = await (supabase as any).rpc('issue_device_token', { p_device_id: device.device_id });
        if (error) throw error;
        setNewToken(String(data));
        return;
      }
      onChanged();
    } catch (err: any) {
      setActionError(err.message || tr('The action failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <tr
        onClick={() => setExpanded(!expanded)}
        className="cursor-pointer hover:bg-(--ui-hover) transition-colors border-b border-(--ui-edge) last:border-none"
      >
        <td className="p-3.5 align-top w-10">
          <span className="dev-dim inline-flex">{expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
        </td>
        <td className="p-3.5 align-top">
          <div className="font-bold text-[13px] mb-0.5" style={{ color: 'var(--ui-ink)' }}>{device.device_name || device.device_id}</div>
          <div className="text-[11px] font-mono dev-muted">{device.device_id}</div>
        </td>
        <td className="p-3.5 align-top text-[12px] dev-dim">
          <div>{device.hardware_model || '-'}</div>
          <div className="text-[10.5px] dev-muted mt-0.5 uppercase tracking-wide">{device.role || '-'}</div>
        </td>
        <td className="p-3.5 align-top text-[12px] font-mono dev-dim">{device.firmware_version || '-'}</td>
        <td className="p-3.5 align-top">
          <div className="flex flex-col items-start gap-1.5">
            <span className={`dev-pill ${tokenState.pillClass}`} style={{ height: 22, fontSize: 10.5 }}>{tr(tokenState.key)}</span>
            <div className="text-[10.5px] dev-muted">{tr('Token Last Used')}: {relativeTime(device.token_last_used_at, now)}</div>
          </div>
        </td>
        <td className="p-3.5 align-top text-[12px] dev-dim">
          {assignment ? (
            <div className="flex items-center gap-1.5">
              <User size={12} style={{ color: 'var(--ui-accent-text)' }} />
              <span className="truncate max-w-[120px]" title={assignment.user_id}>{assignment.user_id}</span>
            </div>
          ) : (
            <span className="dev-muted italic">{tr('Unassigned')}</span>
          )}
        </td>
        <td className="p-3.5 align-top text-[11.5px] font-mono dev-muted">{relativeTime(device.last_checkin_at, now)}</td>
      </tr>

      {expanded && (
        <tr className="border-b border-(--ui-edge)" style={{ backgroundColor: 'var(--ui-well)' }}>
          <td colSpan={7} className="p-4 pl-12">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex flex-col gap-3">
                <h4 className="dev-label m-0">{tr('Actions')}</h4>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || hasToken} onClick={() => setConfirmAction('issue')} className="dev-chip">
                    <Key size={13} />{tr('Issue token')}
                  </button>
                  <button type="button" disabled={busy || !hasToken} onClick={() => setConfirmAction('rotate')} className="dev-chip">
                    <RotateCcw size={13} />{tr('Rotate token')}
                  </button>
                  <button type="button" disabled={busy || !hasToken} onClick={() => setConfirmAction('revoke')} className="dev-chip dev-chip--danger">
                    <ShieldBan size={13} />{tr('Revoke device')}
                  </button>
                </div>
                <div
                  className="flex items-start gap-2 text-[11px] p-2.5 rounded-lg"
                  style={{
                    color: 'var(--ui-bad)',
                    backgroundColor: 'color-mix(in srgb, var(--ui-bad) 10%, var(--ui-surface))',
                    border: '1px solid color-mix(in srgb, var(--ui-bad) 25%, transparent)',
                  }}
                >
                  <ShieldAlert size={13} className="shrink-0 mt-0.5" />
                  <p className="m-0">{tr('Revoking drops the live session and blocks the device until a new token is issued.')}</p>
                </div>
                {actionError && <p className="text-[11.5px] m-0" style={{ color: 'var(--ui-bad)' }}>{actionError}</p>}
                {newToken && (
                  <div
                    className="flex flex-col gap-2 p-3 rounded-lg"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--ui-warn) 10%, var(--ui-surface))',
                      border: '1px solid color-mix(in srgb, var(--ui-warn) 35%, transparent)',
                    }}
                  >
                    <p className="text-[11.5px] m-0" style={{ color: 'var(--ui-warn)' }}>
                      {tr('Copy this token now and paste it into the device setup page. It is shown only once.')}
                    </p>
                    <input readOnly value={newToken} onFocus={e => e.currentTarget.select()} aria-label={tr('New device token')} className="dev-input dev-input--mono" />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(newToken).then(() => setCopied(true), () => setActionError(tr('Copy failed: select the token and press Ctrl+C')))}
                        className="dev-chip"
                      >
                        {copied ? tr('Copied') : tr('Copy')}
                      </button>
                      <button type="button" onClick={() => { setNewToken(''); setCopied(false); onChanged(); }} className="dev-chip">
                        {tr('Done, hide it')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3">
                <h4 className="dev-label m-0">{tr('Token History')}</h4>
                <div className="text-[12px] dev-dim space-y-2 font-mono">
                  <div className="flex justify-between gap-2"><span>{tr('Issued')}</span><span className="dev-value text-[11.5px]">{device.token_issued_at ? new Date(device.token_issued_at).toLocaleString() : tr('Never')}</span></div>
                  <div className="flex justify-between gap-2"><span>{tr('Last Used')}</span><span className="dev-value text-[11.5px]">{device.token_last_used_at ? new Date(device.token_last_used_at).toLocaleString() : tr('Never')}</span></div>
                  <div className="flex justify-between gap-2"><span>{tr('Expires')}</span><span className="dev-value text-[11.5px]">{device.expires_at ? new Date(device.expires_at).toLocaleString() : tr('Never')}</span></div>
                  <div className="flex justify-between gap-2">
                    <span>{tr('Revoked')}</span>
                    <span className="dev-value text-[11.5px]" style={device.revoked_at || device.token_revoked_at ? { color: 'var(--ui-bad)' } : undefined}>
                      {device.revoked_at ? new Date(device.revoked_at).toLocaleString() : device.token_revoked_at ? new Date(device.token_revoked_at).toLocaleString() : tr('Never')}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}

      <ConfirmActionDialog isOpen={confirmAction !== null} onClose={() => setConfirmAction(null)} onConfirm={onConfirm} title={tr('Are you sure?')}>
        <p className="m-0">
          {confirmAction === 'revoke'
            ? tr('The device stops working until a new token is issued.')
            : confirmAction === 'rotate'
              ? tr('The current token stops working. The device needs the new one.')
              : tr('A new token is created and shown once.')}
        </p>
      </ConfirmActionDialog>
    </>
  );
};

export const AdminTab: React.FC<AdminTabProps> = () => {
  const { status, devices, assignments, error, refresh } = useDeviceAdmin();
  const now = useNow();
  const user = useAtomValue(userAtom);
  const theme = useAtomValue(themeAtom);
  const reducedMotion = useReducedMotion();
  const orbTheme = theme === 'aqua' ? 'light' : 'dark';
  const inventoryItems = useAtomValue(inventoryAtom);
  const [companionAvailable, setCompanionAvailable] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgressUpdate | null>(null);
  const [syncMessage, setSyncMessage] = useState<{ text: string; isError?: boolean } | null>(null);

  const isAdmin = user?.role === 'Developer' || user?.role === 'Admin';

  useEffect(() => {
    let active = true;
    isCompanionAvailable()
      .then(avail => { if (active) setCompanionAvailable(avail); })
      .catch(() => { if (active) setCompanionAvailable(false); });
    return () => { active = false; };
  }, []);

  const handleSyncEmbeddings = async () => {
    if (!companionAvailable || isSyncing || !isAdmin) return;
    setIsSyncing(true);
    setSyncProgress(null);
    setSyncMessage(null);
    try {
      let itemsToSync = inventoryItems
        .filter((x: any) => x.source !== 'production')
        .map((x: any) => x.data ?? x);
      if (itemsToSync.length === 0) {
        const { data } = await supabase.from('inventory').select(INVENTORY_SYNC_COLUMNS);
        if (data) itemsToSync = data;
      }
      const res = await syncItemEmbeddingsToSupabase(itemsToSync, {
        onProgress: (prog) => setSyncProgress(prog),
      });
      if (!res.completed) {
        setSyncMessage({
          text: res.modelMismatch
            ? `${tr('Model mismatch')}: expected ${res.modelMismatch.expected}, got ${res.modelMismatch.actual}`
            : tr('Embedding sync interrupted or failed'),
          isError: true,
        });
      } else {
        setSyncMessage({
          text: `${tr('Embeddings synced successfully')}: ${res.recordsToUpsert.length} ${tr('updated')}, ${res.planned.upToDate} ${tr('up to date')}.`,
        });
      }
    } catch (err: any) {
      setSyncMessage({ text: err?.message || tr('Failed to sync embeddings'), isError: true });
    } finally {
      setIsSyncing(false);
    }
  };

  const hardwareGuide = (
    <section className="dev-card">
      <div className="dev-section-head">
        <h3 className="dev-section-title">{tr('Hardware Setup & Protocols')}</h3>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="dev-well flex flex-col gap-1.5">
          <div className="dev-label inline-flex items-center gap-1.5"><Cpu size={12} />OnyxChan (CoreS3)</div>
          <div className="text-[12px] dev-dim font-mono">AP: OnyxChan-Setup (192.168.4.1)</div>
          <div className="text-[12px] dev-dim font-mono">Setup: :80 · Live WS: :8080/ws</div>
          <div className="text-[11.5px] dev-muted">v3.0.0-idf · Gemini Live · SD Item DB · Tailscale</div>
        </div>
        <div className="dev-well flex flex-col gap-1.5">
          <div className="dev-label inline-flex items-center gap-1.5"><ScanLine size={12} />OnyxStick (StickS3)</div>
          <div className="text-[12px] dev-dim font-mono">AP: OnyxStick-XXXX (192.168.4.1)</div>
          <div className="text-[12px] dev-dim font-mono">KEY1 action · KEY2 next / menu</div>
          <div className="text-[11.5px] dev-muted">ESP-NOW beacon · BLE 0xFF00 / 0xFFE0 · M5PM1</div>
        </div>
        <div className="dev-well flex flex-col gap-1.5">
          <div className="dev-label inline-flex items-center gap-1.5"><Printer size={12} />Scale & Printer</div>
          <div className="text-[12px] dev-dim font-mono">AtomS3 Scale → ESP-NOW → Chan</div>
          <div className="text-[12px] dev-dim font-mono">Phomemo M110 / M120 (BLE / iOS)</div>
          <div className="text-[11.5px] dev-muted">Open Print Studio to pair thermal printers</div>
        </div>
      </div>
    </section>
  );

  const embeddingsCard = (
    <section className="dev-card">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Database size={15} style={{ color: 'var(--ui-accent-text)' }} />
            <h3 className="dev-section-title">{tr('Item Embeddings')}</h3>
          </div>
          <p className="text-[12.5px] dev-dim m-0">{tr('Sync vector embeddings for semantic search in inventory.')}</p>
        </div>
        <button type="button" disabled={!companionAvailable || isSyncing || !isAdmin} onClick={handleSyncEmbeddings} className="dev-chip">
          {isSyncing ? (
            <ThinkingOrb state="working" size={20} theme={orbTheme} paused={!!reducedMotion} aria-hidden="true" />
          ) : (
            <RefreshCw size={13} />
          )}
          {isSyncing ? tr('Syncing...') : tr('Sync Embeddings')}
        </button>
      </div>

      {!companionAvailable && (
        <div className="dev-well flex items-start gap-2 text-[12px] dev-dim">
          <AlertCircle size={14} className="shrink-0 mt-0.5 dev-muted" />
          <p className="m-0">{tr('Open this page in the OnyxCompanion iOS app to sync embeddings')}</p>
        </div>
      )}

      {syncProgress && syncProgress.stage === 'embedding' && (
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between text-[11px] font-mono dev-dim">
            <span>{tr('Syncing embeddings...')}</span>
            <span>{syncProgress.current} / {syncProgress.total}</span>
          </div>
          <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--ui-well)' }}>
            <div
              className="h-full transition-all duration-300"
              style={{
                backgroundColor: 'var(--ui-accent)',
                width: `${syncProgress.total > 0 ? (syncProgress.current / syncProgress.total) * 100 : 0}%`,
              }}
            />
          </div>
        </div>
      )}

      {syncMessage && (
        <p className="text-[12px] m-0" style={{ color: syncMessage.isError ? 'var(--ui-bad)' : 'var(--ui-ok)' }}>
          {syncMessage.text}
        </p>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-4">
      {hardwareGuide}
      {embeddingsCard}

      {status === 'loading' ? (
        <div className="dev-card py-10 items-center justify-center">
          <p className="text-[13px] dev-muted m-0">{tr('Loading...')}</p>
        </div>
      ) : error ? (
        <div className="dev-card py-10 items-center justify-center gap-3">
          <p className="text-[13px] m-0" style={{ color: 'var(--ui-bad)' }}>{error}</p>
          <button type="button" onClick={refresh} className="dev-chip">{tr('Refresh')}</button>
        </div>
      ) : devices.length === 0 ? (
        <div className="dev-card py-10 items-center justify-center">
          <p className="text-[13px] dev-muted m-0">{tr('No devices found.')}</p>
        </div>
      ) : (
        <section className="dev-card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-(--ui-edge)" style={{ backgroundColor: 'var(--ui-well)' }}>
                  <th className="w-10 p-3.5" />
                  <th className="p-3.5 dev-label">{tr('Device ID')}</th>
                  <th className="p-3.5 dev-label">{tr('Hardware Model')}</th>
                  <th className="p-3.5 dev-label">{tr('Firmware')}</th>
                  <th className="p-3.5 dev-label">{tr('Token State')}</th>
                  <th className="p-3.5 dev-label">{tr('Assigned User')}</th>
                  <th className="p-3.5 dev-label">{tr('Last Check-in')}</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <ExpandableRow
                    key={d.device_id}
                    device={d}
                    assignment={assignments.find(a => a.device_id === d.device_id)}
                    now={now}
                    onChanged={refresh}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default AdminTab;
