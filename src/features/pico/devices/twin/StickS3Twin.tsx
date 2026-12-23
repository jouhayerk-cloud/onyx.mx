import React from 'react';
import { useAtomValue } from 'jotai';
import { AlertCircle, Battery, BatteryCharging, Bluetooth, Radio, Wifi } from 'lucide-react';
import { themeAtom } from '../../../../lib/atoms';
import { findItemByCode } from '../../../../lib/companionHardware';
import { tr } from '../../../../lib/i18n';
import { connectivity, type DeviceState, type TelemetryPoint, type PackingState } from '../../surfaces/types';
import { HwFaceSvg, HwLightStoneCard, HwStatusBar } from '../HardwareWidgets';
import type { DeviceExtra } from './deviceExtra';

interface StickS3TwinProps {
  device: DeviceState;
  points: TelemetryPoint[];
  extra?: DeviceExtra;
  packing?: PackingState | null;
}

const Metric: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="dev-well">
    <div className="dev-label mb-1">{label}</div>
    <div className="dev-value text-[12px]">{children}</div>
  </div>
);

/** Digital twin of an OnyxStick (M5Stack StickS3) echoing real 240x135 firmware screens and KEY1/KEY2 hardware. */
export const StickS3Twin: React.FC<StickS3TwinProps> = ({ device, extra, packing }) => {
  const theme = useAtomValue(themeAtom);
  const stone = theme === 'aqua' ? 'aqua' : 'talan';
  const online = connectivity(device, Date.now()) === 'online';
  const screenState = extra?.screen || 'idle';
  const resolvedItem = extra?.last_scan ? findItemByCode(extra.last_scan) : undefined;

  const renderScreen = () => {
    if ((screenState === 'item' || screenState === 'scan') && extra?.last_scan) {
      return (
        <HwLightStoneCard
          tagId={extra.last_scan}
          item={resolvedItem}
          source="stick"
          compact
        />
      );
    }

    if (screenState === 'packing') {
      const nOfM = packing ? `${packing.scanned.length} / ${packing.expected.length}` : '- / -';
      const isWrong = packing?.wrong && packing.wrong.length > 0;
      return (
        <>
          <HwStatusBar compact batteryPct={device.battery_pct} charging={device.charging === true} rssi={device.rssi} bleState={extra?.ble} online={online} />
          <div className={`flex-1 flex flex-col items-center justify-center p-2 text-center ${isWrong ? 'bg-[#4C0519]' : 'bg-[#0B0D10]'}`}>
            <div className="text-[10px] font-mono uppercase tracking-wider mb-1 text-[#CBD5E1]">
              {packing?.crate || tr('No Crate')}
            </div>
            <div className="text-2xl font-bold font-mono" style={{ color: isWrong ? '#FB7185' : '#4ADE80' }}>
              {nOfM}
            </div>
            {isWrong && (
              <div className="text-[10px] font-bold px-2 py-0.5 rounded mt-1 inline-flex items-center gap-1" style={{ backgroundColor: '#881337', color: '#FFE4E6' }}>
                <AlertCircle size={11} />
                {tr('Wrong item')}
              </div>
            )}
          </div>
        </>
      );
    }

    if (screenState === 'offline') {
      return (
        <>
          <HwStatusBar compact batteryPct={device.battery_pct} charging={device.charging === true} rssi={null} online={false} />
          <div className="flex-1 flex flex-col items-center justify-center text-[#94A3B8]">
            <Wifi size={26} className="mb-2 opacity-35" />
            <span className="text-[10px] font-bold uppercase tracking-widest">{tr('Offline')}</span>
          </div>
        </>
      );
    }

    return (
      <>
        <HwStatusBar compact batteryPct={device.battery_pct} charging={device.charging === true} rssi={device.rssi} bleState={extra?.ble} online={online} />
        <div className="flex-1 min-h-0 relative">
          <HwFaceSvg expression={online ? (extra?.expression || 'neutral') : 'sleepy'} stone={stone} size="stick" />
          <span
            className="absolute bottom-1 left-0 right-0 text-center text-[9px] font-mono"
            style={{ color: 'rgba(248, 250, 252, 0.85)', textShadow: '0 1px 3px rgba(0,0,0,0.85)' }}
          >
            KEY1 abrir · KEY2 inicio
          </span>
        </div>
      </>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center">
        <div className="dev-label mb-2 translate-x-12">KEY2</div>
        <div className="dev-well p-3 rounded-[1.1rem] flex items-center gap-4">
          <div className="hw-screen w-[240px] h-[135px] shrink-0">
            {renderScreen()}
          </div>
          <div className="flex flex-col items-center justify-center gap-2 pr-1">
            <div className="w-9 h-9 rounded-full border border-(--ui-edge-hi) flex items-center justify-center text-[10px] font-bold dev-dim bg-(--ui-raise)">
              M5
            </div>
            <span className="dev-label" style={{ fontSize: 9.5 }}>KEY1</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Metric label={tr('BLE Scanner')}>
          <span className="inline-flex items-center gap-1.5" style={{ color: extra?.scanner === 'ready' ? 'var(--ui-ok)' : extra?.scanner === 'error' ? 'var(--ui-bad)' : 'var(--ui-dim)' }}>
            <Bluetooth size={12} />
            {extra?.scanner === 'ready' ? tr('Ready') : extra?.scanner === 'error' ? tr('Error') : '0xFF00 / 0xFFE0'}
          </span>
        </Metric>

        <Metric label="ESP-NOW">
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--ui-accent-text)' }}>
            <Radio size={12} />
            {tr('ESP-NOW via Chan')}
          </span>
        </Metric>

        <Metric label="Battery (M5PM1)">
          {device.battery_pct !== null || extra?.vbat_mv !== undefined ? (
            <div className="flex flex-col gap-0.5">
              {device.battery_pct !== null && (
                <span className="inline-flex items-center gap-1" style={{ color: device.battery_pct < 20 && !device.charging ? 'var(--ui-bad)' : 'var(--ui-ok)' }}>
                  {device.charging ? <BatteryCharging size={12} /> : <Battery size={12} />}
                  {device.battery_pct}%{device.charging ? ` ${tr('charging')}` : ''}
                </span>
              )}
              {extra?.vbat_mv !== undefined && (
                <span className="text-[10px] font-normal dev-muted">{extra.vbat_mv} mV</span>
              )}
            </div>
          ) : (
            <span className="dev-muted">{tr('Not reported')}</span>
          )}
        </Metric>

        <Metric label={tr('Signal (RSSI)')}>
          {device.rssi !== null ? (
            <span className="inline-flex items-center gap-1" style={{ color: 'var(--ui-accent-text)' }}>
              <Wifi size={12} />
              {device.rssi} {tr('dBm')}
            </span>
          ) : (
            <span className="dev-muted">{tr('Not reported')}</span>
          )}
        </Metric>

        <Metric label={tr('Firmware')}>{device.fw_version || <span className="dev-muted">{tr('Not reported')}</span>}</Metric>
        <Metric label={tr('Uptime')}>{extra?.uptime_s !== undefined ? `${extra.uptime_s}s` : <span className="dev-muted">{tr('Not reported')}</span>}</Metric>
        <Metric label={tr('Chip Temp')}>{extra?.chip_temp_c !== undefined ? `${extra.chip_temp_c} °C` : <span className="dev-muted">{tr('Not reported')}</span>}</Metric>
        <Metric label={tr('Last Scan')}>{extra?.last_scan || <span className="dev-muted">{tr('Not reported')}</span>}</Metric>
        <Metric label={tr('Offline Queue')}>
          {extra?.offline_queue_len !== undefined ? `${extra.offline_queue_len} ${tr('items')}` : <span className="dev-muted">{tr('Not reported')}</span>}
        </Metric>
        <Metric label={tr('Active workflow')}>{device.active_workflow || <span className="dev-muted">{tr('None')}</span>}</Metric>
      </div>
    </div>
  );
};
