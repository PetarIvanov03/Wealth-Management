import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatMoney, maskedMoney, type SignOptions } from './format';
import { colour, lookColours, parseLook, type Look } from './look';

// Per-device UI preferences: theme, look and privacy mode. Not sensitive, so they
// live in localStorage (never any data or key material).

export type ThemePreference = 'system' | 'dark' | 'light';

const THEME_KEY = 'wm.theme';
const LOOK_KEY = 'wm.look';
const PRIVACY_KEY = 'wm.privacy';

function readTheme(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'dark' || v === 'light' ? v : 'system';
  } catch {
    return 'system';
  }
}

function readLook(): Look {
  try {
    return parseLook(localStorage.getItem(LOOK_KEY));
  } catch {
    return parseLook(null);
  }
}

function readPrivacy(): boolean {
  try {
    return localStorage.getItem(PRIVACY_KEY) === '1';
  } catch {
    return false;
  }
}

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

/** Puts the theme and the look on <html>; the stylesheet does the rest. */
const resolve = (theme: ThemePreference) => (theme === 'system' ? (darkQuery().matches ? 'dark' : 'light') : theme);

/** Light and dark change into each other gradually, where the browser can. The colours of the look fade in CSS. */
function applySmoothly(theme: ThemePreference, look: Look): void {
  const same = document.documentElement.dataset.theme === resolve(theme);
  if (same || !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return apply(theme, look);
  // A second tap ends the first change early. That is not an error.
  document.startViewTransition(() => apply(theme, look)).ready.catch(() => undefined);
}

function apply(theme: ThemePreference, look: Look): void {
  const root = document.documentElement;
  root.dataset.theme = resolve(theme);
  root.dataset.layout = look.layout;
  for (const [name, value] of Object.entries(lookColours(look))) root.style.setProperty(name, value);
  const dark = root.dataset.theme === 'dark';
  const card = colour(look.card).hex;
  // The bar of the browser continues the field of colour.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark && look.layout === 'card' ? '#0b0b0d' : dark ? `color-mix(in srgb, ${card} 84%, #0b0d14)` : look.layout === 'card' ? '#ffffff' : card);
}

/** Before the first render, so that nothing is drawn in another colour first. */
export function applySavedLook(): void {
  apply(readTheme(), readLook());
}

interface Preferences {
  theme: ThemePreference;
  setTheme(theme: ThemePreference): void;
  look: Look;
  setLook(change: Partial<Look>): void;
  /** Privacy mode: every money amount is shown as `€ ••••`. */
  privacy: boolean;
  setPrivacy(on: boolean): void;
  togglePrivacy(): void;
}

const PreferencesContext = createContext<Preferences | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readTheme);
  const [privacy, setPrivacyState] = useState<boolean>(readPrivacy);

  const [look, setLookState] = useState<Look>(readLook);

  useEffect(() => {
    applySmoothly(theme, look);
    if (theme !== 'system') return;
    const query = darkQuery();
    const onChange = () => applySmoothly(theme, look);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [theme, look]);

  const setLook = useCallback(
    (change: Partial<Look>) => {
      const next = { ...look, ...change };
      setLookState(next);
      try {
        localStorage.setItem(LOOK_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: keep it for this session only */
      }
    },
    [look],
  );

  const setTheme = useCallback((t: ThemePreference) => {
    setThemeState(t);
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      /* storage unavailable: keep it for this session only */
    }
  }, []);

  const setPrivacy = useCallback((on: boolean) => {
    setPrivacyState(on);
    try {
      localStorage.setItem(PRIVACY_KEY, on ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo<Preferences>(
    () => ({ theme, setTheme, look, setLook, privacy, setPrivacy, togglePrivacy: () => setPrivacy(!privacy) }),
    [theme, setTheme, look, setLook, privacy, setPrivacy],
  );
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): Preferences {
  const p = useContext(PreferencesContext);
  if (!p) throw new Error('usePreferences must be used inside a PreferencesProvider');
  return p;
}

/** Money formatter that respects privacy mode, for static text (tables, captions). */
export function useMoney(): (value: number, currency?: string, options?: SignOptions) => string {
  const { privacy } = usePreferences();
  return useCallback(
    (value: number, currency = 'EUR', options: SignOptions = {}) =>
      privacy ? maskedMoney(currency) : formatMoney(value, currency, options),
    [privacy],
  );
}
