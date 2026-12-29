// Public live catalog (catalog.html?catalog=<Label>-<code>):
// Apple Store Studio cover with featured 3D showcase, instant search + 3D/AR filter,
// Bento Type directory with hairline figures + real cutouts, Type page, and lazy TagPublicView overlay.
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, ChevronLeft, ChevronRight, Search, X, ArrowRight } from 'lucide-react';
import type { CatalogCard, CatalogFigure, CatalogResponse } from '../../lib/catalogContract';
import { classifyGeometry } from '../../lib/geometry';
import { ShapeFigure } from '../entry/hairline/ShapeFigure';
import type { Motif } from '../entry/hairline/types';
import { ART_OF_DECOR_LOGO } from '../../lib/artOfDecorLogo';
import { ThemeSwitcher, useTagTheme } from './ThemeSwitcher';
import { hasHtml3dFallback } from './html3dFallback';
import { LivingStoneBar } from './LivingStoneBar';
import { TypeMini3D } from './TypeMini3D';
import { getFeaturedFastGlbUrl, getTypeMiniGlbUrl } from './typeMiniMap';
import {
    bandGradient,
    cardInvoiceTitle,
    cardSpecTitle,
    filterCatalogCards,
    groupBy,
    pickFeatured3D,
    safeHex,
    tagParts,
    thumbSrc,
    totalLine,
    type CatalogFilterMode,
} from './catalogModel';
import './CatalogView.css';

const TagPublicView = React.lazy(() => import('./TagPublicView'));
const SpecimenStage3D = React.lazy(() => import('./SpecimenStage3D'));

type Catalog = Extract<CatalogResponse, { found: true }>;
type Load = { status: 'loading' | 'missing' | 'error' } | { status: 'ready'; data: Catalog };

async function fetchCatalog(id: string): Promise<Load> {
    if (import.meta.env.DEV && id === 'demo') return { status: 'ready', data: (await import('./catalogDemo')).demoCatalog };
    if (!id) return { status: 'missing' };
    try {
        const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/artifact?catalogid=${encodeURIComponent(id)}&format=json`);
        if (res.status === 404) return { status: 'missing' };
        if (!res.ok) return { status: 'error' };
        const body: CatalogResponse = await res.json();
        if (body.found === false) return { status: 'missing' };
        return Array.isArray(body.items) ? { status: 'ready', data: body } : { status: 'error' };
    } catch {
        return { status: 'error' };
    }
}

const typeHref = (type: string) => `#type=${encodeURIComponent(type)}`;
const tagHref = (tag: string) => `./?tagid=${encodeURIComponent(tag)}`;

const Figure: React.FC<{ fig: CatalogFigure }> = ({ fig }) => {
    const g = classifyGeometry('', fig.typeId);
    return <ShapeFigure typeId={fig.typeId} family={g.geom} isMirror={g.isMirror} motif={fig.motif as Motif | null | undefined} holes={fig.holes} />;
};

/** One scroller per list screen; each remembers where it was left. */
const Screen: React.FC<{ memory: Map<string, number>; id: string; covered: boolean; children: React.ReactNode }> = ({ memory, id, covered, children }) => {
    const [theme] = useTagTheme();
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = ref.current!;
        el.scrollTop = memory.get(id) ?? 0;
        return () => { memory.set(id, el.scrollTop); };
    }, [memory, id]);
    return (
        <div id="catalog" ref={ref} data-theme={theme} {...{ inert: covered }}>
            {children}
        </div>
    );
};

const Switcher: React.FC = () => {
    const [theme, setTheme] = useTagTheme();
    return <ThemeSwitcher value={theme} onChange={setTheme} />;
};

const State: React.FC<{ title: string; text?: string; retry?: () => void; over?: boolean }> = ({ title, text, retry, over }) => {
    const [theme] = useTagTheme();
    return (
        <div id={over ? 'tagview' : 'catalog'} className={over ? 'cat-over' : undefined} data-theme={theme}>
            <main className="cat-state" role={retry ? 'alert' : 'status'}>
                <h1>{title}</h1>
                {text && <p>{text}</p>}
                {retry && <button type="button" className="cat-button" onClick={retry}>Try again</button>}
            </main>
        </div>
    );
};

/** Opens the tag view over the list under the tag's address; modified clicks stay ordinary links. */
function openItem(e: React.MouseEvent<HTMLAnchorElement>, tag: string) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    history.pushState({ tag }, '', e.currentTarget.href);
    dispatchEvent(new PopStateEvent('popstate'));
}

const ItemCard: React.FC<{ card: CatalogCard }> = ({ card }) => {
    const [head, bold, suffix] = tagParts(card.tag, card.codeSuffix);
    const [broken, setBroken] = useState(false);
    const invoice = cardInvoiceTitle(card);
    return (
        <li>
            <a className={`cat-card ${card.sold ? 'is-sold' : ''}`} href={tagHref(card.tag)} onClick={e => openItem(e, card.tag)}>
                <span className="cat-photo">
                    {card.thumb && !broken
                        ? <img src={thumbSrc(card.thumb)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
                        : <Figure fig={card.fig} />}
                </span>
                <span className="cat-shades" aria-hidden="true" style={{ backgroundImage: bandGradient(card.shades) }} />
                <span className="cat-tag">{head}<b>{bold}</b>{suffix}</span>
                <span className="cat-title">{cardSpecTitle(card)}</span>
                {invoice && <span className="cat-invoice">{invoice}</span>}
                <span className="cat-meta">
                    {card.arReady ? (
                        <span className="cat-meta-3d">
                            <Box size={13} strokeWidth={2.1} aria-hidden="true" />
                            <span>3D &amp; AR</span>
                        </span>
                    ) : hasHtml3dFallback(card.tag) ? (
                        <span>3D Preview</span>
                    ) : null}
                    {card.hasLit && <span>Lit option</span>}
                    {card.quantity > 1 && <span>Qty {card.quantity}</span>}
                    {card.sold && <strong className="cat-sold">Sold</strong>}
                </span>
            </a>
        </li>
    );
};

const FeaturedShowcase: React.FC<{ items: CatalogCard[]; paused?: boolean }> = ({ items, paused = false }) => {
    const [theme] = useTagTheme();
    const [idx, setIdx] = useState(0);
    const card = items[idx] ?? items[0];
    if (!card) return null;

    const prev = () => setIdx(i => (i - 1 + items.length) % items.length);
    const next = () => setIdx(i => (i + 1) % items.length);
    const title = cardInvoiceTitle(card) || cardSpecTitle(card);
    const fastUrl = getFeaturedFastGlbUrl(card.tag) ?? card.webGlbUrl;

    return (
        <div className="cat-hero-stage">
            <div className="cat-hero-canvas">
                <Suspense
                    fallback={
                        <div className="cat-hero-poster">
                            {card.thumb && <img src={thumbSrc(card.thumb)} alt={title} />}
                        </div>
                    }
                >
                    <SpecimenStage3D
                        tag={card.tag}
                        title={title}
                        posterUrl={card.thumb ? thumbSrc(card.thumb) : null}
                        webGlbUrl={fastUrl}
                        shades={card.shades}
                        mode="turntable"
                        theme={theme}
                        arReady={Boolean(card.arReady)}
                        paused={paused}
                        compact
                    />
                </Suspense>
            </div>
            <div className="cat-hero-caption">
                <div className="cat-hero-meta">
                    <span className="cat-hero-tag">{card.tag}</span>
                    <span className="cat-hero-name">{title}</span>
                </div>
                <div className="cat-hero-controls">
                    {items.length > 1 && (
                        <>
                            <span className="cat-hero-count" aria-live="polite">{idx + 1} / {items.length}</span>
                            <button type="button" className="cat-icon-btn" onClick={prev} aria-label="Previous 3D piece">
                                <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
                            </button>
                            <button type="button" className="cat-icon-btn" onClick={next} aria-label="Next 3D piece">
                                <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
                            </button>
                        </>
                    )}
                    <a className="cat-open-pill" href={tagHref(card.tag)} onClick={e => openItem(e, card.tag)}>
                        <span>Open</span>
                        <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
                    </a>
                </div>
            </div>
        </div>
    );
};

const TypeTile: React.FC<{ type: string; items: CatalogCard[]; paused: boolean }> = ({ type, items, paused }) => {
    const [theme] = useTagTheme();
    const [hovered, setHovered] = useState(false);
    const miniUrl = getTypeMiniGlbUrl(type);

    return (
        <li>
            <a
                href={typeHref(type)}
                className="cat-type-tile"
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onFocus={() => setHovered(true)}
                onBlur={() => setHovered(false)}
            >
                <TypeMini3D glbUrl={miniUrl} fig={items[0].fig} theme={theme} paused={paused} hovered={hovered} />
                <span className="cat-type-info">
                    <span className="cat-type-name">{type}</span>
                    <span className="cat-type-count">{items.length}</span>
                </span>
            </a>
        </li>
    );
};

const Cover: React.FC<{ data: Catalog; types: [string, CatalogCard[]][]; covered: boolean }> = ({ data, types, covered }) => {
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<CatalogFilterMode>('all');
    const [scrolled, setScrolled] = useState(false);
    const sentinelRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const el = sentinelRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;
        const scroller = el.closest('#catalog');
        const io = new IntersectionObserver(
            ([entry]) => setScrolled(!entry.isIntersecting),
            { root: scroller ?? null, threshold: 0 },
        );
        io.observe(el);
        return () => io.disconnect();
    }, []);

    const arCount = useMemo(() => data.items.filter(c => c.arReady).length, [data.items]);
    const featured = useMemo(() => pickFeatured3D(data.items, 5), [data.items]);
    const coverShades = useMemo(() => {
        const pool: string[] = [];
        for (const item of data.items) {
            const first = item.shades?.map(safeHex).find(Boolean);
            if (first) pool.push(first);
        }
        if (pool.length <= 24) return pool;
        const step = pool.length / 24;
        return Array.from({ length: 24 }, (_, i) => pool[Math.floor(i * step)]);
    }, [data.items]);
    const hasActiveFilter = query.trim().length > 0 || filter !== 'all';
    const filtered = useMemo(
        () => (hasActiveFilter ? filterCatalogCards(data.items, query, filter) : []),
        [data.items, query, filter, hasActiveFilter],
    );

    return (
        <div className="cat-cover">
            <div ref={sentinelRef} className="cat-scroll-sentinel" aria-hidden="true" />
            <header className={`cat-top ${scrolled ? 'is-scrolled onyx-glass' : ''}`}>
                <div className="cat-top-inner">
                    <div className="cat-logos">
                        <img className="cat-logo-reg" src={`${import.meta.env.BASE_URL}REG_Logo_26.png`} alt="Rare Earth Gallery" width={420} height={105} />
                        <img className="cat-logo-aod" src={ART_OF_DECOR_LOGO} alt="Art of Decor" width={357} height={56} />
                    </div>
                    <div className="cat-search-wrap">
                        <label htmlFor="cat-search-input" className="tv-sr">Search catalog</label>
                        <Search size={15} strokeWidth={2} className="cat-search-icon" aria-hidden="true" />
                        <input
                            id="cat-search-input"
                            type="search"
                            className="cat-search"
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            placeholder="Search tag, stone, color, or title"
                        />
                        {query && (
                            <button type="button" className="cat-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
                                <X size={15} strokeWidth={2.2} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                    <Switcher />
                </div>
            </header>

            <section className="cat-hero">
                <div className="cat-hero-copy">
                    <div className="cat-hero-stone-wrap">
                        <LivingStoneBar
                            shades={coverShades}
                            width={220}
                            height={28}
                            variant="ribbon"
                            speed={6.5}
                            className="cat-hero-stone"
                            ariaLabel="Collection stone palette"
                        />
                    </div>
                    <h1>{data.title}</h1>
                    {data.subtitle && <p className="cat-hero-sub">{data.subtitle}</p>}
                </div>

                {featured.length > 0 ? (
                    <FeaturedShowcase items={featured} paused={covered} />
                ) : (
                    data.items[0]?.thumb && (
                        <div className="cat-hero-stage">
                            <div className="cat-hero-poster">
                                <img src={thumbSrc(data.items[0].thumb)} alt={data.title} />
                            </div>
                        </div>
                    )
                )}
            </section>

            <section className="cat-controls" aria-label="Filter">
                <div className="cat-filters" role="group" aria-label="Filter items">
                    {([
                        ['all', 'All'],
                        ['3d', `3D & AR (${arCount})`],
                        ['available', 'Available'],
                    ] as [CatalogFilterMode, string][]).map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            className={`cat-filter-pill ${filter === id ? 'is-active' : ''}`}
                            aria-pressed={filter === id}
                            onClick={() => setFilter(id)}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </section>

            {hasActiveFilter ? (
                <main className="cat-page">
                    <div className="cat-results-head">
                        <h2>{filtered.length} {filtered.length === 1 ? 'Piece' : 'Pieces'} Found</h2>
                        <button type="button" className="cat-clear-link" onClick={() => { setQuery(''); setFilter('all'); }}>
                            Reset filters
                        </button>
                    </div>
                    {filtered.length > 0 ? (
                        <ul className="cat-cards">
                            {filtered.map(c => <ItemCard key={c.tag} card={c} />)}
                        </ul>
                    ) : (
                        <p className="cat-empty-note">No items match your search. Try another stone color or clear the filter.</p>
                    )}
                </main>
            ) : (
                <nav className="cat-dir" aria-label="Types">
                    <ul className="cat-types">
                        {types.map(([type, items]) => (
                            <TypeTile key={type} type={type} items={items} paused={covered} />
                        ))}
                    </ul>
                </nav>
            )}

            <p className="cat-total">{totalLine(data.items)}{arCount > 0 ? ` · ${arCount} with 3D & AR` : ''}</p>
        </div>
    );
};

const TypePage: React.FC<{ data: Catalog; types: [string, CatalogCard[]][]; type: string; items: CatalogCard[] }> = ({ data, types, type, items }) => {
    const rail = useRef<HTMLElement>(null);
    const [only3d, setOnly3d] = useState(false);

    useEffect(() => { setOnly3d(false); }, [type]);

    useLayoutEffect(() => {
        const el = rail.current?.querySelector<HTMLElement>('[aria-current]');
        if (el) rail.current!.scrollLeft = el.offsetLeft - (rail.current!.clientWidth - el.offsetWidth) / 2;
    }, [type]);

    const type3dCount = useMemo(() => items.filter(c => c.arReady).length, [items]);
    const hasMixed3d = type3dCount > 0 && type3dCount < items.length;
    const shown = useMemo(() => (only3d ? items.filter(c => c.arReady) : items), [items, only3d]);

    return (
        <>
            <header className="cat-bar onyx-glass">
                <div className="cat-bar-top">
                    <a className="cat-back" href="#" aria-label={`Back to the cover of ${data.title}`}>
                        <ChevronLeft size={20} aria-hidden="true" />
                        <span>Cover</span>
                    </a>
                    <h1>{type} <span>{shown.length}</span></h1>
                    <div className="cat-bar-actions">
                        {hasMixed3d && (
                            <button
                                type="button"
                                className={`cat-filter-pill cat-filter-pill--sm ${only3d ? 'is-active' : ''}`}
                                aria-pressed={only3d}
                                onClick={() => setOnly3d(v => !v)}
                            >
                                <Box size={13} strokeWidth={2.2} aria-hidden="true" />
                                <span>3D</span>
                            </button>
                        )}
                        <Switcher />
                    </div>
                </div>
                <nav className="cat-rail" ref={rail} aria-label="Types">
                    {types.map(([name, list]) => (
                        <a key={name} href={typeHref(name)} aria-current={name === type ? 'page' : undefined}>
                            <span className="cat-rail-fig"><Figure fig={list[0].fig} /></span>
                            <span>{name}</span>
                            <small>{list.length}</small>
                        </a>
                    ))}
                </nav>
            </header>
            <main className="cat-page">
                {groupBy(shown, c => (c.colorGroup || '').toLowerCase()).map(([color, group]) => (
                    <section key={color} aria-label={color || type}>
                        {color && <h2>{color}</h2>}
                        <ul className="cat-cards">{group.map(c => <ItemCard key={c.tag} card={c} />)}</ul>
                    </section>
                ))}
            </main>
        </>
    );
};

class ChunkBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    render() {
        return this.state.failed
            ? <State over title="This item did not load" text="Check the connection, then try again." retry={() => location.reload()} />
            : this.props.children;
    }
}

export const CatalogView: React.FC<{ id: string }> = ({ id }) => {
    const [load, setLoad] = useState<Load>({ status: 'loading' });
    const [hash, setHash] = useState(location.hash);
    const [tag, setTag] = useState<string | null>(null);
    const scrolls = useRef(new Map<string, number>());
    const itemRef = useRef<HTMLDivElement>(null);
    const openedTag = useRef<string | null>(null);

    const request = useCallback(() => {
        setLoad({ status: 'loading' });
        void fetchCatalog(id).then(setLoad);
    }, [id]);
    useEffect(request, [request]);

    useEffect(() => {
        const onNav = () => {
            const open: string | null = history.state?.tag ?? null;
            setTag(open);
            if (!open) setHash(location.hash);
        };
        addEventListener('popstate', onNav);
        addEventListener('hashchange', onNav);
        return () => {
            removeEventListener('popstate', onNav);
            removeEventListener('hashchange', onNav);
        };
    }, []);

    const data = load.status === 'ready' ? load.data : null;
    const card = tag ? data?.items.find(c => c.tag === tag) : undefined;
    const wanted = new URLSearchParams(hash.slice(1)).get('type');

    useEffect(() => { if (data) document.title = data.title; }, [data]);

    useEffect(() => {
        if (!data) return;
        if (tag) itemRef.current?.focus({ preventScroll: true });
        else if (openedTag.current) document.querySelector<HTMLElement>(`a[href="${CSS.escape(tagHref(openedTag.current))}"]`)?.focus({ preventScroll: true });
        openedTag.current = tag;
    }, [tag, data]);

    if (load.status === 'loading') return <State title="Loading catalog" />;
    if (load.status === 'missing') return <State title="Catalog not available" text="The link has expired, was withdrawn, or is incomplete. Ask for a new link." />;
    if (!data) return <State title="The catalog did not load" text="Check the connection, then try again." retry={request} />;
    if (!data.items.length) return <State title={data.title} text="This catalog has no items yet." />;

    const types = groupBy(data.items, c => c.type);
    const open = types.find(([name]) => name === wanted);
    const screen = open ? `type:${open[0]}` : 'cover';

    return (
        <>
            <Screen key={screen} id={screen} memory={scrolls.current} covered={!!tag}>
                {open
                    ? <TypePage data={data} types={types} type={open[0]} items={open[1]} />
                    : <Cover data={data} types={types} covered={!!tag} />}
            </Screen>
            {tag && (
                <ChunkBoundary>
                    <div ref={itemRef} role="region" tabIndex={-1} aria-label={tag}>
                        <Suspense fallback={<State over title="Loading item" />}>
                            <TagPublicView key={tag} tagId={tag} onBack={() => history.back()} sold={card?.sold} />
                        </Suspense>
                    </div>
                </ChunkBoundary>
            )}
        </>
    );
};
