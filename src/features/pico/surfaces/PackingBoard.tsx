import React from 'react';
import { AlertTriangle, Check, Package } from 'lucide-react';
import { tr, trf } from '../../../lib/i18n';
import type { PackingState } from './types';

/** Board showing the packing_check state of a run, or a placeholder when there is none. */
export const PackingBoard: React.FC<{ packing: PackingState | null }> = ({ packing }) => {
  if (!packing) {
    return (
      <div className="py-4 text-center">
        <p className="text-[12px] dev-muted m-0">{tr('No telemetry yet')}</p>
      </div>
    );
  }

  const scannedOk = packing.expected.filter((id) => packing.scanned.includes(id));
  const missing = packing.expected.filter((id) => !packing.scanned.includes(id));
  const hasWrong = packing.wrong.length > 0;

  return (
    <div
      className="dev-well flex flex-col gap-3"
      style={hasWrong ? { borderColor: 'color-mix(in srgb, var(--ui-bad) 45%, transparent)' } : undefined}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Package size={15} className="dev-dim shrink-0" />
          <span className="text-[12.5px] font-bold truncate" style={{ color: 'var(--ui-ink)' }}>{packing.crate}</span>
        </div>
        <span className="dev-pill dev-pill--ok" style={{ height: 22, fontSize: 11 }}>
          {trf('{n} of {m} scanned', { n: scannedOk.length, m: packing.expected.length })}
        </span>
      </div>

      {hasWrong && (
        <div
          className="flex items-center gap-1.5 text-[11px] font-mono font-bold rounded-lg px-2.5 py-1.5"
          style={{
            color: 'var(--ui-bad)',
            backgroundColor: 'color-mix(in srgb, var(--ui-bad) 12%, var(--ui-well))',
            border: '1px solid color-mix(in srgb, var(--ui-bad) 30%, transparent)',
          }}
        >
          <AlertTriangle size={13} className="shrink-0" />
          {trf('{n} wrong items', { n: packing.wrong.length })}: {packing.wrong.join(', ')}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <div className="dev-label mb-1">{tr('Scanned')}</div>
          {scannedOk.length === 0 ? (
            <span className="text-[11px] font-mono dev-muted">-</span>
          ) : (
            <ul className="text-[11.5px] font-mono space-y-0.5 m-0 p-0 list-none" style={{ color: 'var(--ui-ok)' }}>
              {scannedOk.map((id) => <li key={id} className="flex items-center gap-1"><Check size={11} />{id}</li>)}
            </ul>
          )}
        </div>
        <div>
          <div className="dev-label mb-1">{tr('Missing')}</div>
          {missing.length === 0 ? (
            <span className="text-[11px] font-mono dev-muted">-</span>
          ) : (
            <ul className="text-[11.5px] font-mono space-y-0.5 m-0 p-0 list-none" style={{ color: 'var(--ui-warn)' }}>
              {missing.map((id) => <li key={id}>{id}</li>)}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
