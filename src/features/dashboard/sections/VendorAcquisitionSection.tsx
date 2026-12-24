import React from 'react';
import { tr, trf } from '../../../lib/i18n';
import { useAtomValue } from 'jotai';
import { showFinancialsAtom, currencyModeAtom } from '../../../lib/atoms';

interface VendorAcquisitionSectionProps {
    vendorSummaries: {
        vendorId: string;
        color: string;
        itemCount: number;
        totalAcqMxn: number;
        totalAcqUsd: number;
    }[];
    currentExchangeRate: number;
}

/** One row per vendor code: acquisition value, units, and a bar against the largest. */
export const VendorAcquisitionSection: React.FC<VendorAcquisitionSectionProps> = ({ vendorSummaries }) => {
    const showFinancials = useAtomValue(showFinancialsAtom);
    const currencyMode = useAtomValue(currencyModeAtom);

    const fmt = (usd: number, mxn: number) => {
        if (!showFinancials) return '***';
        const val = currencyMode === 'MXN' ? mxn : usd;
        return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    };

    // Both currencies are the same proportion, so MXN alone sizes the bars.
    const max = Math.max(1, ...vendorSummaries.map(v => v.totalAcqMxn));

    return (
        <section className="gb-card" aria-label={tr("Vendors")}>
            <div className="gb-head">
                <h2>{tr("Vendors")}</h2>
            </div>

            {vendorSummaries.length === 0 ? <p className="gb-note">{tr("No vendor data")}</p> : (
                <ul className="gb-list money-scroll">
                    {vendorSummaries.map(v => (
                        <li key={v.vendorId} className="gb-row">
                            <span className="gb-row__main">
                                <b>{v.vendorId === 'Unknown' ? tr("Unknown") : v.vendorId}</b>
                                <span className="money-bar money-bar--thin" aria-hidden="true">
                                    <i style={{ width: `${Math.max(0, v.totalAcqMxn / max) * 100}%`, background: v.color }} />
                                </span>
                            </span>
                            <span className="gb-row__end money-end">
                                <b>{fmt(v.totalAcqUsd, v.totalAcqMxn)}</b>
                                <span>{v.itemCount === 1 ? tr("1 unit") : trf("{n} units", { n: v.itemCount.toLocaleString('en-US') })}</span>
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};
