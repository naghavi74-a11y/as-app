import { useCallback, useEffect, useState } from 'react';
import { BottomNav, type Tab } from './components/BottomNav';
import { TxSheet, type TxSheetState } from './components/TxSheet';
import type { Tx } from './lib/db';
import { refreshPrices } from './lib/prices';
import { CategoriesScreen } from './screens/Categories';
import { Home } from './screens/Home';
import { More } from './screens/More';
import { Reports } from './screens/Placeholders';
import { Transactions } from './screens/Transactions';
import { WalletDetail, WalletsScreen } from './screens/Wallets';

/** Routes are kept in the address hash so the browser Back button works. */
type Route = Tab | 'wallets' | 'categories' | `wallet:${string}`;
const TABS: Tab[] = ['home', 'transactions', 'reports', 'more'];

const readRoute = (): Route => {
  const h = decodeURIComponent(window.location.hash.replace('#', ''));
  if (TABS.includes(h as Tab) || h === 'wallets' || h === 'categories' || h.startsWith('wallet:')) return h as Route;
  return 'home';
};

export function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const [sheet, setSheet] = useState<TxSheetState>({ open: false, kind: 'expense' });

  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    refreshPrices(false);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (r: Route) => {
    if (r === route) return;
    window.location.hash = r;
  };
  const back = () => (history.length > 1 ? history.back() : go('home'));

  const openNew = () => setSheet({ open: true, kind: 'expense' });
  const openTx = (tx: Tx) => setSheet({ open: true, kind: tx.kind, edit: tx });
  const closeSheet = useCallback(() => setSheet((s) => ({ ...s, open: false, edit: undefined })), []);

  const tab: Tab = TABS.includes(route as Tab) ? (route as Tab) : route === 'wallets' || route.startsWith('wallet:') ? 'home' : 'more';

  return (
    <div className="shell">
      <main className="content">
        {route === 'home' && (
          <Home onSeeAll={() => go('transactions')} onOpenTx={openTx} onWallets={() => go('wallets')} onWallet={(id) => go(`wallet:${id}`)} />
        )}
        {route === 'transactions' && <Transactions onAdd={openNew} onOpenTx={openTx} />}
        {route === 'reports' && <Reports />}
        {route === 'more' && <More onWallets={() => go('wallets')} onCategories={() => go('categories')} />}
        {route === 'wallets' && <WalletsScreen onBack={back} onOpen={(id) => go(`wallet:${id}`)} />}
        {route === 'categories' && <CategoriesScreen onBack={back} />}
        {route.startsWith('wallet:') && <WalletDetail id={route.slice(7)} onBack={back} />}
      </main>
      <BottomNav tab={tab} onTab={go} onAdd={openNew} />
      <TxSheet state={sheet} onClose={closeSheet} />
    </div>
  );
}
