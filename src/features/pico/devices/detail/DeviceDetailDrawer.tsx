import React, { useEffect, useState, Suspense } from 'react';
import { useAtomValue } from 'jotai';
import { useReducedMotion } from 'framer-motion';
import { ThinkingOrb } from 'thinking-orbs';
import { X } from 'lucide-react';
import { themeAtom } from '../../../../lib/atoms';
import { tr } from '../../../../lib/i18n';
import type { DeviceState, TelemetryPoint, AgentRun, CommandRow } from '../../surfaces/types';
import { connectivity } from '../../surfaces/types';
import { profileFor } from '../profiles/deviceProfiles';
import { readExtra } from '../twin/deviceExtra';
import { CommandLifecycle } from '../../surfaces/CommandLifecycle';
import { RunTimeline } from '../../surfaces/RunTimeline';
import { useTelemetryRange, type TelemetryRange } from './useTelemetryRange';

const StackChanTwin = React.lazy(() => import('../twin/StackChanTwin').then(m => ({ default: m.StackChanTwin })));
const StickS3Twin = React.lazy(() => import('../twin/StickS3Twin').then(m => ({ default: m.StickS3Twin })));
const TelemetryCharts = React.lazy(() => import('./TelemetryCharts').then(m => ({ default: m.TelemetryCharts })));

interface DeviceDetailDrawerProps {
  deviceId: string | null;
  onClose: () => void;
  devices: DeviceState[];
  telemetryFor: (id: string) => TelemetryPoint[];
  runs: AgentRun[];
  commands: CommandRow[];
}

const PILL: Record<string, string> = {
  online: 'dev-pill--ok',
  stale: 'dev-pill--warn',
  offline: '',
};
const CHIP_LABEL: Record<string, string> = { online: 'Online', stale: 'Stale', offline: 'Offline' };

/** Frosted Liquid Onyx drawer with overview, ranged telemetry, commands, runs and info. */
export const DeviceDetailDrawer: React.FC<DeviceDetailDrawerProps> = ({
  deviceId,
  onClose,
  devices,
  telemetryFor,
  runs,
  commands,
}) => {
  const theme = useAtomValue(themeAtom);
  const orbTheme = theme === 'aqua' ? 'light' : 'dark';
  const reducedMotion = useReducedMotion();
  const [now, setNow] = useState(Date.now());
  const [tab, setTab] = useState<'overview' | 'telemetry' | 'commands' | 'runs' | 'info'>('overview');
  const [range, setRange] = useState<TelemetryRange>('1h');

  const rangeQuery = useTelemetryRange(tab === 'telemetry' ? deviceId : null, range);

  useEffect(() => {
    if (!deviceId) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deviceId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (deviceId) {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [deviceId, onClose]);

  if (!deviceId) return null;

  const device = devices.find(d => d.device_id === deviceId);
  if (!device) return null;

  const hwModel = (device as any).hardware_model;
  const profile = profileFor(hwModel);
  const conn = connectivity(device, now);
  const extra = readExtra(device);
  const fallbackPoints = telemetryFor(deviceId);
  const points = rangeQuery.points.length > 0 ? rangeQuery.points : fallbackPoints;
  const deviceRuns = runs.filter(r => r.device_id === deviceId);
  const deviceCommands = commands.filter(c => c.target_device === deviceId);

  return (
    <div
      className="dev-scrim fixed inset-0 z-50 flex justify-end sm:items-end md:items-stretch"
      aria-modal="true"
      role="dialog"
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />

      <div className="dev-drawer relative w-full max-h-[90vh] md:max-h-none md:w-[520px] flex flex-col rounded-t-2xl md:rounded-none overflow-hidden">
        {/* Header */}
        <div className="flex-none p-4 md:p-5 border-b border-(--ui-edge) flex flex-col gap-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold truncate m-0" style={{ color: 'var(--ui-ink)' }}>{device.device_id}</h2>
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="dev-pill" style={{ height: 22, fontSize: 10.5 }}>{profile.shortLabel}</span>
                <span className={`dev-pill ${PILL[conn]}`} style={{ height: 22, fontSize: 10.5 }}>
                  <span className="dev-dot" />
                  {tr(CHIP_LABEL[conn])}
                </span>
                {device.fw_version && (
                  <span className="dev-pill font-mono" style={{ height: 22, fontSize: 10.5 }}>{device.fw_version}</span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="dev-chip"
              style={{ width: 34, height: 34, padding: 0 }}
              aria-label={tr('Close')}
            >
              <X size={16} />
            </button>
          </div>

          {/* Segmented Control */}
          <div className="dev-tabs w-full" role="tablist">
            {(['overview', 'telemetry', 'commands', 'runs', 'info'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`dev-tab flex-1${tab === t ? ' dev-tab--active' : ''}`}
                style={{ minHeight: 30, fontSize: 11.5, padding: '0 8px' }}
              >
                {tr(t.charAt(0).toUpperCase() + t.slice(1))}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-5 custom-scrollbar">
          {tab === 'overview' && (
            <Suspense fallback={<div className="py-8 flex justify-center"><ThinkingOrb state="searching" size={20} theme={orbTheme} paused={!!reducedMotion} aria-hidden="true" /></div>}>
              {profile.model === 'M5StackChan' ? (
                <StackChanTwin device={device} points={fallbackPoints} extra={extra} />
              ) : profile.model === 'M5StickS3' ? (
                <StickS3Twin device={device} points={fallbackPoints} extra={extra} />
              ) : (
                <div className="dev-well p-6 text-center space-y-2">
                  <div className="font-bold text-[13px]" style={{ color: 'var(--ui-ink)' }}>{tr('Unknown device model')}</div>
                  <div className="text-[12px] font-mono dev-muted">{hwModel || tr('Not reported')}</div>
                </div>
              )}
            </Suspense>
          )}

          {tab === 'telemetry' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                {rangeQuery.loading ? (
                  <span className="inline-flex items-center gap-2 text-[11.5px] dev-muted">
                    <ThinkingOrb state="searching" size={20} theme={orbTheme} paused={!!reducedMotion} aria-hidden="true" />
                    {tr('Loading...')}
                  </span>
                ) : rangeQuery.error ? (
                  <span className="text-[11px]" style={{ color: 'var(--ui-warn)' }}>{rangeQuery.error}</span>
                ) : <span />}
                <div className="dev-tabs">
                  {(['1h', '24h', '7d'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`dev-tab${range === r ? ' dev-tab--active' : ''}`}
                      style={{ minHeight: 28, fontSize: 11, padding: '0 10px' }}
                    >
                      {tr(r)}
                    </button>
                  ))}
                </div>
              </div>
              <Suspense fallback={<div className="py-8 flex justify-center"><ThinkingOrb state="searching" size={20} theme={orbTheme} paused={!!reducedMotion} aria-hidden="true" /></div>}>
                <TelemetryCharts points={points} profile={profile} range={range} />
              </Suspense>
            </div>
          )}

          {tab === 'commands' && (
            <div className="dev-well">
              <CommandLifecycle commands={deviceCommands} now={now} />
            </div>
          )}

          {tab === 'runs' && (
            <RunTimeline runs={deviceRuns} now={now} />
          )}

          {tab === 'info' && (
            <div className="flex flex-col gap-3">
              <h3 className="dev-label m-0">{tr('Device Info')}</h3>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 m-0">
                <div className="sm:col-span-2 dev-well">
                  <dt className="dev-label">{tr('ID')}</dt>
                  <dd className="mt-1 dev-value text-[12px] break-all m-0">{device.device_id}</dd>
                </div>
                <div className="dev-well">
                  <dt className="dev-label">{tr('Role')}</dt>
                  <dd className="mt-1 dev-value text-[12px] m-0">{(device as any).role ?? <span className="dev-muted">{tr('Not reported')}</span>}</dd>
                </div>
                <div className="dev-well">
                  <dt className="dev-label">{tr('Interval')}</dt>
                  <dd className="mt-1 dev-value text-[12px] m-0">{device.checkin_interval_s !== null ? `${device.checkin_interval_s}s` : <span className="dev-muted">{tr('Not reported')}</span>}</dd>
                </div>
                <div className="dev-well">
                  <dt className="dev-label">{tr('Last check-in')}</dt>
                  <dd className="mt-1 dev-value text-[11.5px] m-0">{device.last_checkin_at ? new Date(device.last_checkin_at).toLocaleString() : <span className="dev-muted">{tr('Not reported')}</span>}</dd>
                </div>
                <div className="dev-well">
                  <dt className="dev-label">{tr('Session open until')}</dt>
                  <dd className="mt-1 dev-value text-[11.5px] m-0">{device.session_open_until ? new Date(device.session_open_until).toLocaleString() : <span className="dev-muted">{tr('Not reported')}</span>}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
