import React, { useEffect, useReducer, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { Bluetooth, Bot, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Crosshair, Gamepad2, ScanBarcode, Send, SlidersHorizontal, Smile } from 'lucide-react';
import { Input, ItemTag, Key, resolveItemTag } from '../../../components/ui';
import { devicesPanelOpenAtom, inventoryAtom, storeInventoryAtom, userAtom } from '../../../lib/atoms';
import { findItemByCode } from '../../../lib/companionHardware';
import { vendors } from '../../../lib/consts';
import { tr, trf } from '../../../lib/i18n';
import { hasDevices } from '../../../lib/navAccess';
import { connectStickDirectBle, disconnectStickDirectBle, openItem, retryNow, robotAtom, robotEnabledAtom, saveWeight, sendFace, sendGesture, sendServo, sendText, stickBleStatusAtom, undoSave } from '../live/robotLink';
import { isStickBleAvailable } from '../live/stickBle';
import { engaged, IDLE_MS, offerKg, pairedRead, scaleOn, settingsOf, stickOf, stirred, type Scan, type Status } from '../live/robotModel';
import { ChanFace } from './ChanFace';
import type { Look } from './DeviceFace';
import { DeviceBubble, ScaleGlyph } from './DeviceBubble';
import { DeviceSettings } from './DeviceSettings';
import { ServoJoystick } from './ServoJoystick';
import './devices.css';

const SCAN_MS = 6000;
const MESSAGE_MS = 3500;
const INK = '#0b0d10';

const FACES: [string, string][] = [['neutral', 'Calm'], ['happy', 'Smile'], ['love', 'Love'], ['curious', 'Curious'], ['winking', 'Wink'], ['sleepy', 'Sleepy']];
const LOOKS = [
  ['look_left', 'Look left', ChevronLeft], ['look_up', 'Look up', ChevronUp], ['center', 'Center', Crosshair],
  ['look_down', 'Look down', ChevronDown], ['look_right', 'Look right', ChevronRight],
] as const;

const prefixOf = (tag: string) => /^[A-Z]+/.exec(tag)?.[0] ?? '';
const fakeRow = (tag: string) => ({ item_id: `${prefixOf(tag)}-0`, book_barcode: tag });
const nameOf = (item: any): string => item?.data?.shortDescription || item?.data?.shape || '';
const byOf = (s: Scan) => tr(s.source === 'stick' ? 'Read by the stick' : 'Read by Chan');

// One device's screen: it grows out of the card when the device comes online and shrinks back when it goes.
const FACE = { initial: { opacity: 0, scale: 0.72, y: 24 }, animate: { opacity: 1, scale: 1, y: 0 }, exit: { opacity: 0, scale: 0.8, y: 12 } };

type Dot = 'on' | 'wait' | 'off';

function DeviceChip({ name, icon, state, dot, onOpen }: { name: string; icon: React.ReactNode; state: string; dot: Dot; onOpen?: () => void }) {
  const body = (
    <>
      {icon}
      <span className="dev-chip__text">
        <b>{name}</b>
        <small><span className="dev-chip__dot" aria-hidden="true" />{state}</small>
      </span>
      {onOpen && dot === 'on' && <SlidersHorizontal className="dev-chip__go" size={15} aria-hidden="true" />}
    </>
  );
  const cls = `dev-chip dev-chip--${dot}`;
  return onOpen
    ? <button type="button" className={cls} aria-label={trf('{name}, {state}. Settings', { name, state })} onClick={onOpen}>{body}</button>
    : <span className={cls}>{body}</span>;
}

/**
 * The devices' own screens: Chan's face with the bubble, the stick's beside it, and the one action under them.
 * They open when a device comes online or something happens on it, and fold away after a minute of nothing (IDLE_MS).
 * A card on the Dashboard, under that page's title.
 */
export const DevicesPanel: React.FC = () => {
  const robot = useAtomValue(robotAtom);
  const stickBleStatus = useAtomValue(stickBleStatusAtom);
  const stickBleSupported = isStickBleAvailable();
  const [choice, setEnabled] = useAtom(robotEnabledAtom);
  const role = useAtomValue(userAtom)?.role;
  // findItemByCode reads these from the store: subscribe so a tag is found once the inventory arrives.
  useAtomValue(inventoryAtom);
  useAtomValue(storeInventoryAtom);

  const setOnScreen = useSetAtom(devicesPanelOpenAtom);
  useEffect(() => { setOnScreen(true); return () => setOnScreen(false); }, [setOnScreen]);

  const [panel, setPanel] = useState<'robot' | 'stick' | null>(null);
  const [faces, setFaces] = useState(false);
  const [joy, setJoy] = useState(false);
  const [text, setText] = useState('');
  const faceKey = useRef<HTMLButtonElement>(null);
  const joyKey = useRef<HTMLButtonElement>(null);
  const [, tick] = useReducer((n: number) => n + 1, 0);

  const status: Status = !(choice ?? hasDevices(role)) ? 'off' : robot.status === 'off' ? 'connecting' : robot.status;
  const linked = status === 'linked'; // Chan, the stick or both
  const chanOn = linked && robot.chan;
  const stick = linked ? stickOf(robot) : { online: false };
  const mayEdit = role === 'Developer' || role === 'Admin';

  const now = Date.now();
  const latest = robot.reads[0];
  const scan = linked && latest && now - latest.at < SCAN_MS ? latest : null;
  const message = linked && robot.message && now - robot.message.at < MESSAGE_MS ? robot.message : null;
  const paired = linked ? pairedRead(robot, now) : null;
  const weight = linked ? robot.weight : null;
  const saved = linked ? robot.saved : null;

  const [awake, setAwake] = useState(true);
  const [stir, wake] = useReducer((n: number) => n + 1, 0);
  const seen = useRef(robot);
  useEffect(() => {
    if (stirred(seen.current, robot)) wake();
    seen.current = robot;
  }, [robot]);
  useEffect(() => setAwake(true), [stir]);
  const inUse = !!(paired || weight || message || panel) || (chanOn && (joy || !!text)) || (linked && engaged(robot));
  useEffect(() => {
    if (!awake || inUse) return;
    const t = setTimeout(() => setAwake(false), IDLE_MS);
    return () => clearTimeout(t);
  }, [awake, inUse, stir]);
  const open = linked && awake;
  const still = useReducedMotion();
  const spring = still ? { duration: 0 } : { type: 'spring' as const, duration: 0.6, bounce: 0.22 };
  const fold = still ? { duration: 0 } : { type: 'spring' as const, duration: 0.5, bounce: 0 };

  const timed = !!(scan || message || paired);
  useEffect(() => {
    if (!timed) return;
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [timed]);

  const ctxTag = saved?.tag ?? paired?.tag ?? scan?.tag;
  const item = ctxTag ? findItemByCode(ctxTag) : undefined;
  const oldKg = Number(item?.data?.weightKg ?? item?.data?.weight_kg) || 0;
  const kg = linked ? offerKg(robot) : null;
  const canSave = !saved && !!paired && !!item && mayEdit;

  let bubble: React.ReactNode = null;
  let stickBubble: React.ReactNode = null; // the tag on the screen that read it; all of it while Chan is off
  let mood = 'neutral';
  let label = tr('Nothing read yet');
  if (scan) {
    const vendor = prefixOf(scan.tag) in vendors ? resolveItemTag(fakeRow(scan.tag)) : null;
    const found = findItemByCode(scan.tag);
    const note = [byOf(scan), found ? nameOf(found) : tr('not in the list')].filter(Boolean).join(' · ');
    bubble = <DeviceBubble kind="scan" title={scan.tag} note={note} color={vendor?.color ?? 'var(--dev-scan)'} ink={vendor?.ink ?? INK} ring={!!vendor} />;
    if (scan.source === 'stick') stickBubble = <DeviceBubble kind="scan" title={scan.tag} note={chanOn ? undefined : note} color={vendor?.color ?? 'var(--dev-scan)'} ink={vendor?.ink ?? INK} ring={!!vendor} />;
    mood = 'happy';
    label = `${scan.tag}, ${note}`;
  } else if (message) {
    bubble = <DeviceBubble kind="message" title={message.text} color="var(--dev-chat)" ink={INK} />;
    mood = 'happy';
    label = message.text;
  } else if (weight) {
    const note = tr(weight.stable ? 'Stable weight' : 'Weighing...');
    bubble = <DeviceBubble kind="weight" title={weight.text} note={note} color={weight.stable ? 'var(--dev-ok)' : 'var(--dev-warn)'} ink={INK} />;
    if (!chanOn) stickBubble = bubble;
    mood = weight.stable ? 'happy' : 'curious';
    label = `${weight.text}, ${note}`;
  }

  // What the stage says while there is no link, and the one way out of each.
  let empty: { title: string; note?: string; action?: React.ReactNode } | null = null;
  const connection = <Key onClick={() => setPanel('robot')}>{tr('Connection')}</Key>;
  if (status === 'off') empty = { title: tr('Connection is off'), action: <Key variant="go" onClick={() => setEnabled(true)}>{tr('Connect')}</Key> };
  else if (status === 'connecting') empty = { title: tr('Connecting') };
  else if (status === 'offline') empty = { title: tr('No device is on'), note: tr('Turn on Chan or the Stick. If they stay off here, check their internet.'), action: connection };
  else if (status === 'blocked') empty = { title: tr('This page needs the secure address'), note: tr("Set Chan's relay address."), action: connection };
  else if (status === 'lost') empty = { title: tr('Connection lost. Trying again'), note: tr('The last weight is cleared so it cannot be saved by mistake.'), action: <Key onClick={retryNow}>{tr('Try now')}</Key> };
  else if (status === 'other') empty = { title: tr('Chan is linked to another account'), note: tr("Its reads and weights go to that person. To use it, change the email on Chan's setup page."), action: <Key onClick={retryNow}>{tr('Try now')}</Key> };
  if (!empty && !weight && !ctxTag) empty = { title: tr('Nothing read yet'), note: tr('Scan a tag or put a piece on the scale.') };

  const devices = chanOn && robot.devices !== 'old' ? robot.devices : null;
  const own: Look = { face: mood, at: [0, 0] }; // until the device says what its face shows
  const chan: [Dot, string] =
    chanOn ? ['on', devices ? `${devices.robot.bat} %` : tr('On')]
    : status === 'connecting' ? ['wait', tr('Connecting')]
    : status === 'lost' ? ['wait', tr('Lost')]
    : ['off', tr(status === 'other' ? 'Not yours' : 'Off')];

  const reads = status === 'other' ? [] : robot.reads.filter((r, i) => !(i === 0 && r.tag === ctxTag)).slice(0, 5);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim() && sendText(text.trim())) setText('');
  };

  const bleButton = stickBleSupported ? (
    <Key
      icon={<Bluetooth size={15} aria-hidden="true" />}
      variant={stickBleStatus === 'connected' ? 'go' : 'default'}
      disabled={stickBleStatus === 'connecting'}
      onClick={() => {
        if (stickBleStatus === 'connected') void disconnectStickDirectBle();
        else void connectStickDirectBle();
      }}
    >
      {tr(stickBleStatus === 'connecting' ? 'Connecting BLE...' : stickBleStatus === 'connected' ? 'Disconnect BLE' : 'Stick BLE')}
    </Key>
  ) : null;

  return (
    <section className="gb-card dev-root">
      <div className={`dev-view${linked && !open ? ' dev-view--folded' : ''}`}>
        <header className="dev-head">
          <h2>{tr('Devices')}</h2>
          {linked && (
            <Key
              className="dev-fold-key"
              variant="quiet"
              iconOnly
              icon={<ChevronDown size={18} />}
              label={tr(open ? 'Hide faces' : 'Show faces')}
              aria-expanded={open}
              onClick={() => { if (open) setAwake(false); else wake(); }}
            />
          )}
          <div className="dev-chips">
            <DeviceChip name={tr('Chan')} icon={<Bot size={18} aria-hidden="true" />} dot={chan[0]} state={chan[1]} onOpen={() => setPanel('robot')} />
            {linked && (
              <>
                <DeviceChip
                  name={tr('Stick')}
                  icon={<ScanBarcode size={18} aria-hidden="true" />}
                  dot={stick.online ? 'on' : 'off'}
                  state={
                    !stick.online
                      ? tr('Off')
                      : stickBleStatus === 'connected'
                        ? (stick.bat === undefined ? 'BLE' : `${stick.bat} % · BLE`)
                        : stick.bat === undefined ? tr('On') : `${stick.bat} %`
                  }
                  onOpen={stick.online ? () => setPanel('stick') : undefined}
                />
                <DeviceChip name={tr('Scales')} icon={<ScaleGlyph size={18} />} dot={scaleOn(robot) ? 'on' : 'off'} state={tr(scaleOn(robot) ? 'On' : 'Off')} />
              </>
            )}
            {bleButton && !stick.online && bleButton}
            {bleButton && stickBleStatus === 'connected' && bleButton}
          </div>
        </header>

        <div className="dev-main">
          {/* A new tag and a stable weight are announced; weighing ticks are not. */}
          <p className="sr-only" aria-live="polite">
            <span>{linked ? latest?.tag : ''}</span> <span>{weight?.stable ? `${tr('Stable weight')} ${weight.text}` : ''}</span>
          </p>

          {!linked && empty && (
            <div className="dev-empty">
              <h3>{empty.title}</h3>
              {empty.note && <p>{empty.note}</p>}
              <div className="dev-act">
                {empty.action}
                {bleButton}
              </div>
            </div>
          )}

          <AnimatePresence>
            {open && (
              <motion.div
                key="faces"
                className="dev-fold"
                initial={{ height: 0, overflow: 'hidden' }}
                animate={{ height: 'auto', opacity: 1, pointerEvents: 'auto', transitionEnd: { overflow: 'visible' } }}
                exit={{ height: 0, opacity: 0, overflow: 'hidden', pointerEvents: 'none' }}
                transition={fold}
              >
                <div className="dev-fold__in" onPointerDownCapture={wake} onKeyDownCapture={wake}>
                  <div className={`dev-stage${chanOn && stick.online ? '' : ' dev-stage--one'}`}>
                    <AnimatePresence mode="popLayout">
                      {chanOn && (
                        <motion.div key="chan" className="dev-face" layout="position" {...FACE} transition={spring}>
                          <ChanFace look={devices?.robot.look ?? own} stone={settingsOf(robot, 'robot')?.stone ?? 1} still={!!panel} label={label}>{bubble}</ChanFace>
                        </motion.div>
                      )}
                      {stick.online && (
                        <motion.div key="stick" className="dev-face dev-face--stick" layout="position" {...FACE} transition={{ ...spring, delay: chanOn && !still ? 0.08 : 0 }}>
                          <ChanFace
                            device="stick"
                            look={stick.look ?? own}
                            stone={settingsOf(robot, 'stick')?.stone ?? 1}
                            still={!!panel}
                            label={`${tr('Stick')}, ${stickBubble ? (chanOn && scan ? scan.tag : label) : tr('On')}`}
                          >{stickBubble}</ChanFace>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {ctxTag && (saved || item) && (
                    <div className="dev-act">
                      {item && (
                        <div className="dev-ctx">
                          <ItemTag item={item.data ?? item} size="lg" />
                          <span>{nameOf(item)}</span>
                          {saved
                            ? <small>{trf('saved {weight}', { weight: `${saved.kg} kg` })}</small>
                            : oldKg > 0 && <small>{trf('now {weight}', { weight: `${oldKg} kg` })}</small>}
                        </div>
                      )}
                      {saved && <Key className="dev-sec" onClick={() => undoSave()}>{tr('Undo')}</Key>}
                      {canSave && weight && !weight.stable && <Key variant="go" disabled>{tr('Waiting for stable')}</Key>}
                      {canSave && kg !== null && <Key variant="go" onClick={() => saveWeight()}>{trf('Save {weight}', { weight: `${kg} kg` })}</Key>}
                      {item && <Key className="dev-sec" variant={saved || (canSave && weight) ? 'default' : 'go'} onClick={() => openItem(ctxTag)}>{tr('Open item')}</Key>}
                    </div>
                  )}
                  {mayEdit && kg !== null && !saved && !paired && <p className="dev-note">{tr('Scan the item to save this weight')}</p>}

                  {empty && (
                    <div className="dev-empty">
                      <h3>{empty.title}</h3>
                      {empty.note && <p>{empty.note}</p>}
                    </div>
                  )}

                  {chanOn && (
                    <div className="dev-talk" onKeyDown={e => {
                      if (e.key !== 'Escape') return;
                      if (joy) { setJoy(false); joyKey.current?.focus(); }
                      else if (faces) { setFaces(false); faceKey.current?.focus(); }
                    }}>
                      <form className="dev-say" onSubmit={submit}>
                        <Input value={text} onChange={e => setText(e.target.value)} maxLength={120} placeholder={tr("Show on Chan's screen")} aria-label={tr("Show on Chan's screen")} />
                        <Key type="submit" iconOnly icon={<Send size={18} />} label={tr('Send')} />
                        <Key ref={joyKey} iconOnly icon={<Gamepad2 size={18} />} label={tr('Remote control')} pressed={joy} aria-expanded={joy} onClick={() => { setJoy(!joy); if (!joy) setFaces(false); }} />
                        <Key ref={faceKey} iconOnly icon={<Smile size={18} />} label={tr('Face and head')} pressed={faces} aria-expanded={faces} onClick={() => { setFaces(!faces); if (!faces) setJoy(false); }} />
                      </form>
                      {joy && (
                        <div className="dev-pop dev-joy-pop" role="group" aria-label={tr('Remote control')}>
                          <ServoJoystick />
                          <div className="dev-act">
                            <Key className="dev-half" onClick={() => sendGesture('nod')}>{tr('Nod')}</Key>
                            <Key className="dev-half" onClick={() => sendGesture('shake')}>{tr('Shake')}</Key>
                            <Key className="dev-half" onClick={() => sendServo(0, 12, 350)}>{tr('Center')}</Key>
                          </div>
                        </div>
                      )}
                      {faces && (
                        <div className="dev-pop" role="group" aria-label={tr('Face and head')}>
                          <div className="dev-faces">
                            {FACES.map(([face, name]) => (
                              <button key={face} type="button" onClick={() => sendFace(face)}>
                                <span aria-hidden="true"><ChanFace look={{ face, at: [0, 0] }} stone={robot.settings?.robot.stone ?? 1} still label="" /></span>
                                {tr(name)}
                              </button>
                            ))}
                          </div>
                          <div className="dev-act">
                            <Key className="dev-half" onClick={() => sendGesture('nod')}>{tr('Nod')}</Key>
                            <Key className="dev-half" onClick={() => sendGesture('shake')}>{tr('Shake')}</Key>
                          </div>
                          <div className="dev-looks">
                            {LOOKS.map(([gesture, name, Icon]) => (
                              <Key key={gesture} iconOnly icon={<Icon size={18} />} label={tr(name)} onClick={() => sendGesture(gesture)} />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {reads.length > 0 && (
          <aside className="dev-side">
            <h3>{tr('Read earlier')}</h3>
            <ul className="dev-reads">
              {reads.map(r => {
                const found = findItemByCode(r.tag);
                const by = r.source ? tr(r.source === 'stick' ? 'Stick' : 'Chan') : '';
                return (
                  <li key={`${r.tag}-${r.at}`}>
                    <button type="button" disabled={!found} onClick={() => openItem(r.tag)}>
                      <ItemTag item={found ? found.data ?? found : fakeRow(r.tag)} />
                      <span className="dev-reads__what">
                        <span>{found ? nameOf(found) : tr('not in the list')}</span>
                        {[by, new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        )}
      </div>

      {panel && <DeviceSettings device={panel} onClose={() => setPanel(null)} />}
    </section>
  );
};
