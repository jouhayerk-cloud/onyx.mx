// Pure state of the link to the OnyxChan robot: what each message changes. No imports, so robotModel.check.mjs can load it.

export type Status = 'off' | 'connecting' | 'linked' | 'offline' | 'lost' | 'other' | 'blocked';
export interface Scan { tag: string; source: 'robot' | 'stick' | ''; at: number; weighed?: boolean }
export interface Weight { text: string; value: number; unit: string; stable: boolean }
export interface Look { face: string; at: [number, number] } // expression on a device's screen, and where it looks
export interface Devices {
  robot: { bat: number; charging: boolean; look?: Look };
  stick: { online: boolean; bat?: number; charging?: boolean; look?: Look };
  scale: { online: boolean };
}
export interface DeviceSettingsValues {
  volume: number; brightness: number; stone: number; pattern: number; voice: string;
  idle_motion?: number; wake_word?: boolean;
}
export interface RobotState {
  status: Status;
  devices: Devices | 'old' | null;        // 'old' = no answer in 2 s
  settings: { robot: DeviceSettingsValues; stick: DeviceSettingsValues | null } | null;
  weight: Weight | null;                  // null when unknown, lost or scale clear
  read: Scan | null;                      // tag that the next weight belongs to
  saved: { tag: string; rowId: string; kg: number; oldKg: number | null } | null;
  used: number | null;                    // kg just saved and still on the scale: not offered to another tag
  reads: Scan[];                          // newest first, max 5, memory only, survive link drops
  message: { text: string; at: number } | null;
  pending: { id: number; device: 'robot' | 'stick'; key: string } | null;
  setError: { key: string; code: string } | null;
}

export const initialRobotState: RobotState = {
  status: 'off', devices: null, settings: null, weight: null, read: null, saved: null, used: null, reads: [],
  message: null, pending: null, setError: null,
};

const PAIR_MS = 120_000; // a weight belongs to the item read at most this long before

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const bool = (v: unknown): v is boolean => typeof v === 'boolean';

// Firmware before 23 Dec 2026 does not send it.
const parseLook = (d: any): { look?: Look } =>
  typeof d.face === 'string' && num(d.look?.[0]) && num(d.look?.[1]) ? { look: { face: d.face, at: [d.look[0], d.look[1]] } } : {};

function parseDevices(m: any): Devices | null {
  const { robot, stick, scale } = m;
  if (!num(robot?.bat) || !bool(robot?.charging) || !bool(stick?.online) || !bool(scale?.online)) return null;
  return {
    robot: { bat: robot.bat, charging: robot.charging, ...parseLook(robot) },
    stick: { online: stick.online, ...(num(stick.bat) && { bat: stick.bat }), ...(bool(stick.charging) && { charging: stick.charging }), ...parseLook(stick) },
    scale: { online: scale.online },
  };
}

function parseValues(v: any): DeviceSettingsValues | null {
  if (!num(v?.volume) || !num(v?.brightness) || !num(v?.stone) || !num(v?.pattern) || typeof v?.voice !== 'string') return null;
  return {
    volume: v.volume, brightness: v.brightness, stone: v.stone, pattern: v.pattern, voice: v.voice,
    ...(num(v.idle_motion) && { idle_motion: v.idle_motion }),
    ...(bool(v.wake_word) && { wake_word: v.wake_word }),
  };
}

/** One message from the robot's socket. Unknown or malformed messages return `s` itself. */
export function applyMessage(s: RobotState, msg: unknown, now: number): RobotState {
  const m = msg as any;
  switch (m?.type) {
    case 'scan': {
      const tag = typeof m.tagId === 'string' ? m.tagId.trim().toUpperCase() : '';
      if (!tag) return s;
      const scan: Scan = { tag, source: m.source === 'robot' || m.source === 'stick' ? m.source : '', at: now };
      return { ...s, read: { ...scan, weighed: offerKg(s) !== null }, saved: null, reads: [scan, ...s.reads].slice(0, 5) };
    }
    case 'weight': {
      if (typeof m.text !== 'string' || !num(m.value)) return s;
      if (!m.text || m.value === 0) { // scale clear: the next piece needs its own read
        return { ...s, weight: null, saved: null, used: null, read: s.read?.weighed ? null : s.read };
      }
      if (typeof m.unit !== 'string' || !bool(m.stable)) return s;
      const weight: Weight = { text: m.text, value: m.value, unit: m.unit, stable: m.stable };
      const kg = savableKg(weight);
      const moved = (from: number) => weight.stable && Math.abs((kg ?? weight.value) - from) > Math.abs(from) * 0.02;
      const used = s.used !== null && moved(s.used) ? null : s.used;
      const read = s.read && used === null && kg !== null ? { ...s.read, weighed: true } : s.read;
      return { ...s, weight, used, read, saved: s.saved && moved(s.saved.kg) ? null : s.saved };
    }
    case 'user':
      return bool(m.linked) ? { ...s, status: m.linked ? 'linked' : 'other' } : s;
    case 'devices': {
      const devices = parseDevices(m);
      return devices ? { ...s, devices } : s;
    }
    case 'settings': {
      const robot = parseValues(m.robot);
      const stick = m.stick === null ? null : parseValues(m.stick);
      if (!robot || (m.stick !== null && !stick)) return s;
      return { ...s, settings: { robot, stick } };
    }
    case 'set': {
      if (!s.pending || m.id !== s.pending.id || !bool(m.ok)) return s;
      const setError = m.ok ? null : { key: s.pending.key, code: typeof m.error === 'string' ? m.error : 'timeout' };
      return { ...s, pending: null, setError };
    }
    default:
      return s;
  }
}

/** The link ended: nothing read from the robot is current any more, except the list of reads. */
export function dropLink(s: RobotState): RobotState {
  // `used` stays too: the saved piece may still be on the scale after a reconnect.
  return { ...initialRobotState, status: s.status, reads: s.reads, used: s.used };
}

export function pairedRead(s: RobotState, now: number): Scan | null {
  return s.read && now - s.read.at < PAIR_MS ? s.read : null;
}

/** Kilograms that may be offered for saving: not those of the piece that was just saved. */
export function offerKg(s: RobotState): number | null {
  return s.used === null ? savableKg(s.weight) : null;
}

/** Kilograms to save for a reading, or null when it is not a stable, positive weight. */
export function savableKg(w: Weight | null): number | null {
  if (!w?.stable || !(w.value > 0)) return null;
  if (w.unit === 'kg') return w.value;
  return w.unit === 'lb' ? Math.round(w.value * 0.45359237 * 1000) / 1000 : null;
}
