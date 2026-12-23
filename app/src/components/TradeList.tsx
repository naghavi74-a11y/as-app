/** The buys and sales of one asset (coin, stock, gold…), newest first. A tap opens the entry, where it is changed or deleted. */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { qtyText, unitOne } from '../lib/assets';
import type { Entry } from '../lib/db';
import { formatMoney, formatUnitPrice } from '../lib/format';
import { assetMoves, type AssetMove } from '../lib/ledger';
import { HIDDEN, useSettings } from '../lib/settings';
import { formatJalali } from './Inputs';

export interface TradeLine { e: Entry; mv: AssetMove; k: string }
export const tradesOf = (entries: Entry[], id: string): TradeLine[] =>
  entries
    .flatMap((e) => assetMoves(e).filter((m) => m.w === id).map((mv, i) => ({ e, mv, k: `${e.id}:${i}` })))
    .sort((x, y) => (y.e.date + (y.e.time ?? '')).localeCompare(x.e.date + (x.e.time ?? '')));

export function TradeList({ trades, unitKey, onOpen }: { trades: TradeLine[]; unitKey: string; onOpen: (e: Entry) => void }) {
  const { t, lang, unit, dir, hideBalances } = useSettings();
  const Go = dir === 'rtl' ? ChevronLeft : ChevronRight;
  return (
    <>
      {trades.map(({ e, mv, k }) => (
        <button key={k} type="button" className="list-row trade-row" onClick={() => onOpen(e)}>
          <span className="list-main">
            <b>{t(mv.q > 0 ? 'as.bought' : 'as.sold')} {hideBalances ? HIDDEN : qtyText(Math.abs(mv.q), unitKey, t, lang)}</b>
            <small>{formatJalali(e.date, lang)} · {formatUnitPrice(mv.price, unit, lang)}/{unitOne(unitKey, t, lang)}</small>
          </span>
          {mv.q < 0 && !!mv.gain && <small className={'num trade-gain ' + (mv.gain > 0 ? 'is-in' : 'is-out')}>{mv.gain > 0 ? '+' : '−'}{hideBalances ? HIDDEN : formatMoney(Math.abs(mv.gain), unit, lang)}</small>}
          <Go size={18} className="muted" aria-hidden="true" />
        </button>
      ))}
    </>
  );
}
