import { atom } from 'jotai';
import type { Message } from './useOnyxAgent';

/**
 * The Onyx Chan conversation outlives the screen that shows it: closing the drawer, switching the island tab or
 * compacting the island unmounts the chat, and the log must still be there when it opens again. The messages live in
 * a jotai atom (survives unmounts) and are mirrored to localStorage (survives closing and reopening the app), tagged with the user so another login never sees them.
 */
const KEY = 'onyx_chan_history_v1';
const ARCHIVE_KEY = 'onyx_chan_past_chats_v1';
const MAX_MESSAGES = 80;
const MAX_PAST_SESSIONS = 20;

interface Stored { uid: string | null; messages: Message[] }

export interface PastChatSession {
    id: string;
    title: string;
    updatedAt: number;
    messages: Message[];
}

interface StoredArchive {
    uid: string | null;
    sessions: PastChatSession[];
}

const isMessage = (m: unknown): m is Message => {
    const x = m as Message;
    return !!x && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.t === 'number' && (x.role === 'user' || x.role === 'model' || x.role === 'tool');
};

function load(): Stored {
    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
        if (!raw) return { uid: null, messages: [] };
        const parsed = JSON.parse(raw) as Stored;
        const messages = Array.isArray(parsed?.messages) ? parsed.messages.filter(isMessage).slice(-MAX_MESSAGES) : [];
        return { uid: typeof parsed?.uid === 'string' ? parsed.uid : null, messages };
    } catch {
        return { uid: null, messages: [] };
    }
}

function loadArchive(): StoredArchive {
    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ARCHIVE_KEY) : null;
        if (!raw) return { uid: null, sessions: [] };
        const parsed = JSON.parse(raw) as StoredArchive;
        const sessions = Array.isArray(parsed?.sessions)
            ? parsed.sessions
                .filter((s) => s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.updatedAt === 'number' && Array.isArray(s.messages))
                .map((s) => ({
                    ...s,
                    messages: s.messages.filter(isMessage).slice(-MAX_MESSAGES),
                }))
                .filter((s) => s.messages.length > 0)
                .slice(0, MAX_PAST_SESSIONS)
            : [];
        return { uid: typeof parsed?.uid === 'string' ? parsed.uid : null, sessions };
    } catch {
        return { uid: null, sessions: [] };
    }
}

const initial = load();
const initialArchive = loadArchive();

export const onyxAgentMessagesAtom = atom<Message[]>(initial.messages);
/** Whose conversation the atom holds; null until a user is known. */
export const onyxAgentHistoryOwnerAtom = atom<string | null>(initial.uid);

export const onyxPastChatsAtom = atom<PastChatSession[]>(initialArchive.sessions);
export const onyxPastChatsOwnerAtom = atom<string | null>(initialArchive.uid);

export function saveHistory(uid: string | null, messages: readonly Message[]): void {
    try {
        // an empty model message is a reply that was cut off before its first word: not worth keeping
        const keep = messages.filter(m => m.text.trim() !== '').slice(-MAX_MESSAGES);
        localStorage.setItem(KEY, JSON.stringify({ uid, messages: keep } satisfies Stored));
    } catch { /* storage blocked or full: the in-memory log still works */ }
}

export function clearHistory(): void {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function deriveSessionTitle(messages: readonly Message[]): string {
    const firstUser = messages.find((m) => m.role === 'user' && m.text.trim() !== '');
    const raw = (firstUser?.text || messages.find((m) => m.text.trim() !== '')?.text || '').replace(/\s+/g, ' ').trim();
    if (!raw) return 'Conversation';
    return raw.length > 54 ? `${raw.slice(0, 52)}...` : raw;
}

export function savePastChats(uid: string | null, sessions: readonly PastChatSession[]): void {
    try {
        const clean = sessions.slice(0, MAX_PAST_SESSIONS).map((s) => ({
            ...s,
            messages: s.messages.filter((m) => m.text.trim() !== '').slice(-MAX_MESSAGES),
        }));
        localStorage.setItem(ARCHIVE_KEY, JSON.stringify({ uid, sessions: clean } satisfies StoredArchive));
    } catch { /* storage blocked or full */ }
}

export function buildPastChatSession(messages: readonly Message[]): PastChatSession | null {
    const keep = messages.filter((m) => (m.role === 'user' || m.role === 'model') && m.text.trim() !== '');
    if (keep.length === 0) return null;
    const allClean = messages.filter((m) => m.text.trim() !== '').slice(-MAX_MESSAGES);
    const last = allClean[allClean.length - 1];
    return {
        id: `chat-${allClean[0]?.id || Date.now()}-${last?.id || 0}`,
        title: deriveSessionTitle(allClean),
        updatedAt: last?.t || Date.now(),
        messages: allClean,
    };
}

/**
 * Moves the current conversation into this user's Past Chats. Past chats belong to one user: another user's list is
 * replaced, never merged, and a conversation that is not this user's is left alone.
 */
export const archiveChatAtom = atom(null, (get, set, uid: string | null) => {
    if (!uid || get(onyxAgentHistoryOwnerAtom) !== uid) return;
    const built = buildPastChatSession(get(onyxAgentMessagesAtom));
    if (!built) return;
    const prev = get(onyxPastChatsOwnerAtom) === uid ? get(onyxPastChatsAtom) : [];
    if (prev[0]?.id === built.id) return;
    const next = [built, ...prev.filter((s) => s.id !== built.id)].slice(0, MAX_PAST_SESSIONS);
    set(onyxPastChatsOwnerAtom, uid);
    set(onyxPastChatsAtom, next);
    savePastChats(uid, next);
});
