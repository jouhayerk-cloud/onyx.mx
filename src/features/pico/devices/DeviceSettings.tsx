import React, { useEffect, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { Drawer, Field, Input, Segmented, Select } from '../../../components/ui';
import { userAtom } from '../../../lib/atoms';
import { tr, trf } from '../../../lib/i18n';
import { canSee } from '../../../lib/navAccess';
import { robotAddressAtom, robotAtom, robotEnabledAtom, sendSetting } from '../live/robotLink';
import { settingsOf } from '../live/robotModel';
import { STONE_NAMES, STONE_RGB } from './stones';

const VOICES = ['Leda', 'Kore', 'Aoede', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
const IDLE = ['Still', 'A little', 'Normal', 'A lot'];
const PATTERNS = ['Bands', 'Veins', 'Book', 'Geode'];
const ERRORS: Record<string, string> = {
  offline: 'The Stick is off',
  busy: 'Chan is busy. Try again.',
  timeout: 'No answer',
  not_linked: 'Not linked to you',
  range: 'That value is not allowed',
  unknown_key: 'That value is not allowed',
};

const swatch = (i: number) => `linear-gradient(175deg, ${[0, 4, 7, 10, 13, 16, 19, 23, 27, 31]
  .map((k, j) => `${STONE_RGB[i][k]} ${j * 10}% ${(j + 1) * 10}%`).join(', ')})`;

function Range({ label, value, min, max, busy, error, onCommit }: {
  label: string; value: number; min: number; max: number; busy: boolean; error?: string; onCommit: (v: number) => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? value;
  return (
    <Field label={label} aside={`${shown} %`} error={error} group>
      {/* React's onChange fires while dragging; the native change event fires on release. */}
      <input
        type="range" aria-label={label} aria-disabled={busy || undefined} min={min} max={max} value={shown}
        onChange={e => { if (!busy) setDrag(Number(e.target.value)); }}
        ref={el => {
          if (!el) return;
          const commit = () => { if (!busy) onCommit(Number(el.value)); setDrag(null); };
          el.addEventListener('change', commit);
          return () => el.removeEventListener('change', commit);
        }}
      />
    </Field>
  );
}

export const DeviceSettings: React.FC<{ device: 'robot' | 'stick'; onClose: () => void }> = ({ device, onClose }) => {
  const robot = useAtomValue(robotAtom);
  const [address, setAddress] = useAtom(robotAddressAtom);
  const [choice, setEnabled] = useAtom(robotEnabledAtom);
  const role = useAtomValue(userAtom)?.role;
  const enabled = choice ?? canSee(role, 'devices');

  const chan = device === 'robot';
  const name = tr(chan ? 'Chan' : 'Stick');
  const linked = robot.status === 'linked';
  const old = robot.devices === 'old';
  const values = linked ? settingsOf(robot, device) : undefined;
  const busy = robot.pending?.device === device;

  // The value just sent stays on screen until the device reports again; an error brings the old one back.
  const [draft, setDraft] = useState<{ key: string; value: number | boolean | string } | null>(null);
  useEffect(() => setDraft(null), [values]);
  const failed = !robot.pending && draft && robot.setError?.key === draft.key ? robot.setError : null;

  const shown = <T,>(key: string, value: T): T => (draft?.key === key && !failed ? draft.value as T : value);
  const errorOf = (key: string) => (failed?.key === key ? tr(ERRORS[failed.code] ?? 'No answer') : undefined);
  const set = (key: string, value: number | boolean | string) => {
    if (!busy && sendSetting(device, key, value)) setDraft({ key, value });
  };

  const choose = (key: string, label: string, value: number, names: string[]) => (
    <Field label={label} error={errorOf(key)} group>
      <Segmented
        label={label}
        value={String(shown(key, value))}
        onChange={v => set(key, Number(v))}
        options={names.map((n, i) => ({ value: String(i), label: tr(n) }))}
      />
    </Field>
  );

  // Controls that unmount with the link drop focus to <body>, where Esc and Tab no longer work.
  useEffect(() => {
    if (!values && document.activeElement === document.body) document.querySelector<HTMLElement>('.dev-sheet')?.focus();
  }, [values]);

  let controls: React.ReactNode = null;
  if (values) {
    const stone = shown('stone', values.stone);
    const voice = shown('voice', values.voice);
    const percent = chan ? Math.round(values.brightness * 100 / 255) : values.brightness;
    controls = (
      <>
        <Range label={tr('Volume')} min={0} max={100} busy={busy} error={errorOf('volume')}
          value={shown('volume', values.volume)} onCommit={v => set('volume', v)} />
        <Range label={tr('Screen brightness')} min={chan ? 8 : 20} max={100} busy={busy} error={errorOf('brightness')}
          value={draft?.key === 'brightness' && !failed ? (chan ? Math.round(Number(draft.value) * 100 / 255) : Number(draft.value)) : percent}
          onCommit={p => set('brightness', chan ? Math.min(255, Math.max(20, Math.round(p * 255 / 100))) : p)} />
        {chan && values.idle_motion !== undefined && choose('idle_motion', tr('Movement while waiting'), values.idle_motion, IDLE)}
        <Field label={tr('Stone')} aside={STONE_NAMES[stone - 1] ?? tr('Off')} error={errorOf('stone')} group>
          <Segmented
            className="dev-stones"
            label={tr('Stone')}
            value={String(stone)}
            onChange={v => set('stone', Number(v))}
            options={[tr('Off'), ...STONE_NAMES].map((n, i) => ({
              value: String(i),
              label: <><i aria-hidden="true" style={i ? { background: swatch(i - 1) } : undefined} />{n}</>,
            }))}
          />
        </Field>
        {choose('pattern', tr('Pattern'), values.pattern, PATTERNS)}
        {chan && values.wake_word !== undefined && (
          <Field label={tr('Wake word')} error={errorOf('wake_word')} group className="dev-row">
            <input type="checkbox" role="switch" className="dev-switch" aria-label={tr('Wake word')} aria-disabled={busy || undefined}
              checked={shown('wake_word', values.wake_word)} onChange={e => set('wake_word', e.target.checked)} />
          </Field>
        )}
        <Field label={tr('Voice')} error={errorOf('voice')}>
          <Select value={voice} aria-disabled={busy || undefined} onChange={e => set('voice', e.target.value)}
            options={VOICES.includes(voice) ? VOICES : [...VOICES, voice]} />
        </Field>
      </>
    );
  }

  const host = address.lan.trim().replace(/^\w+:\/\//, '').split('/')[0].replace(/:\d+$/, '');

  return (
    <Drawer variant="overlay" className="dev-sheet" title={name} label={trf('{name} settings', { name })} onClose={onClose}>
      {robot.status === 'lost' && <p role="status">{tr('Connection lost. Trying again')}</p>}
      {controls && <div className="dev-controls" data-busy={busy || undefined}>{controls}</div>}
      {!chan && linked && values === null && <p>{tr('The Stick is off')}</p>}
      {chan && old && <p>{tr('Update Chan to change settings here.')}</p>}
      {!(chan && old) && (
        <div className="dev-how">
          <p>{chan
            ? tr("Wi-Fi, keys and owner are set on Chan's own setup page. On Chan: Ajustes, Wi-Fi, Abrir ajustes web. Then open the address Chan shows.")
            : tr("Wi-Fi, keys and owner are set on the Stick's own setup page. On the Stick: Ajustes, then KEY1. Join the network it shows and open 192.168.4.1.")}</p>
          {chan && host && <a className="ui-key" href={`http://${host}/`} target="_blank" rel="noreferrer">{tr('Open the setup page')}</a>}
        </div>
      )}
      {chan && (
        <div className="dev-how">
          <b>{tr('Connection from this browser')}</b>
          <Field label={tr("Chan's address")}>
            <Input value={address.lan} autoComplete="off" spellCheck={false} onChange={e => setAddress({ ...address, lan: e.target.value })} />
          </Field>
          <Field label={tr('Relay address')}>
            <Input value={address.tailnet} autoComplete="off" spellCheck={false} onChange={e => setAddress({ ...address, tailnet: e.target.value })} />
          </Field>
          <label className="dev-row">
            {tr('Connect by itself')}
            <input type="checkbox" role="switch" className="dev-switch" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
          </label>
        </div>
      )}
    </Drawer>
  );
};
