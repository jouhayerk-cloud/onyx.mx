import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useDeviceFleet, useNow } from '../surfaces/useDeviceFleet';
import { connectivity } from '../surfaces/types';
import { FleetSection } from '../surfaces/FleetSection';
import { ViewSkeleton } from '../../../components/ui/ViewSkeleton';
import { userAtom } from '../../../lib/atoms';
import { picoRealtimePayloadAtom, picoWorkflowStateAtom } from '../../../lib/picoAtoms';
import { tr } from '../../../lib/i18n';
import {
  blockedByMixedContent,
  ONYXCHAN_TAILNET_URL,
  pickRobotAddress,
  useOnyxChanLive,
} from '../live/useOnyxChanLive';
import { robotAutoConnectAtom, robotPanelLinkAtom } from '../live/useRobotLink';
import { DevicesLiveStudio } from './DevicesLiveStudio';
import './devices.css';

const ScansTab = React.lazy(() => import('./ScansTab'));
const AdminTab = React.lazy(() => import('./AdminTab'));
const DeviceDetailDrawer = React.lazy(() => import('./detail/DeviceDetailDrawer').then(m => ({ default: m.DeviceDetailDrawer })));

const TABS = ['Live', 'Fleet', 'Activity', 'Setup'] as const;
type TabType = typeof TABS[number];

const LEGACY_TAB_MAP: Record<string, TabType> = {
  Control: 'Live',
  Scans: 'Activity',
  Workflows: 'Fleet',
  Admin: 'Setup',
};

/** Unified Liquid Onyx Devices studio: Live hardware control, Cloud Fleet, Activity log, and Setup. */
export const DevicesView: React.FC = () => {
  const fleet = useDeviceFleet();
  const now = useNow();
  const userEmail = useAtomValue(userAtom)?.email;
  const setRealtimePayload = useSetAtom(picoRealtimePayloadAtom);
  const workflow = useAtomValue(picoWorkflowStateAtom);
  const [auto, setAuto] = useAtom(robotAutoConnectAtom);
  const setPanelLink = useSetAtom(robotPanelLinkAtom);

  const [activeTab, setActiveTab] = useState<TabType>('Live');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  const [lanAddress, setLanAddress] = useState(() => {
    const old = localStorage.getItem('onyxchan.live.address') || '';
    return localStorage.getItem('onyxchan.live.lan') ?? (/^(wss|https):/i.test(old) ? '' : old);
  });
  const [tailnetAddress, setTailnetAddress] = useState(() => localStorage.getItem('onyxchan.live.tailnet') || ONYXCHAN_TAILNET_URL);
  const [camKey, setCamKey] = useState(() => localStorage.getItem('onyxchan.live.key') || '');
  const [forwardScans, setForwardScans] = useState(() => localStorage.getItem('onyxchan.live.forward') !== '0');
  const { address, useTailnet } = pickRobotAddress(lanAddress, tailnetAddress);
  const mixed = blockedByMixedContent(address);

  const forwardRef = useRef(false);
  forwardRef.current = forwardScans && workflow !== 'idle';

  const live = useOnyxChanLive(address, camKey, scan => {
    if (forwardRef.current) {
      setRealtimePayload({
        deviceId: scan.source === 'stick' ? 'onyxstick-live' : 'onyxchan-live',
        scanType: 'BARCODE',
        tagId: scan.tagId,
        timestamp: scan.at,
      });
    }
  }, userEmail);

  const connected = live.status === 'connected';
  const linkOpen = connected || live.status === 'connecting';

  useEffect(() => { if (auto) live.connect(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (connected) setAuto(true); }, [connected, setAuto]);
  useEffect(() => {
    setPanelLink(linkOpen);
    return () => setPanelLink(false);
  }, [linkOpen, setPanelLink]);

  useEffect(() => { localStorage.setItem('onyxchan.live.lan', lanAddress); }, [lanAddress]);
  useEffect(() => { localStorage.setItem('onyxchan.live.tailnet', tailnetAddress); }, [tailnetAddress]);
  useEffect(() => { localStorage.setItem('onyxchan.live.key', camKey); }, [camKey]);
  useEffect(() => { localStorage.setItem('onyxchan.live.forward', forwardScans ? '1' : '0'); }, [forwardScans]);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('onyx.devices.tab');
      if (saved && (TABS as readonly string[]).includes(saved)) {
        setActiveTab(saved as TabType);
      } else if (saved && saved in LEGACY_TAB_MAP) {
        setActiveTab(LEGACY_TAB_MAP[saved]);
      }
    } catch { /* ignore storage errors */ }
  }, []);

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab);
    try {
      sessionStorage.setItem('onyx.devices.tab', tab);
    } catch { /* ignore storage errors */ }
  };

  let online = 0;
  let stale = 0;
  let offline = 0;
  fleet.devices.forEach(d => {
    const c = connectivity(d, now);
    if (c === 'online') online++;
    else if (c === 'stale') stale++;
    else offline++;
  });

  return (
    <div className="ui-root dev-root animate-fade-in">
      <header className="dev-header">
        <div className="dev-header__left">
          <h1 className="dev-title">{tr('Devices')}</h1>
          <div className="dev-meters">
            <span className={`dev-pill ${connected ? 'dev-pill--ok' : live.status === 'connecting' ? 'dev-pill--warn' : ''}`}>
              <span className="dev-dot" />
              {connected ? tr('Live') : live.status === 'connecting' ? tr('connecting') : tr('Offline')}
            </span>
            {fleet.source === 'mock' && (
              <span className="dev-pill dev-pill--warn">{tr('Simulated data')}</span>
            )}
            {fleet.devices.length > 0 && (
              <>
                <span className="dev-pill dev-pill--ok">{online} {tr('Online')}</span>
                {stale > 0 && <span className="dev-pill dev-pill--warn">{stale} {tr('Stale')}</span>}
                {offline > 0 && <span className="dev-pill">{offline} {tr('Offline')}</span>}
              </>
            )}
          </div>
        </div>

        <div role="tablist" aria-label={tr('Devices')} className="dev-tabs">
          {TABS.map(tab => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => handleTabChange(tab)}
              className={`dev-tab${activeTab === tab ? ' dev-tab--active' : ''}`}
            >
              {tr(tab)}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 min-w-0">
        <Suspense fallback={<ViewSkeleton />}>
          {activeTab === 'Live' && (
            <DevicesLiveStudio
              fleetDevices={fleet.devices}
              live={live}
              connectionProps={{
                lanAddress, setLanAddress,
                tailnetAddress, setTailnetAddress,
                address, useTailnet,
                camKey, setCamKey,
                auto, setAuto,
                mixed,
                forwardScans, setForwardScans,
              }}
            />
          )}
          {activeTab === 'Fleet' && <FleetSection fleet={fleet} onSelect={setSelectedDeviceId} />}
          {activeTab === 'Activity' && <ScansTab devices={fleet.devices} liveScans={live.scans} />}
          {activeTab === 'Setup' && <AdminTab devices={fleet.devices} />}
        </Suspense>
      </div>

      {selectedDeviceId && (
        <Suspense fallback={null}>
          <DeviceDetailDrawer
            deviceId={selectedDeviceId}
            onClose={() => setSelectedDeviceId(null)}
            devices={fleet.devices}
            telemetryFor={fleet.telemetryFor}
            runs={fleet.runs}
            commands={fleet.commands}
          />
        </Suspense>
      )}
    </div>
  );
};

export default DevicesView;
