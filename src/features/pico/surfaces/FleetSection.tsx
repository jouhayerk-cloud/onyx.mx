import React from 'react';
import { Activity } from 'lucide-react';
import { tr } from '../../../lib/i18n';
import { FleetCards } from './FleetCards';
import { RunTimeline } from './RunTimeline';
import { CommandLifecycle } from './CommandLifecycle';
import { PackingBoard } from './PackingBoard';
import { packingStateOf } from './types';
import { useNow, type useDeviceFleet } from './useDeviceFleet';

type Fleet = ReturnType<typeof useDeviceFleet>;

const SubHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="dev-label mb-2">{children}</h3>
);

export const FleetSection: React.FC<{ fleet: Fleet; onSelect?: (deviceId: string) => void }> = ({ fleet, onSelect }) => {
  const now = useNow();
  const { devices, telemetryFor, runs, commands, source, error } = fleet;
  const packing = runs.map(packingStateOf).find((p) => p !== null) ?? null;

  return (
    <section className="flex flex-col gap-4">
      <div className="dev-section-head">
        <h2 className="dev-section-title">
          <Activity size={15} style={{ color: 'var(--ui-accent-text)' }} />
          {tr('Fleet')} ({devices.length})
        </h2>
        {source === 'mock' && (
          <span className="dev-pill dev-pill--warn">{tr('Simulated data')}</span>
        )}
      </div>

      {source === 'none' && error && (
        <div className="dev-card">
          <p className="text-[12px] font-mono dev-muted m-0 break-words">
            {tr('Fleet telemetry is not available yet.')} {error}
          </p>
        </div>
      )}

      <FleetCards devices={devices} telemetryFor={telemetryFor} now={now} onSelect={onSelect} />

      {(source !== 'none' || runs.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 dev-card">
            <SubHeading>{tr('Agent runs')}</SubHeading>
            <RunTimeline runs={runs} now={now} />
          </div>
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="dev-card">
              <SubHeading>{tr('Packing check')}</SubHeading>
              <PackingBoard packing={packing} />
            </div>
            <div className="dev-card">
              <SubHeading>{tr('Commands')}</SubHeading>
              <CommandLifecycle commands={commands} now={now} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
