import { useEffect, useMemo, useState } from 'react';
import { refreshAssetPrices } from './assets';
import { db, holdsCoins } from './db';
import { todayISO } from './jalali';
import { priceHistory, refreshHistory } from './price-history';
import { refreshPrices } from './prices';
import { useEntries, usePrices, useWallets } from './store';
import { coinsHeld, type WorthInput } from './worth';

/** Everything the net worth needs, with the latest prices and the past ones; both are fetched when a report opens. */
export function useWorthInput(): WorthInput {
  const entries = useEntries();
  const wallets = useWallets(true);
  const prices = usePrices();
  const [history, setHistory] = useState(priceHistory);
  const loaded = wallets.length > 0;
  useEffect(() => {
    if (!loaded || !wallets.some((w) => w.type === 'asset' || holdsCoins(w))) return;
    let gone = false;
    (async () => {
      await Promise.all([refreshAssetPrices().catch(() => 0), refreshPrices().catch(() => undefined)]);
      // The lists are matched to the latest price, so they come after it.
      const latest = new Map((await db.prices.toArray()).map((p) => [p.asset, p]));
      if ((await refreshHistory(wallets, coinsHeld(wallets, entries, latest), latest)) && !gone) setHistory(priceHistory());
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, wallets.length]);
  return useMemo(() => ({ entries, wallets, prices, history, today: todayISO() }), [entries, wallets, prices, history]);
}
