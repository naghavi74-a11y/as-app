/**
 * One crypto coin as an asset (0.13.0): how many over all wallets, today's value, what they cost, the profit, where they
 * are, and every buy and sale. Coins owned before A&S get a cost here, so they have a profit too.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { Minus, Pencil, Plus } from 'lucide-react';
import { WalletMark } from '../components/Bank';
import { AmountInput } from '../components/Inputs';
import { need, useForm } from '../components/Form';
import { BigAmount, Sheet, SubScreen, useToast } from '../components/ui';
import { qtyText } from '../lib/assets';
import { coinName, coinSym } from '../lib/crypto/coins';
import { keyOfId, setCoinCost } from '../lib/crypto/holdings';
import type { Entry } from '../lib/db';
import { formatMoney, formatUnitPrice, unitLabel } from '../lib/format';
import { formatNumber, fromRials, localDigits, toRials } from '../lib/money';
import { refreshPrices } from '../lib/prices';
import { HIDDEN, useSettings } from '../lib/settings';
import { useWallets, walletName } from '../lib/store';
import { TradeList, tradesOf, useAssetData } from './Assets';
import { PriceSheet } from './Digital';

export function CoinDetail({ id, onBack, onInvest, onOpenEntry, onOpenWallet }: { id: string; onBack: () => void; onInvest: (mode?: 'buy' | 'sell', assetId?: string, at?: string) => void; onOpenEntry: (e: Entry) => void; onOpenWallet: (id: string) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const key = keyOfId(id);
  const d = useAssetData();
  const wallets = useWallets(true);
  const c = d.coins.find((x) => x.key === key);
  const [pricing, setPricing] = useState(false);
  const [costing, setCosting] = useState(false);
  const [cost, setCost] = useState(0);
  useEffect(() => {
    refreshPrices(false, key);
  }, [key]);

  const sym = coinSym(key);
  const unitKey = `sym:${sym}`;
  const u = unitLabel(unit, lang);
  const money = (r: number) => (hideBalances ? HIDDEN : `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`);
  const trades = tradesOf(d.entries, id);
  const realized = trades.reduce((s, x) => s + (x.mv.q < 0 ? x.mv.gain ?? 0 : 0), 0);
  const qty = c?.qty ?? 0;
  const tracked = c?.tracked ?? 0;
  const avg = tracked > 0 && c!.trackedCost ? c!.trackedCost / tracked : 0;
  const pct = c && c.trackedCost > 0 && c.price ? (c.gain / c.trackedCost) * 100 : 0;
  // Held with no known cost: typed or read from an address, never bought in the app.
  const unknown = Math.max(0, qty - tracked);
  const before = c?.w.asset?.qty0 ?? 0;
  const names = new Map(wallets.map((w) => [w.id, walletName(w, lang)]));

  // Nothing typed is fine only to take back a cost given before.
  const form = useForm([costing], () => [need(!cost && !c?.w.initialBalance, 'cost', t('as.needPaid'))]);
  const saveCost = form.save(async () => {
    const v = toRials(cost, unit);
    const n = before + unknown;
    // Nothing typed = the cost given before is taken back.
    await setCoinCost(key, n, v);
    setCosting(false);
    toast(t('tx.saved'));
  });

  return (
    <SubScreen title={`${coinName(key, lang)} (${sym})`} onBack={onBack}>
      <section className="card balance-card hero">
        <p className="muted small">{t('as.value')}</p>
        {c?.price ? <BigAmount value={money(c.value)} unit={u} /> : <p className="balance-value"><span className="muted">{t('as.noPrice')}</span></p>}
        <div className="tiles" style={{ '--n': Math.max(14, money(c?.trackedCost ?? 0).length, money(realized).length + 1) } as CSSProperties}>
          <div className="tile"><small>{t('as.qty')}</small><b>{hideBalances ? HIDDEN : qtyText(qty, unitKey, t, lang)}</b></div>
          <div className="tile"><small>{t('as.cost')}</small><b className="num">{c?.trackedCost ? money(c.trackedCost) : '—'}</b></div>
          <div className="tile"><small>{t('as.avgCost')}</small><b className="num">{avg ? formatUnitPrice(avg, unit, lang) : '—'}</b><small>{t('as.perUnit').replace('{u}', sym)}</small></div>
          <div className="tile"><small>{t('as.gain')}</small><b className={'num ' + ((c?.gain ?? 0) > 0 ? 'is-in' : (c?.gain ?? 0) < 0 ? 'is-out' : '')}>{c?.gain ? `${c.gain > 0 ? '+' : ''}${money(c.gain)}` : '—'}</b>{pct !== 0 && <small className={pct > 0 ? 'is-in' : 'is-out'}>{formatNumber(pct, lang, 1)}٪</small>}</div>
          {trades.some((x) => x.mv.q < 0) && <div className="tile"><small>{t('as.realized')}</small><b className={'num ' + (realized > 0 ? 'is-in' : realized < 0 ? 'is-out' : '')}>{realized > 0 ? '+' : ''}{money(realized)}</b></div>}
        </div>
        {unknown > 1e-9 && tracked > 0 && <p className="hint">{t('coin.partOnly').replace('{q}', qtyText(unknown, unitKey, t, lang))}</p>}
        {!!c?.unseen && <p className="hint is-warn">{t('coin.unseen').replace('{q}', qtyText(c.unseen, unitKey, t, lang))}</p>}
      </section>

      <div className="range-row">
        <button type="button" className="btn-primary tone-transfer" onClick={() => onInvest('buy', id)}><Plus size={18} /> {t('as.buy')}</button>
        <button type="button" className="btn-ghost" onClick={() => onInvest('sell', id)} disabled={!qty && !c?.book}><Minus size={18} /> {t('as.sell')}</button>
      </div>

      <section className="card">
        <div className="asset-price">
          <span>
            <small className="muted">{t('as.price').replace('{u}', sym)}</small>
            <b>{c?.price ? <><span className="num">{formatUnitPrice(c.price, unit, lang)}</span> {u}</> : t('as.noPrice')}</b>
            {!!c?.change24 && <small className={c.change24 > 0 ? 'is-in' : 'is-out'}>{localDigits(`${c.change24 > 0 ? '+' : '−'}${Math.abs(c.change24).toFixed(2)}%`, lang)}</small>}
          </span>
          <button type="button" className="chip" onClick={() => setPricing(true)}>{t('as.setPrice')}</button>
        </div>
      </section>

      {!!c?.places.length && (
        <section className="card list">
          <h2 className="list-title">{t('coin.where')}</h2>
          {c.places.map((p) => (
            <button key={p.w.id} type="button" className="list-row" onClick={() => onOpenWallet(p.w.id)}>
              <WalletMark w={p.w} size={32} />
              <span className="list-main"><b>{walletName(p.w, lang)}</b><small>{t(p.mode === 'read' ? 'coin.byAddress' : 'coin.byHand')}</small></span>
              <span className="num">{hideBalances ? HIDDEN : qtyText(p.qty, unitKey, t, lang)}</span>
            </button>
          ))}
        </section>
      )}

      {(unknown > 1e-9 || before > 0) && (
        <section className="card">
          <h2 className="list-title">{t('coin.before')}</h2>
          <p className="muted small">
            {before > 0
              ? t('coin.beforeCost').replace('{q}', qtyText(before, unitKey, t, lang)).replace('{v}', `${money(c?.w.initialBalance ?? 0)} ${u}`)
              : t('coin.beforeAsk').replace('{q}', qtyText(unknown, unitKey, t, lang))}
          </p>
          <button type="button" className="chip" onClick={() => { setCost(Math.round(fromRials(c?.w.initialBalance ?? 0, unit))); setCosting(true); }}><Pencil size={14} /> {t('coin.setCost')}</button>
        </section>
      )}

      <section className="card">
        <h2 className="list-title">{t('as.trades')}</h2>
        <TradeList trades={trades} unitKey={unitKey} onOpen={onOpenEntry} places={names} />
      </section>

      <PriceSheet asset={pricing ? key : null} onClose={() => setPricing(false)} />
      <Sheet open={costing} onClose={() => setCosting(false)} title={t('coin.setCost')} form={form} footer={<button type="button" className="btn-primary is-block" onClick={saveCost}>{t('save')}</button>}>
        <AmountInput value={cost} onChange={setCost} tone="transfer" label={t('coin.paidFor').replace('{q}', qtyText(before + unknown, unitKey, t, lang))} big={false} error={form.err('cost')} />
      </Sheet>
    </SubScreen>
  );
}
