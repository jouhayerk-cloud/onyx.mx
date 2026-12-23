import React from 'react';
import { BatteryCharging, Battery, Bluetooth, HardDrive, Mic, Sparkles, Wifi } from 'lucide-react';
import { tr, trf } from '../../../../lib/i18n';
import { connectivity, type DeviceState, type TelemetryPoint } from '../../surfaces/types';
import { type DeviceExtra } from './deviceExtra';
import { StackChanFace } from './stackchan/StackChanFace';
import { HeadPoseGauge } from './stackchan/HeadPoseGauge';

interface StackChanTwinProps {
  device: DeviceState;
  points: TelemetryPoint[];
  extra?: DeviceExtra;
}

const BLE_LABELS = ['off', 'idle', 'searching', 'connecting', 'connected'];

const formatUptime = (s: number) => {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

const StatusChip: React.FC<{
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  tone?: 'ok' | 'warn' | 'bad' | 'neutral';
}> = ({ label, value, icon, tone = 'neutral' }) => {
  const accent =
    tone === 'ok' ? 'var(--ui-ok)' :
    tone === 'warn' ? 'var(--ui-warn)' :
    tone === 'bad' ? 'var(--ui-bad)' :
    'var(--ui-dim)';
  return (
    <div
      className="dev-well flex flex-col gap-1.5"
      style={tone !== 'neutral' ? { borderColor: `color-mix(in srgb, ${accent} 38%, var(--ui-edge))` } : undefined}
    >
      <div className="dev-label inline-flex items-center gap-1.5" style={{ color: tone !== 'neutral' ? accent : undefined }}>
        {icon}
        <span>{label}</span>
      </div>
      <div className="dev-value text-[12px] mt-auto break-words">{value}</div>
    </div>
  );
};

const Fact: React.FC<{ label: string; value: React.ReactNode; isError?: boolean }> = ({ label, value, isError }) => (
  <div className="flex flex-col py-2 border-b border-(--ui-edge) last:border-0">
    <dt className="dev-label mb-1">{label}</dt>
    <dd className="dev-value text-[12px] m-0 break-words" style={isError ? { color: 'var(--ui-bad)' } : undefined}>{value}</dd>
  </div>
);

/** Digital twin of a StackChan CoreS3 reflecting v3.0.0-idf firmware capabilities. */
export const StackChanTwin: React.FC<StackChanTwinProps> = ({ device, extra }) => {
  const now = Date.now();
  const online = connectivity(device, now) === 'online';
  const sessionOpen = !!device.session_open_until && Date.parse(device.session_open_until) > now;
  const isCharging = device.charging === true;
  const temp = extra?.chip_temp_c ?? device.temp_c;
  const bleState = extra?.ble;
  const sdPresent = extra?.sd_present;

  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="grid grid-cols-1 gap-4">
        <StackChanFace
          expression={extra?.expression}
          batteryPct={device.battery_pct}
          charging={isCharging}
          rssi={device.rssi}
          bleState={bleState}
          sdPresent={sdPresent}
          online={online}
        />
        <HeadPoseGauge pan={extra?.head_pan_deg} tilt={extra?.head_tilt_deg} />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <StatusChip
          label={tr('SD Card')}
          icon={<HardDrive size={12} />}
          tone={sdPresent === true ? 'ok' : sdPresent === false ? 'bad' : 'neutral'}
          value={sdPresent === undefined ? tr('Not reported') : sdPresent ? tr('Ready') : tr('Missing')}
        />
        <StatusChip
          label={tr('BLE Scanner')}
          icon={<Bluetooth size={12} />}
          tone={bleState === 4 ? 'ok' : bleState === 2 || bleState === 3 ? 'warn' : 'neutral'}
          value={bleState === undefined ? tr('Not reported') : tr(BLE_LABELS[bleState] ?? String(bleState))}
        />
        <StatusChip
          label={tr('AI Model')}
          icon={<Sparkles size={12} />}
          tone={extra?.model ? 'ok' : 'neutral'}
          value={
            <div className="flex flex-col gap-0.5">
              <span>{extra?.model ? extra.model.replace(/^models\//, '') : tr('Not reported')}</span>
              {extra?.wakeword !== undefined && (
                <span className="text-[10px] font-normal dev-muted">
                  {tr('Wake Word')}: {extra.wakeword ? tr('On') : tr('Off')}
                </span>
              )}
            </div>
          }
        />
        <StatusChip
          label={tr('Voice Session')}
          icon={<Mic size={12} />}
          tone={sessionOpen ? 'ok' : 'neutral'}
          value={!device.session_open_until ? tr('Not reported') : sessionOpen ? tr('Open') : tr('Closed')}
        />
        <StatusChip
          label={tr('Battery')}
          icon={isCharging ? <BatteryCharging size={12} /> : <Battery size={12} />}
          tone={isCharging ? 'ok' : device.battery_pct !== null && device.battery_pct < 20 ? 'bad' : 'neutral'}
          value={
            <div className="flex flex-col gap-0.5">
              <span>{device.battery_pct === null ? tr('Not reported') : `${device.battery_pct}%${isCharging ? ` (${tr('charging')})` : ''}`}</span>
              {extra?.vbat_mv !== undefined && (
                <span className="text-[10px] font-normal dev-muted">{extra.vbat_mv} mV</span>
              )}
            </div>
          }
        />
        <StatusChip
          label="Wi-Fi"
          icon={<Wifi size={12} />}
          tone={device.rssi !== null && device.rssi < -85 ? 'bad' : device.rssi !== null ? 'ok' : 'neutral'}
          value={device.rssi === null ? tr('Not reported') : trf('Signal {rssi} dBm', { rssi: device.rssi })}
        />
      </div>

      <dl className="dev-well grid grid-cols-2 gap-x-5 m-0">
        <Fact label={tr('Firmware')} value={device.fw_version ?? <span className="dev-muted">{tr('Not reported')}</span>} />
        <Fact label={tr('Uptime')} value={extra?.uptime_s === undefined ? <span className="dev-muted">{tr('Not reported')}</span> : formatUptime(extra.uptime_s)} />
        <Fact label={tr('Temperature')} value={temp === null || temp === undefined ? <span className="dev-muted">{tr('Not reported')}</span> : `${temp} °C`} />
        <Fact label={tr('Last Error')} isError={!!device.last_error} value={device.last_error ?? <span className="dev-muted">{tr('None')}</span>} />
      </dl>
    </div>
  );
};
