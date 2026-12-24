import { useRef, useState } from 'react';

/** Swipe down on the sheet's grabber or header to close it (phone island, tools tray). The surface follows the finger; past 90 px, or fast, it closes. */
export function useSheetDrag(onClose: () => void) {
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ y: number; t: number } | null>(null);
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;   // capturing the pointer would swallow the button's click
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
