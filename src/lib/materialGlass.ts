import { useCallback, useRef, useState } from 'react';
import type React from 'react';

/**
 * Motion & shape constants ported from Rahkeen/MaterialGlass
 * (PressShape.kt, PressSpring.kt, GlassFloatingToolbar.kt, docs/motion.md).
 *
 * Principles:
 * - Crisp at rest, gooey only in motion (merge bell peaks at mid-flight).
 * - State is shape: pills at rest, even rounded rects when pressed or active.
 * - Lead and lag: finger drives the actor on a stiff spring; neighbors react on a softer, bouncier spring.
 * - Playful going out (low damping), calm coming in (critically damped, no bounce).
 */
export const MG_PRESS_SCALE = 1.09;
export const MG_ACTIVE_RADIUS = 12;
export const MG_PRESS_RADIUS = 12;
export const MG_STAGGER_S = 0.036;

export const MG_SPRING_ACTOR = { type: 'spring', stiffness: 420, damping: 28, mass: 0.9 } as const;
export const MG_SPRING_REACTOR = { type: 'spring', stiffness: 120, damping: 14, mass: 0.85 } as const;
export const MG_SPRING_EXPAND = { type: 'spring', stiffness: 260, damping: 20, mass: 0.95 } as const;
export const MG_SPRING_COLLAPSE = { type: 'spring', stiffness: 330, damping: 35, mass: 0.95 } as const;

const CORNER_STEPS: ReadonlyArray<readonly [number, number]> = [
  [32, 8],
  [40, 12],
  [56, 16],
  [64, 16],
  [96, 20],
  [136, 24],
];

/** The corner radius a piece `heightPx` tall morphs into while pressed (PressShape.corner). */
export function mgPressCorner(heightPx: number): number {
  if (heightPx <= CORNER_STEPS[0][0]) return CORNER_STEPS[0][1];
  for (let i = 1; i < CORNER_STEPS.length; i++) {
    const [h1, c1] = CORNER_STEPS[i];
    if (heightPx <= h1) {
      const [h0, c0] = CORNER_STEPS[i - 1];
      return c0 + ((c1 - c0) * (heightPx - h0)) / (h1 - h0);
    }
  }
  return CORNER_STEPS[CORNER_STEPS.length - 1][1];
}

/** Merge bell curve over travel progress `t` in [0, 1]: 0 at both ends, 1 mid-flight. */
export function mgMergeBell(t: number): number {
  return Math.max(0, Math.min(1, 4 * t * (1 - t)));
}

/**
 * Sticky row press tracking (MaterialGlass motion §8):
 * Pressing a piece and sliding across gaps smoothly transfers press + neighbor shove
 * without flickering. Keeps native click and keyboard accessibility untouched.
 */
export function useStickyRowPress(onStepChange?: () => void) {
  const [pressedIndex, setPressedIndex] = useState<number | null>(null);
  const pressedRef = useRef<number | null>(null);
  const onStepChangeRef = useRef(onStepChange);
  onStepChangeRef.current = onStepChange;

  const release = useCallback(() => {
    pressedRef.current = null;
    setPressedIndex(null);
  }, []);

  const rowProps = {
    onPointerLeave: release,
    onPointerCancel: release,
    onPointerUp: release,
  };

  const getItemProps = useCallback((index: number, disabled?: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (disabled || e.button !== 0) return;
      pressedRef.current = index;
      setPressedIndex(index);
    },
    onPointerEnter: () => {
      if (disabled) return;
      if (pressedRef.current !== null && pressedRef.current !== index) {
        pressedRef.current = index;
        setPressedIndex(index);
        onStepChangeRef.current?.();
      }
    },
    onPointerUp: release,
    onPointerCancel: release,
  }), [release]);

  const neighborOffset = useCallback((index: number, stepPx = 4): number => {
    if (pressedIndex === null) return 0;
    if (index === pressedIndex - 1) return -stepPx;
    if (index === pressedIndex + 1) return stepPx;
    return 0;
  }, [pressedIndex]);

  return { pressedIndex, getItemProps, rowProps, neighborOffset };
}
