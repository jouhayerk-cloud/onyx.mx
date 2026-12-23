import React from 'react';
import { BatteryCharging, Battery, Wifi, Cpu, AlertCircle } from 'lucide-react';
import { tr, trf } from '../../../lib/i18n';
import { HwStatusBar } from '../devices/HardwareWidgets';
import { readExtra } from '../devices/twin/deviceExtra';
import { connectivity, type Connectivity, type DeviceState, type TelemetryPoint } from './types';
import { relativeTime } from './format';
import { TelemetrySparkline } from './TelemetrySparkline';

const PILL_CLASS: Record<Connectivity, string> = {
  online: 'dev-pill--ok',
  stale: 'dev-pill--warn',
  offline: '',
};
const CHIP_LABEL: Record<Connectivity, string> = { online: 'Online', stale: 'Stale', offline: 'Offline' };

interface FleetCardsProps {
  onSelect?: (deviceId: string) => void;
  devices: DeviceState[];
  telemetryFor: (deviceId: string) => TelemetryPoint[];
  now: number;
}

const Metric: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <div className="dev-label mb-0.5">{label}</div>
    <div className="dev-value text-[12px]">{children}</div>
  </div>
);

/** Liquid Onyx fleet cards with hardware status strip and real extra telemetry. */
export const FleetCards: React.FC<FleetCardsProps> = ({ devices, telemetryFor, now, onSelect }) => {
  if (devices.length === 0) {
    return (
      <div className="dev-card py-10 items-center justify-center text-center">
        <p className="text-[13px] font-medium dev-muted m-0">{tr('No telemetry yet')}</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {devices.map((d) => {
        const conn = connectivity(d, now);
        const extra = readExtra(d);
        const sessionOpen = !!d.session_open_until && Date.parse(d.session_open_until) > now;
        return (
          <div
            key={d.device_id}
            className={`dev-card${onSelect ? ' dev-card--interactive' : ''}`}
            {...(onSelect
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': `${tr('Open device')} ${d.device_id}`,
                  onClick: () => onSelect(d.device_id),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(d.device_id);
                    }
                  },
                }
              : {})}
          >
            <div className="hw-screen">
              <HwStatusBar
                compact
                batteryPct={d.battery_pct}
                charging={d.charging === true}
                rssi={d.rssi}
                bleState={extra.ble}
                sdPresent={extra.sd_present}
                online={conn === 'online'}
              />
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Cpu size={14} className="dev-dim shrink-0" />
                  <span className="text-[13.5px] font-bold truncate" style={{ color: 'var(--ui-ink)' }}>
                    {d.device_id}
                  </span>
                </div>
                <div className="text-[11px] font-mono dev-muted mt-0.5">
                  {tr('Last seen')} {relativeTime(d.last_checkin_at, now)}
                </div>
              </div>
              <span className={`dev-pill ${PILL_CLASS[conn]}`}>
                <span className="dev-dot" />
                {tr(CHIP_LABEL[conn])}
              </span>
            </div>

            <div className="dev-well grid grid-cols-2 gap-x-3 gap-y-2.5">
              <Metric label={tr('Battery')}>
                {d.battery_pct === null ? (
                  <span className="dev-muted">--</span>
                ) : (
                  <span className="inline-flex items-center gap-1" style={{ color: d.battery_pct < 20 && !d.charging ? 'var(--ui-bad)' : 'var(--ui-ok)' }}>
                    {d.charging ? <BatteryCharging size={12} /> : <Battery size={12} />}
                    {d.battery_pct}%{d.charging ? ` ${tr('charging')}` : ''}
                  </span>
                )}
              </Metric>
              <Metric label={tr('Signal (RSSI)')}>
                {d.rssi === null ? (
                  <span className="dev-muted">--</span>
                ) : (
                  <span className="inline-flex items-center gap-1" style={{ color: 'var(--ui-accent-text)' }}>
                    <Wifi size={12} />{d.rssi} {tr('dBm')}
                  </span>
                )}
              </Metric>
              <Metric label={tr('Firmware')}>{d.fw_version ?? <span className="dev-muted">-</span>}</Metric>
              <Metric label={tr('Session')}>
                {sessionOpen ? (
                  <span style={{ color: 'var(--ui-ok)' }}>
                    {trf('Open until {time}', { time: new Date(d.session_open_until!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}
                  </span>
                ) : (
                  <span className="dev-muted">{tr('Closed')}</span>
                )}
              </Metric>
              {extra.expression && <Metric label={tr('Face')}>{tr(extra.expression)}</Metric>}
              {extra.head_pan_deg !== undefined && extra.head_tilt_deg !== undefined && (
                <Metric label={tr('Head')}>{`${extra.head_pan_deg.toFixed(0)}° / ${extra.head_tilt_deg.toFixed(0)}°`}</Metric>
              )}
              {extra.model && (
                <div className="col-span-2">
                  <Metric label={tr('AI Model')}>
                    <span className="truncate block">{extra.model.replace(/^models\//, '')}</span>
                  </Metric>
                </div>
              )}
            </div>

            {d.last_error && (
              <div
                className="flex items-start gap-1.5 text-[11px] font-mono rounded-lg px-2.5 py-2"
                style={{
                  color: 'var(--ui-bad)',
                  backgroundColor: 'color-mix(in srgb, var(--ui-bad) 12%, var(--ui-well))',
                  border: '1px solid color-mix(in srgb, var(--ui-bad) 30%, transparent)',
                }}
              >
                <AlertCircle size={12} className="shrink-0 mt-0.5" />
                <span className="break-words min-w-0">{d.last_error}</span>
              </div>
            )}

            <TelemetrySparkline points={telemetryFor(d.device_id)} />
          </div>
        );
      })}
    </div>
  );
};
