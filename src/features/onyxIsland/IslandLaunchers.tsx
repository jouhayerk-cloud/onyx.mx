import React, { useRef } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import type { ToolDescriptor } from '../../lib/toolRegistry';
import { tr } from '../../lib/i18n';
import { triggerNativeHaptic } from '../../lib/companionHardware';
import { MoreHorizontal } from 'lucide-react';
import {
  MG_ACTIVE_RADIUS,
  MG_PRESS_RADIUS,
  MG_PRESS_SCALE,
  MG_SPRING_ACTOR,
  MG_SPRING_EXPAND,
  MG_SPRING_REACTOR,
  MG_STAGGER_S,
  useStickyRowPress,
} from '../../lib/materialGlass';

interface IslandLaunchersProps {
  tools: ToolDescriptor[];
  onRun: (tool: ToolDescriptor) => void;
  showLabels?: boolean;
  overflow?: boolean;
  onMore?: () => void;
  reverse?: boolean;
  /** MaterialGlass bead-out stagger for emerging rows (phone sub-row). */
  emerge?: boolean;
}

/**
 * The launchers beside the face at rest, and in the panel header on wide screens: icon buttons with an accessible
 * name. The name shows as a caption under the button on hover and focus (CSS, data-label), so the dock never changes
 * size while the pointer moves over it.
 */
export const IslandLaunchers: React.FC<IslandLaunchersProps> = ({ tools, onRun, showLabels, overflow, onMore, reverse, emerge }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { pressedIndex, getItemProps, rowProps, neighborOffset } = useStickyRowPress(() => triggerNativeHaptic('light'));

  const total = tools.length + (overflow ? 1 : 0);

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    let nextIndex = index;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIndex = (index + 1) % total;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIndex = (index - 1 + total) % total;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = total - 1;
    else return;
    e.preventDefault();
    const buttons = Array.from(containerRef.current?.querySelectorAll('button:not(:disabled)') ?? []) as HTMLButtonElement[];
    buttons[nextIndex]?.focus();
  };

  if (total === 0) return null;

  const motionFor = (i: number, active: boolean, disabled?: boolean, labelled?: boolean) => {
    const isPressed = !reduced && !disabled && pressedIndex === i;
    const x = reduced ? 0 : neighborOffset(i, 4);
    const restRadius = labelled ? 14 : 999;
    const borderRadius = isPressed ? MG_PRESS_RADIUS : active ? MG_ACTIVE_RADIUS : restRadius;
    const spring = isPressed ? MG_SPRING_ACTOR : MG_SPRING_REACTOR;
    return {
      initial: emerge && !reduced ? { opacity: 0, scale: 0.65, y: 10 } : false as const,
      animate: {
        opacity: 1,
        scale: isPressed ? MG_PRESS_SCALE : 1,
        y: 0,
        x,
        borderRadius,
      },
      transition: reduced
        ? { duration: 0 }
        : emerge
          ? {
              opacity: { duration: 0.16, delay: i * MG_STAGGER_S },
              scale: isPressed ? MG_SPRING_ACTOR : { ...MG_SPRING_EXPAND, delay: i * MG_STAGGER_S },
              y: { ...MG_SPRING_EXPAND, delay: i * MG_STAGGER_S },
              x: spring,
              borderRadius: MG_SPRING_ACTOR,
            }
          : { scale: MG_SPRING_ACTOR, x: spring, borderRadius: MG_SPRING_ACTOR },
    };
  };

  const renderTool = (tool: ToolDescriptor, i: number) => {
    const Icon = tool.icon;
    const isToggle = tool.kind === 'toggle';
    const hideLabel = (tool as any).hideLabel;
    const showText = showLabels && !hideLabel;
    const label = tool.short ?? tool.label;
    const pressed = isToggle && !!tool.pressed;
    const mp = motionFor(i, pressed, tool.disabled, showText);
    return (
      <m.button
        key={tool.id}
        type="button"
        title={tool.title || tool.label}
        data-label={!showText ? tool.label : undefined}
        aria-label={tool.label}
        aria-pressed={isToggle ? !!tool.pressed : undefined}
        disabled={tool.disabled}
        onClick={e => { e.preventDefault(); onRun(tool); }}
        onKeyDown={e => handleKeyDown(e, i)}
        tabIndex={i === 0 ? 0 : -1}
        className={`isl-launcher ${showText ? 'isl-launcher--labelled' : ''}`}
        {...getItemProps(i, tool.disabled)}
        {...mp}
      >
        <Icon size={showText ? 20 : 24} color="currentColor" strokeWidth={2} aria-hidden="true" />
        {showText && <span className="isl-launcher-label">{label}</span>}
        {tool.badge != null && <span className="isl-launcher-badge" aria-hidden="true" />}
      </m.button>
    );
  };

  const renderMore = (i: number) => {
    const mp = motionFor(i, false, false, false);
    return (
      <m.button
        key="more"
        type="button"
        title={tr('More tools')}
        data-label={tr('More tools')}
        aria-label={tr('More tools')}
        onClick={e => { e.preventDefault(); onMore?.(); }}
        onKeyDown={e => handleKeyDown(e, i)}
        tabIndex={i === 0 ? 0 : -1}
        className="isl-launcher"
        {...getItemProps(i, false)}
        {...mp}
      >
        <MoreHorizontal size={24} color="currentColor" strokeWidth={2} aria-hidden="true" />
      </m.button>
    );
  };

  const elements = tools.map((tool, i) => renderTool(tool, reverse ? i + 1 : i));
  if (overflow) {
    if (reverse) elements.unshift(renderMore(0));
    else elements.push(renderMore(tools.length));
  }

  return (
    <div ref={containerRef} role="toolbar" aria-label={tr('Pinned tools')} className="flex items-center gap-0.5" {...rowProps}>
      {elements}
    </div>
  );
};
