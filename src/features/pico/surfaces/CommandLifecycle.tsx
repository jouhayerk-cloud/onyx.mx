import React from 'react';
import { tr } from '../../../lib/i18n';
import type { CommandRow, CommandStatus } from './types';
import { relativeTime } from './format';

const ORDER: CommandStatus[] = ['queued', 'leased', 'acked', 'failed', 'expired'];
const PILL: Record<CommandStatus, string> = {
  queued: '',
  leased: 'dev-pill--accent',
  acked: 'dev-pill--ok',
  failed: 'dev-pill--bad',
  expired: 'dev-pill--warn',
};
const LABEL: Record<CommandStatus, string> = {
  queued: 'Queued', leased: 'Leased', acked: 'Acked', failed: 'Failed', expired: 'Expired',
};

const Chip: React.FC<{ status: CommandStatus; count?: number }> = ({ status, count }) => (
  <span className={`dev-pill ${PILL[status]}`} style={{ height: 22, fontSize: 10.5 }}>
    {tr(LABEL[status])}{count !== undefined ? ` ${count}` : ''}
  </span>
);

/** Shows a pill per command status (queued, leased, acked, failed, expired) with its count. */
export const CommandLifecycle: React.FC<{ commands: CommandRow[]; now: number }> = ({ commands, now }) => {
  if (commands.length === 0) {
    return (
      <div className="py-4 text-center">
        <p className="text-[12px] dev-muted m-0">{tr('No telemetry yet')}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {ORDER.map((s) => <Chip key={s} status={s} count={commands.filter((c) => c.status === s).length} />)}
      </div>
      <ul className="divide-y divide-(--ui-edge) m-0 p-0 list-none">
        {commands.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <span className="dev-value text-[12px]">{c.action}</span>
              <span className="text-[11px] font-mono dev-muted"> {c.target_device} · {relativeTime(c.created_at, now)}</span>
            </div>
            <Chip status={c.status} />
          </li>
        ))}
      </ul>
    </div>
  );
};
