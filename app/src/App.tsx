import { useCallback, useEffect, useRef, useState } from 'react';
import { AddSheet } from './components/AddSheet';
import { BottomNav, type Tab } from './components/BottomNav';
import { useSettings } from './lib/settings';
import { Home } from './screens/Home';
import { More } from './screens/More';
import { Reports, Transactions } from './screens/Placeholders';

const TABS: Tab[] = ['home', 'transactions', 'reports', 'more'];
const tabFromHash = (): Tab => {
  const h = window.location.hash.replace('#', '') as Tab;
  return TABS.includes(h) ? h : 'home';
};

export function App() {
  const { t } = useSettings();
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number>(undefined);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (next: Tab) => {
    setTab(next);
    history.replaceState(null, '', '#' + next);
    window.scrollTo({ top: 0 });
  };

  const closeAdd = useCallback(() => setAddOpen(false), []);
  const pick = () => {
    setAddOpen(false);
    setToast(t('add.soon'));
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  return (
    <div className="shell">
      <main className="content">
        {tab === 'home' && <Home onSeeAll={() => go('transactions')} />}
        {tab === 'transactions' && <Transactions onAdd={() => setAddOpen(true)} />}
        {tab === 'reports' && <Reports />}
        {tab === 'more' && <More />}
      </main>
      <BottomNav tab={tab} onTab={go} onAdd={() => setAddOpen(true)} />
      <AddSheet open={addOpen} onClose={closeAdd} onPick={pick} />
      <div className={'toast' + (toast ? ' is-on' : '')} role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}
