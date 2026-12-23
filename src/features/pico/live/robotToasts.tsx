/**
 * What the OnyxChan robot shows in its bubble, as one live island toast: the last barcode read (by the robot or the
 * stick) and the scale's weight. The toast updates in place and is not kept in the notification history.
 */
import { getDefaultStore } from 'jotai';
import { Barcode, Scale } from 'lucide-react';
import { userAtom } from '../../../lib/atoms';
import { findItemByCode } from '../../../lib/companionHardware';
import { updateInventoryItem } from '../../../lib/inventoryCreate';
import { tr, trf } from '../../../lib/i18n';
import { resolveItemTag } from '../../../components/ui/ItemTag';
import { dismissNotification, isNotificationLive, pushNotification } from '../../onyxIsland/notify/store';
import type { NotifyAction } from '../../onyxIsland/notify/types';
import toast from '../../onyxIsland/notify/toast';
import { islandItemAtom, islandModeAtom, islandPaneAtom } from '../../onyxIsland/islandState';

interface Scan { tag: string; source: string; at: number }
interface Weight { text: string; value: number; unit: string; stable: boolean }

const ID = 'robot-live';
const SCAN_LINK_MS = 2 * 60 * 1000; // a weight belongs to the item read at most this long before
const store = getDefaultStore();
let scan: Scan | null = null;
let weight: Weight | null = null;
let lastShown: number | null = null; // last weight in the toast since the scale was clear

/** Kilograms to save for a reading, or null when it is not a stable, positive weight. */
export function savableKg(w: Weight | null): number | null {
  if (!w?.stable || !(w.value > 0)) return null;
  if (w.unit === 'kg') return w.value;
  return w.unit === 'lb' ? Math.round(w.value * 0.45359237 * 1000) / 1000 : null;
}

const itemOf = (s: Scan | null): any => (s ? findItemByCode(s.tag) : undefined);

function openAction(item: any): NotifyAction {
  return {
    label: tr('Open item'),
    onClick: () => {
      store.set(islandItemAtom, item.data ?? null);
      store.set(islandPaneAtom, 'item');
      store.set(islandModeAtom, 'surface');
    },
  };
}

function saveAction(item: any, tag: string, kg: number): NotifyAction {
  return {
    label: trf('Save to {tag}', { tag }),
    onClick: () => {
      scan = null; // the next weight belongs to another item
      updateInventoryItem(String(item.row ?? item.id), { weight_kg: kg }).then(
        () => toast.success(trf('Saved {weight} to {tag}', { weight: `${kg} kg`, tag })),
        (e: Error) => toast.error(e.message),
      );
    },
  };
}

function showScan(s: Scan) {
  const item = itemOf(s);
  const by = s.source === 'stick' ? tr('Read by the stick') : tr('Read by the robot');
  const what = item ? item.data?.shortDescription || item.data?.shape || '' : tr('not in the list');
  const { color, ink } = resolveItemTag({ item_id: `${/^[A-Z]+/.exec(s.tag)?.[0] ?? ''}-0`, book_barcode: s.tag });
  pushNotification({
    id: ID, ephemeral: true, source: 'device', kind: 'info', duration: 8000,
    title: s.tag,
    message: what ? `${by} · ${what}` : by,
    icon: <span className="oti-vendor" style={{ background: color, color: ink }}><Barcode size={17} aria-hidden="true" /></span>,
    actions: item ? [openAction(item)] : [],
  });
}

function showWeight(w: Weight) {
  const linked = scan && Date.now() - scan.at < SCAN_LINK_MS ? scan : null;
  const item = itemOf(linked);
  const kg = savableKg(w);
  // Same people who may edit items in the app and in the database (inventory UPDATE policy).
  const mayEdit = ['Developer', 'Admin'].includes(store.get(userAtom)?.role ?? '');
  const save = item && kg !== null && mayEdit;
  const old = Number(item?.data?.weightKg ?? item?.data?.weight_kg) || 0;
  lastShown = w.value;
  pushNotification({
    id: ID, ephemeral: true, source: 'device',
    kind: w.stable ? 'success' : 'loading',
    duration: save ? 20000 : 8000,
    title: w.text,
    message: [w.stable ? tr('Stable weight') : tr('Weighing...'), linked?.tag, save && old ? trf('now {weight} kg', { weight: old }) : '']
      .filter(Boolean).join(' · '),
    icon: <Scale size={17} aria-hidden="true" />,
    actions: item ? [...(save ? [saveAction(item, linked!.tag, kg!)] : []), openAction(item)] : [],
  });
}

/** Feeds one message from the robot's live socket. Unknown messages are ignored. */
export function robotMessage(msg: any): void {
  if (msg?.type === 'scan' && typeof msg.tagId === 'string' && msg.tagId) {
    scan = { tag: msg.tagId.trim().toUpperCase(), source: String(msg.source ?? ''), at: Date.now() };
    if (savableKg(weight) !== null) showWeight(weight!); // already on the scale: weight and tag together
    else showScan(scan);
  } else if (msg?.type === 'weight' && typeof msg.text === 'string') {
    const next: Weight = { text: msg.text, value: Number(msg.value) || 0, unit: String(msg.unit ?? ''), stable: !!msg.stable };
    if (!next.text || next.value === 0) { // scale clear: the next piece needs its own read
      if (savableKg(weight) !== null) scan = null;
      if (lastShown !== null) dismissNotification(ID);
      weight = null;
      lastShown = null;
      return;
    }
    weight = next;
    // Closed or timed out: small wobbles must not bring the toast back, a new stable weight does.
    const changed = lastShown === null || (next.stable && Math.abs(next.value - lastShown) > Math.abs(lastShown) * 0.02);
    if (isNotificationLive(ID) || changed) showWeight(next);
  }
}

/** The link dropped: the last weight is no longer known. */
export function robotLinkClosed(): void {
  weight = null;
  lastShown = null;
}
