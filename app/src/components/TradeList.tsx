/**
 * The buys and sales of one asset (coin, stock, gold…), newest first, one card each (0.18.5, Shahab): what was done and how many
 * on top, then when and where, then price of one, fee and total, and for a sale its profit or loss. A buy is violet with an arrow
 * coming in, a sale green with an arrow going out. A tap opens the entry, where it is changed or deleted.
 */
import type { ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, TrendingDown, TrendingUp } from 'lucide-react';
import { qtyText, unitOne } from '../lib/assets';
import type { Entry } from '../lib/db';
import { formatMoney, formatUnitPrice, unitLabel } from '../lib/format';
import { assetMoves, type AssetMove } from '../lib/ledger';
import { formatNumber } from '../lib/money';
import { HIDDEN, useSettings } from '../lib/settings';
import { useWallets, walletName } from '../lib/store';
import { WalletMark } from './Bank';
import { formatJalali } from './Inputs';

export interface TradeLine { e: Entry; mv: AssetMove; k: string }
export const tradesOf = (entries: Entry[], id: string): TradeLine[] =>
  entries
    .flatMap((e) => assetMoves(e).filter((m) => m.w === id).map((mv, i) => ({ e, mv, k: `${e.id}:${i}` })))
    .sort((x, y) => (y.e.date + (y.e.time ?? '')).localeCompare(x.e.date + (x.e.time ?? '')));

export function TradeList({ trades, unitKey, onOpen }: { trades: TradeLine[]; unitKey: string; onOpen: (e: Entry) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const wallets = useWallets(true);
  const u = unitLabel(unit, lang);
  const money = (r: number) => (hideBalances ? HIDDEN : formatMoney(Math.abs(r), unit, lang));
  const row = (label: string, value: string, total = false): ReactNode => (
    <div className={total ? 'is-total' : undefined}><dt>{label}</dt><dd><b className="num">{value}</b> <small>{u}</small></dd></div>
  );
  return (
    <ul className="trades">
      {trades.map(({ e, mv, k }) => {
        const buy = mv.q > 0;
        const place = wallets.find((w) => w.id === mv.at);
        const gain = buy ? 0 : mv.gain ?? 0;
        const cost = mv.amount - gain;
        return (
          <li key={k}>
            <button type="button" className={'trade ' + (buy ? 'is-buy' : 'is-sell')} onClick={() => onOpen(e)}>
              <span className="trade-top">
                <span className="trade-icon" aria-hidden="true">{buy ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</span>
                <span className="trade-what">
                  <b>{t(buy ? 'as.buy' : 'as.sell')}</b>
                  <small>{formatJalali(e.date, lang)}</small>
                </span>
                <span className="trade-qty">
                  <b>{hideBalances ? HIDDEN : qtyText(Math.abs(mv.q), unitKey, t, lang)}</b>
                  {place && <small><WalletMark w={place} size={16} />{walletName(place, lang)}</small>}
                </span>
              </span>
              <dl className="trade-facts">
                {row(t('tr.price').replace('{u}', unitOne(unitKey, t, lang)), formatUnitPrice(mv.price, unit, lang))}
                {!!mv.fee && row(t('tr.fee'), money(mv.fee))}
                {row(t(buy ? 'as.paidShort' : 'as.receivedShort'), money(mv.amount), true)}
              </dl>
              {!!gain && (
                <span className={'trade-gain ' + (gain > 0 ? 'is-in' : 'is-out')}>
                  {gain > 0 ? <TrendingUp size={16} aria-hidden="true" /> : <TrendingDown size={16} aria-hidden="true" />}
                  <span>{t(gain > 0 ? 'as.profit' : 'as.loss')}{cost > 0 && !mv.openQ && <small className="num">{formatNumber(Math.abs((gain / cost) * 100), lang, 1)}{lang === 'fa' ? '٪' : '%'}</small>}</span>
                  <b className="num">{money(gain)}</b>
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
