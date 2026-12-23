/**
 * Finding something by name and what was picked (Shahab, 0.18.3): coins and stocks look and work the same. A search box, the
 * answers as rows with their logo under it, then one card: logo, name, symbol, today's price and its change.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { showSearch } from '../lib/keyboard';
import { changeText, formatUnitPrice, unitLabel } from '../lib/format';
import { useSettings } from '../lib/settings';

export function SearchBox({ value, onChange, placeholder, busy }: { value: string; onChange: (v: string) => void; placeholder: string; busy?: boolean }) {
  return (
    <div className="search-box">
      <Search size={18} aria-hidden="true" />
      <input className="input" type="search" value={value} placeholder={placeholder} aria-label={placeholder} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      {busy && <RefreshCw size={16} className="spin" aria-hidden="true" />}
    </div>
  );
}

export interface Hit { key: string; mark: ReactNode; name: string; sub?: string; pick: () => void }
export function HitList({ hits, label }: { hits: Hit[]; label: string }) {
  const list = useRef<HTMLUListElement>(null);
  const any = hits.length > 0;
  useEffect(() => { if (any) showSearch(list.current); }, [any]);
  if (!any) return null;
  return (
    <ul ref={list} className="hit-list" aria-label={label}>
      {hits.map((h) => (
        <li key={h.key}>
          <button type="button" className="list-row" onClick={h.pick}>
            {h.mark}
            <span className="list-main"><b>{h.name}</b>{h.sub && <small>{h.sub}</small>}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What was picked. `price`: rials for one `per` (0 = none yet). */
export function PickedCard({ mark, name, sub, price = 0, per, change, note, again, onAgain }: { mark: ReactNode; name: string; sub?: string; price?: number; per?: string; change?: number; /** Said beside the price ("approximate"). */ note?: string; again: string; onAgain?: () => void }) {
  const { t, lang, unit } = useSettings();
  return (
    <div className="picked-card">
      <div className="picked-top">
        {mark}
        <span className="picked-name"><b>{name}</b>{sub && <small>{sub}</small>}</span>
        {onAgain && <button type="button" className="link-btn" onClick={onAgain}>{again}</button>}
      </div>
      {price > 0 && (
        <div className="picked-price">
          <small>{t('as.todayPrice').replace('{u}', per ?? '')}{note && ` (${note})`}</small>
          <span><b className="num">{formatUnitPrice(price, unit, lang)}</b> <small>{unitLabel(unit, lang)}</small></span>
          {!!change && <small className={'picked-change num ' + (change > 0 ? 'is-in' : 'is-out')}>{changeText(change, lang)}</small>}
        </div>
      )}
    </div>
  );
}
