import type { ReactNode } from 'react';
import { useSettings } from '../lib/settings';
import { ChartIcon, HomeIcon, ListIcon, MoreIcon, PlusIcon } from './Icons';

export type Tab = 'home' | 'transactions' | 'reports' | 'more';

export function BottomNav({ tab, onTab, onAdd }: { tab: Tab; onTab: (t: Tab) => void; onAdd: () => void }) {
  const { t } = useSettings();
  const item = (id: Tab, label: string, icon: ReactNode) => (
    <button
      type="button"
      className={'nav-item' + (tab === id ? ' is-active' : '')}
      aria-current={tab === id ? 'page' : undefined}
      onClick={() => onTab(id)}
    >
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
    </button>
  );

  return (
    <nav className="nav" aria-label={t('appName')}>
      <div className="nav-brand" aria-hidden="true">
        A<span>&amp;</span>S
      </div>
      {item('home', t('nav.home'), <HomeIcon />)}
      {item('transactions', t('nav.transactions'), <ListIcon />)}
      <button type="button" className="nav-add" onClick={onAdd} aria-label={t('nav.add')}>
        <span className="nav-add-circle">
          <PlusIcon />
        </span>
        <span className="nav-label">{t('nav.add')}</span>
      </button>
      {item('reports', t('nav.reports'), <ChartIcon />)}
      {item('more', t('nav.more'), <MoreIcon />)}
    </nav>
  );
}
