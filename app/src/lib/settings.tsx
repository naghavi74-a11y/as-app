import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setMonthStart } from './jalali';
import { dirOf, translate, type Key } from './i18n';
import { readAgain, readSettings, saveSettings, type Settings } from './user-settings';

export type { Settings, Theme, Unit } from './user-settings';

interface Ctx extends Settings {
  set: (patch: Partial<Settings>) => void;
  t: (key: Key) => string;
  dir: 'rtl' | 'ltr';
}

const SettingsContext = createContext<Ctx | null>(null);

/** The settings for the screens. Where they are kept, and how they reach the account and the backups: user-settings.ts. */
export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(readSettings);
  // Before the screens draw: every month, budget and report reads it from jalali.ts.
  setMonthStart(settings.monthStart);

  // Chosen here, on another device of the account, or in a restored backup.
  useEffect(() => {
    const read = () => setSettings(readSettings());
    read();
    window.addEventListener('as-settings-changed', read);
    window.addEventListener('storage', readAgain);
    return () => {
      window.removeEventListener('as-settings-changed', read);
      window.removeEventListener('storage', readAgain);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.lang;
    root.dir = dirOf(settings.lang);
    if (settings.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme);
  }, [settings]);

  const value = useMemo<Ctx>(
    () => ({
      ...settings,
      set: saveSettings,
      t: (key) => translate(settings.lang, key),
      dir: dirOf(settings.lang),
    }),
    [settings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}

/** What is shown instead of a hidden account balance. */
export const HIDDEN = '••••••';
