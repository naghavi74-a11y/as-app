import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setMonthStart } from './jalali';
import { dirOf, translate, type Key, type Lang } from './i18n';

export type Unit = 'toman' | 'rial';
export type Theme = 'auto' | 'light' | 'dark';

export interface Settings {
  lang: Lang;
  unit: Unit;
  theme: Theme;
  /** Part 5 (0.8.0): account balances shown as •••••• (transactions stay visible). Kept until changed. */
  hideBalances: boolean;
  /** First day of the financial month, 1–31 of the Jalali month (0.13.1, Shahab): his salary comes on the 25th. */
  monthStart: number;
}

const DEFAULTS: Settings = { lang: 'fa', unit: 'toman', theme: 'auto', hideBalances: false, monthStart: 1 };
const STORAGE_KEY = 'as.settings.v1';

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
}

interface Ctx extends Settings {
  set: (patch: Partial<Settings>) => void;
  t: (key: Key) => string;
  dir: 'rtl' | 'ltr';
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(load);
  // Before the screens draw: every month, budget and report reads it from jalali.ts.
  setMonthStart(settings.monthStart);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable: settings last for this visit only */
    }
    const root = document.documentElement;
    root.lang = settings.lang;
    root.dir = dirOf(settings.lang);
    if (settings.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme);
  }, [settings]);

  const value = useMemo<Ctx>(
    () => ({
      ...settings,
      set: (patch) => setSettings((s) => ({ ...s, ...patch })),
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
