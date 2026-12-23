import React from 'react';
import { Monitor } from 'lucide-react';
import { useAtomValue } from 'jotai';
import { themeAtom } from '../../../../../lib/atoms';
import { tr } from '../../../../../lib/i18n';
import { HwFaceSvg, HwStatusBar } from '../../HardwareWidgets';

/** Renders the CoreS3 StackChan screen with authentic top status strip + Living Stone Gloss Face. */
export const StackChanFace: React.FC<{
  expression?: string;
  batteryPct?: number | null;
  charging?: boolean;
  rssi?: number | null;
  bleState?: number | null;
  sdPresent?: boolean | null;
  online?: boolean;
}> = ({ expression, batteryPct, charging, rssi, bleState, sdPresent, online }) => {
  const theme = useAtomValue(themeAtom);
  const stone = theme === 'aqua' ? 'aqua' : 'miel';

  if (!expression || expression === 'not_reported') {
    return (
      <div className="hw-screen aspect-[4/3]" aria-label={tr('Screen not reported')}>
        <HwStatusBar batteryPct={batteryPct} charging={charging} rssi={rssi} bleState={bleState} sdPresent={sdPresent} online={online} />
        <div className="flex-1 flex flex-col items-center justify-center text-[#94A3B8]">
          <Monitor size={36} className="mb-2 opacity-40" />
          <span className="text-[11px] font-semibold">{tr('Not reported')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="hw-screen aspect-[4/3]">
      <HwStatusBar batteryPct={batteryPct} charging={charging} rssi={rssi} bleState={bleState} sdPresent={sdPresent} online={online} />
      <div className="flex-1 min-h-0">
        <HwFaceSvg expression={expression} stone={stone} size="chan" />
      </div>
    </div>
  );
};
