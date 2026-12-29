/**
 * Direct BLE 5.0 GATT transport for Onyx Stick (M5Stack StickS3) when off Wi-Fi.
 * Uses the Nordic UART Service (NUS) UUIDs with newline-delimited UTF-8 JSON framing.
 * Runs via iOS Companion's CoreBluetooth bridge (`onyxBle`) or desktop Web Bluetooth fallback.
 */
export const STICK_BLE_KEY = 'stick';
export const STICK_BLE_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const STICK_BLE_RX_CHAR = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const STICK_BLE_TX_CHAR = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

const SAVED_ID_STORAGE_KEY = 'onyx.stick.ble.peripheralId';

type NativeBleBridge = { postMessage: (body: unknown) => Promise<any> };

const nativeBle = (): NativeBleBridge | undefined =>
  typeof window !== 'undefined' ? (window as any).webkit?.messageHandlers?.onyxBle : undefined;

const toBase64 = (bytes: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

const fromBase64 = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

let connected = false;
let mode: 'native' | 'web' | null = null;
let deviceName = '';
let webDevice: any = null;
let webRxChar: any = null;
let webTxChar: any = null;
let listenerBound = false;
let rxBuffer = '';
let decoder = new TextDecoder('utf-8');
let writeChain: Promise<boolean> = Promise.resolve(true);

let onMessageCb: ((msg: any) => void) | null = null;
let onDisconnectCb: (() => void) | null = null;

function handleBytes(bytes: Uint8Array) {
  rxBuffer += decoder.decode(bytes, { stream: true });
  let idx = rxBuffer.search(/[\r\n]/);
  while (idx >= 0) {
    const line = rxBuffer.slice(0, idx).trim();
    rxBuffer = rxBuffer.slice(idx + 1);
    if (line) {
      try {
        onMessageCb?.(JSON.parse(line));
      } catch {
        // Ignore malformed partial frame
      }
    }
    idx = rxBuffer.search(/[\r\n]/);
  }
  if (rxBuffer.length > 4096) rxBuffer = '';
}

function handleDropped() {
  if (!connected && !mode) return;
  connected = false;
  mode = null;
  deviceName = '';
  rxBuffer = '';
  decoder = new TextDecoder('utf-8');
  webRxChar = null;
  webTxChar = null;
  onDisconnectCb?.();
}

function ensureNativeListener() {
  if (listenerBound || typeof window === 'undefined') return;
  listenerBound = true;
  window.addEventListener('onyx:hardware', (e: Event) => {
    const detail = (e as CustomEvent).detail;
    if (!detail || detail.deviceKey !== STICK_BLE_KEY) return;
    if (detail.type === 'bleNotify' && typeof detail.data === 'string' && mode === 'native') {
      try {
        handleBytes(fromBase64(detail.data));
      } catch {
        // Ignore invalid base64 frame
      }
    } else if (detail.type === 'bleDisconnected' && mode === 'native') {
      handleDropped();
    }
  });
}

export function isStickBleAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(nativeBle() || (typeof navigator !== 'undefined' && (navigator as any).bluetooth));
}

export function isStickBleConnected(): boolean {
  return connected;
}

export function getStickBleName(): string {
  return deviceName;
}

export async function connectStickBle(
  onMessage: (msg: any) => void,
  onDisconnect: () => void,
): Promise<string> {
  onMessageCb = onMessage;
  onDisconnectCb = onDisconnect;
  rxBuffer = '';
  decoder = new TextDecoder('utf-8');

  const bridge = nativeBle();
  if (bridge) {
    ensureNativeListener();
    let savedId: string | undefined;
    try {
      savedId = localStorage.getItem(SAVED_ID_STORAGE_KEY) || undefined;
    } catch { /* storage blocked */ }

    let res = await bridge.postMessage({
      op: 'connect',
      deviceKey: STICK_BLE_KEY,
      namePrefixes: ['OnyxStick'],
      service: STICK_BLE_SERVICE,
      characteristic: STICK_BLE_RX_CHAR,
      notifyCharacteristic: STICK_BLE_TX_CHAR,
      peripheralId: savedId,
      scanByService: true,
      timeoutSec: 30,
    });

    // If a cached peripheral UUID went stale (e.g. re-flashed or different Stick), fall back to scan.
    if (res?.error && savedId) {
      try { localStorage.removeItem(SAVED_ID_STORAGE_KEY); } catch { /* ignore */ }
      res = await bridge.postMessage({
        op: 'connect',
        deviceKey: STICK_BLE_KEY,
        namePrefixes: ['OnyxStick'],
        service: STICK_BLE_SERVICE,
        characteristic: STICK_BLE_RX_CHAR,
        notifyCharacteristic: STICK_BLE_TX_CHAR,
        scanByService: true,
        timeoutSec: 30,
      });
    }

    if (res?.error) throw new Error(String(res.error));
    if (typeof res?.peripheralId === 'string' && res.peripheralId) {
      try { localStorage.setItem(SAVED_ID_STORAGE_KEY, res.peripheralId); } catch { /* ignore */ }
    }
    mode = 'native';
    connected = true;
    deviceName = String(res?.name || 'OnyxStick');
    return deviceName;
  }

  const bt = typeof navigator !== 'undefined' ? (navigator as any).bluetooth : undefined;
  if (!bt) throw new Error('Bluetooth LE is not available on this device.');

  const dev = await bt.requestDevice({
    filters: [{ services: [STICK_BLE_SERVICE] }, { namePrefix: 'OnyxStick' }],
    optionalServices: [STICK_BLE_SERVICE],
  });
  const server = await dev.gatt.connect();
  const svc = await server.getPrimaryService(STICK_BLE_SERVICE);
  const rx = await svc.getCharacteristic(STICK_BLE_RX_CHAR);
  const tx = await svc.getCharacteristic(STICK_BLE_TX_CHAR);
  await tx.startNotifications();
  tx.addEventListener('characteristicvaluechanged', (ev: any) => {
    const value: DataView | undefined = ev?.target?.value;
    if (!value) return;
    handleBytes(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  });
  dev.addEventListener('gattserverdisconnected', handleDropped);

  webDevice = dev;
  webRxChar = rx;
  webTxChar = tx;
  mode = 'web';
  connected = true;
  deviceName = String(dev?.name || 'OnyxStick');
  return deviceName;
}

export async function disconnectStickBle(): Promise<void> {
  const prevMode = mode;
  connected = false;
  mode = null;
  deviceName = '';
  rxBuffer = '';
  decoder = new TextDecoder('utf-8');
  if (prevMode === 'native') {
    await nativeBle()?.postMessage({ op: 'disconnect', deviceKey: STICK_BLE_KEY }).catch(() => {});
  } else if (prevMode === 'web') {
    try { webDevice?.gatt?.disconnect(); } catch { /* ignore */ }
  }
  webDevice = null;
  webRxChar = null;
  webTxChar = null;
}

export function sendStickBle(payload: Record<string, unknown>): Promise<boolean> {
  if (!connected || !mode) return Promise.resolve(false);
  const bytes = new TextEncoder().encode(JSON.stringify(payload) + '\n');

  const task = writeChain.then(async () => {
    if (!connected || !mode) return false;
    if (mode === 'native') {
      const res = await nativeBle()?.postMessage({
        op: 'write',
        deviceKey: STICK_BLE_KEY,
        data: toBase64(bytes),
      });
      return !res?.error;
    }
    if (!webRxChar) return false;
    const writeChunked = async (chunkSize: number) => {
      for (let off = 0; off < bytes.length; off += chunkSize) {
        const slice = bytes.subarray(off, Math.min(off + chunkSize, bytes.length));
        if (webRxChar.properties?.writeWithoutResponse && webRxChar.writeValueWithoutResponse) {
          await webRxChar.writeValueWithoutResponse(slice);
        } else if (webRxChar.writeValueWithResponse) {
          await webRxChar.writeValueWithResponse(slice);
        } else {
          await webRxChar.writeValue(slice);
        }
      }
    };
    try {
      await writeChunked(180);
    } catch {
      await writeChunked(20);
    }
    return true;
  }).catch(() => false);

  writeChain = task;
  return task;
}
