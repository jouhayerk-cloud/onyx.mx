// Themes shared by the public tag page and the public catalog: Light · Talan (Fluorite removed 5 Dec 2026).
// Loaded by catalog.html's first load: keep it free of app imports.
import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Sun, Moon } from 'lucide-react';
import './themes.css';

export type TagTheme = 'light' | 'dark';
const THEMES: { id: TagTheme; label: string; Icon: typeof Sun }[] = [
    { id: 'light', label: 'Light', Icon: Sun },
    { id: 'dark', label: 'Talan', Icon: Moon },
];
const THEME_KEY = 'onyx.tagview.theme';
const initialTheme = (): TagTheme => {
    try {
        const saved = localStorage.getItem(THEME_KEY);
        if (saved === 'light' || saved === 'dark') return saved;
        if (saved === 'dim') return 'dark'; // visitors who had picked Fluorite
    } catch (e) { /* private mode: fall through */ }
    return 'light'; // Light-first Apple Store Studio default; visitors can switch to dark (Talan).
};

// One store, not per-component state: the catalog stays mounted under the tag view and must follow its switcher.
let current: TagTheme | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const getTheme = () => (current ??= initialTheme());
const setTheme = (t: TagTheme) => {
    current = t;
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* private mode */ }
    listeners.forEach(f => f());
};
export const useTagTheme = () => [useSyncExternalStore(subscribe, getTheme), setTheme] as const;

// Collapsed to the active theme's icon; opens on mouse hover, tap or keyboard focus, closes after a choice.
export const ThemeSwitcher: React.FC<{ value: TagTheme; onChange: (t: TagTheme) => void; legend?: string }> = ({ value, onChange, legend = 'Theme' }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLFieldSetElement | null>(null);
    const name = useId(); // two switchers can be mounted at once: separate radio groups

    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', onDown);
        return () => document.removeEventListener('pointerdown', onDown);
    }, [open]);

    return (
        <fieldset
            ref={ref}
            className={`tv-switcher ${open ? 'is-open' : ''}`}
            data-active={THEMES.findIndex(t => t.id === value)}
            onPointerEnter={e => { if (e.pointerType === 'mouse') setOpen(true); }}
            onPointerLeave={e => { if (e.pointerType === 'mouse') setOpen(false); }}
            onFocus={() => setOpen(true)}
            onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}
        >
            <legend className="tv-sr">{legend}</legend>
            {THEMES.map(({ id, label, Icon }) => (
                <label
                    key={id}
                    className={`tv-switcher-opt ${value === id ? 'is-active' : ''}`}
                    title={label}
                    onClick={e => {
                        if (!open) { e.preventDefault(); setOpen(true); }
                        else if (id === value) setOpen(false);
                    }}
                >
                    <input
                        className="tv-sr"
                        type="radio"
                        name={name}
                        value={id}
                        checked={value === id}
                        onChange={() => { onChange(id); setOpen(false); }}
                    />
                    <Icon size={17} strokeWidth={2} aria-hidden />
                    <span className="tv-sr">{label}</span>
                </label>
            ))}
        </fieldset>
    );
};
