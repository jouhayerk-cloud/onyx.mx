import React from 'react';
import { tr } from '../../../lib/i18n';
import { useAtomValue } from 'jotai';
import { showFinancialsAtom, currencyModeAtom } from '../../../lib/atoms';

interface ExpenseSectionProps {
    opsBreakdown: {
        Monthly: { mxn: number; usd: number; tag: 'MONTHLY' };
        Supplies: { mxn: number; usd: number; tag: 'SPPL' };
        Labor: { mxn: number; usd: number; tag: 'LABR' };
        Packing: { mxn: number; usd: number; tag: 'PACK' };
        Operations: { mxn: number; usd: number; tag: 'OPRT' };
    };
}

/** Expense totals by category: monthly, supplies, labor, packing, operations. */
export const ExpenseSection: React.FC<ExpenseSectionProps> = ({ opsBreakdown }) => {
    const showFinancials = useAtomValue(showFinancialsAtom);
    const currencyMode = useAtomValue(currencyModeAtom);

    const cats = [
        { label: tr("Monthly"), val: opsBreakdown.Monthly },
        { label: tr("Supplies"), val: opsBreakdown.Supplies },
        { label: tr("Labor and fees"), val: opsBreakdown.Labor },
        { label: tr("Packing"), val: opsBreakdown.Packing },
        { label: tr("Operations"), val: opsBreakdown.Operations },
    ];

    return (
        <section className="gb-card" aria-label={tr("Expenses")}>
            <div className="gb-head">
                <h2>{tr("Expenses")}</h2>
                <span className="gb-dim">{currencyMode}</span>
            </div>
            <ul className="money-figs">
                {cats.map(cat => (
                    <li key={cat.label}>
                        <b>
                            {showFinancials
                                ? (currencyMode === 'MXN' ? cat.val.mxn : cat.val.usd).toLocaleString('en-US', { maximumFractionDigits: 0 })
                                : '***'}
                        </b>
                        <span>{cat.label}</span>
                    </li>
                ))}
            </ul>
        </section>
    );
};
