// The public live catalog (catalog.html?catalog=<Label>-<code>): cover, Type page, and the tag view over it.
// The Type lives in the hash; an open item has its own ?tagid= address, so copy and reload give the tag page.
// First load stays small: no lib/utils, pdfExport, consts, shapeTypeLibrary or supabase here; the tag view is lazy.
// Design: docs/research/live-catalog-viewer.md sections 4-6.
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { CatalogCard, CatalogFigure, CatalogResponse } from '../../lib/catalogContract';
import { classifyGeometry } from '../../lib/geometry';
import { ShapeFigure } from '../entry/hairline/ShapeFigure';
import type { Motif } from '../entry/hairline/types';
import { ART_OF_DECOR_LOGO } from '../../lib/artOfDecorLogo';
import { ThemeSwitcher, useTagTheme } from './ThemeSwitcher';
import { bandGradient, cardInvoiceTitle, cardSpecTitle, groupBy, tagParts, thumbSrc } from './catalogModel';
import './CatalogView.css';

const TagPublicView = React.lazy(() => import('./TagPublicView'));

type Catalog = Extract<CatalogResponse, { found: true }>;
type Load = { status: 'loading' | 'missing' | 'error' } | { status: 'ready'; data: Catalog };

async function fetchCatalog(id: string): Promise<Load> {
    // Synthetic data to look at before the endpoint exists; the branch and its chunk are dropped from production builds.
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
const countLabel = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

// Same drawing as the PDF cover: the figure is classified from the Type id alone.
const Figure: React.FC<{ fig: CatalogFigure }> = ({ fig }) => {
    const g = classifyGeometry('', fig.typeId);
    return <ShapeFigure typeId={fig.typeId} family={g.geom} isMirror={g.isMirror} motif={fig.motif as Motif | null | undefined} holes={fig.holes} />;
};

/** One scroller per list screen; each remembers where it was left. */
const Screen: React.FC<{ memory: Map<string, number>; id: string; covered: boolean; children: React.ReactNode }> = ({ memory, id, covered, children }) => {
    const [theme] = useTagTheme();
    const ref = useRef<HTMLDivElement>(null);
    // Read on the way out, not from scroll events: those arrive a frame late and can lose the last movement.
    useLayoutEffect(() => {
        const el = ref.current!;
        el.scrollTop = memory.get(id) ?? 0;
        return () => { memory.set(id, el.scrollTop); };
    }, [memory, id]);
    return (
        // Spread: React 19 knows `inert`, the installed @types/react 18 does not.
        <div id="catalog" ref={ref} data-theme={theme} {...{ inert: covered }}>
            {children}
        </div>
    );
};

const Switcher: React.FC = () => {
    const [theme, setTheme] = useTagTheme();
    return <ThemeSwitcher value={theme} onChange={setTheme} />;
};

/** `over`: laid over the list while the tag view loads, so it borrows the tag view's id (and theme). */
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

const Cover: React.FC<{ data: Catalog; types: [string, CatalogCard[]][] }> = ({ data, types }) => (
    <div className="cat-cover">
        <div className="cat-cover-tools"><Switcher /></div>
        <header className="cat-cover-head">
            <div>
                <h1>{data.title}</h1>
                {data.subtitle && <p>{data.subtitle}</p>}
            </div>
            <div className="cat-logos">
                <img className="cat-logo-reg" src={`${import.meta.env.BASE_URL}REG_Logo_26.png`} alt="Rare Earth Gallery" width={420} height={105} />
                <img className="cat-logo-aod" src={ART_OF_DECOR_LOGO} alt="Art of Decor" width={357} height={56} />
            </div>
        </header>

        <nav aria-label="Types">
            <ul className="cat-types">
                {types.map(([type, items]) => (
                    <li key={type}>
                        <a href={typeHref(type)}>
                            <span className="cat-type-fig"><Figure fig={items[0].fig} /></span>
                            <span className="cat-type-name">{type}</span>
                            <span className="cat-type-count">{countLabel(items.length)}</span>
                        </a>
                    </li>
                ))}
            </ul>
        </nav>

        <p className="cat-total">{countLabel(data.items.length)}</p>
        <div className="cat-cover-band" aria-hidden>
            {data.items.map(c => <span key={c.tag} style={{ backgroundImage: bandGradient(c.shades) }} />)}
        </div>
    </div>
);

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
                <span className="cat-shades" aria-hidden style={{ backgroundImage: bandGradient(card.shades) }} />
                <span className="cat-tag">{head}<b>{bold}</b>{suffix}</span>
                <span className="cat-title">{cardSpecTitle(card)}</span>
                {invoice && <span className="cat-invoice">{invoice}</span>}
                {(card.sold || card.quantity > 1) && (
                    <span className="cat-meta">
                        {card.quantity > 1 && `Qty ${card.quantity}`}
                        {card.sold && <strong className="cat-sold">Sold</strong>}
                    </span>
                )}
            </a>
        </li>
    );
};

const TypePage: React.FC<{ data: Catalog; types: [string, CatalogCard[]][]; type: string; items: CatalogCard[] }> = ({ data, types, type, items }) => {
    const rail = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
        const el = rail.current?.querySelector<HTMLElement>('[aria-current]');
        if (el) rail.current!.scrollLeft = el.offsetLeft - (rail.current!.clientWidth - el.offsetWidth) / 2;
    }, [type]);

    return (
        <>
            <header className="cat-bar">
                <div className="cat-bar-top">
                    <a className="cat-back" href="#" aria-label={`Back to the cover of ${data.title}`}><ChevronLeft size={20} aria-hidden />Cover</a>
                    <h1>{type} <span>{items.length}</span></h1>
                    <Switcher />
                </div>
                <nav className="cat-rail" ref={rail} aria-label="Types">
                    {types.map(([name, list]) => (
                        <a key={name} href={typeHref(name)} aria-current={name === type ? 'page' : undefined}>
                            <span className="cat-rail-fig"><Figure fig={list[0].fig} /></span>
                            <span>{name} <small>{list.length}</small></span>
                        </a>
                    ))}
                </nav>
            </header>
            <main className="cat-page">
                {groupBy(items, c => (c.colorGroup || '').toLowerCase()).map(([color, group]) => (
                    <section key={color} aria-label={color || type}>
                        {color && <h2>{color}</h2>}
                        <ul className="cat-cards">{group.map(c => <ItemCard key={c.tag} card={c} />)}</ul>
                    </section>
                ))}
            </main>
        </>
    );
};

/** A lazy chunk that fails to load (offline, or replaced by a deploy) must not blank the page. */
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
        // An item's history entry carries its tag; the list under it keeps the hash it had.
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

    // Focus follows the item in, and returns to its row on the way out.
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
                    : <Cover data={data} types={types} />}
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
