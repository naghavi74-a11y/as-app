import type { CSSProperties, ReactNode } from 'react';
import { ChartPie, Ellipsis, House, List, Plus } from 'lucide-react';
import { formatNumber } from '../lib/money';
import { useSettings } from '../lib/settings';

export type Tab = 'home' | 'transactions' | 'reports' | 'more';
/** Column of each tab in the dock (the add button is column 2). */
const COLUMN: Record<Tab, number> = { home: 0, transactions: 1, reports: 3, more: 4 };

export function BottomNav({ tab, onTab, onAdd, badge }: { tab: Tab; onTab: (t: Tab) => void; onAdd: () => void; badge?: Partial<Record<Tab, number>> }) {
  const { t, lang } = useSettings();
  const item = (id: Tab, label: string, icon: ReactNode) => (
    <button
      type="button"
      className={'nav-item' + (tab === id ? ' is-active' : '')}
      aria-current={tab === id ? 'page' : undefined}
      onClick={() => onTab(id)}
    >
      <span className="nav-icon">
        {icon}
        {!!badge?.[id] && <span className="nav-badge" aria-label={t('due.badge').replace('{n}', formatNumber(badge[id]!, lang))}>{formatNumber(Math.min(badge[id]!, 99), lang)}</span>}
      </span>
      <span className="nav-label">{label}</span>
    </button>
  );

  return (
    <nav className="nav" aria-label={t('appName')} style={{ '--i': COLUMN[tab] } as CSSProperties}>
      {/* The bar itself, with the curve around the add button (0.29.0). */}
      <span className="nav-shape" aria-hidden="true" />
      {/* Part 7: the marker that slides under the active tab. */}
      <span className="nav-mark" aria-hidden="true" />
      {item('home', t('nav.home'), <House size={22} strokeWidth={1.8} />)}
      {item('transactions', t('nav.transactions'), <List size={22} strokeWidth={1.8} />)}
      <button type="button" className="nav-add" onClick={onAdd} aria-label={t('nav.add')}>
        <span className="nav-add-circle">
          <Plus size={26} />
        </span>
        <span className="nav-label">{t('nav.add')}</span>
      </button>
      {item('reports', t('nav.reports'), <ChartPie size={22} strokeWidth={1.8} />)}
      {item('more', t('nav.more'), <Ellipsis size={22} strokeWidth={1.8} />)}
    </nav>
  );
}
