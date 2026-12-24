import React, { useState } from 'react';
import { Segmented } from '../../components/ui';
import { DatabaseStatsPanel } from './DatabaseStatsPanel';
import { StoreSettingsPanel } from './StoreSettingsPanel';
import { DataBaseArtifact } from './DataBaseArtifact';
import { tr } from '../../lib/i18n';
import './control.css';

type ControlTab = 'database' | 'store';

/** The Admin Control Center section of the Dashboard: the database and store settings. The page around it carries `.gb.ctl`. */
export function ControlView() {
    const [activeTab, setActiveTab] = useState<ControlTab>('database');

    return (
        <>
            <header className="gb-top">
                <h1>{tr('Admin control center')}</h1>
                <Segmented
                    label={tr('Section')}
                    value={activeTab}
                    onChange={v => setActiveTab(v as ControlTab)}
                    options={[
                        { value: 'database', label: tr('Database') },
                        { value: 'store', label: tr('Store') },
                    ]}
                />
            </header>
            {activeTab === 'database' && (
                <>
                    <DatabaseStatsPanel />
                    <DataBaseArtifact />
                </>
            )}
            {activeTab === 'store' && <StoreSettingsPanel />}
        </>
    );
}
