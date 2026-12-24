import React from 'react';
import { tr, trf } from '../../../lib/i18n';

/** Crate or pallet drawn to its own proportions; fills when it is packed. */
const CrateWireframe: React.FC<{ w?: number; l?: number; h?: number; type?: string; fillPercent?: number }> = ({
    w = 60, l = 60, h = 60, type = 'crate', fillPercent = 0
}) => {
    const visH = type === 'pallet' ? 15 : h;
    const maxDim = Math.max(w, l, visH, 1);
    const scale = 36 / maxDim;
    const dw = Math.round(w * scale);
    const dh = Math.round(visH * scale);
    const depth = Math.round(l * scale * 0.4);
    const svgW = dw + depth + 4, svgH = dh + depth + 4;
    const x0 = 2, y0 = depth + 2, x1 = x0 + dw, y2 = y0 + dh;
    const dx = depth, dy = -depth;

    const fillH = Math.round(dh * (fillPercent / 100));

    return (
        <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" aria-hidden="true">
            {fillPercent > 0 && <rect x={x0} y={y2 - fillH} width={dw} height={fillH} fill="currentColor" opacity="0.25" stroke="none" />}
            {/* Hidden back edges */}
            <path d={`M${x0 + dx} ${y0 + dy}V${y2 + dy}H${x1 + dx}M${x0 + dx} ${y2 + dy}L${x0} ${y2}`} strokeDasharray="2,2" opacity="0.5" />
            <path d={`M${x0} ${y0}L${x0 + dx} ${y0 + dy}H${x1 + dx}V${y2 + dy}L${x1} ${y2}H${x0}V${y0}H${x1}V${y2}M${x1} ${y0}L${x1 + dx} ${y0 + dy}`} />
        </svg>
    );
};

interface InventoryStatusSectionProps {
    groupedLogistics: any[];
}

export const InventoryStatusSection: React.FC<InventoryStatusSectionProps> = ({ groupedLogistics }) => {
    return (
        <section className="gb-card" aria-label={tr("Crates and pallets")}>
            <div className="gb-head">
                <h2>{tr("Crates and pallets")}</h2>
            </div>

            {groupedLogistics.length === 0 ? <p className="gb-note">{tr("No crates or pallets")}</p> : (
                <ul className="gb-list money-scroll">
                    {groupedLogistics.map((log: any, idx: number) => {
                        const percent = Math.round((log.packed / log.count) * 100);
                        const type = log.type === 'crate' ? tr("Crate") : log.type === 'pallet' ? tr("Pallet") : log.type;
                        return (
                            <li key={idx} className="gb-row">
                                <span className="money-crate" data-packed={percent >= 100 || undefined}>
                                    <CrateWireframe w={log.w} l={log.l} h={log.h} type={log.type} fillPercent={percent} />
                                </span>
                                <span className="gb-row__main">
                                    <b>{type}{log.isIndividual && ` #${log.shortId}`}</b>
                                    <span className="gb-dim gb-num">{log.w || log.h || log.l ? `${log.w} × ${log.h} × ${log.l} cm` : '—'}</span>
                                </span>
                                <span className="gb-row__end money-end">
                                    {!log.isIndividual && <b>{log.count === 1 ? tr("1 unit") : trf("{n} units", { n: log.count })}</b>}
                                    <span>{percent === 0 ? tr("Empty") : percent >= 100 ? tr("Packed") : `${percent}%`}</span>
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
};
