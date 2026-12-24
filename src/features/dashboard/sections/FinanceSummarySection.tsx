import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { tr, trf } from '../../../lib/i18n';
import { el } from '../../../lib/i18nEnums';
import { useAtomValue } from 'jotai';
import { showFinancialsAtom, currencyModeAtom } from '../../../lib/atoms';

interface FinanceSummarySectionProps {
    globalTotals: any;
    currentExchangeRate: number;
    requisitions: any[];
    comingPaymentsByVendor: any[];
    activeDestReqNetMXN: number;
}

export const FinanceSummarySection: React.FC<FinanceSummarySectionProps> = ({
    globalTotals, currentExchangeRate, requisitions, comingPaymentsByVendor, activeDestReqNetMXN
}) => {
    const showFinancials = useAtomValue(showFinancialsAtom);
    const currencyMode = useAtomValue(currencyModeAtom);

    const [queueOpen, setQueueOpen] = useState(true);
    const [destsOpen, setDestsOpen] = useState<Record<string, boolean>>({});

    const fmt = (usd: number, mxn: number) => {
        if (!showFinancials) return '***';
        const val = currencyMode === 'MXN' ? mxn : usd;
        return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    };
    const money = (mxn: number) => fmt(mxn / currentExchangeRate, mxn);

    const { paidAcqMxn, paidExpMxn, reqMerchMxn, reqExpMxn, pendingMxn } = globalTotals;
    const total = [paidAcqMxn, reqMerchMxn, pendingMxn, reqExpMxn, paidExpMxn].filter(v => v > 0).reduce((acc, v) => acc + v, 0);
    const allMxn = paidAcqMxn + reqMerchMxn + paidExpMxn + reqExpMxn + pendingMxn || 1;
    const groups = [
        { label: tr("Inventory"), val: paidAcqMxn + reqMerchMxn, color: 'var(--ui-ok)', parts: [trf("Paid {amount}", { amount: money(paidAcqMxn) }), trf("Requested {amount}", { amount: money(reqMerchMxn) })] },
        { label: tr("Operations"), val: paidExpMxn + reqExpMxn, color: 'var(--ui-run)', parts: [trf("Paid {amount}", { amount: money(paidExpMxn) }), trf("Requested {amount}", { amount: money(reqExpMxn) })] },
        { label: tr("Liability"), val: pendingMxn, color: 'var(--ui-bad)', parts: [trf("Pending {amount}", { amount: money(pendingMxn) })] },
    ];

    return (
        <section className="gb-card" aria-label={tr("Money")}>
            <div className="gb-head">
                <h2>{tr("Money")}</h2>
                <span className="gb-dim gb-num">{tr("Total")} {money(total)}</span>
            </div>

            <div className="money-bar" aria-hidden="true">
                {groups.map(g => <i key={g.label} style={{ width: `${(Math.max(0, g.val) / allMxn) * 100}%`, background: g.color }} />)}
            </div>
            <ul className="gb-list">
                {groups.map(g => (
                    <li key={g.label} className="gb-row">
                        <span className="money-key" style={{ background: g.color }} />
                        <span className="gb-row__main">
                            <b>{g.label}</b>
                            <span className="gb-dim gb-num" title={g.parts.join(' · ')}>{g.parts.join(' · ')}</span>
                        </span>
                        <span className="gb-row__end">{((g.val / allMxn) * 100).toFixed(0)}%</span>
                    </li>
                ))}
            </ul>

            <h3 className="gb-sub">{tr("Request queue")}</h3>
            <button type="button" className="gb-row" aria-expanded={queueOpen} onClick={() => setQueueOpen(!queueOpen)}>
                <span className="gb-row__main">
                    <b className="gb-num">{money(activeDestReqNetMXN)}</b>
                    <span className="gb-dim">{requisitions.length === 1 ? tr("1 destination") : trf("{n} destinations", { n: requisitions.length })}</span>
                </span>
                {queueOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {queueOpen && (requisitions.length === 0 ? <p className="gb-note">{tr("The queue is empty")}</p> : (
                <ul className="gb-list">
                    {requisitions.map(req => {
                        const mxn = req.docs.reduce((a: number, d: any) => a + (d.amount || 0) + (d.commission || 0), 0);
                        const isExp = destsOpen[req.key] !== false;
                        return (
                            <li key={req.key}>
                                <button type="button" className="gb-row" aria-expanded={isExp} onClick={() => setDestsOpen(p => ({ ...p, [req.key]: !isExp }))}>
                                    <img src={req.cfg.icon} alt="" className="money-icon" />
                                    <span className="gb-row__main">
                                        <b>{req.cfg.name}</b>
                                        <span className="gb-dim">{req.docs[0]?.description || tr("Multiple units")}</span>
                                    </span>
                                    <span className="gb-row__end money-end"><b>{money(mxn)}</b></span>
                                    {isExp ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                </button>
                                {isExp && (
                                    <ul className="gb-list money-docs">
                                        {req.docs.map((d: any) => (
                                            <li key={d.id} className="gb-row">
                                                <span className="gb-row__main">
                                                    <span>{d.category || tr("General")} · {el(d.subcategory || '')}</span>
                                                    <span className="gb-dim" title={d.description}>{d.description}</span>
                                                </span>
                                                <span className="gb-row__end">{money((d.amount || 0) + (d.commission || 0))}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ))}

            <h3 className="gb-sub">{tr("Upcoming by vendor")}</h3>
            {comingPaymentsByVendor.length === 0 ? <p className="gb-note">{tr("Nothing upcoming")}</p> : (
                <ul className="gb-list money-compact money-scroll">
                    {comingPaymentsByVendor.map(g => (
                        <li key={g.vendorId} className="gb-row">
                            <span className="gb-row__main"><b>{g.vendorId}</b></span>
                            <span className="gb-row__end money-end"><b>{money(g.total)}</b></span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};
