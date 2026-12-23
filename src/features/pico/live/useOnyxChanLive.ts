/**
 * useOnyxChanLive.ts
 *
 * Live link to an OnyxChan robot (firmware live API, port 8080):
 *   ws(s)://<address>/ws?k=<key>  telemetry at 5 Hz, scans, face/servo/joystick/gesture/photo commands.
 *   http(s)://<address>/cam.jpg?k=<key>  camera frame; /photos/<name>?k=<key> saved photos.
 *
 * <address> is "192.168.1.137:8080" on the LAN (http pages and localhost dev only: browsers block ws:// from
 * https), or a full "wss://g7.tail2a809e.ts.net:10443" when the robot is published with `tailscale serve`.
 * The camera key is the 8-hex value from the robot's boot log; head, face and telemetry work without it.
 * Protocol: onyxchan-firmware/docs/plans/2026-12-20-onyxchan-app-live-integration.md
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { tr, trf } from '../../../lib/i18n';
import { robotLinkClosed, robotMessage } from './robotToasts';

export interface OnyxChanTelemetry {
  t: number;
  acc: [number, number, number];
  gyr: [number, number, number];
  pitch: number;
  roll: number;
  head_pan_deg: number;
  head_tilt_deg: number;
  expression: string;
  handling: boolean;
  bat: number;
  vbat: number;
  charging: boolean;
  chip_temp_c: number;
  rssi: number;
  ble: number;
  heap: number;
  heap_min: number;
  uptime_s: number;
}

export interface OnyxChanScan {
  tagId: string;
  payload: string;
  onSd: boolean;
  source: 'robot' | 'stick' | '';
  at: number;
}

export interface OnyxChanWeight {
  text: string;
  value: number;
  unit: string;
  stable: boolean;
  at: number;
}

export type OnyxChanLiveStatus = 'idle' | 'connecting' | 'connected' | 'error';

const HISTORY = 300; // 60 s at 5 Hz

/** Robot published on the owner's tailnet by `tailscale serve` on g7 (tailnet devices only). */
export const ONYXCHAN_TAILNET_URL = 'wss://g7.tail2a809e.ts.net:10443';

/** The address to use on this page: https pages can only use the Tailscale one, http pages prefer the LAN one. */
export function pickRobotAddress(lan: string, tailnet: string): { address: string; useTailnet: boolean } {
  const useTailnet = (typeof window !== 'undefined' && window.location.protocol === 'https:') || !lan.trim();
  return { address: useTailnet ? tailnet : lan, useTailnet };
}

export const savedRobotAddress = () => pickRobotAddress(
  localStorage.getItem('onyxchan.live.lan') ?? '',
  localStorage.getItem('onyxchan.live.tailnet') || ONYXCHAN_TAILNET_URL,
).address;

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

/** First message on every link: a robot with a user email sends scans and weight only to that person's app. */
export const robotHello = (email: string | undefined) => JSON.stringify({ type: 'user', email: email ?? '' });

export function useOnyxChanLive(address: string, key: string, onScan?: (scan: OnyxChanScan) => void, email?: string) {
  const [status, setStatus] = useState<OnyxChanLiveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  /** The robot has a user email and it is this person's. */
  const [linkedByEmail, setLinkedByEmail] = useState(false);
  const [telemetry, setTelemetry] = useState<OnyxChanTelemetry | null>(null);
  const [history, setHistory] = useState<OnyxChanTelemetry[]>([]);
  const [scans, setScans] = useState<OnyxChanScan[]>([]);
  const [weight, setWeight] = useState<OnyxChanWeight | null>(null);
  const [lastPhotoUrl, setLastPhotoUrl] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const quietRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const lastJoy = useRef(0);
  const urls = onyxChanUrls(address);
  const keyQuery = key.trim() ? `k=${encodeURIComponent(key.trim())}` : '';

  const disconnect = useCallback(() => {
    clearTimeout(quietRef.current);
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
    setStatus('idle');
    setLinkedByEmail(false);
    setWeight(null);
  }, []);

  const connect = useCallback(() => {
    disconnect();
    if (!urls) return;
    if (blockedByMixedContent(address)) {
      setStatus('error');
      setError(tr('This page is https: the browser blocks ws:// to the robot. Use the Tailscale wss:// address or run the app locally.'));
      return;
    }
    setStatus('connecting');
    setError(null);
    const ws = new WebSocket(`${urls.ws}/ws${keyQuery ? `?${keyQuery}` : ''}`);
    wsRef.current = ws;
    let opened = false;
    // Old readings must not look current once the link is gone.
    const clearReadings = () => {
      setTelemetry(null);
      setHistory([]);
      setWeight(null);
    };
    ws.onopen = () => {
      opened = true;
      setStatus('connected');
      ws.send(robotHello(email));
      ws.send('{"type":"weight"}'); // the current reading; later changes are pushed
    };
    ws.onerror = () => {
      setStatus('error');
      setError(trf('Could not reach the robot at {url}', { url: `${urls.ws}/ws` }));
    };
    ws.onclose = () => {
      clearTimeout(quietRef.current);
      if (opened) {
        clearReadings();
        setError(tr('Connection to the robot was lost.'));
      }
      robotLinkClosed();
      setLinkedByEmail(false);
      setStatus(s => (s === 'error' ? s : 'idle'));
    };
    ws.onmessage = ev => {
      if (typeof ev.data !== 'string') return;
      let msg: any;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      robotMessage(msg); // island toasts
      if (msg.type === 'user') {
        setLinkedByEmail(!!msg.linked && !!msg.byEmail);
        if (!msg.linked) setError(tr('This robot is linked to another user email. Scans and weight are not sent here.'));
      } else if (msg.type === 'telemetry') {
        // A robot that loses power never closes the socket. 45 s without its 5 Hz telemetry (a failing camera or a big
        // download can hold it for long): connect again, which either works or says the robot cannot be reached.
        clearTimeout(quietRef.current);
        quietRef.current = setTimeout(() => { robotLinkClosed(); clearReadings(); connect(); }, 45_000);
        setTelemetry(msg);
        setHistory(h => (h.length >= HISTORY ? [...h.slice(h.length - HISTORY + 1), msg] : [...h, msg]));
      } else if (msg.type === 'scan' && typeof msg.tagId === 'string') {
        const src = msg.source === 'stick' ? 'stick' : msg.source === 'robot' ? 'robot' : '';
        const scan: OnyxChanScan = { tagId: msg.tagId, payload: String(msg.payload ?? ''), onSd: !!msg.onSd, source: src, at: Date.now() };
        setScans(s => [scan, ...s].slice(0, 50));
        onScanRef.current?.(scan);
      } else if (msg.type === 'weight' && typeof msg.text === 'string') {
        const val = Number(msg.value) || 0;
        if (!msg.text || val <= 0) {
          setWeight(null);
        } else {
          setWeight({ text: String(msg.text), value: val, unit: String(msg.unit ?? ''), stable: !!msg.stable, at: Date.now() });
        }
      } else if (msg.type === 'photo') {
        if (msg.ok && typeof msg.url === 'string') setLastPhotoUrl(`${urls.http}${msg.url}`);
        else setError(msg.error || tr('Photo failed'));
      }
    };
  }, [address, keyQuery, disconnect, email]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => disconnect, [disconnect]);

  const send = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  /** x, y in -1..1; sent at most ~15 times a second, always when centred. */
  const joystick = useCallback((x: number, y: number) => {
    const now = Date.now();
    const centred = x === 0 && y === 0;
    if (!centred && now - lastJoy.current < 66) return;
    lastJoy.current = now;
    send({ type: 'joystick', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });
  }, [send]);

  return {
    status,
    error,
    linkedByEmail,
    telemetry,
    history,
    scans,
    weight,
    lastPhotoUrl,
    connect,
    disconnect,
    joystick,
    setFace: (expression: string) => send({ type: 'face', expression, ms: 5000 }),
    setServo: (pan: number, tilt: number, ms = 400) => send({ type: 'servo', pan, tilt, ms }),
    gesture: (name: string) => send({ type: 'gesture', name }),
    say: (text: string) => send({ type: 'tts', text }),
    requestWeight: () => send({ type: 'weight' }),
    takePhoto: () => send({ type: 'photo' }),
    /** Current camera frame URL (a new one each call, so an <img> reloads). Null without a key. */
    cameraFrameUrl: () => (urls && keyQuery ? `${urls.http}/cam.jpg?${keyQuery}&t=${Date.now()}` : null),
  };
}
