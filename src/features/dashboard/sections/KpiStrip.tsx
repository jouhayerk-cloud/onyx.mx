import React from 'react';
import { tr } from '../../../lib/i18n';
import { useAtomValue } from 'jotai';
import { showFinancialsAtom, currencyModeAtom } from '../../../lib/atoms';

interface KpiStripProps {
    totalItems: number;
    totalAcqUsd: number;
    totalAcqMxn: number;
    totalLiabilityMxn: number;
    totalLiabilityUsd: number;
    logisticsSpendMxn: number;
    logisticsSpendUsd: number;
    opsSpendMxn: number;
    opsSpendUsd: number;
    currentExchangeRate: number;
}

/** Headline figures in one card: item count, acquisition, logistics, operations and liability. */
export const KpiStrip: React.FC<KpiStripProps> = ({
    totalItems,
    totalAcqUsd,
    totalAcqMxn,
    totalLiabilityMxn,
    totalLiabilityUsd,
    logisticsSpendMxn,
    logisticsSpendUsd,
    opsSpendMxn,
    opsSpendUsd,
}) => {
    const showFinancials = useAtomValue(showFinancialsAtom);
    const currencyMode = useAtomValue(currencyModeAtom);

    const fmt = (usd: number, mxn: number) => {
        if (!showFinancials) return '***';
        const val = currencyMode === 'MXN' ? mxn : usd;
        return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    };

    const metrics = [
        { label: tr("Total units"), value: totalItems.toLocaleString() },
        { label: tr("Asset value"), value: fmt(totalAcqUsd, totalAcqMxn) },
        { label: tr("Logistics spend"), value: fmt(logisticsSpendUsd, logisticsSpendMxn) },
        { label: tr("Operations spend"), value: fmt(opsSpendUsd, opsSpendMxn) },
        { label: tr("Liability"), value: fmt(totalLiabilityUsd, totalLiabilityMxn), color: 'var(--ui-bad)' },
    ];

    return (
        <section className="gb-card" aria-label={tr("Totals")}>
            <ul className="money-figs">
                {metrics.map(m => (
                    <li key={m.label}>
                        <b style={{ color: m.color }}>{m.value}</b>
                        <span>{m.label}</span>
                    </li>
                ))}
            </ul>
        </section>
    );
};
