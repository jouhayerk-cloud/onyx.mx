import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { useReducedMotion } from 'framer-motion';
import { BorderBeam } from 'border-beam';
import { ThinkingOrb } from 'thinking-orbs';
import {
  Activity,
  Barcode,
  Battery,
  BatteryCharging,
  Bluetooth,
  Camera,
  CameraOff,
  Cpu,
  Gamepad2,
  Link2,
  Link2Off,
  MessageSquare,
  Radio,
  RefreshCw,
  Scale,
  ScanLine,
  Send,
  Thermometer,
  UserCheck,
  Wifi,
} from 'lucide-react';
import { inventoryAtom, themeAtom, userAtom } from '../../../lib/atoms';
import { findItemByCode } from '../../../lib/companionHardware';
import { updateInventoryItem } from '../../../lib/inventoryCreate';
import { picoWorkflowStateAtom } from '../../../lib/picoAtoms';
import { tr, trf } from '../../../lib/i18n';
import { ItemTag, resolveItemTag } from '../../../components/ui/ItemTag';
import toast from '../../onyxIsland/notify/toast';
import { islandItemAtom, islandModeAtom, islandPaneAtom } from '../../onyxIsland/islandState';
import { OnyxChanTwin3D } from '../live/OnyxChanTwin3D';
import { ONYXCHAN_TAILNET_URL, type OnyxChanScan, type OnyxChanTelemetry, type useOnyxChanLive } from '../live/useOnyxChanLive';
import { savableKg } from '../live/robotToasts';
import { onyxChanMcp } from '../mcp/onyxChanMcpClient';
import type { DeviceState } from '../surfaces/types';
import { HwBubble, HwFaceSvg, HwLightStoneCard, HwStatusBar } from './HardwareWidgets';

const PRIMARY_FACES = [
  'neutral', 'happy', 'smile', 'love', 'curious', 'surprised',
  'eureka', 'winking', 'listening', 'thinking', 'sleepy', 'dizzy',
];

const EXTRA_FACES = [
  'laugh', 'bliss', 'sparkle', 'starry', 'giggle', 'speaking',
  'doubt', 'gasp', 'wow', 'alert', 'sad', 'angry',
  'scared', 'yawn', 'drowsy', 'error',
];

const GESTURES = [
  'nod', 'shake', 'look_left', 'look_right', 'look_up', 'look_down',
  'center', 'greet', 'curious', 'celebrate', 'pet', 'scan', 'wiggle', 'sleep',
];

const BLE_STATE = ['off', 'idle', 'searching', 'connecting', 'connected'];
const SCAN_LINK_MS = 2 * 60 * 1000;

function formatUptime(s: number) {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

const Spark: React.FC<{
  label: string;
  unit: string;
  values: number[];
  color: string;
  icon: React.ReactNode;
}> = ({ label, unit, values, color, icon }) => {
  const last = values.length ? values[values.length - 1] : undefined;
  let path = '';
  if (values.length > 1) {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const span = hi - lo || 1;
    path = values
      .map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - ((v - lo) / span) * 26).toFixed(1)}`)
      .join(' ');
  }
  return (
    <div className="dev-well flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="dev-label inline-flex items-center gap-1.5">{icon}{label}</span>
        <span className="dev-value text-[12px]">{last === undefined ? '--' : `${last.toFixed(1)} ${unit}`}</span>
      </div>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-8">
        {path ? (
          <path d={path} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        ) : (
          <line x1="0" y1="15" x2="100" y2="15" stroke="var(--ui-edge)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
    </div>
  );
};

const Joystick: React.FC<{ onMove: (x: number, y: number) => void; disabled: boolean }> = ({ onMove, disabled }) => {
  const padRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const move = (e: React.PointerEvent, release = false) => {
    const r = padRef.current!.getBoundingClientRect();
    let x = release ? 0 : (e.clientX - r.left - r.width / 2) / (r.width / 2 - 25);
    let y = release ? 0 : -(e.clientY - r.top - r.height / 2) / (r.height / 2 - 25);
    const n = Math.hypot(x, y);
    if (n > 1) { x /= n; y /= n; }
    setPos({ x, y });
    onMove(x, y);
  };

  useEffect(() => {
    const el = padRef.current;
    if (!el) return;
    const keys = new Set<string>();
    const apply = () => {
      const x = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      const y = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      setPos({ x, y });
      onMove(x, y);
    };
    const down = (e: KeyboardEvent) => { if (e.key.startsWith('Arrow')) { e.preventDefault(); keys.add(e.key); apply(); } };
    const up = (e: KeyboardEvent) => { if (keys.delete(e.key)) apply(); };
    el.addEventListener('keydown', down);
    el.addEventListener('keyup', up);
    return () => { el.removeEventListener('keydown', down); el.removeEventListener('keyup', up); };
  }, [onMove]);

  return (
    <div
      ref={padRef}
      tabIndex={0}
      role="application"
      aria-label={tr('Head joystick: drag, or use the arrow keys')}
      className={`dev-joystick${disabled ? ' dev-joystick--disabled' : ''}`}
      onPointerDown={e => { (e.target as HTMLElement).setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={e => { if (e.buttons) move(e); }}
      onPointerUp={e => move(e, true)}
      onPointerCancel={e => move(e, true)}
    >
      <div className="dev-joystick__cross" />
      <div
        className="dev-joystick__knob"
        style={{ left: `${50 + pos.x * 34}%`, top: `${50 - pos.y * 34}%` }}
      />
    </div>
  );
};

export interface DevicesLiveStudioProps {
  fleetDevices: DeviceState[];
  live: ReturnType<typeof useOnyxChanLive>;
  connectionProps: {
    lanAddress: string;
    setLanAddress: (v: string) => void;
    tailnetAddress: string;
    setTailnetAddress: (v: string) => void;
    address: string;
    useTailnet: boolean;
    camKey: string;
    setCamKey: (v: string) => void;
    auto: boolean;
    setAuto: (v: boolean) => void;
    mixed: boolean;
    forwardScans: boolean;
    setForwardScans: (v: boolean) => void;
  };
}

export const DevicesLiveStudio: React.FC<DevicesLiveStudioProps> = ({
  fleetDevices,
  live,
  connectionProps,
}) => {
  const {
    lanAddress, setLanAddress, tailnetAddress, setTailnetAddress,
    address, useTailnet, camKey, setCamKey, setAuto, mixed,
    forwardScans, setForwardScans,
  } = connectionProps;

  const user = useAtomValue(userAtom);
  const theme = useAtomValue(themeAtom);
  const inventoryItems = useAtomValue(inventoryAtom);
  const workflow = useAtomValue(picoWorkflowStateAtom);
  const setIslandItem = useSetAtom(islandItemAtom);
  const setIslandPane = useSetAtom(islandPaneAtom);
  const setIslandMode = useSetAtom(islandModeAtom);
  const reducedMotion = useReducedMotion();
  const orbTheme = theme === 'aqua' ? 'light' : 'dark';
  const stoneTheme = theme === 'aqua' ? 'aqua' : 'talan';

  const [showAddresses, setShowAddresses] = useState(false);
  const [stageMode, setStageMode] = useState<'twin' | 'camera'>('twin');
  const [camLive, setCamLive] = useState(false);
  const [frame, setFrame] = useState<string | null>(null);
  const [camError, setCamError] = useState(false);
  const [showAllFaces, setShowAllFaces] = useState(false);
  const [sayText, setSayText] = useState('');
  const [cardQuery, setCardQuery] = useState('');
  const [pushingCard, setPushingCard] = useState(false);
  const [savingWeight, setSavingWeight] = useState(false);

  const connected = live.status === 'connected';
  const connecting = live.status === 'connecting';
  const t = live.telemetry;
  const mayEdit = ['Developer', 'Admin'].includes(user?.role ?? '');

  // Camera polling whenever Camera mode is active and Live view is enabled
  useEffect(() => {
    if (!camLive || stageMode !== 'camera') return;
    let stop = false;
    let fails = 0;
    let timer: ReturnType<typeof setTimeout>;
    setCamError(false);
    const next = () => {
      const url = live.cameraFrameUrl();
      if (!url || stop) return;
      const img = new Image();
      img.onload = () => {
        if (!stop) { fails = 0; setCamError(false); setFrame(url); timer = setTimeout(next, 100); }
      };
      img.onerror = () => {
        if (!stop) { if (++fails > 1) setCamError(true); timer = setTimeout(next, 1000); }
      };
      img.src = url;
    };
    next();
    return () => { stop = true; clearTimeout(timer); };
  }, [camLive, stageMode, address, camKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const openInIsland = (item: any) => {
    const data = item?.data ?? item;
    if (!data) return;
    setIslandItem(data);
    setIslandPane('item');
    setIslandMode('surface');
  };

  const stickScans = useMemo(() => live.scans.filter(s => s.source === 'stick'), [live.scans]);
  const latestStickOrAny: OnyxChanScan | undefined = stickScans[0] ?? live.scans[0];
  const stickItem = latestStickOrAny ? findItemByCode(latestStickOrAny.tagId) : undefined;

  const recentScan = live.scans[0];
  const linkedScan = recentScan && Date.now() - recentScan.at < SCAN_LINK_MS ? recentScan : null;
  const linkedItem = linkedScan ? findItemByCode(linkedScan.tagId) : undefined;
  const kgToSave = live.weight ? savableKg(live.weight) : null;
  const canSaveWeight = !!(mayEdit && linkedItem && linkedScan && kgToSave !== null);

  const handleSaveWeight = async () => {
    if (!canSaveWeight || !linkedItem || !linkedScan || kgToSave === null || savingWeight) return;
    setSavingWeight(true);
    try {
      await updateInventoryItem(String(linkedItem.row ?? linkedItem.id), { weight_kg: kgToSave });
      toast.success(trf('Saved {weight} to {tag}', { weight: `${kgToSave} kg`, tag: linkedScan.tagId }));
    } catch (e: any) {
      toast.error(e?.message || tr('The action failed'));
    } finally {
      setSavingWeight(false);
    }
  };

  const targetChanDeviceId = useMemo(() => {
    const found = fleetDevices.find(d => {
      const m = String((d as any).hardware_model ?? '').toLowerCase();
      return m.includes('cores3') || m.includes('stackchan') || d.device_id.toLowerCase().includes('chan');
    });
    return found?.device_id ?? fleetDevices[0]?.device_id ?? 'onyxchan';
  }, [fleetDevices]);

  const matchingCardItem = useMemo(() => {
    const q = cardQuery.trim().toUpperCase();
    if (!q) return null;
    const direct = findItemByCode(q);
    if (direct) return direct;
    return inventoryItems.find((entry: any) => {
      const d = entry?.data ?? entry;
      const id = String(d?.item_id ?? d?.itemId ?? '').toUpperCase();
      const bc = String(d?.book_barcode ?? d?.bookBarcode ?? '').toUpperCase();
      const desc = String(d?.shortDescription ?? d?.short_description ?? '').toUpperCase();
      return id.includes(q) || bc.includes(q) || desc.includes(q);
    }) ?? null;
  }, [cardQuery, inventoryItems]);

  const handlePushCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchingCardItem || pushingCard) return;
    const d = matchingCardItem.data ?? matchingCardItem;
    const itemId = String(d.item_id ?? d.itemId ?? d.book_barcode ?? matchingCardItem.id ?? '');
    const title = String(d.shortDescription ?? d.short_description ?? d.shape ?? itemId);
    const price = Number(d.price_mxn ?? d.priceMxn) || undefined;
    const stock = Number(d.quantity) || undefined;
    const vendor = String(d.vendor_id ?? d.vendorId ?? '').trim() || undefined;
    setPushingCard(true);
    try {
      await onyxChanMcp.displayInventoryCard({
        device_id: targetChanDeviceId,
        item_id: itemId,
        title,
        price,
        stock,
        vendor,
      });
      toast.success(`${tr('Send card')}: ${itemId}`);
      setCardQuery('');
    } catch (err: any) {
      toast.error(err?.message || tr('The action failed'));
    } finally {
      setPushingCard(false);
    }
  };

  const series = (pick: (x: OnyxChanTelemetry) => number) => live.history.map(pick);
  const activeExpr = (t?.expression || '').toLowerCase();
  const visibleFaces = showAllFaces ? [...PRIMARY_FACES, ...EXTRA_FACES] : PRIMARY_FACES;

  const bubbleNode = (() => {
    if (live.weight && live.weight.value > 0) {
      return (
        <HwBubble
          title={live.weight.text}
          subtitle={[live.weight.stable ? tr('Stable weight') : tr('Weighing...'), linkedScan?.tagId].filter(Boolean).join(' · ')}
          badgeColor={live.weight.stable ? '#15803D' : '#D97706'}
          icon={<Scale size={15} />}
          action={canSaveWeight ? (
            <button type="button" className="dev-chip dev-chip--go" onClick={() => void handleSaveWeight()} disabled={savingWeight}>
              {trf('Save to {tag}', { tag: linkedScan!.tagId })}
            </button>
          ) : undefined}
        />
      );
    }
    if (recentScan) {
      const it = findItemByCode(recentScan.tagId);
      const { color, ink } = resolveItemTag({ item_id: `${/^[A-Z]+/.exec(recentScan.tagId)?.[0] ?? ''}-0`, book_barcode: recentScan.tagId });
      return (
        <HwBubble
          title={recentScan.tagId}
          subtitle={[recentScan.source === 'stick' ? tr('On stick') : tr('On robot'), it?.data?.shortDescription || it?.data?.shape].filter(Boolean).join(' · ')}
          badgeColor={color}
          badgeInk={ink}
          icon={<Barcode size={15} />}
          action={it ? (
            <button type="button" className="dev-chip" onClick={() => openInIsland(it)}>
              {tr('Open item')}
            </button>
          ) : undefined}
        />
      );
    }
    return null;
  })();

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Compact Liquid Onyx Connection Bar */}
      <section className="dev-card">
        <div className="flex flex-wrap items-center gap-2.5">
          {connected || connecting ? (
            <ThinkingOrb
              state={connecting ? 'connecting' : 'breathing'}
              size={20}
              theme={orbTheme}
              paused={!!reducedMotion}
              aria-hidden="true"
            />
          ) : (
            <span
              className="dev-dot"
              style={{ color: live.status === 'error' ? 'var(--ui-bad)' : 'var(--ui-faint)' }}
              aria-hidden="true"
            />
          )}
          <span className="dev-section-title">{tr('OnyxChan Live')}</span>

          <button
            type="button"
            className="dev-chip flex-1 min-w-[200px] justify-start font-mono"
            onClick={() => setShowAddresses(v => !v)}
            title={tr('Change addresses')}
          >
            <span className="dev-pill dev-pill--accent" style={{ height: 19, padding: '0 6px', fontSize: 10 }}>
              {useTailnet ? tr('Tailscale') : tr('LAN')}
            </span>
            <span className="truncate font-normal">{address || tr('Set the robot address')}</span>
          </button>

          <input
            value={camKey}
            onChange={e => setCamKey(e.target.value)}
            placeholder={tr('Camera key')}
            type="password"
            autoComplete="off"
            aria-label={tr('Camera key')}
            className="dev-input dev-input--mono w-32"
          />

          {connected ? (
            <button
              type="button"
              className="dev-chip dev-chip--danger"
              onClick={() => { setAuto(false); live.disconnect(); }}
            >
              <Link2Off size={14} />
              {tr('Disconnect')}
            </button>
          ) : (
            <button
              type="button"
              className="dev-chip dev-chip--go"
              onClick={() => live.connect()}
              disabled={!address.trim()}
            >
              <Link2 size={14} />
              {tr('Connect')}
            </button>
          )}

          {connected && live.linkedByEmail && (
            <span className="dev-pill dev-pill--ok">
              <UserCheck size={12} />
              {user?.email ? user.email : tr('Linked to your account')}
            </span>
          )}
        </div>

        {showAddresses && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <label className="flex flex-col gap-1">
              <span className="dev-label">{tr('LAN address (used when the app runs on http)')}</span>
              <input
                value={lanAddress}
                onChange={e => setLanAddress(e.target.value)}
                placeholder="192.168.1.137"
                className="dev-input dev-input--mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="dev-label">{tr('Tailscale address (used on https, or when no LAN address is set)')}</span>
              <input
                value={tailnetAddress}
                onChange={e => setTailnetAddress(e.target.value)}
                placeholder={ONYXCHAN_TAILNET_URL}
                className="dev-input dev-input--mono"
              />
            </label>
          </div>
        )}

        {(live.error || mixed) && (
          <p className="text-[12px] font-medium" style={{ color: 'var(--ui-bad)' }} role="alert">
            {mixed
              ? tr('This page is https: the browser blocks ws:// to the robot. Use the Tailscale wss:// address or run the app locally.')
              : live.error}
          </p>
        )}
      </section>

      {/* 2. 3-Node Hardware Ecosystem Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* OnyxChan CoreS3 */}
        <section className="dev-card">
          <div className="dev-section-head">
            <h2 className="dev-section-title"><Cpu size={14} />OnyxChan (CoreS3)</h2>
            <span className={`dev-pill ${connected ? 'dev-pill--ok' : connecting ? 'dev-pill--warn' : ''}`}>
              <span className="dev-dot" />
              {connected ? tr('Online') : connecting ? tr('connecting') : tr('Offline')}
            </span>
          </div>

          <div className="hw-screen">
            <HwStatusBar
              batteryPct={t?.bat}
              charging={t?.charging}
              rssi={t?.rssi}
              bleState={t?.ble}
              online={connected}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="dev-well">
              <div className="dev-label">{tr('Battery')}</div>
              <div className="dev-value text-[12px] inline-flex items-center gap-1 mt-0.5">
                {t?.charging ? <BatteryCharging size={12} /> : <Battery size={12} />}
                {t ? `${t.bat}%` : '--'}
              </div>
              {t && <div className="text-[10.5px] font-mono dev-muted">{t.vbat.toFixed(2)} V</div>}
            </div>
            <div className="dev-well">
              <div className="dev-label">{tr('Chip temp')}</div>
              <div className="dev-value text-[12px] inline-flex items-center gap-1 mt-0.5">
                <Thermometer size={12} />
                {t ? `${t.chip_temp_c.toFixed(1)} °C` : '--'}
              </div>
            </div>
            <div className="dev-well">
              <div className="dev-label">{tr('Head')}</div>
              <div className="dev-value text-[12px] mt-0.5">
                {t ? `${t.head_pan_deg.toFixed(0)}° / ${t.head_tilt_deg.toFixed(0)}°` : '--'}
              </div>
            </div>
            <div className="dev-well">
              <div className="dev-label">{tr('BLE Scanner')}</div>
              <div className="dev-value text-[11.5px] inline-flex items-center gap-1 mt-0.5">
                <Bluetooth size={11} />
                {t ? tr(BLE_STATE[t.ble] ?? String(t.ble)) : '--'}
              </div>
            </div>
            <div className="dev-well">
              <div className="dev-label">Heap</div>
              <div className="dev-value text-[11.5px] mt-0.5">
                {t ? `${Math.round(t.heap / 1024)} KB` : '--'}
              </div>
              {t && <div className="text-[10.5px] font-mono dev-muted">{tr('min')} {Math.round(t.heap_min / 1024)} KB</div>}
            </div>
            <div className="dev-well">
              <div className="dev-label">{tr('Uptime')}</div>
              <div className="dev-value text-[11.5px] mt-0.5">
                {t ? formatUptime(t.uptime_s) : '--'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 mt-auto">
            {t && <span className="dev-pill">{tr('Face')}: {tr(t.expression)}</span>}
            {t?.handling && <span className="dev-pill dev-pill--warn">{tr('Being handled')}</span>}
          </div>
        </section>

        {/* OnyxStick StickS3 */}
        <section className="dev-card">
          <div className="dev-section-head">
            <h2 className="dev-section-title"><ScanLine size={14} />{tr('OnyxStick')} (StickS3)</h2>
            <span className="dev-pill">
              <Radio size={11} />
              {tr('ESP-NOW via Chan')}
            </span>
          </div>

          <div className="hw-screen" style={{ aspectRatio: '240 / 135' }}>
            {latestStickOrAny ? (
              <HwLightStoneCard
                tagId={latestStickOrAny.tagId}
                item={stickItem}
                source={latestStickOrAny.source}
                onSd={latestStickOrAny.onSd}
                onOpen={stickItem ? () => openInIsland(stickItem) : undefined}
                compact
              />
            ) : (
              <>
                <HwStatusBar compact online={connected} />
                <div className="flex-1 min-h-0 relative">
                  <HwFaceSvg expression={connected ? (t?.expression || 'neutral') : 'sleepy'} stone={stoneTheme} size="stick" />
                  <span
                    className="absolute bottom-1.5 left-0 right-0 text-center text-[9.5px] font-mono"
                    style={{ color: 'rgba(248, 250, 252, 0.85)', textShadow: '0 1px 3px rgba(0,0,0,0.85)' }}
                  >
                    KEY1 abrir · KEY2 inicio
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 mt-auto text-[12px] dev-dim">
            <span>{stickScans.length > 0 ? `${stickScans.length} ${tr('On stick')}` : tr('Ready to scan')}</span>
            <span className="font-mono text-[11px] dev-muted">240×135 · BLE 0xFF00</span>
          </div>
        </section>

        {/* AtomS3 Scale Bridge */}
        <section className="dev-card">
          <div className="dev-section-head">
            <h2 className="dev-section-title"><Scale size={14} />{tr('Scale Bridge')}</h2>
            <button
              type="button"
              className="dev-chip"
              style={{ minHeight: 28, padding: '0 9px' }}
              onClick={() => live.requestWeight()}
              disabled={!connected}
            >
              <RefreshCw size={12} />
              {tr('Refresh')}
            </button>
          </div>

          <div className="dev-well flex flex-col justify-between gap-3 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="font-mono font-bold ui-tnum"
                style={{
                  fontSize: 32,
                  lineHeight: 1.05,
                  color: live.weight ? 'var(--ui-ink)' : 'var(--ui-faint)',
                }}
              >
                {live.weight ? live.weight.text : '0.00 kg'}
              </span>
              <span
                className={`dev-pill ${
                  !live.weight ? '' : live.weight.stable ? 'dev-pill--ok' : 'dev-pill--warn'
                }`}
              >
                <span className="dev-dot" />
                {!live.weight ? tr('Standby') : live.weight.stable ? tr('Stable weight') : tr('Weighing...')}
              </span>
            </div>

            {linkedScan ? (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-(--ui-edge)">
                <div className="min-w-0">
                  <div className="dev-label">{tr('Last Scan')}</div>
                  <div className="dev-value text-[12px] truncate">{linkedScan.tagId}</div>
                </div>
                {canSaveWeight && (
                  <button
                    type="button"
                    className="dev-chip dev-chip--go"
                    disabled={savingWeight}
                    onClick={() => void handleSaveWeight()}
                  >
                    {trf('Save to {tag}', { tag: linkedScan.tagId })}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-[12px] dev-muted m-0 pt-2 border-t border-(--ui-edge)">
                {tr('Scan an item and place it on the scale to save its weight.')}
              </p>
            )}
          </div>
        </section>
      </div>

      {/* 3. Interactive Chan Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 min-w-0">
          <BorderBeam
            size="line"
            colorVariant="mono"
            theme={orbTheme}
            active={(connecting || !!t?.handling || camLive) && !reducedMotion}
            borderRadius={16}
            className="dev-beam"
          >
            <section className="dev-card h-full">
              <div className="dev-section-head">
                <h2 className="dev-section-title">{tr('OnyxChan Stage')}</h2>
                <div className="flex items-center gap-2">
                  <div className="dev-tabs" role="tablist" aria-label={tr('OnyxChan Stage')}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={stageMode === 'twin'}
                      className={`dev-tab${stageMode === 'twin' ? ' dev-tab--active' : ''}`}
                      style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                      onClick={() => { setStageMode('twin'); setCamLive(false); }}
                    >
                      {tr('3D Twin')}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={stageMode === 'camera'}
                      className={`dev-tab${stageMode === 'camera' ? ' dev-tab--active' : ''}`}
                      style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                      onClick={() => setStageMode('camera')}
                    >
                      <Camera size={12} />
                      {tr('Camera')}
                    </button>
                  </div>
                  {stageMode === 'camera' && (
                    <button
                      type="button"
                      className="dev-chip"
                      disabled={!connected || !camKey.trim()}
                      onClick={() => live.takePhoto()}
                    >
                      {tr('Take photo')}
                    </button>
                  )}
                </div>
              </div>

              {stageMode === 'twin' ? (
                <div className="hw-screen flex-1">
                  <HwStatusBar
                    batteryPct={t?.bat}
                    charging={t?.charging}
                    rssi={t?.rssi}
                    bleState={t?.ble}
                    online={connected}
                  />
                  <div className="relative h-[340px] bg-gradient-to-b from-[#14181F] to-[#0B0D10]">
                    <OnyxChanTwin3D telemetry={t} />
                    {bubbleNode && (
                      <div className="absolute left-3 right-3 bottom-3 z-10">
                        {bubbleNode}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5 flex-1">
                  <div className="hw-screen aspect-[4/3] max-h-[364px] items-center justify-center">
                    {camLive && camError ? (
                      <span role="alert" className="text-[12px] px-6 text-center" style={{ color: '#F87171' }}>
                        {tr('No camera image. Check the camera key.')}
                      </span>
                    ) : camLive && frame ? (
                      <img src={frame} alt={tr('Robot camera')} className="w-full h-full object-contain" />
                    ) : live.lastPhotoUrl ? (
                      <img src={live.lastPhotoUrl} alt={tr('Last photo')} className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-[12px] px-6 text-center" style={{ color: '#94A3B8' }}>
                        {camKey.trim() ? tr('Camera off') : tr('Enter the camera key from the robot boot log')}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      className={`dev-chip${camLive ? ' dev-chip--danger' : ' dev-chip--go'}`}
                      disabled={!camKey.trim()}
                      onClick={() => setCamLive(v => !v)}
                    >
                      {camLive ? <><CameraOff size={13} />{tr('Stop')}</> : <><Camera size={13} />{tr('Live view')}</>}
                    </button>
                    {live.lastPhotoUrl && (
                      <a
                        href={live.lastPhotoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[12px] font-medium"
                        style={{ color: 'var(--ui-accent-text)' }}
                      >
                        {tr('Open last photo')}
                      </a>
                    )}
                  </div>
                  <p className="text-[11px] dev-muted m-0">
                    {tr('The robot pauses its Bluetooth scanner while the camera is in use.')}
                  </p>
                </div>
              )}
            </section>
          </BorderBeam>
        </div>

        {/* Control Deck */}
        <section className="dev-card xl:col-span-5">
          <div className="dev-section-head">
            <h2 className="dev-section-title"><Gamepad2 size={14} />{tr('Remote control')}</h2>
            <button
              type="button"
              className="dev-chip"
              style={{ minHeight: 28, padding: '0 9px' }}
              disabled={!connected}
              onClick={() => live.gesture('center')}
            >
              {tr('center')}
            </button>
          </div>

          <div className="flex items-center justify-center gap-6 py-1">
            <Joystick onMove={live.joystick} disabled={!connected} />
            <div className="flex flex-col gap-2 min-w-[92px]">
              <div className="dev-well">
                <div className="dev-label">Pan</div>
                <div className="dev-value text-[16px]">{t ? `${t.head_pan_deg.toFixed(0)}°` : '--'}</div>
              </div>
              <div className="dev-well">
                <div className="dev-label">Tilt</div>
                <div className="dev-value text-[16px]">{t ? `${t.head_tilt_deg.toFixed(0)}°` : '--'}</div>
              </div>
            </div>
          </div>

          {/* Expressions */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="dev-label">{tr('Face')}</span>
              <button
                type="button"
                className="text-[11px] font-semibold"
                style={{ color: 'var(--ui-accent-text)', background: 'transparent', border: 0, cursor: 'pointer' }}
                onClick={() => setShowAllFaces(v => !v)}
              >
                {showAllFaces ? tr('Less') : tr('All 28')}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visibleFaces.map(f => (
                <button
                  key={f}
                  type="button"
                  className={`dev-chip${activeExpr === f ? ' dev-chip--active' : ''}`}
                  style={{ minHeight: 28, padding: '0 9px', fontSize: 11.5 }}
                  disabled={!connected}
                  onClick={() => live.setFace(f)}
                >
                  {tr(f)}
                </button>
              ))}
            </div>
          </div>

          {/* Firmware Gestures */}
          <div className="flex flex-col gap-1.5">
            <span className="dev-label">{tr('Gestures')}</span>
            <div className="flex flex-wrap gap-1.5">
              {GESTURES.map(g => (
                <button
                  key={g}
                  type="button"
                  className="dev-chip"
                  style={{ minHeight: 28, padding: '0 9px', fontSize: 11.5 }}
                  disabled={!connected}
                  onClick={() => live.gesture(g)}
                >
                  {tr(g)}
                </button>
              ))}
            </div>
          </div>

          {/* Screen Bubble Message */}
          <form
            className="flex gap-2"
            onSubmit={e => {
              e.preventDefault();
              if (sayText.trim()) {
                live.say(sayText.trim());
                setSayText('');
              }
            }}
          >
            <input
              value={sayText}
              onChange={e => setSayText(e.target.value)}
              placeholder={tr('Show on screen bubble')}
              aria-label={tr('Screen bubble')}
              className="dev-input flex-1"
            />
            <button type="submit" className="dev-chip dev-chip--go" disabled={!connected || !sayText.trim()} aria-label={tr('Show on screen bubble')}>
              <MessageSquare size={14} />
            </button>
          </form>

          {/* Push Item Card via MCP Gateway */}
          <form className="flex flex-col gap-1.5 pt-2 border-t border-(--ui-edge)" onSubmit={handlePushCard}>
            <span className="dev-label">{tr('Push item card')}</span>
            <div className="flex gap-2">
              <input
                value={cardQuery}
                onChange={e => setCardQuery(e.target.value)}
                placeholder="TE82630HFF"
                aria-label={tr('Push item card')}
                className="dev-input dev-input--mono flex-1"
              />
              <button
                type="submit"
                className="dev-chip"
                disabled={!matchingCardItem || pushingCard}
              >
                <Send size={13} />
                {tr('Send card')}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* 4. Live Telemetry & Scan Stream Row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section className="dev-card xl:col-span-7">
          <div className="dev-section-head">
            <h2 className="dev-section-title"><Activity size={14} />{tr('Telemetry')}</h2>
            <span className="dev-label">60s · 5 Hz</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <Spark label={tr('Chip temp')} unit="°C" values={series(x => x.chip_temp_c)} color="#f59e0b" icon={<Thermometer size={11} />} />
            <Spark label={tr('Battery')} unit="V" values={series(x => x.vbat)} color="#22c55e" icon={<Battery size={11} />} />
            <Spark label="Wi-Fi" unit="dBm" values={series(x => x.rssi)} color="#06b6d4" icon={<Wifi size={11} />} />
            <Spark label={tr('Accel')} unit="g" values={series(x => Math.hypot(...x.acc))} color="#38bdf8" icon={<Activity size={11} />} />
            <Spark label={tr('Pitch')} unit="°" values={series(x => x.pitch)} color="#a78bfa" icon={<ScanLine size={11} />} />
            <Spark label={tr('Gyro')} unit="°/s" values={series(x => Math.hypot(...x.gyr))} color="#f472b6" icon={<Activity size={11} />} />
          </div>
        </section>

        <section className="dev-card xl:col-span-5">
          <div className="dev-section-head">
            <h2 className="dev-section-title"><ScanLine size={14} />{tr('Live scans')}</h2>
            <label className="inline-flex items-center gap-1.5 text-[11.5px] dev-dim cursor-pointer">
              <input type="checkbox" checked={forwardScans} onChange={e => setForwardScans(e.target.checked)} />
              <span>{workflow !== 'idle' ? workflow : tr('Send scans to the bridge workflow')}</span>
            </label>
          </div>

          <ul className="flex flex-col gap-2 max-h-60 overflow-auto m-0 p-0 list-none">
            {live.scans.length === 0 && (
              <li className="dev-well text-[12px] dev-muted text-center py-6">
                {tr('No scans yet')}
              </li>
            )}
            {live.scans.map(s => {
              const it = findItemByCode(s.tagId);
              const prefix = /^[A-Z]+/.exec(s.tagId.trim().toUpperCase())?.[0] ?? '';
              return (
                <li
                  key={`${s.at}-${s.tagId}`}
                  className="dev-well flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ItemTag
                      item={it?.data ?? { item_id: `${prefix}-0`, book_barcode: s.tagId }}
                      size="md"
                    />
                    <span className="dev-pill" style={{ height: 20, fontSize: 10 }}>
                      {s.source === 'stick' ? tr('On stick') : tr('On robot')}
                    </span>
                    {s.onSd && (
                      <span className="dev-pill dev-pill--ok" style={{ height: 20, fontSize: 10 }}>
                        {tr('on SD')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono dev-muted">
                      {new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                    {it && (
                      <button type="button" className="dev-chip" style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }} onClick={() => openInIsland(it)}>
                        {tr('Open in Island')}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
};
