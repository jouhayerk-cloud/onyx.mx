/**
 * The robot's bubble as one live island toast on every view but Devices: the last tag read and the scale's weight.
 * The toast updates in place and is not kept in the notification history.
 */
import { getDefaultStore } from 'jotai';
import { activeViewAtom, userAtom } from '../../../lib/atoms';
import { findItemByCode } from '../../../lib/companionHardware';
import { vendors } from '../../../lib/consts';
import { tr, trf } from '../../../lib/i18n';
import { resolveItemTag } from '../../../components/ui/ItemTag';
import { dismissNotification, isNotificationLive, pushNotification } from '../../onyxIsland/notify/store';
import type { NotifyAction, NotifyInput } from '../../onyxIsland/notify/types';
import { BarGlyph, ScaleGlyph } from '../devices/DeviceBubble';
import { openItem, saveWeight, undoSave } from './robotLink';
import { offerKg, pairedRead, savableKg, type RobotState, type Scan, type Weight } from './robotModel';

const ID = 'robot-live';
const store = getDefaultStore();
let lastShown: number | null = null; // last weight in the toast since the scale was clear

// The Devices view shows the bubble itself.
const inView = () => ['devices', 'pico-bridge'].includes(store.get(activeViewAtom));
store.sub(activeViewAtom, () => {
  if (!inView()) return;
  dismissNotification(ID);
  lastShown = null;
});

const itemOf = (tag: string | undefined): any => (tag ? findItemByCode(tag) : undefined);
const openAction = (tag: string): NotifyAction => ({ label: tr('Open item'), onClick: () => { openItem(tag); } });
const push = (toast: NotifyInput) => pushNotification({ id: ID, ephemeral: true, source: 'device', ...toast });

const badge = (background: string, color: string, glyph: React.ReactNode, className = '') => (
  <span className={`oti-vendor ${className}`} style={{ background, color }} aria-hidden="true">{glyph}</span>
);
// oti-vendor--weight also sets the large figure in the CSS
const scaleBadge = (background: string) => badge(background, '#0B0D10', <ScaleGlyph size={20} />, 'oti-vendor--weight');

function showScan(s: Scan) {
  const item = itemOf(s.tag);
  const by = s.source === 'stick' ? tr('Read by the stick') : tr('Read by Chan');
  const what = item ? item.data?.shortDescription || item.data?.shape || '' : tr('not in the list');
  const prefix = /^[A-Z]+/.exec(s.tag)?.[0] ?? '';
  const vendor = prefix in vendors;
  const { color, ink } = resolveItemTag({ item_id: `${prefix}-0`, book_barcode: s.tag });
  push({
    kind: 'info', duration: 8000,
    title: s.tag,
    message: what ? `${by} · ${what}` : by,
    icon: badge(vendor ? color : '#FF6594', vendor ? ink : '#0B0D10', <BarGlyph size={18} />, vendor ? 'oti-vendor--ring' : ''),
    actions: item ? [openAction(s.tag)] : [],
  });
}

function showWeight(state: RobotState, w: Weight) {
  const tag = pairedRead(state, Date.now())?.tag;
  const item = itemOf(tag);
  // Same people who may edit items in the app and in the database (inventory UPDATE policy).
  const mayEdit = ['Developer', 'Admin'].includes(store.get(userAtom)?.role ?? '');
  const save = !!item && offerKg(state) !== null && mayEdit;
  const old = Number(item?.data?.weightKg ?? item?.data?.weight_kg) || 0;
  lastShown = w.value;
  push({
    kind: w.stable ? 'success' : 'info',
    duration: save ? 20000 : 8000,
    title: w.text,
    message: [w.stable ? tr('Stable weight') : tr('Weighing...'), tag, save && old ? trf('now {weight}', { weight: `${old} kg` }) : '']
      .filter(Boolean).join(' · '),
    icon: scaleBadge(w.stable ? '#22C55E' : '#F59E0B'),
    actions: item
      ? [...(save ? [{ label: tr('Save weight'), onClick: () => { void saveWeight(); } }] : []), openAction(tag!)]
      : [],
  });
}

function showSaved(state: RobotState) {
  const { saved, weight } = state;
  if (!saved) return;
  const kg = `${saved.kg} kg`;
  lastShown = weight?.value ?? saved.kg;
  push({
    kind: 'success', duration: 20000,
    title: weight?.text ?? kg,
    message: trf('Saved {weight} to {tag}', { weight: kg, tag: saved.tag }),
    icon: scaleBadge('#22C55E'),
    actions: [{ label: tr('Undo'), onClick: () => { void undoSave(); } }, ...(itemOf(saved.tag) ? [openAction(saved.tag)] : [])],
  });
}

/** Called after the state has taken in the event. */
export function showRobotToast(event: 'scan' | 'weight' | 'saved' | 'clear', state: RobotState): void {
  if (event === 'clear') { // the next piece starts over
    if (lastShown !== null) dismissNotification(ID);
    lastShown = null;
    return;
  }
  if (inView()) return;
  const w = state.weight;
  if (event === 'saved') showSaved(state);
  else if (event === 'scan') {
    if (w && offerKg(state) !== null) showWeight(state, w); // already on the scale: weight and tag together
    else if (state.read) showScan(state.read);
  } else if (w) {
    // the Saved toast stays while the same piece wobbles on the scale
    const kg = savableKg({ ...w, stable: true });
    if (state.saved && kg !== null && Math.abs(kg - state.saved.kg) <= state.saved.kg * 0.02) return;
    // Closed or timed out: small wobbles must not bring the toast back, a new stable weight does.
    const changed = lastShown === null || (w.stable && Math.abs(w.value - lastShown) > Math.abs(lastShown) * 0.02);
    if (isNotificationLive(ID) || changed) showWeight(state, w);
  }
}
