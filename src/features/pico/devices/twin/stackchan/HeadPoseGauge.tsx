import React from 'react';
import { tr, trf } from '../../../../../lib/i18n';

interface HeadPoseGaugeProps {
  pan?: number;
  tilt?: number;
}

export const HeadPoseGauge: React.FC<HeadPoseGaugeProps> = ({ pan, tilt }) => {
  const hasData = pan !== undefined || tilt !== undefined;

  if (!hasData) {
    return (
      <div className="dev-well flex flex-col items-center justify-center py-5 text-center">
        <span className="dev-label">{tr('Head Pose')}</span>
        <span className="text-[12px] dev-muted mt-1.5">{tr('Not reported')}</span>
      </div>
    );
  }

  const panValue = pan ?? 0;
  const tiltValue = tilt ?? 0;

  const panRad = (panValue * Math.PI) / 180;
  const panX = 50 + 40 * Math.sin(panRad);
  const panY = 50 - 40 * Math.cos(panRad);

  const tiltRad = (tiltValue * Math.PI) / 180;
  const tiltX = 10 + 40 * Math.cos(tiltRad);
  const tiltY = 10 + 40 * Math.sin(tiltRad);

  return (
    <div
      className="dev-well flex flex-col gap-3"
      aria-label={trf('Head pose: Pan {pan} degrees, Tilt {tilt} degrees', { pan: panValue, tilt: tiltValue })}
    >
      <div className="dev-label">{tr('Head Pose')}</div>
      <div className="flex gap-4 w-full justify-around items-center">
        <div className="flex flex-col items-center">
          <svg viewBox="0 0 100 50" className="w-24 h-12 overflow-visible" role="img" aria-label={tr('Pan dial')}>
            <path d="M 10 50 A 40 40 0 0 1 90 50" fill="none" stroke="var(--ui-edge-hi)" strokeWidth="6" strokeLinecap="round" />
            <line x1="50" y1="50" x2={panX} y2={panY} stroke="var(--ui-accent)" strokeWidth="3" strokeLinecap="round" />
            <circle cx={panX} cy={panY} r="3.5" fill="var(--ui-accent)" />
            <circle cx="50" cy="50" r="2.2" fill="var(--ui-dim)" />
          </svg>
          <div className="dev-value text-[11px] mt-2">{tr('Pan')} {panValue.toFixed(0)}°</div>
        </div>

        <div className="flex flex-col items-center">
          <svg viewBox="0 0 50 50" className="w-12 h-12 overflow-visible" role="img" aria-label={tr('Tilt arc')}>
            <path d="M 50 10 A 40 40 0 0 1 10 50" fill="none" stroke="var(--ui-edge-hi)" strokeWidth="6" strokeLinecap="round" />
            <line x1="10" y1="10" x2={tiltX} y2={tiltY} stroke="var(--ui-accent-text)" strokeWidth="3" strokeLinecap="round" />
            <circle cx={tiltX} cy={tiltY} r="3.5" fill="var(--ui-accent-text)" />
            <circle cx="10" cy="10" r="2.2" fill="var(--ui-dim)" />
          </svg>
          <div className="dev-value text-[11px] mt-2">{tr('Tilt')} {tiltValue.toFixed(0)}°</div>
        </div>
      </div>
    </div>
  );
};
