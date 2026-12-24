import React from 'react';
import { tr, trf } from '../../../lib/i18n';

interface MaterialBreakdownSectionProps {
    attributeStats: {
        topCM: [string, number][];
        topSD: [string, number][];
    };
}

const Ranking: React.FC<{ title: string; rows: [string, number][] }> = ({ title, rows }) => {
    const max = Math.max(1, ...rows.map(([, count]) => count));
    return (
        <div>
            <h3 className="gb-sub">{title}</h3>
            {rows.length === 0 ? <p className="gb-note">{tr("No data")}</p> : (
                <ul className="gb-list money-compact">
                    {rows.map(([label, count]) => {
                        const [name, ...rest] = label.split(' - ');
                        return (
                            <li key={label} className="gb-row" title={label}>
                                <span className="gb-row__main">
                                    <span>{name}{rest.length > 0 && <span className="gb-dim"> · {rest.join(' - ')}</span>}</span>
                                    <span className="money-bar money-bar--thin" aria-hidden="true">
                                        <i style={{ width: `${(count / max) * 100}%`, background: 'var(--ui-accent)' }} />
                                    </span>
                                </span>
                                <span className="gb-row__end" aria-label={count === 1 ? tr("1 unit") : trf("{n} units", { n: count })}>{count.toLocaleString('en-US')}</span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
};

/** Top color and material pairs and top shapes, ranked by units. */
export const MaterialBreakdownSection: React.FC<MaterialBreakdownSectionProps> = ({ attributeStats }) => (
    <section className="gb-card" aria-label={tr("Materials and shapes")}>
        <div className="gb-head">
            <h2>{tr("Materials and shapes")}</h2>
        </div>
        <div className="money-pair">
            <Ranking title={tr("Color and material")} rows={attributeStats.topCM} />
            <Ranking title={tr("Shapes")} rows={attributeStats.topSD.slice(0, 8)} />
        </div>
    </section>
);
