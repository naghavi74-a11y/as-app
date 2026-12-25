/**
 * Everything that happened to one asset (coin, stock, gold…): its buys and sales, wherever they were made, and what was owned
 * before or written down later (0.24.0, Shahab: one record per asset, its page keeps the whole history). Newest first, one card each (0.18.5, Shahab): what was done and how many
 * on top, then when and where, then price of one, fee and total, and for a sale its profit or loss. A buy is violet with an arrow
 * coming in, a sale green with an arrow going out. A tap opens it, to change or delete.
 */
import { useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import { coinLots } from '../lib/asset-edit';
import { coinKeyOf, qtyText, unitOne } from '../lib/assets';
import type { Entry, OwnedLot, Wallet } from '../lib/db';
import { formatMoney, formatUnitPrice, unitLabel } from '../lib/format';
import { assetMoves, type AssetMove } from '../lib/ledger';
import { lotsOf } from '../lib/lots';
import { formatNumber } from '../lib/money';
import { HIDDEN, useSettings } from '../lib/settings';
import { useWallets, walletName } from '../lib/store';
import { WalletMark } from './Bank';
import { formatJalali } from './Inputs';
import { OwnedSheet } from './OwnedSheet';

interface TradeLine { e: Entry; mv: AssetMove; k: string }
export type HistoryLine = { k: string; when: string } & (TradeLine | { lot: OwnedLot });

/** The whole history of an asset, newest first; what was owned from the start is the last. */
export function historyOf(w: Wallet, entries: Entry[], wallets: Wallet[]): HistoryLine[] {
  const trades = entries.flatMap((e) => assetMoves(e).filter((m) => m.w === w.id).map((mv, i) => ({ e, mv, k: `${e.id}:${i}`, when: e.date + (e.time ?? '') })));
  const lots = (coinKeyOf(w) ? coinLots(w, wallets) : lotsOf(w)).map((lot) => ({ lot, k: lot.id, when: lot.date ? lot.date + (lot.time ?? '') : '' }));
  return [...trades, ...lots].sort((x, y) => y.when.localeCompare(x.when));
}

export function TradeList({ w, lines, unitKey, onOpen }: { w: Wallet; lines: HistoryLine[]; unitKey: string; onOpen: (e: Entry) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const wallets = useWallets(true);
  const [lot, setLot] = useState<OwnedLot | null>(null);
  const u = unitLabel(unit, lang);
  const money = (r: number) => (hideBalances ? HIDDEN : formatMoney(Math.abs(r), unit, lang));
  const row = (label: string, value: string, total = false): ReactNode => (
    <div className={total ? 'is-total' : undefined}><dt>{label}</dt><dd><b className="num">{value}</b> <small>{u}</small></dd></div>
  );
  const card = (o: { tone: string; icon: ReactNode; title: string; sub?: string; q: number; at?: string; facts: ReactNode; open: () => void; end?: ReactNode }) => {
    const place = wallets.find((x) => x.id === o.at);
    return (
      <button type="button" className={'trade ' + o.tone} onClick={o.open}>
        <span className="trade-top">
          <span className="trade-icon" aria-hidden="true">{o.icon}</span>
          <span className="trade-what">
            <b>{o.title}</b>
            {o.sub && <small>{o.sub}</small>}
          </span>
          <span className="trade-qty">
            <b>{hideBalances ? HIDDEN : qtyText(o.q, unitKey, t, lang)}</b>
            {place && <small><WalletMark w={place} size={16} />{walletName(place, lang)}</small>}
          </span>
        </span>
        <dl className="trade-facts">{o.facts}</dl>
        {o.end}
      </button>
    );
  };
  const priceOf = t('tr.price').replace('{u}', unitOne(unitKey, t, lang));
  return (
    <>
      <ul className="trades">
        {lines.map((x) => {
          if ('lot' in x) {
            const { lot: l } = x;
            return (
              <li key={x.k}>
                {card({
                  tone: 'is-owned', icon: <Plus size={20} />, title: t(l.date ? 'as.lotAdded' : 'as.lotOwned'), sub: l.date ? formatJalali(l.date, lang) : l.note,
                  q: l.q, at: l.at ?? w.asset?.broker, open: () => setLot(l),
                  facts: l.cost > 0 && l.q > 0 ? <>{row(priceOf, formatUnitPrice(l.price ?? l.cost / l.q, unit, lang))}{row(t('as.paidShort'), money(l.cost), true)}</> : <div><dt>{t('as.noCost')}</dt></div>,
                })}
              </li>
            );
          }
          const { e, mv } = x;
          const buy = mv.q > 0;
          const gain = buy ? 0 : mv.gain ?? 0;
          const cost = mv.amount - gain;
          return (
            <li key={x.k}>
              {card({
                tone: buy ? 'is-buy' : 'is-sell', icon: buy ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />, title: t(buy ? 'as.buy' : 'as.sell'), sub: formatJalali(e.date, lang),
                q: Math.abs(mv.q), at: mv.at, open: () => onOpen(e),
                facts: (
                  <>
                    {row(priceOf, formatUnitPrice(mv.price, unit, lang))}
                    {!!mv.fee && row(t('tr.fee'), money(mv.fee))}
                    {row(t(buy ? 'as.paidShort' : 'as.receivedShort'), money(mv.amount), true)}
                  </>
                ),
                end: !!gain && (
                  <span className={'trade-gain ' + (gain > 0 ? 'is-in' : 'is-out')}>
                    {gain > 0 ? <TrendingUp size={16} aria-hidden="true" /> : <TrendingDown size={16} aria-hidden="true" />}
                    <span>{t(gain > 0 ? 'as.profit' : 'as.loss')}{cost > 0 && !mv.openQ && <small className="num">{formatNumber(Math.abs((gain / cost) * 100), lang, 1)}{lang === 'fa' ? '٪' : '%'}</small>}</span>
                    <b className="num">{money(gain)}</b>
                  </span>
                ),
              })}
            </li>
          );
        })}
      </ul>
      <OwnedSheet w={w} lot={lot} onClose={() => setLot(null)} />
    </>
  );
}
