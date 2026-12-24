import React, { useLayoutEffect, useRef, useState, useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { tr } from '../../lib/i18n';
import { buildRefractionMap } from '../onyxIsland/IslandRefraction';
import { useSheetDrag } from '../onyxIsland/useSheetDrag';
import { setNativeCameraTriggerCovered } from '../../lib/companionHardware';
import './submenuDock.css';
import './submenuTray.css';

const PHONE = '(max-width: 768px)';   // same width as island.css: the island is at the bottom of the screen there
const subscribePhone = (cb: () => void) => {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
/** On a phone the tools bars are one tray above the island; on wider screens they stack at the top. */
export const usePhoneTray = () => useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE).matches, () => false);

const smdMapCache = new Map<string, { href: string; w: number; h: number; scale: number }>();

interface AnchorRect { top: number; left: number; width: number }

function useBandRect(): AnchorRect | null {
  const [rect, setRect] = useState<AnchorRect | null>(null);
  useLayoutEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = document.querySelector(".onyx-island-band");
      if (el) {
        const r = el.getBoundingClientRect();
        setRect(prev => (prev && prev.top === r.top && prev.left === r.left && prev.width === r.width)
          ? prev
          : { top: r.top, left: r.left, width: r.width });
      } else {
        setRect(prev => (prev && prev.top === 0 && prev.left === 0 && prev.width === window.innerWidth)
          ? prev
          : { top: 0, left: 0, width: window.innerWidth });
      }
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
    measure();
    const ro = new ResizeObserver(schedule);
    const el = document.querySelector(".onyx-island-band");
    if (el) ro.observe(el);
    ro.observe(document.documentElement);
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, { capture: true });
    };
  }, []);
  return rect;
}

export const SubmenuDock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const rect = useBandRect();
  const phone = usePhoneTray();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const stackRef = useRef<HTMLDivElement | null>(null);

  // The open bars reserve their height in the page flow (--submenu-h on .app-content, read by topbarOverlay.css),
  // like the old universal tools bar did: the page makes room instead of the bars covering the first rows.
  useLayoutEffect(() => {
    const stack = stackRef.current;
    const host = document.querySelector<HTMLElement>('.app-content');
    const root = document.documentElement;
    if (!mounted || phone || !stack || !host) return;
    // the layer starts 8 px below the top, same spot the island used to start at (under the bar row).
    // --utb-stack-h pushes the island (desktop only, see .onyx-island in island.css) below the open stack instead of the stack rendering under the island.
    // The page's own top padding still has to clear BOTH the bar stack and the island now sitting below it --
    // swapping their order doesn't shrink the total space needed, so this keeps the original 82px island
    // allowance (it was never just a top offset) and adds the stack height on top of it, same as before.
    const apply = () => {
      const h = stack.offsetHeight;
      host.style.setProperty('--submenu-h', h <= 0 ? '0px' : `${82 + h + 8}px`);
      root.style.setProperty('--utb-stack-h', h <= 0 ? '0px' : `${h + 8}px`);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(stack);
    window.addEventListener('resize', apply);
    return () => { ro.disconnect(); window.removeEventListener('resize', apply); host.style.setProperty('--submenu-h', '0px'); root.style.setProperty('--utb-stack-h', '0px'); };
  }, [mounted, rect, phone]);

  // Phone: the tray rests on the island, or on the keyboard while it is up; the page keeps room below its last row.
  useLayoutEffect(() => {
    const stack = stackRef.current;
    const host = document.querySelector<HTMLElement>('.app-content');
    if (!mounted || !phone || !stack) return;
    const vv = window.visualViewport;
    let island: HTMLElement | null = null;
    const apply = () => {
      if (island?.classList.contains('isl-is-sheet')) return;   // the open island covers the tray
      const layer = stack.parentElement!.getBoundingClientRect();
      const keyboard = vv && vv.scale < 1.05 ? layer.bottom - (vv.offsetTop + vv.height) : 0;
      // layout sizes, not getBoundingClientRect: the island animates with transforms, which would report a size in between
      const rest = island ? island.offsetHeight + (parseFloat(getComputedStyle(island).bottom) || 0) : 0;
      stack.style.setProperty('--tray-bottom', `${Math.round(keyboard > 120 ? keyboard : rest) + 8}px`);
      host?.style.setProperty('--tray-h', `${stack.offsetHeight + 8}px`);
    };
    const ro = new ResizeObserver(apply);
    ro.observe(stack);
    // the island loads lazily and replaces its placeholder, so it can appear after the tray
    const track = () => {
      const layerEl = document.querySelector('.onyx-island-layer');
      if (layerEl) mo.observe(layerEl, { childList: true });
      const next = layerEl?.querySelector<HTMLElement>('.onyx-island') ?? null;
      if (next === island) return;
      if (island) ro.unobserve(island);
      island = next;
      if (island) ro.observe(island);
      apply();
    };
    const mo = new MutationObserver(track);
    mo.observe(document.body, { childList: true });
    track();
    apply();
    window.addEventListener('resize', apply);
    vv?.addEventListener('resize', apply);
    vv?.addEventListener('scroll', apply);
    setNativeCameraTriggerCovered('tray', true);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', apply);
      vv?.removeEventListener('resize', apply);
      vv?.removeEventListener('scroll', apply);
      host?.style.removeProperty('--tray-h');
      setNativeCameraTriggerCovered('tray', false);
    };
  }, [mounted, rect, phone]);

  if (!mounted || !rect) return null;

  return createPortal(
    <div 
      className={phone ? 'smd-layer smd-layer--tray' : 'smd-layer'}
      style={phone ? undefined : { top: rect.top, left: rect.left, right: 0 }}
    >
      <div className="smd-stack" ref={stackRef}>
        {children}
      </div>
    </div>,
    document.body
  );
};

export const SubmenuCard: React.FC<{
  id: string;
  title: string;
  onClose: () => void;
  /** No title row and no close button (the island tool that opened the bar closes it); `title` is still the accessible name. */
  headless?: boolean;
  /** Keeps the close button but not the title text (the View bar); `title` is still the accessible name. */
  hideTitle?: boolean;
  /** Short live value next to the title: how many items match, how much is due. */
  detail?: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, title, onClose, headless = false, hideTitle = false, detail, children }) => {
  const phone = usePhoneTray();
  const drag = useSheetDrag(onClose);
  const cardRef = useRef<HTMLDivElement>(null);
  const [refractData, setRefractData] = useState<{ href: string; w: number; h: number; scale: number } | null>(null);

  const filterId = `smd-refract-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  useEffect(() => {
    const nav = navigator as any;
    let isChromium = false;
    if (nav.userAgentData?.brands) {
      isChromium = nav.userAgentData.brands.some((b: any) => b.brand.includes('Chromium') || b.brand.includes('Google Chrome') || b.brand.includes('Microsoft Edge'));
    }
    if (!isChromium) {
      isChromium = /Chrome\/|Edg\//.test(navigator.userAgent);
    }
    if (!isChromium) return;
    if (window.matchMedia('(prefers-reduced-transparency: reduce)').matches) return;
    const isRefractionOptedIn = document.documentElement.classList.contains('lq-refraction') || (typeof localStorage !== 'undefined' && localStorage.getItem('lqRefraction') === '1');
    // Refraction is opt-in everywhere (policy: be35c873 disabled it app-wide after it smeared
    // glass on Chrome; 45ec31dc made it opt-in-only). This used to skip only touch screens when
    // not opted in, so desktop Chrome applied it unconditionally -- the exact smeared/blank-looking
    // glass the policy exists to prevent (owner report, 24 Oct 2026: transparent on Windows Chrome).
    if (!isRefractionOptedIn) return;

    const target = cardRef.current;
    if (!target) return;

    let timeoutId: number;
    let w = 0;
    let h = 0;

    const applyRefraction = () => {
      if (document.visibilityState === 'hidden') return;
      if (w <= 0 || h <= 0) return;

      const computedStyle = window.getComputedStyle(target);
      let radius = parseFloat(computedStyle.borderTopLeftRadius) || 22;
      radius = Math.min(radius, w / 2, h / 2);

      const key = `${w}x${h}x${radius}`;
      let data = smdMapCache.get(key);

      if (!data) {
        const bezel = Math.min(16, 0.28 * Math.min(w, h));
        const arr = buildRefractionMap(w, h, radius, bezel);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.putImageData(new ImageData(arr as unknown as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
          const href = canvas.toDataURL('image/png');
          const maxPixels = w < 200 ? 14 : 10;
          const scale = 2 * maxPixels;

          data = { href, w, h, scale };
          smdMapCache.set(key, data);
        }
      }

      if (data) {
        setRefractData(data);
        target.setAttribute('data-smd-refract', 'on');
      }
    };

    const initialW = Math.round(target.offsetWidth);
    const initialH = Math.round(target.offsetHeight);
    if (initialW > 0 && initialH > 0) {
      w = initialW;
      h = initialH;
      applyRefraction();
    }

    const rafId = requestAnimationFrame(() => {
      if (!target) return;
      const curW = Math.round(target.offsetWidth);
      const curH = Math.round(target.offsetHeight);
      if (curW > 0 && curH > 0 && (curW !== w || curH !== h || target.getAttribute('data-smd-refract') !== 'on')) {
        w = curW;
        h = curH;
        applyRefraction();
      }
    });

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;

      const newW = Math.round(target.offsetWidth);
      const newH = Math.round(target.offsetHeight);
      if (newW === w && newH === h) return;

      w = newW;
      h = newH;

      clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        applyRefraction();
      }, 60);
    });

    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.target === target && (e.propertyName === 'width' || e.propertyName === 'height' || e.propertyName === 'transform')) {
        const curW = Math.round(target.offsetWidth);
        const curH = Math.round(target.offsetHeight);
        if (curW > 0 && curH > 0) {
          w = curW;
          h = curH;
          applyRefraction();
        }
      }
    };

    target.addEventListener('transitionend', onTransitionEnd);
    observer.observe(target);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      clearTimeout(timeoutId);
      target.removeEventListener('transitionend', onTransitionEnd);
    };
  }, []);

  return (
    <div
      ref={cardRef}
      className={`smd-card ui-root${hideTitle ? ' smd-card--notitle' : ''}`}
      data-bar={id}
      role="region"
      aria-label={headless || hideTitle ? title : undefined}
      style={{
        '--smd-refract-filter': refractData ? `url(#${filterId})` : 'none',
        ...(drag.dragging ? { transform: `translateY(${drag.dy}px)`, transition: 'none' } : null),
      } as React.CSSProperties}
    >
      {refractData && (
        <svg aria-hidden="true" style={{ width: 0, height: 0, position: 'absolute', pointerEvents: 'none' }}>
          <defs>
            <filter id={filterId} filterUnits="userSpaceOnUse" x="0" y="0" width={refractData.w} height={refractData.h} colorInterpolationFilters="sRGB">
              <feImage href={refractData.href} result="map" x="0" y="0" width={refractData.w} height={refractData.h} />
              <feDisplacementMap in="SourceGraphic" in2="map" scale={refractData.scale} xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </defs>
        </svg>
      )}
      {!headless && (
        <div className="smd-card-title-area" {...(phone ? drag.handlers : null)}>
          <span className="smd-grabber" aria-hidden="true" />
          <span className="smd-card-title">{title}</span>
          {detail != null && <span className="smd-card-detail tabular-nums" aria-live="polite">{detail}</span>}
          <button onClick={onClose} className="smd-close-btn smd-close-mobile" aria-label={tr("Close")}>
            <X size={20} strokeWidth={2.5} />
          </button>
        </div>
      )}
      <div className="smd-card-content">
        {children}
      </div>
      {!headless && (
        <button onClick={onClose} className="smd-close-btn smd-close-desktop" aria-label={tr("Close")}>
          <X size={20} strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
};
