import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAtomValue } from 'jotai';
import { AnimatePresence, LazyMotion, domMax, m, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Sparkles,
  X,
} from 'lucide-react';
import { activeViewAtom } from '../../lib/atoms';
import { tr, trf } from '../../lib/i18n';
import {
  dismissNotification,
  pauseToastTimer,
  resumeToastTimer,
  useIslandNotifications,
} from './notify/store';
import type { NotifyKind } from './notify/types';
import { SPRING, SPRING_SLOW } from './motion/tokens';
import './toastIsland.css';

interface OnyxToastIslandProps {
  rect: { left: number; width: number } | null;
  isMobile: boolean;
}

class RenderBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

function kindWord(kind: NotifyKind): string {
  switch (kind) {
    case 'success': return tr('Success');
    case 'error': return tr('Error');
    case 'warning': return tr('Warning');
    case 'agent': return tr('Assistant');
    case 'loading': return tr('Loading');
    default: return tr('Information');
  }
}

function KindIcon({ kind }: { kind: NotifyKind }) {
  switch (kind) {
    case 'loading': return <span className="oti-dots" aria-hidden="true"><span /><span /><span /></span>;
    case 'success': return <CheckCircle2 size={17} aria-hidden="true" />;
    case 'error': return <AlertCircle size={17} aria-hidden="true" />;
    case 'warning': return <AlertTriangle size={17} aria-hidden="true" />;
    case 'agent': return <Sparkles size={17} aria-hidden="true" />;
    default: return <Info size={17} aria-hidden="true" />;
  }
}

function relativeTime(ts: number): string {
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 1) return tr('Just now');
  if (min < 60) return trf('{n} min ago', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return trf('{n} h ago', { n: h });
  return trf('{n} d ago', { n: Math.floor(h / 24) });
}

/**
 * Secondary floating Liquid Glass island dedicated solely to live toast notifications.
 * Independent of the primary Onyx Island and Inventory Ribbon so notifications never hide or hijack navigation tools.
 */
export const OnyxToastIsland: React.FC<OnyxToastIslandProps> = ({ rect, isMobile }) => {
  const { current, queued } = useIslandNotifications();
  const activeView = useAtomValue(activeViewAtom);
  const isReduced = useReducedMotion();

  const [expanded, setExpanded] = useState(false);
  const [paused, setPaused] = useState(false);

  const isTop = isMobile || activeView === 'welcome';

  useEffect(() => {
    if (!current) {
      setExpanded(false);
      setPaused(false);
      return;
    }
    setExpanded(Boolean(current.render && !current.message));
  }, [current?.id, current?.render, current?.message]);

  useEffect(() => {
    if (!current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissNotification(current.id);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [current?.id]);

  if (typeof document === 'undefined') return null;

  const layerStyle: React.CSSProperties = !isMobile && rect
    ? { left: rect.left, width: rect.width }
    : { left: 0, right: 0, width: '100%' };

  const enterY = isTop ? -14 : 14;
  const springTransition = isReduced ? { duration: 0 } : expanded ? SPRING_SLOW : SPRING;

  const currentId = current?.id ?? '';
  const device = current?.source === 'device';   // robot readouts: second line and main action without expanding
  const visibleActions = (current?.actions ?? []).slice(0, 2);
  const peekText = current
    ? (current.title || current.message || (current.kind === 'loading' ? tr('Working') : ''))
    : '';
  const cardTitle = current
    ? (current.title || (current.kind === 'loading' ? tr('Working') : current.message))
    : '';
  const cardBody = current && (current.title || current.kind === 'loading') ? current.message : '';

  const content = (
    <LazyMotion features={domMax} strict>
      <div
        className={`onyx-toast-island-layer ${isTop ? 'onyx-toast-island-layer--top' : 'onyx-toast-island-layer--bottom'}`}
        style={layerStyle}
        role="region"
        aria-label={tr('Notifications')}
      >
        <AnimatePresence mode="wait">
          {current && (
            <m.div
              key={current.id}
              layout
              initial={{ opacity: 0, y: enterY, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: enterY, scale: 0.96 }}
              transition={springTransition}
              drag={isReduced ? false : 'y'}
              dragConstraints={isTop ? { top: -64, bottom: 8 } : { top: -8, bottom: 64 }}
              dragElastic={0.22}
              onDragEnd={(_e, info) => {
                const dismissSwipe = isTop
                  ? (info.offset.y <= -28 || info.velocity.y <= -260)
                  : (info.offset.y >= 28 || info.velocity.y >= 260);
                if (dismissSwipe) dismissNotification(currentId);
              }}
              className={`oti-pill oti-pill--${current.kind}${expanded ? ' oti-pill--expanded' : ''}`}
              data-paused={paused ? 'true' : 'false'}
              role={current.kind === 'error' ? 'alert' : 'status'}
              aria-live={current.kind === 'error' ? 'assertive' : device && current.kind === 'loading' ? 'off' : 'polite'}
              onPointerEnter={() => {
                setPaused(true);
                pauseToastTimer();
              }}
              onPointerLeave={() => {
                setPaused(false);
                resumeToastTimer();
              }}
              onFocusCapture={() => {
                setPaused(true);
                pauseToastTimer();
              }}
              onBlurCapture={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setPaused(false);
                  resumeToastTimer();
                }
              }}
              onClick={() => setExpanded((v) => !v)}
            >
              {!expanded ? (
                <div className="oti-compact">
                  <span className="oti-icon-orb">
                    {current.icon ?? <KindIcon kind={current.kind} />}
                  </span>

                  <div className="oti-text-col">
                    <span className="oti-message">{peekText}</span>
                    {device && cardBody && <span className="oti-note">{cardBody}</span>}
                  </div>

                  {(current.count > 1 || queued > 0) && (
                    <div className="oti-meta-badges">
                      {current.count > 1 && (
                        <span className="oti-count-pill">
                          <span aria-hidden="true">&times;{current.count}</span>
                          <span className="onyx-sr-only">{trf('Repeated {n} times', { n: current.count })}</span>
                        </span>
                      )}
                      {queued > 0 && (
                        <span className="oti-count-pill">+{queued}</span>
                      )}
                    </div>
                  )}

                  {(visibleActions.length === 1 || (device && visibleActions.length > 1)) && (
                    <button
                      type="button"
                      className="oti-action-btn oti-action-btn--primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        visibleActions[0].onClick();
                        dismissNotification(currentId);
                      }}
                    >
                      {visibleActions[0].label}
                    </button>
                  )}

                  <button
                    type="button"
                    className="oti-dismiss"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissNotification(currentId);
                    }}
                    aria-label={tr('Dismiss')}
                    title={tr('Dismiss')}
                  >
                    <X size={15} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="oti-card">
                  <div className="oti-card-head">
                    <span className="oti-icon-orb">
                      {current.icon ?? <KindIcon kind={current.kind} />}
                    </span>

                    <div className="oti-card-title-col">
                      <span className="oti-kind-eyebrow">{kindWord(current.kind)}</span>
                      {cardTitle && <div className="oti-card-title">{cardTitle}</div>}
                      {cardBody && <div className="oti-card-body">{cardBody}</div>}
                    </div>

                    {current.count > 1 && (
                      <span className="oti-count-pill">&times;{current.count}</span>
                    )}

                    <button
                      type="button"
                      className="oti-dismiss"
                      onClick={(e) => {
                        e.stopPropagation();
                        dismissNotification(currentId);
                      }}
                      aria-label={tr('Dismiss')}
                      title={tr('Dismiss')}
                    >
                      <X size={15} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  </div>

                  {current.render && (
                    <div className="oti-custom" onClick={(e) => e.stopPropagation()}>
                      <RenderBoundary>{current.render({ id: currentId, dismiss: () => dismissNotification(currentId) })}</RenderBoundary>
                    </div>
                  )}

                  <div className="oti-card-foot" onClick={(e) => e.stopPropagation()}>
                    {visibleActions.map((act, i) => (
                      <button
                        key={i}
                        type="button"
                        className={`oti-action-btn${visibleActions.length === 1 || i === 0 ? ' oti-action-btn--primary' : ''}`}
                        onClick={() => {
                          act.onClick();
                          dismissNotification(currentId);
                        }}
                      >
                        {act.label}
                      </button>
                    ))}
                    <span className="oti-time">{relativeTime(current.updatedAt)}</span>
                  </div>
                </div>
              )}

              {typeof current.duration === 'number' && current.duration > 0 && (
                <div className="oti-timer" aria-hidden="true">
                  <div
                    key={`${current.id}-${current.updatedAt}`}
                    className="oti-timer-bar"
                    style={{ animationDuration: `${current.duration}ms` }}
                  />
                </div>
              )}
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </LazyMotion>
  );

  return createPortal(content, document.body);
};
