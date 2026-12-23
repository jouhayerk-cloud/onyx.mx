import React, { lazy, Suspense, useEffect, useRef, useState, useMemo, useCallback, useLayoutEffect } from 'react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { m, LazyMotion, domMax, useReducedMotion } from 'framer-motion';
import { ChevronDown, ChevronUp, MessageCircle, Bell, LayoutGrid, Package } from 'lucide-react';
import { OnyxFace } from '../onyxAgent/face/OnyxFace';
import { useGaze } from '../onyxAgent/face/useGaze';
import { onyxAgentPhaseAtom } from '../onyxAgent/agentState';
import { useIslandNotifications, pushNotification } from './notify/store';
import { tr } from '../../lib/i18n';
import { islandModeAtom, islandPaneAtom, islandStackOpenAtom, islandItemAtom, islandChanDraftAtom, expressionForKind, islandDeployAtom, islandSizeAtom, type IslandReadout, type IslandPane, type IslandDeploy } from './islandState';
import { SPRING, SPRING_BOUNCY, FACE_DEPLOY_DELAY_MS } from './motion/tokens';
import { allToolsAtom, pinnedToolsAtom, isToolPinned, islandCommandsEnabledAtom } from '../../lib/toolRegistry';
import type { ToolDescriptor } from '../../lib/toolRegistry';
import { userAtom, activeViewAtom, SelectedItemDataAtom } from '../../lib/atoms';
import { IslandLaunchers } from './IslandLaunchers';
import { IslandToolsGrid } from './IslandToolsGrid';
import { IslandHeader, displayNameOf, greeting } from './IslandHeader';
import { IslandStackPanel } from './IslandStackPanel';
import { IslandShelf } from './IslandShelf';
import { InventoryRibbonIsland } from './InventoryRibbonIsland';
import { fitTools } from './useIslandFit';
import toast from './notify/toast';
import './islandTokens.css';
import './islandShell.css';
import './islandGlass.css';
import './islandRefraction.css';
import { IslandRefractionDefs, useIslandRefraction } from './IslandRefraction';
import './islandDeploy.css';
import './inventoryRibbon.css';

const InboxPane = lazy(() => import('./panes/InboxPane').then(m => ({ default: m.InboxPane })));
const ChanPane = lazy(() => import('./panes/ChanPane').then(m => ({ default: m.ChanPane })));
const ItemPaneConnected = lazy(() => import('./panes/ItemPaneConnected').then(m => ({ default: m.ItemPaneConnected })));

class ChunkBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <div className="isl-empty">{tr('Could not load the module. Check your connection and try again.')}</div>
      : this.props.children;
  }
}

function useIdleTimer(timeoutMs: number): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const onActive = () => {
      setIdle(false);
      clearTimeout(timeout);
      timeout = setTimeout(() => setIdle(true), timeoutMs);
    };
    onActive();
    window.addEventListener('mousemove', onActive, { passive: true });
    window.addEventListener('keydown', onActive, { passive: true });
    window.addEventListener('touchstart', onActive, { passive: true });
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('mousemove', onActive);
      window.removeEventListener('keydown', onActive);
      window.removeEventListener('touchstart', onActive);
    };
  }, [timeoutMs]);
  return idle;
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

/** Swipe down on the sheet's grabber to close it (phone). The surface follows the finger; past 90 px, or fast, it closes. */
function useSheetDrag(onClose: () => void) {
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ y: number; t: number } | null>(null);
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      start.current = { y: e.clientY, t: performance.now() };
      setDragging(true);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current) return;
      setDy(Math.max(0, e.clientY - start.current.y));
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (!start.current) return;
      const dist = Math.max(0, e.clientY - start.current.y);
      const speed = dist / Math.max(1, performance.now() - start.current.t);
      start.current = null;
      setDragging(false);
      setDy(0);
      if (dist > 90 || speed > 0.6) onClose();
    },
    onPointerCancel: () => { start.current = null; setDragging(false); setDy(0); },
  };
  return { dy, dragging, handlers };
}

const VIEW_LABELS: Record<string, string> = {
  inventory: 'Inventory', finance: 'Finances', warehouse: 'Warehouse', trucking: 'Trucking', logistics: 'Logistics',
  dashboard: 'Dashboard', workbook: 'Archived', devices: 'Devices', process: 'Process', threed: '3D and AR',
  viewer: 'Viewer', welcome: 'Home', control: 'Control Center', store: 'Store', upload: 'Upload', packing: 'Packing',
};

const labelWidthCache = new Map<string, number>();
let canvasContext: CanvasRenderingContext2D | null = null;
function measureTextW(text: string, font: string) {
  const key = text + '|' + font;
  if (labelWidthCache.has(key)) return labelWidthCache.get(key)!;
  if (!canvasContext && typeof document !== 'undefined') {
    canvasContext = document.createElement('canvas').getContext('2d');
  }
  let w = text.length * 7;
  if (canvasContext) {
    canvasContext.font = font;
    w = canvasContext.measureText(text).width;
  }
  labelWidthCache.set(key, w);
  return w;
}

export const OnyxIsland: React.FC<{ readout?: IslandReadout | null }> = ({ readout = null }) => {
  const [mode, setMode] = useAtom(islandModeAtom);
  const [pane, setPane] = useAtom(islandPaneAtom);
  const [stackOpen, setStackOpen] = useAtom(islandStackOpenAtom);
  const [islandSize, setIslandSize] = useAtom(islandSizeAtom);
  const { current, unread } = useIslandNotifications();
  const phase = useAtomValue(onyxAgentPhaseAtom);
  const allTools = useAtomValue(allToolsAtom);
  const pinnedOverrides = useAtomValue(pinnedToolsAtom);
  const commandsEnabled = useAtomValue(islandCommandsEnabledAtom);
  const user = useAtomValue(userAtom) as { name?: string; email?: string; role?: string } | null;
  const activeView = useAtomValue(activeViewAtom);
  const listItem = useAtomValue(islandItemAtom);
  const storedItem = useAtomValue(SelectedItemDataAtom);
  const selectedItem = listItem ?? storedItem;

  const isReduced = useReducedMotion();
  const transition = isReduced ? { duration: 0 } : mode === 'rest' ? SPRING_BOUNCY : SPRING;

  const islandRef = useRef<HTMLDivElement>(null);
  const faceBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);


  useGaze(islandRef);
  const surfaceRef = useRef<HTMLDivElement>(null);
  useIslandRefraction(surfaceRef);
  const isIdle = useIdleTimer(10 * 60 * 1000);

  const xl = useMediaQuery('(min-width: 1280px)');
  const lg = useMediaQuery('(min-width: 1024px)');
  const md = useMediaQuery('(min-width: 768px)');
  const maxLaunchers = xl ? 6 : 4;
  // a page that gives its tools a dock side (Tools left of the face, Actions right of it) may show more launchers
  const maxDockLaunchers = xl ? 10 : lg ? 8 : 6;

  // On a phone the children of a group toggle (View, Search, Filter under Tools; Add, Select, Export under Actions) are a second
  // row above the main row, and the island grows taller. On a desktop they stay beside the toggle (the default configuration).
  const phoneRows = !md;
  const { leftLaunchers, rightLaunchers, subRow } = useMemo(() => {
    const none = [] as ToolDescriptor[];
    if (!commandsEnabled) return { leftLaunchers: none, rightLaunchers: none, subRow: none };
    const byOrder = (a: ToolDescriptor, b: ToolDescriptor) => a.order - b.order || a.id.localeCompare(b.id);
    const allPinned = allTools.filter(t => isToolPinned(t, pinnedOverrides));
    const pinned = phoneRows ? allPinned.filter(t => !t.parent) : allPinned;
    // Tools children (left dock) first, Actions children (right dock) after them, each group in its own order
    const dockRank = (t: ToolDescriptor) => (t.dock === 'right' ? 1 : 0);
    const children = phoneRows ? allPinned.filter(t => t.parent).sort((a, b) => dockRank(a) - dockRank(b) || byOrder(a, b)) : none;
    if (pinned.some(t => t.dock)) {
      return {
        leftLaunchers: pinned.filter(t => t.dock !== 'right').sort(byOrder).slice(0, maxDockLaunchers),
        rightLaunchers: pinned.filter(t => t.dock === 'right').sort(byOrder).slice(0, maxDockLaunchers),
        subRow: children,
      };
    }
    const cut = pinned.slice(0, maxLaunchers);
    return { leftLaunchers: cut.slice(0, Math.ceil(cut.length / 2)), rightLaunchers: cut.slice(Math.ceil(cut.length / 2)), subRow: children };
  }, [allTools, pinnedOverrides, maxLaunchers, maxDockLaunchers, commandsEnabled, phoneRows]);

  const [storedDeploy, setStoredDeploy] = useAtom(islandDeployAtom);
  const setChanDraft = useSetAtom(islandChanDraftAtom);
  const [tempShelfOpen, setTempShelfOpen] = useState(false);
  const [isInside, setIsInside] = useState(false);
  const dwellRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [islandWidth, setIslandWidth] = useState(1000);
  const [islandFont, setIslandFont] = useState('600 13px sans-serif');
  const [islandIconWidth, setIslandIconWidth] = useState(44);
  const [, setTick] = useState(0);

  useLayoutEffect(() => {
    const el = islandRef.current?.closest('.onyx-island-layer') as HTMLElement;
    if (!el) return;
    const style = window.getComputedStyle(el);
    setIslandFont(`600 11px ${style.fontFamily || 'sans-serif'}`);      // the launcher titles are 11 px, under the icon
    setIslandIconWidth(parseInt(style.getPropertyValue('--isl-target')) || 44);
    const update = (entries?: ResizeObserverEntry[]) => {
      const entry = entries?.[0];
      // border box, like getBoundingClientRect: the tool-fit math counts padding
      const w = entry?.borderBoxSize?.[0]?.inlineSize ?? el.getBoundingClientRect().width;
      setIslandWidth(w);
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, [mode]);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(() => setTick(t => t + 1));
    }
  }, []);

  const getLabelWidthFn = useCallback((tool: ToolDescriptor) => {
    // a labelled launcher is as wide as its title plus 16 px of padding, never narrower than the icon; fitTools adds the icon width itself
    return Math.max(0, Math.ceil(measureTextW(tool.short || tool.label, islandFont)) + 16 - islandIconWidth);
  }, [islandFont]);

  const hasLaunchers = leftLaunchers.length > 0 || rightLaunchers.length > 0;
  const isInventoryRibbon = activeView === 'inventory' && lg && commandsEnabled;
  const docked = hasLaunchers && mode === 'rest';
  const isSheet = mode === 'surface' && !md;
  const faceSize = (isInventoryRibbon && mode === 'rest') ? 38 : (mode === 'rest' ? (docked ? 52 : 64) : 52);
  const budget = Math.max(0, (islandWidth - faceSize - 24 - 18) / 2);
  const isShelfVisible = mode === 'rest' && (storedDeploy === 3 || tempShelfOpen);
  // the deployed island no longer lists tools, so the dock row keeps fitting the width (level 3 would show every tool and overflow a phone)
  const deployForFit: IslandDeploy = (isShelfVisible || storedDeploy === 3) ? 'auto' : storedDeploy;

  useLayoutEffect(() => {
    const host = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.app-content') : null;
    if (!isInventoryRibbon || !host) return;

    host.dataset.inventoryRibbon = 'true';
    document.documentElement.style.setProperty('--utb-stack-h', '0px');

    const el = surfaceRef.current;
    const apply = () => {
      if (mode === 'rest' && el && el.offsetHeight > 0) {
        host.style.setProperty('--submenu-h', `${Math.ceil(el.offsetHeight) + 20}px`);
      }
    };
    apply();

    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(apply) : null;
    if (ro && el) ro.observe(el);
    window.addEventListener('resize', apply);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', apply);
      delete host.dataset.inventoryRibbon;
      host.style.setProperty('--submenu-h', '0px');
    };
  }, [isInventoryRibbon, mode]);
  
  const leftFit = fitTools(budget, leftLaunchers, deployForFit, getLabelWidthFn, islandIconWidth, 2, 0, islandIconWidth);
  let rightFit = fitTools(budget, rightLaunchers, deployForFit, getLabelWidthFn, islandIconWidth, 2, 0, islandIconWidth);
  // tools with no launcher (not pinned, or past the cap) still need More, even when every launcher fits: make room for it
  const moreForHidden = leftFit.overflow.length === 0 && rightFit.overflow.length === 0
    && allTools.length > leftLaunchers.length + rightLaunchers.length + subRow.length;
  if (moreForHidden && rightFit.width + islandIconWidth > budget) {
    rightFit = fitTools(budget - islandIconWidth, rightLaunchers, deployForFit, getLabelWidthFn, islandIconWidth, 2, 0, 0);   // More is already taken off the budget
  }

  const currentLevel = isShelfVisible ? 3 : (storedDeploy === 'auto' ? Math.max(leftFit.level, rightFit.level) : storedDeploy);
  const minLevel = hasLaunchers ? 1 : 0;

  const handleDeployUp = useCallback(() => {
    setStoredDeploy(Math.min(3, currentLevel + 1) as IslandDeploy);
    if (tempShelfOpen) setTempShelfOpen(false);
  }, [currentLevel, tempShelfOpen, setStoredDeploy]);

  const handleDeployDown = useCallback(() => {
    setStoredDeploy(Math.max(minLevel, currentLevel - 1) as IslandDeploy);
    if (tempShelfOpen) setTempShelfOpen(false);
  }, [minLevel, currentLevel, tempShelfOpen, setStoredDeploy]);

  useEffect(() => {
    if (isShelfVisible && storedDeploy !== 3 && !isInside && mode === 'rest') {
      const t = setTimeout(() => {
        setTempShelfOpen(false);
      }, 4000);
      return () => clearTimeout(t);
    }
  }, [isShelfVisible, storedDeploy, isInside, mode]);
  // Opening the island on Chan or the Inbox expands that panel. Only mode and pane re-run this, so it can be collapsed again.
  useEffect(() => {
    if (mode === 'surface' && (pane === 'chat' || pane === 'notifications')) {
      setStackOpen(p => p[pane] ? p : { ...p, [pane]: true });
    }
  }, [mode, pane, setStackOpen]);

  // Toasts are rendered exclusively by OnyxToastIsland; keep primary island in rest/surface.
  useEffect(() => {
    if (mode === 'peek' || mode === 'card') {
      setMode('rest');
    }
  }, [mode, setMode]);

  useEffect(() => {
    const TAB_KEYS: Record<string, IslandPane> = { Digit1: 'chat', Digit2: 'notifications' };
    const onKeyDown = (e: KeyboardEvent) => {
      const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      if (isCmdK) {
        const isInput = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || (document.activeElement as HTMLElement)?.isContentEditable;
        if (isInput && mode !== 'surface') return;

        e.preventDefault();
        if (mode === 'surface') {
          setMode('rest');
        } else {
          setMode('surface');
          setPane('chat');
        }
        return;
      }

      if (mode === 'surface' && e.altKey && !e.ctrlKey && !e.metaKey && TAB_KEYS[e.code]) {
        e.preventDefault();
        setPane(TAB_KEYS[e.code]);
        setStackOpen(p => ({ ...p, [TAB_KEYS[e.code]]: true }));   // the pane may not change, so the effect above would not run
        return;
      }

      if (e.key === 'Escape') {
        if (mode === 'rest') {
          if (tempShelfOpen) setTempShelfOpen(false);
        } else {
          setMode('rest');
        }
      }
      
      if (e.altKey && !e.ctrlKey && !e.metaKey && mode === 'rest') {
        if (e.key === 'ArrowDown') {
          const isInput = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || (document.activeElement as HTMLElement)?.isContentEditable;
          if (!isInput) {
            e.preventDefault();
            handleDeployUp();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          handleDeployDown();
        }
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (mode === 'rest') return;
      if (islandRef.current && !islandRef.current.contains(e.target as Node)) {
        setMode('rest');
        if (tempShelfOpen) setTempShelfOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [mode, setMode, setPane, setStackOpen, tempShelfOpen, handleDeployUp, handleDeployDown]);

  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (mode === 'surface' && prevModeRef.current !== 'surface') {
      previousFocusRef.current = document.activeElement as HTMLElement;
      // focus the header of the requested panel (Chan unless the Inbox was asked for), next frame
      requestAnimationFrame(() => {
        document.getElementById(pane === 'notifications' ? 'isl-stack-notifications-h' : 'isl-stack-chat-h')?.focus();
      });
    } else if (mode === 'rest' && prevModeRef.current === 'surface') {
      const ae = document.activeElement;
      if (!ae || ae === document.body || islandRef.current?.contains(ae)) {
        if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
          previousFocusRef.current.focus();
        } else {
          faceBtnRef.current?.focus();
        }
      }
    }
    prevModeRef.current = mode;
  }, [mode, pane]);

  let faceExpr: any = current ? expressionForKind(current.kind) : phase;
  if (!current) {
    if (phase === 'idle') faceExpr = isIdle ? 'sleepy' : 'calm';
    else if (phase === 'acting') faceExpr = 'alert';
  }

  const handleFaceClick = () => {
    if (mode !== 'rest') return;
    if (activeView === 'inventory' && listItem) setPane('item');   // Chan and Inbox stay in the stack below it
    else if (pane === 'item') setPane('chat');   // an item opened earlier does not follow to another view
    setMode('surface');
  };

  const runTool = (tool: ToolDescriptor) => {
    if (tool.kind === 'widget') {
      setMode('surface');
      setPane('tools');
      setTimeout(() => {
        const tile = document.getElementById(`tile-${tool.id}`);
        if (tile) {
          tile.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const focusable = tile.querySelector('button, input, select, textarea, [tabindex]') as HTMLElement;
          if (focusable) focusable.focus();
        }
      }, 150);
      return;
    }
    try {
      tool.run?.();
      // a toggle opens a bar under the island: close the surface so the bar is visible (the surface would cover it)
      if (tool.kind === 'toggle' && mode === 'surface') setMode('rest');
    } catch (err: any) {
      toast.error(err?.message || tr('Failed to execute tool'));
    }
  };

  const sheet = useSheetDrag(() => setMode('rest'));

  let radius = '18px';
  // a second row (phone: children of Tools and Actions) or open shelf makes the island tall: use 16px; docked wide bar: 20px; solo orb: 50%
  if (mode === 'rest') radius = isInventoryRibbon ? '20px' : docked ? (subRow.length > 0 || isShelfVisible ? '16px' : '20px') : '50%';
  else if (mode === 'surface') radius = isSheet ? '18px 18px 0 0' : '18px';
  else if (isSheet) radius = '18px 18px 0 0';

  const ariaProps: React.AriaAttributes & { role?: string } = mode === 'surface'
    ? { role: 'dialog', 'aria-modal': false, 'aria-labelledby': 'isl-title' }
    : { role: 'group', 'aria-label': tr('Onyx assistant and notifications') };

  // Size ladder (design doc 3): rest 56, peek 384 x 56, card 440, panel S 460 / M 640 / L 880 / Full 1200, phone sheet at the bottom
  let rootStyle: React.CSSProperties = {};
  if (mode === 'rest') {
    rootStyle = isInventoryRibbon
      ? { width: 'min(1480px, calc(100% - 24px))', maxWidth: 'calc(100vw - 24px)', minHeight: 58, height: 'auto' }
      : docked
        ? { width: 'fit-content', maxWidth: 'calc(100vw - 24px)', minWidth: isShelfVisible ? 'min(380px, calc(100vw - 24px))' : undefined, minHeight: 68, height: 'auto' }
        : { width: 68, height: 68 };
  } else if (mode === 'peek') {
    rootStyle = { width: 'min(440px, calc(100vw - 24px))', height: 68 };
  } else if (mode === 'card') {
    rootStyle = { width: 'min(500px, calc(100vw - 24px))', maxHeight: 320 };
  } else if (isSheet) {
    rootStyle = { position: 'fixed', width: '100vw', top: 'auto', bottom: 0, left: 0, right: 0, maxWidth: '100vw', height: '88vh', '--chan-fs': '18px' } as React.CSSProperties;
  } else {
    // S / M / L / Full: width, height (vh capped) and the Chan text size grow together
    const sz = { S: ['460px', 'min(640px, 70vh)', '18px'], M: ['640px', 'min(760px, 78vh)', '19px'], L: ['880px', 'min(900px, 86vh)', '20px'], F: ['min(1200px, calc(100vw - 24px))', '92vh', '21px'] }[islandSize] || ['640px', 'min(760px, 78vh)', '19px'];
    rootStyle = { width: `min(${sz[0]}, calc(100vw - 24px))`, height: sz[1], '--chan-fs': sz[2] } as React.CSSProperties;
  }

  // Accessibility announcement for the panel
  useEffect(() => {
    if (mode === 'surface') {
      const el = document.getElementById('onyx-island-announcer');
      if (el) el.textContent = tr('Onyx command surface expanded');
    }
  }, [mode]);

  const name = displayNameOf(user);

  // One welcome per browser session (design interview 2026-10-09): the island peeks "Good evening, Ramses" for 3 s and
  // keeps no trace in the inbox.
  const hasUser = !!user;
  useEffect(() => {
    if (!hasUser || activeView === 'welcome') return;
    try {
      if (sessionStorage.getItem('onyxWelcomed')) return;
      sessionStorage.setItem('onyxWelcomed', '1');
    } catch { return; }
    pushNotification({ kind: 'info', message: `${greeting()}, ${displayNameOf(user)}`, duration: 3000, ephemeral: true, source: 'system' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasUser]);
  const viewLabel = tr(VIEW_LABELS[activeView] || 'Home');
  const meta = user?.role ? `${tr(user.role)} · ${viewLabel}` : viewLabel;
  const figures = readout && (readout.left || readout.right) ? <>{readout.left}{readout.right}</> : null;

  const faceNode = (size: number) => (
    <m.div layoutId="onyx-island-face">
      <OnyxFace expression={faceExpr} bare size={size} tone="mono" />
    </m.div>
  );

  // The pointer over the island only pauses the timers. The island deploys on hover ONLY when the pointer rests on the face
  // for FACE_DEPLOY_DELAY_MS; leaving the face, pressing it or moving to a launcher cancels the wait. Keyboard focus never deploys
  // it (Alt+Down does).
  const cancelDwell = useCallback(() => {
    if (dwellRef.current) { clearTimeout(dwellRef.current); dwellRef.current = null; }
  }, []);
  useEffect(() => cancelDwell, [cancelDwell]);

  const handlePointerEnter = useCallback(() => {
    setIsInside(true);
  }, []);

  const handlePointerLeave = useCallback(() => {
    setIsInside(false);
    cancelDwell();
  }, [cancelDwell]);

  const handleFaceEnter = useCallback(() => {
    if (mode !== 'rest' || storedDeploy === 3 || tempShelfOpen || dwellRef.current) return;
    dwellRef.current = setTimeout(() => { dwellRef.current = null; setTempShelfOpen(true); }, FACE_DEPLOY_DELAY_MS);
  }, [mode, storedDeploy, tempShelfOpen]);

  const handleFocusCapture = useCallback(() => {
    setIsInside(true);
  }, []);

  const handleBlurCapture = useCallback((e: React.FocusEvent) => {
    if (!islandRef.current?.contains(e.relatedTarget as Node)) {
      setIsInside(false);
    }
  }, []);

  if (activeView === 'welcome') return null;

  return (
    <LazyMotion features={domMax} strict>
      <div id="onyx-island-announcer" aria-live="polite" className="onyx-sr-only" />
      <IslandRefractionDefs />
      <m.div
        ref={islandRef}
        layout
        className={`onyx-island ui-root onyx-island--${mode}${docked && !isInventoryRibbon ? ' onyx-island--docked' : ''}${isInventoryRibbon && mode === 'rest' ? ' onyx-island--ribbon' : ''}${isSheet ? ' isl-is-sheet' : ''}`}
        style={rootStyle}
        transition={transition}
        {...ariaProps}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
      >
        <div
          ref={surfaceRef}
          className="onyx-island-surface w-full h-full flex flex-col"
          style={{
            '--island-r': radius,
            maxHeight: (mode === 'surface' || mode === 'card') ? rootStyle.maxHeight : undefined,
            transform: sheet.dy ? `translateY(${sheet.dy}px)` : undefined,
            transition: sheet.dragging || isReduced ? 'none' : 'transform 0.25s ease',
          } as React.CSSProperties}
        >
          {mode === 'rest' && (
            isInventoryRibbon ? (
              <InventoryRibbonIsland
                faceNode={faceNode(faceSize)}
                faceBtnRef={faceBtnRef}
                unread={unread}
                readoutFigures={figures}
                greetingText={greeting()}
                name={name}
                meta={meta}
                isShelfVisible={isShelfVisible}
                onFaceClick={() => { cancelDwell(); handleFaceClick(); }}
                onFaceEnter={handleFaceEnter}
                onFaceLeave={cancelDwell}
                onOpenShelf={() => setStoredDeploy(3)}
                onCloseShelf={() => {
                  setStoredDeploy('auto');
                  setTempShelfOpen(false);
                }}
                onMore={() => { setMode('surface'); setPane('tools'); }}
                onAskChan={(t) => {
                  if (t) setChanDraft(t);
                  setPane('chat');
                  setMode('surface');
                }}
              />
            ) : (
            <div className={docked || isShelfVisible ? 'flex flex-col' : 'w-full h-full'}>
              {docked && subRow.length > 0 && (
                <div className="isl-subrow">
                  <div className="isl-subrow-track">
                    {subRow.some(t => t.dock !== 'right') && <IslandLaunchers tools={subRow.filter(t => t.dock !== 'right')} onRun={runTool} showLabels />}
                    {subRow.some(t => t.dock !== 'right') && subRow.some(t => t.dock === 'right') && <span className="isl-subrow-sep" aria-hidden="true" />}
                    {subRow.some(t => t.dock === 'right') && <IslandLaunchers tools={subRow.filter(t => t.dock === 'right')} onRun={runTool} showLabels />}
                  </div>
                </div>
              )}
              <div className={docked ? 'onyx-island-dock' : 'w-full h-full'}>
                {docked && (
                  <div className="onyx-island-dock-side onyx-island-dock-side--left">
                    <IslandLaunchers
                      tools={leftFit.visible}
                      onRun={runTool}
                      showLabels={leftFit.showLabels}
                      overflow={leftFit.overflow.length > 0}
                      onMore={() => { setMode('surface'); setPane('tools'); }}
                      reverse
                    />
                    {leftLaunchers.length > 0 && <span className="isl-sep" aria-hidden="true" />}
                  </div>
                )}
                <button
                  ref={faceBtnRef}
                  type="button"
                  className={`relative flex items-center justify-center cursor-pointer focus:outline-none rounded-full ${docked ? 'isl-dock-face' : 'w-full h-full isl-dock-face'}`}
                  style={docked ? undefined : { width: '100%', height: '100%' }}
                  aria-label={tr('Open Onyx panel: tools, selected item, Chan and inbox')}
                  aria-expanded="false"
                  onClick={() => { cancelDwell(); handleFaceClick(); }}
                  onPointerEnter={handleFaceEnter}
                  onPointerLeave={cancelDwell}
                >
                  {faceNode(faceSize)}
                  {unread > 0 && <span className="onyx-island-unread" aria-hidden="true" />}
                </button>
                {docked && (
                  <div className="onyx-island-dock-side onyx-island-dock-side--right">
                    {rightLaunchers.length > 0 && <span className="isl-sep" aria-hidden="true" />}
                    <IslandLaunchers
                      tools={rightFit.visible}
                      onRun={runTool}
                      showLabels={rightFit.showLabels}
                      overflow={rightFit.overflow.length > 0 || moreForHidden}
                      onMore={() => { setMode('surface'); setPane('tools'); }}
                    />
                    {hasLaunchers && (
                      <button
                        type="button"
                        className="isl-dock-deploy"
                        aria-label={isShelfVisible ? tr('Show fewer tools') : tr('Show more tools')}
                        onClick={(e) => { e.stopPropagation(); if (isShelfVisible) { setStoredDeploy('auto'); setTempShelfOpen(false); } else handleDeployUp(); }}
                      >
                        {isShelfVisible ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                      </button>
                    )}
                  </div>
                )}
              </div>
              {isShelfVisible && (
                <IslandShelf
                  greeting={greeting()}
                  name={name}
                  meta={meta}
                  figures={figures}
                  onAsk={(t) => { if (t) setChanDraft(t); setPane('chat'); setMode('surface'); }}
                />
              )}
            </div>
            )
          )}

          {mode === 'surface' && (
            <div className="isl-panel">
              {isSheet && <div className="isl-grabber" aria-hidden="true" {...sheet.handlers} />}
              <IslandHeader
                id="isl-title"
                face={faceNode(faceSize)}
                name={name}
                meta={meta}
                figures={figures}
                onClose={() => setMode('rest')}
                size={isSheet ? undefined : islandSize}
                onSize={setIslandSize}
              />
              {/* the deployed island is a stack of panels: Chan and Inbox always, All tools and Item on top only when asked for */}
              <div className="isl-body isl-stack" id="isl-panel" role="region" aria-label={tr('Island panels')}>
                <ChunkBoundary>
                  <Suspense fallback={<div className="h-20" />}>
                    {pane === 'tools' && (
                      <IslandStackPanel id="tools" title={tr('All tools')} icon={LayoutGrid} open grow={2} onClose={() => setPane('chat')}>
                        <div className="isl-scroll custom-scrollbar">
                          <IslandToolsGrid tools={commandsEnabled ? allTools : []} filter="" onRun={runTool} />
                        </div>
                      </IslandStackPanel>
                    )}
                    {pane === 'item' && (
                      <IslandStackPanel id="item" title={tr('Item')} icon={Package} open grow={2} onClose={() => setPane('chat')}>
                        <div className="isl-scroll custom-scrollbar"><ItemPaneConnected /></div>
                      </IslandStackPanel>
                    )}
                    <IslandStackPanel id="chat" title="Chan" icon={MessageCircle} open={stackOpen.chat} grow={3} onToggle={() => setStackOpen(p => ({ ...p, chat: !p.chat }))}>
                      <ChanPane view={activeView} onClose={() => setMode('rest')} />
                    </IslandStackPanel>
                    <IslandStackPanel id="notifications" title={tr('Inbox')} icon={Bell} open={stackOpen.notifications} grow={2} badge={unread} onToggle={() => setStackOpen(p => ({ ...p, notifications: !p.notifications }))}>
                      <InboxPane onClose={() => setMode('rest')} />
                    </IslandStackPanel>
                  </Suspense>
                </ChunkBoundary>
              </div>
            </div>
          )}
        </div>
      </m.div>
    </LazyMotion>
  );
};
