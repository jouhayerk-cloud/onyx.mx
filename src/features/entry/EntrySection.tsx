import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { tr } from '../../lib/i18n';
import { cx } from '../../components/ui';

export interface EntrySectionProps {
    id?: string;
    title: string;
    subtitle?: string;
    open: boolean;
    onToggle: () => void;
    onOpen?: () => void;
    onCollapse?: () => void;
    summary?: readonly (string | null | undefined)[];
    collapsible?: boolean;
    hasEmptyFields?: boolean;
    progress?: { filled: number; total: number };
    headerRight?: React.ReactNode;
    isFilled?: boolean;
    autoCollapse?: boolean;
    className?: string;
    children: React.ReactNode;
}

/**
 * Section card for Add Entry / Edit Entry.
 * Sections never auto-collapse and never collapse while any field is empty.
 * Manual collapse is enabled only once all fields in the section are filled.
 */
export const EntrySection: React.FC<EntrySectionProps> = ({
    id,
    title,
    subtitle,
    open,
    onToggle,
    summary,
    collapsible = true,
    hasEmptyFields = false,
    progress,
    headerRight,
    className = '',
    children,
}) => {
    const uid = useId();
    const sectionId = id || `sec-${uid}`;
    const headerId = `${sectionId}-header`;
    const contentId = `${sectionId}-content`;

    const canCollapse = collapsible && !hasEmptyFields;
    const effectiveOpen = canCollapse ? open : true;
    const isComplete = progress ? progress.filled >= progress.total && progress.total > 0 : false;

    const progressBadge = progress ? (
        <span
            className={cx('entry-section__progress', isComplete && 'entry-section__progress--complete')}
            aria-label={`${progress.filled} / ${progress.total}`}
        >
            {isComplete ? tr('Complete') : `${progress.filled} / ${progress.total}`}
        </span>
    ) : null;

    if (!collapsible) {
        return (
            <section className={cx('entry-section entry-section--card', className)} aria-labelledby={headerId}>
                <div className="entry-section__header entry-section__header--static">
                    <div className="entry-section__header-left">
                        <div className="entry-section__heading">
                            <span id={headerId} className="entry-section__title">{title}</span>
                            {subtitle && <span className="entry-section__subtitle">{subtitle}</span>}
                        </div>
                    </div>
                    {headerRight && <div className="entry-section__right">{headerRight}</div>}
                </div>
                <div id={contentId} className="entry-section__body">
                    {children}
                </div>
            </section>
        );
    }

    const summaryChips = (summary || []).filter((s): s is string => typeof s === 'string' && s.trim().length > 0);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
        }
    };

    if (!canCollapse) {
        return (
            <section className={cx('entry-section', className)} aria-labelledby={headerId}>
                <div className="entry-section__header entry-section__header--static">
                    <div className="entry-section__header-left">
                        <div className="entry-section__heading">
                            <span id={headerId} className="entry-section__title">{title}</span>
                            {subtitle && <span className="entry-section__subtitle">{subtitle}</span>}
                        </div>
                    </div>
                    <div className="entry-section__right">
                        {headerRight}
                        {progressBadge}
                    </div>
                </div>
                <div id={contentId} className="entry-section__body">
                    {children}
                </div>
            </section>
        );
    }

    return (
        <section className={cx('entry-section', className)}>
            <button
                type="button"
                id={headerId}
                className="entry-section__header"
                aria-expanded={effectiveOpen}
                aria-controls={contentId}
                aria-label={!effectiveOpen && summaryChips.length > 0 ? `${title}: ${summaryChips.join(', ')}` : title}
                onClick={onToggle}
                onKeyDown={handleKeyDown}
            >
                <div className="entry-section__header-left">
                    <div className="entry-section__heading">
                        <span className="entry-section__title">{title}</span>
                        {subtitle && effectiveOpen && <span className="entry-section__subtitle">{subtitle}</span>}
                    </div>
                    {!effectiveOpen && summaryChips.length > 0 && (
                        <span className="entry-section__summary" aria-hidden="true">
                            {summaryChips.map((chip, idx) => (
                                <span key={idx} className="entry-section__chip">{chip}</span>
                            ))}
                        </span>
                    )}
                </div>
                <div className="entry-section__right">
                    {headerRight}
                    {progressBadge}
                    <span
                        className={cx('entry-section__chevron', effectiveOpen && 'entry-section__chevron--open')}
                        aria-hidden="true"
                        title={effectiveOpen ? tr('Collapse section') : tr('Expand section')}
                    >
                        <ChevronDown size={14} />
                    </span>
                </div>
            </button>

            <div
                id={contentId}
                role="region"
                aria-labelledby={headerId}
                hidden={!effectiveOpen}
                className="entry-section__body"
            >
                {children}
            </div>
        </section>
    );
};
