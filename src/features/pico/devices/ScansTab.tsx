import React, { useMemo, useState, useEffect } from 'react';
import { useSetAtom } from 'jotai';
import { AlertTriangle, Clock, Hash, MapPin, Package, ScanLine, Search, Smartphone, Tag, CheckCircle } from 'lucide-react';
import { ItemTag } from '../../../components/ui/ItemTag';
import { findItemByCode } from '../../../lib/companionHardware';
import { useDatabase } from '../../../lib/hooks';
import { tr } from '../../../lib/i18n';
import { islandItemAtom, islandModeAtom, islandPaneAtom } from '../../onyxIsland/islandState';
import type { OnyxChanScan } from '../live/useOnyxChanLive';
import type { DeviceState } from '../surfaces/types';
import { useDeviceScans, type ScanEvent } from './useDeviceScans';
import { useNow } from '../surfaces/useDeviceFleet';

const formatRelativeTime = (time: string, now: number) => {
  const diff = now - new Date(time).getTime();
  if (Number.isNaN(diff) || diff < 0) return tr('Just now');
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec} ${tr('seconds ago')}`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} ${tr('minutes ago')}`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} ${tr('hours ago')}`;
  const days = Math.floor(hr / 24);
  return `${days} ${tr('days ago')}`;
};

interface DisplayScan {
  id: string;
  tagId: string;
  deviceLabel: string;
  source: 'robot' | 'stick' | 'cloud';
  occurredAt: string;
  onSd?: boolean;
  isWrong?: boolean;
  scanType: string;
  raw?: ScanEvent;
}

const ScanRow: React.FC<{
  scan: DisplayScan;
  now: number;
  db: any;
  onOpenIsland: (item: any) => void;
}> = ({ scan, now, db, onOpenIsland }) => {
  const [expanded, setExpanded] = useState(false);
  const [item, setItem] = useState<any>(() => {
    const quick = findItemByCode(scan.tagId);
    return quick?.data ?? null;
  });

  useEffect(() => {
    let active = true;
    if (item || !db?.inventory || !scan.tagId) return;
    (async () => {
      try {
        let doc = await db.inventory.findOne({ selector: { id: scan.tagId } }).exec();
        if (!doc) doc = await db.inventory.findOne({ selector: { book_barcode: scan.tagId } }).exec();
        if (active && doc) setItem(doc.toJSON());
      } catch { /* ignore lookup failure */ }
    })();
    return () => { active = false; };
  }, [db, scan.tagId, item]);

  const prefix = /^[A-Z]+/.exec(scan.tagId.trim().toUpperCase())?.[0] ?? '';
  const tagRow = item ?? { item_id: `${prefix}-0`, book_barcode: scan.tagId };

  return (
    <div
      className="dev-card p-0 overflow-hidden"
      style={scan.isWrong ? { borderColor: 'color-mix(in srgb, var(--ui-bad) 45%, var(--ui-rim))' } : undefined}
    >
      <div
        role="button"
        tabIndex={0}
        className="flex items-center justify-between gap-3 p-3.5 cursor-pointer hover:bg-(--ui-hover) transition-colors"
        onClick={() => setExpanded(v => !v)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(v => !v); } }}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <ItemTag item={tagRow} size="md" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-bold truncate" style={{ color: scan.isWrong ? 'var(--ui-bad)' : 'var(--ui-ink)' }}>
                {item?.shortDescription || item?.short_description || item?.title || scan.tagId}
              </span>
              {scan.isWrong && (
                <span className="dev-pill dev-pill--bad" style={{ height: 20, fontSize: 10 }}>
                  <AlertTriangle size={10} />
                  {tr('Wrong item')}
                </span>
              )}
              {scan.onSd && (
                <span className="dev-pill dev-pill--ok" style={{ height: 20, fontSize: 10 }}>
                  {tr('on SD')}
                </span>
              )}
              <span className="dev-pill" style={{ height: 20, fontSize: 10 }}>
                {scan.source === 'stick' ? tr('On stick') : scan.source === 'robot' ? tr('On robot') : tr('Cloud history')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-mono dev-muted">
              <span className="inline-flex items-center gap-1 truncate"><Smartphone size={10} />{scan.deviceLabel}</span>
              <span className="inline-flex items-center gap-1 shrink-0"><Clock size={10} />{formatRelativeTime(scan.occurredAt, now)}</span>
            </div>
          </div>
        </div>
        {item && (
          <button
            type="button"
            className="dev-chip shrink-0"
            style={{ minHeight: 30, padding: '0 10px', fontSize: 11.5 }}
            onClick={e => { e.stopPropagation(); onOpenIsland(item); }}
          >
            {tr('Open in Island')}
          </button>
        )}
      </div>

      {expanded && (
        <div className="p-3.5 border-t border-(--ui-edge) bg-(--ui-well) grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11.5px] font-mono">
          <div>
            <div className="dev-label inline-flex items-center gap-1 mb-1"><Hash size={10} />{tr('Tag:')}</div>
            <div className="dev-value text-[12px]">{scan.tagId || tr('N/A')}</div>
          </div>
          <div>
            <div className="dev-label inline-flex items-center gap-1 mb-1"><Tag size={10} />{tr('Type:')}</div>
            <div className="dev-value text-[12px]">{scan.scanType}</div>
          </div>
          <div>
            <div className="dev-label inline-flex items-center gap-1 mb-1"><CheckCircle size={10} />{tr('Status:')}</div>
            <div className="dev-value text-[12px]">{item?.status || tr('N/A')}</div>
          </div>
          <div>
            <div className="dev-label inline-flex items-center gap-1 mb-1"><MapPin size={10} />{tr('Location:')}</div>
            <div className="dev-value text-[12px]">{item?.location || tr('N/A')}</div>
          </div>
        </div>
      )}
    </div>
  );
};

/** Activity tab merging real-time WebSocket scans with Supabase cloud scan history. */
export const ScansTab: React.FC<{ devices: DeviceState[]; liveScans?: OnyxChanScan[] }> = ({
  devices,
  liveScans = [],
}) => {
  const { status, scans } = useDeviceScans();
  const [filterDevice, setFilterDevice] = useState<string | null>(null);
  const db = useDatabase();
  const now = useNow();
  const setIslandItem = useSetAtom(islandItemAtom);
  const setIslandPane = useSetAtom(islandPaneAtom);
  const setIslandMode = useSetAtom(islandModeAtom);

  const openInIsland = (item: any) => {
    setIslandItem(item?.data ?? item);
    setIslandPane('item');
    setIslandMode('surface');
  };

  const merged = useMemo<DisplayScan[]>(() => {
    const out: DisplayScan[] = liveScans.map(s => ({
      id: `live-${s.at}-${s.tagId}`,
      tagId: s.tagId,
      deviceLabel: s.source === 'stick' ? 'OnyxStick (ESP-NOW)' : 'OnyxChan (Live)',
      source: s.source === 'stick' ? 'stick' : 'robot',
      occurredAt: new Date(s.at).toISOString(),
      onSd: s.onSd,
      scanType: 'BARCODE',
    }));

    for (const s of scans) {
      const payload = s.payload || {};
      const tagId = String(payload.tagId || payload.barcode || payload.tag || '');
      const ts = Date.parse(s.occurred_at);
      const dup = out.some(
        x => x.tagId.toUpperCase() === tagId.toUpperCase() && Math.abs(Date.parse(x.occurredAt) - ts) < 5000,
      );
      if (dup) continue;
      const dev = devices.find(d => d.device_id === s.device_id);
      out.push({
        id: String(s.id),
        tagId,
        deviceLabel: dev?.device_id || s.device_id,
        source: payload.source === 'stick' ? 'stick' : 'cloud',
        occurredAt: s.occurred_at,
        isWrong: payload.wrong === true || payload.status === 'wrong',
        scanType: String(payload.scanType || payload.type || tr('Unknown Type')),
        raw: s,
      });
    }
    return out;
  }, [liveScans, scans, devices]);

  const filtered = filterDevice
    ? merged.filter(s =>
        filterDevice === '__live__'
          ? s.source !== 'cloud'
          : s.raw?.device_id === filterDevice,
      )
    : merged;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setFilterDevice(null)}
          className={`dev-chip${filterDevice === null ? ' dev-chip--active' : ''}`}
        >
          {tr('All Devices')} ({merged.length})
        </button>
        {liveScans.length > 0 && (
          <button
            type="button"
            onClick={() => setFilterDevice('__live__')}
            className={`dev-chip${filterDevice === '__live__' ? ' dev-chip--active' : ''}`}
          >
            <ScanLine size={12} />
            {tr('Live scans')} ({liveScans.length})
          </button>
        )}
        {devices.map(d => (
          <button
            key={d.device_id}
            type="button"
            onClick={() => setFilterDevice(d.device_id)}
            className={`dev-chip${filterDevice === d.device_id ? ' dev-chip--active' : ''}`}
          >
            {d.device_id}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2.5">
        {filtered.length > 0 ? (
          filtered.map(scan => (
            <ScanRow key={scan.id} scan={scan} now={now} db={db} onOpenIsland={openInIsland} />
          ))
        ) : status === 'loading' ? (
          <div className="dev-card py-12 items-center justify-center text-center">
            <span className="text-[13px] dev-muted">{tr('Loading...')}</span>
          </div>
        ) : status === 'unavailable' ? (
          <div className="dev-card py-12 items-center justify-center text-center">
            <Package size={22} className="dev-muted opacity-60" />
            <span className="text-[13px] dev-muted">{tr('Unavailable')}</span>
          </div>
        ) : (
          <div className="dev-card py-12 items-center justify-center text-center">
            <Search size={22} className="dev-muted opacity-60" />
            <span className="text-[13px] dev-muted">{tr('No scans yet')}</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default ScansTab;
