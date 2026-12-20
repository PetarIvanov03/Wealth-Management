import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatMoney, maskedMoney, type SignOptions } from './format';

// Per-device UI preferences: theme and privacy mode. Not sensitive, so they
// live in localStorage (never any data or key material).

export type ThemePreference = 'system' | 'dark' | 'light';

const THEME_KEY = 'wm.theme';
const PRIVACY_KEY = 'wm.privacy';

function readTheme(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'dark' || v === 'light' ? v : 'system';
  } catch {
    return 'system';
  }
}

function readPrivacy(): boolean {
  try {
    return localStorage.getItem(PRIVACY_KEY) === '1';
  } catch {
    return false;
  }
}

/** Applies the theme as data-theme on <html>; "system" removes it so prefers-color-scheme decides. */
export function applyTheme(theme: ThemePreference): void {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
}

interface Preferences {
  theme: ThemePreference;
  setTheme(theme: ThemePreference): void;
  /** Privacy mode: every money amount is shown as `€ ••••`. */
  privacy: boolean;
  setPrivacy(on: boolean): void;
  togglePrivacy(): void;
}

const PreferencesContext = createContext<Preferences | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readTheme);
  const [privacy, setPrivacyState] = useState<boolean>(readPrivacy);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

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
    () => ({ theme, setTheme, privacy, setPrivacy, togglePrivacy: () => setPrivacy(!privacy) }),
    [theme, setTheme, privacy, setPrivacy],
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
