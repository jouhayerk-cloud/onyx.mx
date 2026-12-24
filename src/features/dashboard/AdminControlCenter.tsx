import React, { useCallback } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { Download, RefreshCw } from 'lucide-react';
import { Key } from '../../components/ui';
import { adminViewModeAtom, localStatusOpenAtom, userAtom } from '../../lib/atoms';
import { tr, trf } from '../../lib/i18n';
import { hasDevices } from '../../lib/navAccess';
import { PeoplePanel } from '../people/PeoplePanel';
import { usePeople } from '../people/usePeople';
import { DevicesPanel } from '../pico/devices/DevicesPanel';
import { ControlView } from '../control/ControlView';
import DashboardView from './DashboardView';
import { LocalAiDrawer } from './sections/LocalAiDrawer';

/** The staff Dashboard: people and devices, the financials, or the Admin Control Center. The dock switches between them. */
export const AdminControlCenter: React.FC = () => {
    const mode = useAtomValue(adminViewModeAtom);
    return (
        <div className={`ui-root gb animate-fade-in${mode === 'control' ? ' ctl' : ''}`}>
            <div className="gb__in">
                {mode === 'control' ? <ControlView />
                    : mode === 'financials' ? <><header className="gb-top"><h1>{tr('Dashboard')}</h1></header><DashboardView embedded /></>
                    : <PeopleAndDevices />}
            </div>
            <LocalAiDrawer />
        </div>
    );
};

const PeopleAndDevices: React.FC = () => {
    const role = useAtomValue(userAtom)?.role;
    const setLocalOpen = useSetAtom(localStatusOpenAtom);
    const people = usePeople();

    const exportJson = useCallback(() => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({
            exportTimestamp: new Date().toISOString(),
            sessions: people.sessions,
            onlineUsersCount: people.onlineCount,
        }, null, 2)], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `onyx-people-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
    }, [people.sessions, people.onlineCount]);

    return (
        <>
            <header className="gb-top">
                <h1>{tr('Dashboard')}</h1>
                <span className="gb-dim gb-num">{trf('{n} online', { n: people.onlineCount })}</span>
                <Key onClick={() => setLocalOpen(true)}>{tr('Local AI')}</Key>
                <Key iconOnly icon={<RefreshCw size={16} />} label={tr('Refresh')} busy={people.loading} onClick={() => void people.refresh()} />
                <Key iconOnly icon={<Download size={16} />} label={tr('Export JSON')} onClick={exportJson} />
            </header>
            <div className="gb-cols">
                <PeoplePanel data={people} />
                {hasDevices(role) && <DevicesPanel />}
            </div>
        </>
    );
};

export default AdminControlCenter;
