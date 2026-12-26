/** A broker account (0.18.0, Shahab): its cash, and the stocks, funds and bonds kept there with today's value. */
import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, RefreshCw } from 'lucide-react';
import { whenText } from '../components/Account';
import { AssetForm } from '../components/AssetForm';
import { WalletMark } from '../components/Bank';
import { priceKey, qtyText, refreshAssetPrices, unitPrice, assetCost, assetQty, type PriceMap } from '../lib/assets';
import { db, type Entry, type Wallet } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { accountTotals } from '../lib/ledger';
import { oldPriceAt, type Force } from '../lib/prices';
import { HIDDEN, useSettings } from '../lib/settings';
import { digitalValue, useEntries, usePrices, useWallets, walletName } from '../lib/store';
import { heldBy } from '../lib/trade';
import { VenueSplit } from '../components/Venue';
import { BigAmount } from '../components/ui';

/** One stock at a broker: how many, today's value and the profit on that part (its share of the average cost). */
function brokerRows(brokerId: string, wallets: Wallet[], entries: Entry[], prices: PriceMap) {
  const totals = accountTotals(entries);
  return heldBy(brokerId, wallets, entries)
    .map(({ w, qty }) => {
      const cost = Math.round((assetCost(w, totals) * qty) / assetQty(w, entries));
      const price = unitPrice(w, prices).rials;
      const value = price ? Math.round(price * qty) : cost;
      return { w, qty, price, value, gain: price && cost > 0 ? value - cost : 0 };
    })
    .sort((a, b) => b.value - a.value);
}

/** What an exchange or broker holds besides its cash, in rials. */
export const venueValue = (w: Wallet, wallets: Wallet[], entries: Entry[], prices: PriceMap): number =>
  w.type === 'exchange' ? digitalValue(w, prices, entries).rials : brokerRows(w.id, wallets, entries, prices).reduce((s, r) => s + r.value, 0);

export function BrokerHoldings({ w, cash, onInvest, onOpenAsset }: { w: Wallet; cash: number; onInvest: (mode: 'buy' | 'sell', assetId?: string, at?: string) => void; onOpenAsset: (id: string) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const wallets = useWallets();
  const entries = useEntries();
  const prices = usePrices();
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => brokerRows(w.id, wallets, entries, prices), [w.id, wallets, entries, prices]);
  const loose = useMemo(() => heldBy('', wallets, entries), [wallets, entries]);
  const held = rows.reduce((s, r) => s + r.value, 0);
  const u = unitLabel(unit, lang);
  const show = (rials: number) => `${rials < 0 ? '−' : ''}${formatMoney(rials, unit, lang)} ${u}`;
  const refresh = async (force: Force) => {
    setLoading(true);
    await refreshAssetPrices(force).catch(() => 0);
    setLoading(false);
  };
  const oldAt = loading ? 0 : oldPriceAt(rows.map((r) => priceKey(r.w.asset!.src)), prices);
  useEffect(() => { refresh(false); }, [w.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <section className="card hero">
        <div className="card-head">
          <p className="muted small">{t('ven.total')}</p>
          <button type="button" className="icon-btn" onClick={() => refresh('now')} disabled={loading} aria-label={t('refresh')} title={t('refresh')}><RefreshCw size={18} className={loading ? 'spin' : ''} /></button>
        </div>
        {hideBalances ? <BigAmount value={HIDDEN} /> : <BigAmount value={`${cash + held < 0 ? '−' : ''}${formatMoney(cash + held, unit, lang)}`} unit={u} />}
        <VenueSplit w={w} cash={cash} held={held} heldName={t('ven.stocks')} show={show} />
        {oldAt > 0 && <p className="hint is-warn">{t('as.note.from').replace('{when}', whenText(oldAt, lang))}</p>}
      </section>
      <section className="card list">
        <div className="card-head"><h2>{t('ven.stocks')}</h2></div>
        <div className="range-row dw-trade">
          <button type="button" className="btn-primary tone-transfer" onClick={() => onInvest('buy', undefined, w.id)}><Plus size={18} /> {t('ven.buy')}</button>
          <button type="button" className="btn-ghost" onClick={() => onInvest('sell', undefined, w.id)} disabled={!rows.length && !loose.length}><Minus size={18} /> {t('ven.sell')}</button>
        </div>
        {rows.map((r) => (
          <button key={r.w.id} type="button" className="list-row" onClick={() => onOpenAsset(r.w.id)}>
            <WalletMark w={r.w} size={36} />
            <span className="list-main"><b>{walletName(r.w, lang)}</b><small>{hideBalances ? HIDDEN : qtyText(r.qty, r.w.asset!.unit, t, lang)}</small></span>
            <span className="asset-val">
              <b className="num">{hideBalances ? HIDDEN : formatMoney(r.value, unit, lang)}</b>
              {r.gain !== 0 && !hideBalances && <small className={'num ' + (r.gain > 0 ? 'is-in' : 'is-out')}>{r.gain > 0 ? '+' : '−'}{formatMoney(Math.abs(r.gain), unit, lang)}</small>}
            </span>
          </button>
        ))}
        {!rows.length && <p className="muted">{t('ven.noStocks')}</p>}
        <button type="button" className="btn-ghost is-block dw-add" onClick={() => setAdding(true)}><Plus size={18} /> {t('ven.addStock')}</button>
      </section>
      {loose.length > 0 && (
        <section className="card list">
          <div className="card-head"><h2>{t('ven.loose')}</h2></div>
          {loose.map((r) => (
            <div key={r.w.id} className="list-row">
              <WalletMark w={r.w} size={32} />
              <span className="list-main"><b>{walletName(r.w, lang)}</b><small>{hideBalances ? HIDDEN : qtyText(r.qty, r.w.asset!.unit, t, lang)}</small></span>
              <button type="button" className="chip" onClick={() => db.wallets.update(r.w.id, { asset: { ...r.w.asset!, broker: w.id } })}><Plus size={16} aria-hidden="true" /> {t('ven.keepHere')}</button>
            </div>
          ))}
        </section>
      )}
      <AssetForm open={adding} onClose={() => setAdding(false)} onSaved={onOpenAsset} only={['stock', 'fund', 'bond']} at={w.id} />
    </>
  );
}
