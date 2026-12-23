/**
 * OnyxChanLivePanel.tsx
 *
 * Live view and remote control of an OnyxChan robot: 3D twin, joystick, faces and gestures, camera viewer and
 * photo, IMU / heat / battery charts, and the barcode reads (optionally handed to the Pico bridge workflow).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  Battery, BatteryCharging, Bluetooth, Camera, CameraOff, Cpu, Gamepad2, Link2, Link2Off, MessageSquare, ScanLine,
  Thermometer, UserCheck, Wifi,
} from 'lucide-react';
import { userAtom } from '../../../lib/atoms';
import { picoRealtimePayloadAtom, picoWorkflowStateAtom } from '../../../lib/picoAtoms';
import { tr } from '../../../lib/i18n';
import { OnyxChanTwin3D } from './OnyxChanTwin3D';
import { blockedByMixedContent, ONYXCHAN_TAILNET_URL, OnyxChanTelemetry, pickRobotAddress, useOnyxChanLive } from './useOnyxChanLive';
import { robotAutoConnectAtom, robotPanelLinkAtom } from './useRobotLink';

const FACES = ['neutral', 'happy', 'love', 'surprised', 'sleepy', 'dizzy', 'sad', 'angry'];
const GESTURES = ['nod', 'shake', 'left', 'right', 'up', 'down', 'center'];
const BLE_STATE = ['off', 'idle', 'searching', 'connecting', 'connected']; // firmware scanner_ble_state_t order

const card = 'liquid-panel p-4';
const chip = 'liquid-control px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40 pointer-coarse:min-h-11';

const Spark: React.FC<{ label: string; unit: string; values: number[]; color: string; icon: React.ReactNode }> = ({ label, unit, values, color, icon }) => {
  const last = values.length ? values[values.length - 1] : undefined;
  let path = '';
  if (values.length > 1) {
    const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
    path = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * 100).toFixed(1)},${(28 - ((v - lo) / span) * 26).toFixed(1)}`).join(' ');
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-(--lq-ink)/60">
        <span className="flex items-center gap-1.5">{icon}{label}</span>
        <span className="font-mono text-(--lq-ink) normal-case tracking-normal">{last === undefined ? '-' : `${last.toFixed(1)} ${unit}`}</span>
      </div>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-8">
        <path d={path} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
};

const Joystick: React.FC<{ onMove: (x: number, y: number) => void; disabled: boolean }> = ({ onMove, disabled }) => {
  const padRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const move = (e: React.PointerEvent, release = false) => {
    const r = padRef.current!.getBoundingClientRect();
    let x = release ? 0 : (e.clientX - r.left - r.width / 2) / (r.width / 2 - 28);
    let y = release ? 0 : -(e.clientY - r.top - r.height / 2) / (r.height / 2 - 28);
    const n = Math.hypot(x, y);
    if (n > 1) { x /= n; y /= n; }
    setPos({ x, y });
    onMove(x, y);
  };
  useEffect(() => { // arrow keys drive the head while the pad has focus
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
      className={`relative w-44 h-44 rounded-full border border-white/10 bg-black/40 touch-none select-none outline-none focus:ring-2 focus:ring-cyan-500/50 ${disabled ? 'opacity-40 pointer-events-none' : 'cursor-grab'}`}
      onPointerDown={e => { (e.target as HTMLElement).setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={e => { if (e.buttons) move(e); }}
      onPointerUp={e => move(e, true)}
      onPointerCancel={e => move(e, true)}
    >
      <div className="absolute inset-1/2 w-px h-px" />
      <div
        className="absolute w-14 h-14 rounded-full bg-cyan-500/80 shadow-lg shadow-cyan-500/20 -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${50 + pos.x * 34}%`, top: `${50 - pos.y * 34}%` }}
      />
    </div>
  );
};

export const OnyxChanLivePanel: React.FC = () => {
  // Two saved addresses; the page protocol picks one: https pages can only use wss:// (Tailscale), http pages
  // (local dev) go straight to the robot on the LAN when its address is set.
  const [lanAddress, setLanAddress] = useState(() => {
    const old = localStorage.getItem('onyxchan.live.address') || ''; // single-field setting from the first version
    return localStorage.getItem('onyxchan.live.lan') ?? (/^(wss|https):/i.test(old) ? '' : old);
  });
  const [tailnetAddress, setTailnetAddress] = useState(() => localStorage.getItem('onyxchan.live.tailnet') || ONYXCHAN_TAILNET_URL);
  const [showAddresses, setShowAddresses] = useState(false);
  const { address, useTailnet } = pickRobotAddress(lanAddress, tailnetAddress);
  const [key, setKey] = useState(() => localStorage.getItem('onyxchan.live.key') || '');
  const [forwardScans, setForwardScans] = useState(() => localStorage.getItem('onyxchan.live.forward') !== '0');
  const [camLive, setCamLive] = useState(false);
  const [frame, setFrame] = useState<string | null>(null);
  const [camError, setCamError] = useState(false);
  const [sayText, setSayText] = useState('');
  const setRealtimePayload = useSetAtom(picoRealtimePayloadAtom);
  const workflow = useAtomValue(picoWorkflowStateAtom);
  const [auto, setAuto] = useAtom(robotAutoConnectAtom);
  const setPanelLink = useSetAtom(robotPanelLinkAtom);
  const forwardRef = useRef(false);
  forwardRef.current = forwardScans && workflow !== 'idle'; // idle: the island toast offers Open, a read never changes the view

  const userEmail = useAtomValue(userAtom)?.email;
  const live = useOnyxChanLive(address, key, scan => {
    // hand the read to the active Pico bridge workflow
    if (forwardRef.current) setRealtimePayload({ deviceId: 'onyxchan-live', scanType: 'BARCODE', tagId: scan.tagId, timestamp: scan.at });
  }, userEmail);
  const connected = live.status === 'connected';
  const t = live.telemetry;

  // Connected once: this browser keeps the link (useRobotLink takes over when the panel closes) until Disconnect.
  useEffect(() => { if (auto) live.connect(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (connected) setAuto(true); }, [connected, setAuto]);
  const linkOpen = connected || live.status === 'connecting';
  useEffect(() => {
    setPanelLink(linkOpen);
    return () => setPanelLink(false);
  }, [linkOpen, setPanelLink]);

  useEffect(() => { localStorage.setItem('onyxchan.live.lan', lanAddress); }, [lanAddress]);
  useEffect(() => { localStorage.setItem('onyxchan.live.tailnet', tailnetAddress); }, [tailnetAddress]);
  useEffect(() => { localStorage.setItem('onyxchan.live.key', key); }, [key]);
  useEffect(() => { localStorage.setItem('onyxchan.live.forward', forwardScans ? '1' : '0'); }, [forwardScans]);

  // camera: fetch the next frame 100 ms after the last one loaded (the robot serves about 5-8 frames a second)
  useEffect(() => {
    if (!camLive) return;
    let stop = false, fails = 0, timer: ReturnType<typeof setTimeout>;
    setCamError(false);
    const next = () => {
      const url = live.cameraFrameUrl();
      if (!url || stop) return;
      const img = new Image();
      img.onload = () => { if (!stop) { fails = 0; setCamError(false); setFrame(url); timer = setTimeout(next, 100); } };
      img.onerror = () => { if (!stop) { if (++fails > 1) setCamError(true); timer = setTimeout(next, 1000); } }; // one dropped frame is normal
      img.src = url;
    };
    next();
    return () => { stop = true; clearTimeout(timer); };
  }, [camLive, address, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const series = (pick: (x: OnyxChanTelemetry) => number) => live.history.map(pick);
  const mixed = blockedByMixedContent(address);

  return (
    <div className="flex flex-col gap-4">
      {/* connection */}
      <div className={`${card} flex flex-wrap items-center gap-3`}>
        <span className={`w-2.5 h-2.5 rounded-full ${connected ? 'bg-emerald-400' : live.status === 'connecting' ? 'bg-amber-400 animate-pulse' : live.status === 'error' ? 'bg-rose-500' : 'bg-neutral-600'}`} />
        <span className="text-xs font-bold uppercase tracking-wider text-(--lq-ink)">{tr('OnyxChan Live')}</span>
        <button
          className="flex-1 min-w-[220px] text-left bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs font-mono text-(--lq-ink) hover:border-white/20"
          onClick={() => setShowAddresses(v => !v)}
          title={tr('Change addresses')}
        >
          <span className="text-[10px] uppercase tracking-widest text-(--lq-ink)/60 mr-2">{useTailnet ? tr('Tailscale') : tr('LAN')}</span>
          {address || tr('Set the robot address')}
        </button>
        <input
          value={key}
          onChange={e => setKey(e.target.value)}
          placeholder={tr('Camera key')}
          type="password"
          autoComplete="off"
          className="w-32 bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-(--lq-ink) font-mono"
        />
        {connected ? (
          <button className={chip} onClick={() => { setAuto(false); live.disconnect(); }}><Link2Off size={13} className="inline mr-1" />{tr('Disconnect')}</button>
        ) : (
          <button className={chip} onClick={live.connect} disabled={!address.trim()}><Link2 size={13} className="inline mr-1" />{tr('Connect')}</button>
        )}
        {connected && live.linkedByEmail && (
          <span className="inline-flex items-center gap-1 text-[11px] text-(--ui-ok)"><UserCheck size={13} />{tr('Linked to your account')}</span>
        )}
        {showAddresses && (
          <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[10px] uppercase tracking-widest text-(--lq-ink)/60">
              {tr('LAN address (used when the app runs on http)')}
              <input
                value={lanAddress}
                onChange={e => setLanAddress(e.target.value)}
                placeholder="192.168.1.137"
                className="bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-(--lq-ink) font-mono normal-case tracking-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-[10px] uppercase tracking-widest text-(--lq-ink)/60">
              {tr('Tailscale address (used on https, or when no LAN address is set)')}
              <input
                value={tailnetAddress}
                onChange={e => setTailnetAddress(e.target.value)}
                placeholder={ONYXCHAN_TAILNET_URL}
                className="bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-(--lq-ink) font-mono normal-case tracking-normal"
              />
            </label>
          </div>
        )}
        {(live.error || mixed) && (
          <p className="w-full text-[11px] text-(--ui-bad)">
            {mixed ? tr('This page is https: the browser blocks ws:// to the robot. Use the Tailscale wss:// address or run the app locally.') : live.error}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* 3D twin + status */}
        <div className={`${card} xl:col-span-7 flex flex-col gap-3`}>
          <div className="h-[340px] rounded-xl overflow-hidden bg-gradient-to-b from-neutral-800/40 to-black/40">
            <OnyxChanTwin3D telemetry={t} />
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] font-mono text-(--lq-ink)">
            <span className="flex items-center gap-1">{t?.charging ? <BatteryCharging size={13} /> : <Battery size={13} />}{t ? `${t.bat}% ${t.vbat.toFixed(2)} V` : '-'}</span>
            <span className="flex items-center gap-1"><Thermometer size={13} />{t ? `${t.chip_temp_c.toFixed(1)} °C` : '-'}</span>
            <span className="flex items-center gap-1"><Wifi size={13} />{t ? `${t.rssi} dBm` : '-'}</span>
            <span className="flex items-center gap-1"><Bluetooth size={13} />{t ? tr(BLE_STATE[t.ble] ?? String(t.ble)) : '-'}</span>
            <span className="flex items-center gap-1"><Cpu size={13} />{t ? `${Math.round(t.heap / 1024)} KB (${tr('min')} ${Math.round(t.heap_min / 1024)})` : '-'}</span>
            <span>{t ? `${tr('Head')} ${t.head_pan_deg.toFixed(0)}° / ${t.head_tilt_deg.toFixed(0)}°` : ''}</span>
            <span>{t ? `${tr('Face')}: ${tr(t.expression)}` : ''}</span>
            {t?.handling && <span className="text-(--ui-warn)">{tr('Being handled')}</span>}
          </div>
        </div>

        {/* control */}
        <div className={`${card} xl:col-span-5 flex flex-col gap-4`}>
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-(--lq-ink)/60"><Gamepad2 size={13} />{tr('Remote control')}</div>
          <div className="flex justify-center"><Joystick onMove={live.joystick} disabled={!connected} /></div>
          <div className="flex flex-wrap gap-1.5">
            {FACES.map(f => <button key={f} className={chip} disabled={!connected} onClick={() => live.setFace(f)}>{tr(f)}</button>)}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GESTURES.map(g => <button key={g} className={chip} disabled={!connected} onClick={() => live.gesture(g)}>{tr(g)}</button>)}
          </div>
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (sayText.trim()) { live.say(sayText.trim()); setSayText(''); } }}>
            <input value={sayText} onChange={e => setSayText(e.target.value)} placeholder={tr('Show text in the chat bubble')} className="flex-1 bg-black/40 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-(--lq-ink)" />
            <button className={chip} disabled={!connected}><MessageSquare size={13} /></button>
          </form>
        </div>

        {/* camera */}
        <div className={`${card} xl:col-span-5 flex flex-col gap-3`}>
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-(--lq-ink)/60 mr-auto"><Camera size={13} />{tr('Camera')}</span>
            <button className={chip} disabled={!key.trim()} onClick={() => setCamLive(v => !v)}>
              {camLive ? <><CameraOff size={13} className="inline mr-1" />{tr('Stop')}</> : tr('Live view')}
            </button>
            <button className={chip} disabled={!connected || !key.trim()} onClick={live.takePhoto}>{tr('Take photo')}</button>
          </div>
          <div className="aspect-[4/3] rounded-xl bg-black/50 overflow-hidden flex items-center justify-center">
            {camLive && camError ? <span role="alert" className="text-[11px] text-(--ui-bad) px-6 text-center">{tr('No camera image. Check the camera key.')}</span>
              : camLive && frame ? <img src={frame} alt={tr('Robot camera')} className="w-full h-full object-contain" />
              : live.lastPhotoUrl ? <img src={live.lastPhotoUrl} alt={tr('Last photo')} className="w-full h-full object-contain" />
              : <span className="text-[11px] text-(--lq-ink)/60 px-6 text-center">{key.trim() ? tr('Camera off') : tr('Enter the camera key from the robot boot log')}</span>}
          </div>
          {live.lastPhotoUrl && <a href={live.lastPhotoUrl} target="_blank" rel="noreferrer" className="text-[11px] text-(--ui-accent-text) truncate">{tr('Open last photo')}</a>}
          <p className="text-[10px] text-(--lq-ink)/60">{tr('The robot pauses its Bluetooth scanner while the camera is in use.')}</p>
        </div>

        {/* telemetry */}
        <div className={`${card} xl:col-span-4 flex flex-col gap-3`}>
          <Spark label={tr('Chip temp')} unit="°C" values={series(x => x.chip_temp_c)} color="#f59e0b" icon={<Thermometer size={11} />} />
          <Spark label={tr('Accel')} unit="g" values={series(x => Math.hypot(...x.acc))} color="#22d3ee" icon={<ScanLine size={11} />} />
          <Spark label={tr('Gyro')} unit="°/s" values={series(x => Math.hypot(...x.gyr))} color="#a78bfa" icon={<ScanLine size={11} />} />
          <Spark label={tr('Pitch')} unit="°" values={series(x => x.pitch)} color="#34d399" icon={<ScanLine size={11} />} />
          <Spark label={tr('Battery')} unit="V" values={series(x => x.vbat)} color="#84cc16" icon={<Battery size={11} />} />
        </div>

        {/* scans */}
        <div className={`${card} xl:col-span-3 flex flex-col gap-2`}>
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-(--lq-ink)/60"><ScanLine size={13} />{tr('Scans')}</div>
          <label className="flex items-center gap-2 text-[11px] text-(--lq-ink)">
            <input type="checkbox" checked={forwardScans} onChange={e => setForwardScans(e.target.checked)} />
            {tr('Send scans to the bridge workflow')}
          </label>
          <ul className="flex flex-col gap-1 max-h-60 overflow-auto font-mono text-[11px]">
            {live.scans.length === 0 && <li className="text-(--lq-ink)/60">{tr('No scans yet')}</li>}
            {live.scans.map(s => (
              <li key={s.at + s.tagId} className="flex justify-between gap-2">
                <span className="text-(--lq-ink) truncate" title={s.payload}>{s.tagId}</span>
                <span className={s.onSd ? 'text-(--ui-ok)' : 'text-(--lq-ink)/60'}>{s.onSd ? tr('on SD') : new Date(s.at).toLocaleTimeString()}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
