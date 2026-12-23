import { useSyncExternalStore } from 'react';
import { NotifyInput, IslandNotification, NotifyKind } from './types';

// Store state
let currentToast: IslandNotification | null = null;
let queue: IslandNotification[] = [];   // waiting toasts, next one first
const MAX_WAITING = 4;
let history: IslandNotification[] = [];

let listeners: Set<() => void> = new Set();
let timerId: ReturnType<typeof setTimeout> | null = null;
let currentToastStartedAt: number | null = null;
let currentToastRemainingDuration: number | null = null;

let lastPersistTime = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const STORAGE_KEY = 'onyxNotificationHistory';

const DEFAULT_DURATIONS: Record<NotifyKind, number | null> = {
  success: 3600,
  info: 3600,
  agent: 4500,
  warning: 5000,
  error: 6000,
  loading: null,
};

type StoreSnapshot = {
  current: IslandNotification | null;
  queued: number;
  history: IslandNotification[];
  unread: number;
};

let currentSnapshot: StoreSnapshot = {
  current: null,
  queued: 0,
  history: [],
  unread: 0,
};

function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function notifyListeners() {
  listeners.forEach((l) => l());
}

function updateSnapshot() {
  const unreadCount = history.reduce((acc, n) => acc + (n.read ? 0 : 1), 0);
  currentSnapshot = {
    current: currentToast,
    queued: queue.length,
    history: history,
    unread: unreadCount,
  };
  notifyListeners();
}

function loadHistory() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) return;
    const parsed = JSON.parse(data) as any[];
    const now = Date.now();
    const sevenDays = 7 * 24 * 60 * 60 * 1000;

    history = parsed
      .filter((item) => {
        if (item.kind === 'loading') return false;
        if (now - item.createdAt > sevenDays) return false;
        return true;
      })
      .map((item) => ({
        ...item,
        render: undefined,
        actions: undefined,
        icon: undefined,
      })) as IslandNotification[];
  } catch (e) {
    console.error('Failed to load notification history', e);
  }
}

function schedulePersist() {
  if (persistTimer) return;
  const now = Date.now();
  const delay = Math.max(0, 500 - (now - lastPersistTime));

  persistTimer = setTimeout(() => {
    persistTimer = null;
    lastPersistTime = Date.now();
    try {
      const toSave = history.map(({ render, actions, icon, ...rest }) => ({ ...rest, message: rest.message.slice(0, 500) }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (e) {}
  }, delay);
}

let paused = false;   // true while the pointer or focus is on the island: a (re)started toast must not run its timer

function advanceQueue() {
  if (timerId) {
    clearTimeout(timerId);
    timerId = null;
  }
  if (queue.length) {
    // persistent ones wait until no timed toast is left
    [currentToast] = queue.splice(Math.max(0, queue.findIndex((n) => n.duration !== null)), 1);
    startToastTimer(currentToast);
  } else {
    currentToast = null;
    paused = false;
  }
  updateSnapshot();
}

/** The current toast gives up the screen: a timed one is done, a persistent one goes to the end of the line. */
function giveWay() {
  const held = currentToast?.duration === null ? currentToast : null;
  if (held && !queue.length) {   // nobody to give way to (a timer left over from before it became persistent)
    timerId = null;
    currentToastRemainingDuration = null;
    return;
  }
  advanceQueue();
  if (held) {
    enqueue(held);
    updateSnapshot();
  }
}

/** A persistent toast never keeps a timed one waiting. */
function yieldToWaiting() {
  if (currentToast?.duration === null && queue.some((n) => n.duration !== null)) giveWay();
}

/** Errors go behind earlier errors and ahead of the rest. Over the limit the oldest timed non-error is dropped (it stays in the history). */
function enqueue(toast: IslandNotification) {
  const at = toast.kind === 'error' ? queue.findIndex((n) => n.kind !== 'error') : -1;
  queue.splice(at === -1 ? queue.length : at, 0, toast);
  while (queue.length > MAX_WAITING) {
    const drop = queue.findIndex((n) => n.kind !== 'error' && n.kind !== 'loading' && n.duration !== null);
    if (drop === -1) return;
    queue.splice(drop, 1);
  }
}

/** Swaps in the new version of a waiting toast; it only moves if it became an error. */
function replaceWaiting(toast: IslandNotification) {
  const i = queue.findIndex((n) => n.id === toast.id);
  if (i === -1) return;
  if (toast.kind === 'error' && queue[i].kind !== 'error') {
    queue.splice(i, 1);
    enqueue(toast);
  } else {
    queue[i] = toast;
  }
}

/** Puts a toast on screen, or in line behind the one showing. */
function present(toast: IslandNotification, now: number) {
  const onScreen = currentToast?.id === toast.id ? null : currentToast;
  queue = queue.filter((n) => n.id !== toast.id);
  if (onScreen && onScreen.duration !== null) {
    const timeVisible = currentToastStartedAt ? now - currentToastStartedAt : 0;
    const preempts = toast.kind === 'error' && onScreen.kind !== 'error' && timeVisible >= 600;
    if (!preempts) {
      enqueue(toast);
      return;
    }
  }
  currentToast = toast;
  startToastTimer(toast);
  if (onScreen?.duration === null) enqueue(onScreen);
}

function startToastTimer(toast: IslandNotification) {
  if (timerId) {
    clearTimeout(timerId);
    timerId = null;
  }
  currentToastStartedAt = Date.now();
  currentToastRemainingDuration = toast.duration;

  if (toast.duration !== null && !paused) {
    timerId = setTimeout(giveWay, toast.duration);
  }
}

/** Pauses the current toast timer and keeps the time it has left. */
export function pauseToastTimer() {
  paused = true;
  if (timerId && currentToastRemainingDuration !== null && currentToastStartedAt !== null) {
    clearTimeout(timerId);
    timerId = null;
    const elapsed = Date.now() - currentToastStartedAt;
    currentToastRemainingDuration = Math.max(0, currentToastRemainingDuration - elapsed);
  }
}

export function resumeToastTimer() {
  paused = false;
  if (!timerId && currentToastRemainingDuration !== null && currentToast) {
    currentToastStartedAt = Date.now();
    timerId = setTimeout(giveWay, currentToastRemainingDuration);
  }
}

export function pushNotification(input: NotifyInput): string {
  const now = Date.now();
  const kind = input.kind || 'info';
  const raw = input.duration !== undefined ? input.duration : DEFAULT_DURATIONS[kind];
  const duration = raw !== null && Number.isFinite(raw) ? raw : null;   // setTimeout fires Infinity at once
  const source = input.source || 'app';
  const message = input.message || '';

  if (input.id && input.ephemeral) {   // a live readout on screen updates in place; it is not in the history
    const live = currentToast?.id === input.id ? currentToast : queue.find((n) => n.id === input.id);
    if (live) {
      const updated: IslandNotification = { ...live, kind, message, duration, title: input.title, icon: input.icon, actions: input.actions };
      if (live !== currentToast) {
        replaceWaiting({ ...updated, updatedAt: now });
        yieldToWaiting();
      } else if (queue.some((n) => n.duration !== null) && currentToastRemainingDuration !== null) {
        currentToast = updated;   // a timed toast waits: keep the running timer (a persistent one returns anyway)
      } else {
        currentToast = { ...updated, updatedAt: now };
        startToastTimer(currentToast);
      }
      updateSnapshot();
      return live.id;
    }
  }

  if (input.id) {
    const existingIdx = history.findIndex((n) => n.id === input.id);
    if (existingIdx !== -1) {
      const existing = history[existingIdx];
      const updated: IslandNotification = {
        ...existing,
        kind,
        message,
        duration,
        title: input.title !== undefined ? input.title : existing.title,
        render: 'render' in input ? input.render : existing.render,   // toast.ts sets render explicitly (undefined for plain strings)
        actions: input.actions !== undefined ? input.actions : existing.actions,
        source: input.source !== undefined ? input.source : existing.source,
        updatedAt: now,
        read: !(message || input.title || existing.title),
      };

      history = [...history];
      history[existingIdx] = updated;

      if (currentToast?.id === input.id) {
        currentToast = updated;
        startToastTimer(updated);
        yieldToWaiting();
      } else if (queue.some((n) => n.id === input.id)) {
        replaceWaiting(updated);
        yieldToWaiting();
      } else if (!input.silent) {
        present(updated, now);   // show it again, since it was updated
      }

      schedulePersist();
      updateSnapshot();
      return updated.id;
    }
  }

  if (!input.id) {
    const recentDuplicateIdx = history.findIndex(
      (n) => !input.render && !n.render && n.kind === kind && n.message === message && now - n.createdAt < 2000
    );

    if (recentDuplicateIdx !== -1) {
      const existing = history[recentDuplicateIdx];
      const updated: IslandNotification = {
        ...existing,
        count: existing.count + 1,
        updatedAt: now,
        duration,
      };

      history = [...history];
      history[recentDuplicateIdx] = updated;

      if (currentToast?.id === updated.id) {
        currentToast = updated;
        startToastTimer(updated);
      } else {
        replaceWaiting(updated);
      }

      schedulePersist();
      updateSnapshot();
      return updated.id;
    }
  }

  const id = input.id || generateId();
  const notification: IslandNotification = {
    id,
    kind,
    title: input.title,
    message,
    render: input.render,
    actions: input.actions,
    icon: input.icon,
    duration,
    source,
    createdAt: now,
    updatedAt: now,
    read: !(message || input.title),   // a custom card has no Inbox row
    count: 1,
  };

  if (!input.ephemeral) {
    history = [notification, ...history].slice(0, 100);
    schedulePersist();
  }

  if (input.silent) {
    updateSnapshot();
    return id;
  }

  present(notification, now);
  updateSnapshot();
  return id;
}

/** A dismissed toast is read; a dismissed loading one would sit unfinished in the Inbox, so it goes. */
function closeInHistory(id: string): boolean {
  const idx = history.findIndex((n) => n.id === id);
  if (idx === -1) return false;
  if (history[idx].kind === 'loading') {
    history = history.filter((_, i) => i !== idx);
    return true;
  }
  if (history[idx].read) return false;
  history = [...history];
  history[idx] = { ...history[idx], read: true };
  return true;
}

export function dismissNotification(id?: string) {
  const ids = id !== undefined ? [id] : [...queue, ...(currentToast ? [currentToast] : [])].map((n) => n.id);
  const waiting = queue.length;
  queue = queue.filter((n) => !ids.includes(n.id));
  let changed = queue.length !== waiting;

  for (const gone of ids) {
    if (closeInHistory(gone)) changed = true;
  }
  if (currentToast && ids.includes(currentToast.id)) {
    advanceQueue();
    changed = true;
  }

  if (changed) {
    updateSnapshot();
    schedulePersist();
  }
}

/** True while the toast is on screen or waiting. */
export function isNotificationLive(id: string): boolean {
  return currentToast?.id === id || queue.some((n) => n.id === id);
}

export function markAllRead() {
  let changed = false;
  history = history.map((n) => {
    if (!n.read) {
      changed = true;
      return { ...n, read: true };
    }
    return n;
  });
  if (changed) {
    updateSnapshot();
    schedulePersist();
  }
}

/** Empties the island notification history and saves the change. */
export function clearHistory() {
  history = [];
  updateSnapshot();
  schedulePersist();
}

export function getNotificationSnapshot(): StoreSnapshot {
  return currentSnapshot;
}

export function useIslandNotifications() {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => currentSnapshot
  );
}

if (typeof window !== 'undefined') {
  loadHistory();
  updateSnapshot();
}
