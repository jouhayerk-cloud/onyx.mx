import React from 'react';
import { tr } from '../../../lib/i18n';
import type { AgentRun, AgentRunEvent } from './types';
import { formatDuration, relativeTime } from './format';

const STATUS_PILL: Record<string, string> = {
  running: 'dev-pill--accent',
  succeeded: 'dev-pill--ok',
  failed: 'dev-pill--bad',
  cancelled: '',
};
const STATUS_LABEL: Record<string, string> = {
  running: 'Running', succeeded: 'Succeeded', failed: 'Failed', cancelled: 'Cancelled',
};

const EVENT_LABEL: Record<string, string> = {
  RunStarted: 'Run started', StepStarted: 'Step', StepFinished: 'Step done',
  ToolCallStart: 'Tool call', ToolCallResult: 'Tool result', StateDelta: 'State update',
  RunFinished: 'Run finished', RunError: 'Error',
};

const keyOf = (e: AgentRunEvent) => String(e.payload?.id ?? e.payload?.tool ?? e.payload?.name ?? e.payload?.step ?? '');
const nameOf = (e: AgentRunEvent) => String(e.payload?.name ?? e.payload?.tool ?? e.payload?.step ?? '');

/** Duration of each finishing event, matched to the latest open start with the same key. */
function durations(events: AgentRunEvent[]): Map<number, number> {
  const open = new Map<string, number[]>();
  const out = new Map<number, number>();
  for (const e of events) {
    const at = Date.parse(e.at);
    if (e.type === 'StepStarted' || e.type === 'ToolCallStart') {
      const k = `${e.type === 'StepStarted' ? 's' : 't'}:${keyOf(e)}`;
      open.set(k, [...(open.get(k) ?? []), at]);
    } else if (e.type === 'StepFinished' || e.type === 'ToolCallResult') {
      const k = `${e.type === 'StepFinished' ? 's' : 't'}:${keyOf(e)}`;
      const stack = open.get(k);
      const start = stack?.pop();
      if (start !== undefined && !Number.isNaN(at)) out.set(e.seq, at - start);
    }
  }
  return out;
}

const RunCard: React.FC<{ run: AgentRun; now: number }> = ({ run, now }) => {
  const events = [...run.events].sort((a, b) => a.seq - b.seq);
  const dur = durations(events);
  const t0 = Date.parse(run.started_at);
  const end = run.finished_at ? Date.parse(run.finished_at) : now;
  const hasError = events.some((e) => e.type === 'RunError') || run.status === 'failed';

  return (
    <div
      className="dev-well"
      style={hasError ? { borderColor: 'color-mix(in srgb, var(--ui-bad) 38%, transparent)' } : undefined}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
        <div className="min-w-0">
          <div className="text-[12.5px] font-bold truncate" style={{ color: 'var(--ui-ink)' }}>{run.workflow}</div>
          <div className="text-[11px] font-mono dev-muted">
            {run.device_id ?? '-'} · {relativeTime(run.started_at, now)}
            {!Number.isNaN(t0) && !Number.isNaN(end) ? ` · ${formatDuration(end - t0)}` : ''}
          </div>
        </div>
        <span className={`dev-pill ${STATUS_PILL[run.status] ?? ''}`} style={{ height: 22, fontSize: 10.5 }}>
          {tr(STATUS_LABEL[run.status] ?? run.status)}
        </span>
      </div>

      {events.length === 0 ? (
        <p className="text-[11px] font-mono dev-muted m-0">{tr('No telemetry yet')}</p>
      ) : (
        <ol className="relative border-l border-(--ui-edge) ml-1.5 space-y-2 m-0 p-0 list-none">
          {events.map((e) => {
            const isErr = e.type === 'RunError';
            const isTool = e.type === 'ToolCallStart' || e.type === 'ToolCallResult';
            const offset = Date.parse(e.at) - t0;
            const d = dur.get(e.seq);
            const detail = isErr ? String(e.payload?.message ?? e.payload?.error ?? '') : nameOf(e);
            const dotColor = isErr ? 'var(--ui-bad)' : isTool ? 'var(--ui-accent)' : 'var(--ui-faint)';
            return (
              <li key={e.seq} className="pl-4 relative">
                <span className="absolute -left-[4px] top-1.5 w-2 h-2 rounded-full" style={{ backgroundColor: dotColor }} />
                <div
                  className="flex items-baseline gap-2 flex-wrap text-[11px] font-mono"
                  style={{ color: isErr ? 'var(--ui-bad)' : 'var(--ui-dim)' }}
                >
                  <span className="font-bold uppercase tracking-wider">{tr(EVENT_LABEL[e.type] ?? e.type)}</span>
                  {detail && <span className="break-words min-w-0">{detail}</span>}
                  {d !== undefined && <span style={{ color: 'var(--ui-warn)' }}>{formatDuration(d)}</span>}
                  {!Number.isNaN(offset) && <span className="dev-muted ml-auto">+{formatDuration(Math.max(0, offset))}</span>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

/** Timeline of agent runs with their status, or a placeholder when there are no runs. */
export const RunTimeline: React.FC<{ runs: AgentRun[]; now: number }> = ({ runs, now }) => {
  if (runs.length === 0) {
    return (
      <div className="py-4 text-center">
        <p className="text-[12px] dev-muted m-0">{tr('No telemetry yet')}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5">
      {runs.map((r) => <RunCard key={r.id} run={r} now={now} />)}
    </div>
  );
};
