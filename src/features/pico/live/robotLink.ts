/**
 * The one link to Chan and the stick, shared by the Devices view, the island toasts and every screen. Through the relay
 * each device has its own connection; on the LAN it is Chan's live API (port 8080), which also speaks for the stick. `useRobotLink` is mounted once; a hidden tab holds no socket. Telemetry is never asked for (?t=0).
 *
 * <address> is "host:8080" on the LAN (http pages and localhost dev only: browsers block ws:// from https), or a full
 * "wss://..." URL when the robot is published with `tailscale serve`.
 */
import { useEffect, useRef } from 'react';
import { atom, getDefaultStore, useAtomValue } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import { devicesPanelOpenAtom, userAtom } from '../../../lib/atoms';
import { supabase } from '../../../lib/supabase';
import { findItemByCode } from '../../../lib/companionHardware';
import { loadInventoryRow, updateInventoryItem } from '../../../lib/inventoryCreate';
import { hasDevices } from '../../../lib/navAccess';
import { tr, trf } from '../../../lib/i18n';
import toast from '../../onyxIsland/notify/toast';
import { dismissNotification } from '../../onyxIsland/notify/store';
import { islandItemAtom, islandModeAtom, islandPaneAtom } from '../../onyxIsland/islandState';
import { applyMessage, dropLink, initialRobotState, offerKg, pairedRead, RobotState, savableKg } from './robotModel';
import { showRobotToast } from './robotToasts';
import { connectStickBle, disconnectStickBle, isStickBleConnected, sendStickBle } from './stickBle';

/** Cloud relay (Cloudflare Workers + Durable Object) joined by Chan, the stick and their owner's app from any network. */
export const ONYXCHAN_RELAY_URL = 'wss://onyxchan-relay.onyxchan-relay.workers.dev/app';

/** Legacy tailnet URL migrated to ONYXCHAN_RELAY_URL when stored unchanged. */
const LEGACY_TAILNET_URL = 'wss://g7.tail2a809e.ts.net:10443';

/** True when a WebSocket URL points at the Cloudflare relay /app endpoint. */
export function isRelayUrl(wsUrl: string): boolean {
  try {
    return new URL(wsUrl).pathname === '/app';
  } catch {
    return /\/app$/i.test(wsUrl.trim());
  }
}

/** The address to use on this page: https pages can only use the relay one, http pages prefer the LAN one. */
export function pickRobotAddress(lan: string, remote: string): { address: string; useTailnet: boolean } {
  const useTailnet = (typeof window !== 'undefined' && window.location.protocol === 'https:') || !lan.trim();
  return { address: useTailnet ? remote : lan, useTailnet };
}

/** Base URLs for an address: "1.2.3.4:8080", "host:8443" or a full ws://, wss://, http:// or https:// URL. */
export function onyxChanUrls(address: string): { ws: string; http: string } | null {
  const a = address.trim().replace(/\/+$/, '');
  if (!a) return null;
  const m = a.match(/^(wss?|https?):\/\/(.+)$/i);
  if (m) {
    const secure = /s$/i.test(m[1]);
    return { ws: `${secure ? 'wss' : 'ws'}://${m[2]}`, http: `${secure ? 'https' : 'http'}://${m[2]}` };
  }
  const host = /:\d+$/.test(a) ? a : `${a}:8080`;
  return { ws: `ws://${host}`, http: `http://${host}` };
}

/** True when the browser will refuse this address (plain ws:// from an https page, not loopback). */
export function blockedByMixedContent(address: string): boolean {
  const u = onyxChanUrls(address);
  if (!u || typeof window === 'undefined' || window.location.protocol !== 'https:') return false;
  if (u.ws.startsWith('wss://')) return false;
  return !/^ws:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(u.ws);
}

const store = getDefaultStore();

export const robotAtom = atom<RobotState>(initialRobotState);
export const robotEnabledAtom = atomWithStorage<boolean | null>('onyxchan.live.auto', null, undefined, { getOnInit: true });
export const stickBleStatusAtom = atom<'off' | 'connecting' | 'connected'>('off');

function savedAddress() {
  const old = localStorage.getItem('onyxchan.live.address') || '';
  const storedRemote = localStorage.getItem('onyxchan.live.tailnet') || '';
  return {
    lan: localStorage.getItem('onyxchan.live.lan') ?? (/^(wss|https):/i.test(old) ? '' : old),
    tailnet: !storedRemote || storedRemote === LEGACY_TAILNET_URL ? ONYXCHAN_RELAY_URL : storedRemote,
  };
}
const addressValueAtom = atom(savedAddress());
export const robotAddressAtom = atom(
  get => get(addressValueAtom),
  (_get, set, next: { lan: string; tailnet: string }) => {
    localStorage.setItem('onyxchan.live.lan', next.lan);
    localStorage.setItem('onyxchan.live.tailnet', next.tailnet);
    set(addressValueAtom, next);
  },
);

// ---- the socket ----

let ws: WebSocket | null = null;
let active = false;   // the hook wants a link
let viewOpen = false; // the Devices panel is on screen: ping and retry fast
let email = '';
let failures = 0;     // attempts in a row that never opened
const silent = { link: 0, chan: 0, stick: 0 }; // pings without any message back, in all and from each device
let setId = Math.floor(Math.random() * 1e6); // replies are broadcast to every client
let openSeq = 0; // guards async relay session lookup against stale close/reopen
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let connectTimer: ReturnType<typeof setTimeout> | undefined;
let oldTimer: ReturnType<typeof setTimeout> | undefined;
let setTimer: ReturnType<typeof setTimeout> | undefined;
let pingTimer: ReturnType<typeof setInterval> | undefined;

const patch = (p: Partial<RobotState>) => store.set(robotAtom, { ...store.get(robotAtom), ...p });

function send(payload: Record<string, unknown>): boolean {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(payload));
  return true;
}

/** The only way a link ends: nothing from it may stay on screen, least of all a Save button. */
function close() {
  openSeq++;
  clearTimeout(retryTimer);
  clearTimeout(connectTimer);
  clearTimeout(oldTimer);
  clearTimeout(setTimer);
  clearInterval(pingTimer);
  if (ws) {
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    ws.close();
    ws = null;
  }
  const prev = store.get(robotAtom);
  if (isStickBleConnected() && prev.stick) {
    // Keep the live BLE Stick link intact even when Wi-Fi/relay drops.
    store.set(robotAtom, { ...dropLink(prev), status: 'linked', stick: prev.stick });
  } else {
    store.set(robotAtom, dropLink(prev));
    dismissNotification('robot-live');
    showRobotToast('clear', store.get(robotAtom));
  }
}

function fail(opened: boolean) {
  const was = store.get(robotAtom).status;
  close();
  if (!opened) failures++;
  if (!isStickBleConnected()) {
    patch({ status: was === 'linked' || was === 'lost' ? 'lost' : 'offline' });
  }
  const wait = viewOpen ? 4000 : Math.min(2000 * 2 ** Math.max(failures - 1, 0), 60_000);
  retryTimer = setTimeout(open, wait);
}

// A device that loses power never closes its socket: two silent pings mean it is gone. The relay itself answers too.
function startPing(relay: boolean) {
  clearInterval(pingTimer);
  silent.link = silent.chan = silent.stick = 0;
  pingTimer = setInterval(() => {
    const s = store.get(robotAtom);
    const gone = { chan: s.chan && silent.chan >= 2, stick: !!s.stick && silent.stick >= 2 };
    if (silent.link >= 2 || (gone.chan && !relay)) { fail(true); return; }
    if (gone.chan || gone.stick) take({ type: 'here', robot: s.chan && !gone.chan, stick: !!s.stick && !gone.stick });
    silent.link++;
    silent.chan++;
    silent.stick++;
    send({ type: 'ping' });
  }, viewOpen ? 3000 : 25_000);
}

/** Asks Chan for everything; it sends scans and weight only to the app of the person whose email it has. */
function hello() {
  send({ type: 'user', email });
  send({ type: 'devices' });
  send({ type: 'weight' }); // the current reading; later changes are pushed
}

/** One message into the state, and its toast. */
function take(msg: any) {
  const before = store.get(robotAtom);
  const next = applyMessage(before, msg, Date.now());
  if (next !== before) {
    store.set(robotAtom, next);
    if (!next.weight && (before.weight || msg.type === 'weight')) showRobotToast('clear', next);
    else if (msg.type === 'scan') showRobotToast('scan', next);
    else if (msg.type === 'weight' && next.weight) showRobotToast('weight', next);
    if (before.pending && !next.pending) clearTimeout(setTimer);
  }
  return next;
}

async function open() {
  clearTimeout(retryTimer);
  if (!active || ws || document.hidden) return;
  const seq = ++openSeq;
  const saved = store.get(robotAddressAtom);
  let { address } = pickRobotAddress(saved.lan, saved.tailnet);
  // An http page can reach both addresses: take turns until one opens.
  if (failures % 2 && window.location.protocol !== 'https:') address = saved.tailnet;
  const urls = onyxChanUrls(address);
  if (!urls) { patch({ status: 'offline' }); return; }
  if (blockedByMixedContent(address)) { patch({ status: 'blocked' }); return; }
  // Background retries keep saying "offline" or "lost".
  if (!['offline', 'lost'].includes(store.get(robotAtom).status)) patch({ status: 'connecting' });
  const relay = isRelayUrl(urls.ws);
  let sock: WebSocket;
  try {
    if (relay) {
      const { data } = await supabase.auth.getSession();
      if (seq !== openSeq || !active || ws || document.hidden) return;
      const token = data.session?.access_token;
      if (!token) { fail(false); return; }
      sock = new WebSocket(urls.ws, ['onyx', token]);
    } else {
      sock = new WebSocket(`${urls.ws}/ws?t=0`);
    }
  } catch { // a half-typed address
    if (seq === openSeq) patch({ status: 'offline' });
    return;
  }
  if (seq !== openSeq || !active || ws || document.hidden) { sock.close(); return; }
  ws = sock;
  let opened = false;
  connectTimer = setTimeout(() => fail(false), 6000);
  sock.onopen = () => {
    opened = true;
    failures = 0;
    clearTimeout(connectTimer);
    hello();
    startPing(relay);
  };
  sock.onclose = ev => {
    if (ev.code === 4401 && relay) {
      // The sign-in ran out, about once an hour. The devices are still there: keep the read and weight on screen.
      clearInterval(pingTimer);
      ws = null;
      const retrySeq = ++openSeq;
      void supabase.auth.refreshSession().catch(() => {}).then(() => {
        if (active && retrySeq === openSeq) retryTimer = setTimeout(open, 500);
      });
      return;
    }
    fail(opened);
  };
  sock.onerror = () => fail(opened);
  sock.onmessage = ev => {
    let msg: any;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    silent.link = 0;
    if (msg?.type !== 'here') silent[msg?.from === 'stick' ? 'stick' : 'chan'] = 0;
    const before = store.get(robotAtom);
    const next = take(msg);
    if (msg?.type === 'here') {
      if (msg.robot && !next.chan) hello(); // it just came, or has not answered yet
    } else if (msg?.type === 'user' && next !== before) {
      if (next.status === 'other') { // another person's robot: tried again only on a reset
        close();
        patch({ status: 'other' });
        return;
      }
      if (viewOpen) send({ type: 'settings' });
      clearTimeout(oldTimer);
      oldTimer = setTimeout(() => { const s = store.get(robotAtom); if (s.chan && !s.devices) patch({ devices: 'old' }); }, 2000);
    }
  };
}

function setViewOpen(value: boolean) {
  if (value === viewOpen) return;
  viewOpen = value;
  if (!active) return;
  if (ws?.readyState === WebSocket.OPEN) {
    startPing(isRelayUrl(ws.url));
    if (value && store.get(robotAtom).chan) send({ type: 'settings' });
  } else if (value && !ws && ['offline', 'lost', 'other'].includes(store.get(robotAtom).status)) {
    open();
  }
}

export function retryNow(): void {
  if (!active) return;
  failures = 0;
  close();
  patch({ status: 'connecting' });
  open();
}

function onVisible() {
  if (document.hidden) {
    close();
    if (!isStickBleConnected()) patch({ status: 'connecting' });
    return;
  }
  failures = 0;
  if (!ws) {
    if (!isStickBleConnected()) patch({ status: 'connecting' });
    open();
  }
}

function onOnline() {
  failures = 0;
  open();
}

export function useRobotLink(): void {
  const user = useAtomValue(userAtom);
  const choice = useAtomValue(robotEnabledAtom);
  const saved = useAtomValue(robotAddressAtom);
  const userId = user?.id;
  const userEmail = user?.email ?? '';
  // Developers' apps look for the devices by themselves; anyone who pressed Connect (or switched it off) keeps that.
  // A stored choice from an older app must not open a socket for a client or vendor account.
  const enabled = !!userId && !/^(Client|Vendor)/.test(user?.role ?? '') && (choice ?? hasDevices(user?.role));
  const { address } = pickRobotAddress(saved.lan, saved.tailnet);
  const onView = useAtomValue(devicesPanelOpenAtom);
  const lastAddress = useRef(address);

  useEffect(() => setViewOpen(onView), [onView]);

  // Another person in the same tab must not see these reads.
  useEffect(() => () => store.set(robotAtom, initialRobotState), [userId]);

  useEffect(() => {
    if (!enabled) { patch({ status: 'off' }); return; }
    email = userEmail;
    // Wait while an address is being typed, so half an address is not sent the email.
    const delay = lastAddress.current === address ? 0 : 800;
    const start = setTimeout(() => {
      lastAddress.current = address;
      active = true;
      failures = 0;
      patch({ status: 'connecting' });
      open();
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', onOnline);
    }, delay);
    return () => {
      clearTimeout(start);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      active = false;
      close();
    };
  }, [enabled, userEmail, address]);
}

// ---- commands ----

export const sendFace = (name: string): boolean => send({ type: 'face', expression: name, ms: 5000 });

export const sendGesture = (name: string): boolean => send({ type: 'gesture', name });

/** Normalized -1..1 joystick frame for Chan's head servos (pan ±45 deg, tilt 12 + y*24 deg). */
export const sendJoystick = (x: number, y: number): boolean =>
  send({ type: 'joystick', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });

/** Direct servo target (not rate-limited by the joystick gate; ideal for centering on release). */
export const sendServo = (pan: number, tilt: number, ms = 300): boolean =>
  send({ type: 'servo', pan, tilt, ms });

export function sendText(text: string): boolean {
  const t = text.trim().slice(0, 120); // the robot takes less than 1 KB a message
  if (!t || !send({ type: 'tts', text: t })) return false;
  patch({ message: { text: t, at: Date.now() } });
  return true;
}

/** Handles a direct BLE message from Onyx Stick (offline lookup reply uses non-financial fields only). */
function handleStickBleMessage(msg: any) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'lookup' && typeof msg.tagId === 'string') {
    const tag = msg.tagId.trim().toUpperCase();
    const item = tag ? findItemByCode(tag) : undefined;
    if (!item) {
      if (tag) void sendStickBle({ type: 'item_miss', tagId: tag });
      return;
    }
    const d = (item.data ?? item) as Record<string, any>;
    const rawVendor = String(d.vendor_id ?? d.vendor ?? tag.slice(0, 2)).trim().toUpperCase();
    const vendorCode = /^[A-Z]{2}$/.test(rawVendor) ? rawVendor : tag.slice(0, 2);
    const slim: Record<string, unknown> = {
      item_id: String(d.item_id ?? item.item_id ?? tag),
      book_barcode: String(d.book_barcode ?? item.book_barcode ?? tag),
      vendor_id: vendorCode,
      short_description: String(d.short_description ?? d.shortDescription ?? ''),
      shape: String(d.shape ?? ''),
      color: String(d.color ?? ''),
      material: String(d.material ?? ''),
      status: String(d.status ?? ''),
      quantity: Number(d.quantity ?? item.quantity ?? 1) || 1,
    };
    if (d.height_cm != null) slim.height_cm = Number(d.height_cm) || 0;
    if (d.width_cm != null) slim.width_cm = Number(d.width_cm) || 0;
    if (d.length_cm != null) slim.length_cm = Number(d.length_cm) || 0;
    if (d.weight_kg != null || d.weightKg != null) slim.weight_kg = Number(d.weight_kg ?? d.weightKg) || 0;
    void sendStickBle({ type: 'item', item: slim });
    return;
  }
  silent.stick = 0;
  take(msg);
}

/** Connects directly to an Onyx Stick (StickS3) over BLE GATT when off Wi-Fi. */
export async function connectStickDirectBle(): Promise<boolean> {
  if (store.get(stickBleStatusAtom) === 'connecting') return false;
  store.set(stickBleStatusAtom, 'connecting');
  try {
    const name = await connectStickBle(handleStickBleMessage, () => {
      store.set(stickBleStatusAtom, 'off');
      if (ws?.readyState !== WebSocket.OPEN) {
        take({ type: 'here', robot: store.get(robotAtom).chan, stick: false });
      }
    });
    store.set(stickBleStatusAtom, 'connected');
    patch({ status: 'linked' });
    toast.success(trf('Connected to {name} via Bluetooth', { name }));
    void sendStickBle({ type: 'ping' });
    return true;
  } catch (e) {
    store.set(stickBleStatusAtom, 'off');
    toast.error((e as Error)?.message || tr('Could not connect to Stick over Bluetooth'));
    return false;
  }
}

export async function disconnectStickDirectBle(): Promise<void> {
  await disconnectStickBle();
  store.set(stickBleStatusAtom, 'off');
  if (ws?.readyState !== WebSocket.OPEN) {
    take({ type: 'here', robot: store.get(robotAtom).chan, stick: false });
  }
}

export function sendSetting(device: 'robot' | 'stick', key: string, value: number | boolean | string): boolean {
  const id = ++setId;
  const useBle = device === 'stick' && isStickBleConnected();
  const sent = useBle ? true : send({ type: 'set', target: device, key, value, id });
  if (!sent) return false;
  patch({ pending: { id, device, key }, setError: null });
  clearTimeout(setTimer);
  setTimer = setTimeout(() => {
    if (store.get(robotAtom).pending?.id === id) patch({ pending: null, setError: { key, code: 'timeout' } });
  }, device === 'stick' ? 10_000 : 4000); // the robot retries a stick SET on each 2 s STATE, up to about 8 s
  if (useBle) {
    void sendStickBle({ type: 'set', key, value, id }).then(ok => {
      if (!ok && store.get(robotAtom).pending?.id === id) {
        clearTimeout(setTimer);
        patch({ pending: null, setError: { key, code: 'failed' } });
      }
    });
  }
  return true;
}

// ---- items ----

export async function saveWeight(): Promise<void> {
  const s = store.get(robotAtom);
  // Same people who may edit items in the app and in the database (inventory UPDATE policy).
  const mayEdit = ['Developer', 'Admin'].includes(store.get(userAtom)?.role ?? '');
  const kg = offerKg(s);
  const read = pairedRead(s, Date.now());
  const item = mayEdit && read && kg !== null ? findItemByCode(read.tag) : undefined;
  if (!item || kg === null) { // a stale Save button must not look like it worked
    if (mayEdit) toast.error(tr(read && savableKg(s.weight) === null ? 'Waiting for stable' : 'Scan the item to save this weight'));
    return;
  }
  const rowId = String(item.row ?? item.id);
  const old = item.data?.weightKg ?? item.data?.weight_kg;
  const oldKg = old != null && old !== '' && Number.isFinite(Number(old)) ? Number(old) : null;
  patch({ read: null, used: kg }); // the next weight needs its own read
  let stored: number;
  try {
    stored = Number((await updateInventoryItem(rowId, { weight_kg: kg })).weight_kg); // as the column rounds it
  } catch (e) {
    patch({ used: null });
    const now = store.get(robotAtom);
    if (!now.read && savableKg(now.weight) !== null) patch({ read });
    toast.error((e as Error).message);
    return;
  }
  if (store.get(robotAtom).read) { // another item was read meanwhile: keep it on screen
    toast.success(trf('Saved {weight} to {tag}', { weight: `${kg} kg`, tag: read!.tag }));
    return;
  }
  patch({ saved: { tag: read!.tag, rowId, kg: stored, oldKg } });
  showRobotToast('saved', store.get(robotAtom));
}

export async function undoSave(): Promise<void> {
  const { saved } = store.get(robotAtom);
  if (!saved) return;
  patch({ saved: null });
  try {
    // Someone may have corrected the weight since the save: that value wins.
    const row = await loadInventoryRow(saved.rowId);
    if (row && Number(row.weight_kg) !== saved.kg) {
      toast.error(tr('The weight was changed since. Not undone.'));
      return;
    }
    await updateInventoryItem(saved.rowId, { weight_kg: saved.oldKg });
    patch({ used: null });
    dismissNotification('robot-live');
  } catch (e) {
    if (!store.get(robotAtom).read) patch({ saved });
    toast.error((e as Error).message);
  }
}

export function openItem(tag: string): boolean {
  const item = findItemByCode(tag);
  if (!item) return false;
  store.set(islandItemAtom, item.data ?? null);
  store.set(islandPaneAtom, 'item');
  store.set(islandModeAtom, 'surface');
  return true;
}
