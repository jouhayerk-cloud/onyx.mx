import React, { useRef, useState } from 'react';
import { tr } from '../../../lib/i18n';
import { sendJoystick, sendServo } from '../live/robotLink';

const MAX_RADIUS = 45; // (150px base - 60px knob) / 2
const SEND_MS = 75;    // slightly above firmware's 60 ms joystick gate

export const ServoJoystick: React.FC = () => {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const lastSendRef = useRef(0);
  const normRef = useRef({ x: 0, y: 0 });
  const [pos, setPos] = useState({ dx: 0, dy: 0, x: 0, y: 0, dragging: false });

  const emit = (x: number, y: number, force = false) => {
    const now = performance.now();
    if (!force && now - lastSendRef.current < SEND_MS) return;
    lastSendRef.current = now;
    sendJoystick(x, y);
  };

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      const angle = Math.atan2(dy, dx);
      dx = Math.cos(angle) * MAX_RADIUS;
      dy = Math.sin(angle) * MAX_RADIUS;
    }
    const x = dx / MAX_RADIUS;
    const y = -(dy / MAX_RADIUS); // drag up tilts Chan up
    normRef.current = { x, y };
    setPos({ dx, dy, x, y, dragging: true });
    emit(x, y);
  };

  const reset = () => {
    pointerIdRef.current = null;
    normRef.current = { x: 0, y: 0 };
    setPos({ dx: 0, dy: 0, x: 0, y: 0, dragging: false });
    sendServo(0, 12, 300);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClient(e.clientX, e.clientY);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== pointerIdRef.current) return;
    updateFromClient(e.clientX, e.clientY);
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== pointerIdRef.current) return;
    reset();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 0.2;
    let { x, y } = normRef.current;
    if (e.key === 'ArrowLeft') x = Math.max(-1, x - step);
    else if (e.key === 'ArrowRight') x = Math.min(1, x + step);
    else if (e.key === 'ArrowUp') y = Math.min(1, y + step);
    else if (e.key === 'ArrowDown') y = Math.max(-1, y - step);
    else if (e.key === 'Home' || e.key === '0' || e.key === ' ') {
      e.preventDefault();
      reset();
      return;
    } else return;
    e.preventDefault();
    normRef.current = { x, y };
    setPos({ dx: x * MAX_RADIUS, dy: -y * MAX_RADIUS, x, y, dragging: false });
    emit(x, y, true);
  };

  const panDeg = Math.round(pos.x * 45);
  const tiltDeg = Math.round(12 + pos.y * 24);

  return (
    <div className="dev-joy">
      <div className="dev-joy__readout" aria-live="off">
        <span>{tr('Pan')} <b>{panDeg > 0 ? `+${panDeg}` : panDeg}°</b></span>
        <span>{tr('Tilt')} <b>{tiltDeg}°</b></span>
      </div>
      <div
        ref={baseRef}
        className={`dev-joy__base${pos.dragging ? ' is-dragging' : ''}`}
        role="application"
        tabIndex={0}
        aria-label={tr("Drag to move Chan's head")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
      >
        <div
          className="dev-joy__knob"
          style={{ transform: `translate(calc(-50% + ${pos.dx.toFixed(1)}px), calc(-50% + ${pos.dy.toFixed(1)}px))` }}
        />
      </div>
      <p className="dev-joy__hint">{tr("Drag to move Chan's head")}</p>
    </div>
  );
};
