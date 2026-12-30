/**
 * A dropdown with a picture per row (Shahab, 22 Dec: accounts are picked from a dropdown everywhere, never from a row of
 * boxes that grows with every account). `WalletField` = the user's money accounts; assets and places of coins use the
 * same dropdown. The list opens under the box and scrolls inside itself when it is long.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { isMoney, isVenue, type Wallet } from '../lib/db';
import { useBackClose } from '../lib/back';
import { formatMoney } from '../lib/format';
import { HIDDEN, useSettings } from '../lib/settings';
import { nameRank } from '../lib/find-category';
import { walletName } from '../lib/store';
import { SearchBox } from './Picked';
import { BankBadge, CardTail, WalletMark } from './Bank';
import { BANKS, bankByCode, defaultBankName } from '../data/banks';

export interface PickOption {
  id: string;
  mark?: ReactNode;
  name: string;
  /** Small text at the end of the row (last digits of the card, quantity held). */
  end?: ReactNode;
  /** Rows with the same group come under one heading. */
  group?: string;
  /** A step to the inside (a sub-category). */
  sub?: boolean;
  /** With `search`: the row it stands under; said beside it in the answers, and found by its name too. */
  under?: string;
}

export function PickField({ options: all, value, onChange, label, placeholder, action, search }: {
  options: PickOption[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  placeholder: string;
  /** A last row that is not a choice, e.g. "New asset". */
  action?: { label: string; icon?: ReactNode; run: () => void };
  /** A search box above the list (0.37.0), with these words in it. */
  search?: string;
}) {
  const { t } = useSettings();
  const [q, setQ] = useState('');
  const typed = !!search && !!q.trim();
  const options = typed ? all.filter((o) => nameRank(o.name, q) !== undefined || (nameRank(o.under, q) ?? 2) < 2) : all;
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const picked = all.find((o) => o.id === value);
  const count = options.length + (action ? 1 : 0);
  useBackClose(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // On the window, before the sheet's own Escape: the first one only closes this list.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    list.current?.scrollIntoView({ block: 'nearest' });
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  useEffect(() => {
    if (open && at >= 0) list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [open, at]);

  const show = () => {
    setQ('');
    setAt(all.findIndex((o) => o.id === value));
    setOpen(true);
  };
  const choose = (i: number) => {
    setOpen(false);
    if (i < options.length) onChange(options[i].id);
    else action?.run();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show();
      setAt((i) => Math.min(count - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (open && (e.key === 'Enter' || (e.key === ' ' && e.currentTarget.tagName === 'BUTTON')) && at >= 0) {
      e.preventDefault();
      choose(at);
    } else if (e.key === 'Tab' && !(search && e.currentTarget.tagName === 'BUTTON')) setOpen(false);
  };

  return (
    <div className={'pick' + (open ? ' is-open' : '')} ref={box}>
      <button
        type="button" role="combobox" aria-label={label + (picked ? `: ${picked.name}` : '')} aria-haspopup="listbox" aria-expanded={open} aria-controls={id}
        aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined}
        className={'picker-btn pick-btn' + (picked ? '' : ' is-empty')} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}
      >
        {picked?.mark}
        <span className="pick-name">{picked?.name ?? placeholder}</span>
        {picked?.end}
        <ChevronDown size={18} className="pick-arrow" aria-hidden="true" />
      </button>
      {open && search && <div onKeyDown={onKey}><SearchBox value={q} onChange={(v) => { setQ(v); setAt(-1); }} placeholder={search} /></div>}
      {open && ((options.length || action) ? (
        <ul className="pick-list" id={id} role="listbox" aria-label={label} ref={list}>
          {options.map((o, i) => (
            <li key={o.id} id={`${id}-${i}`} role="option" aria-selected={o.id === value} data-group={o.group && o.group !== options[i - 1]?.group ? o.group : undefined} className={'pick-opt' + (o.sub && !typed ? ' is-sub' : '') + (o.id === value ? ' is-on' : '') + (i === at ? ' is-at' : '')} onClick={() => choose(i)}>
              {o.mark}
              <span className="pick-name">{o.name}</span>
              {typed && o.under ? <small className="muted">{o.under}</small> : o.end}
              {o.id === value && <Check size={18} className="pick-tick" aria-hidden="true" />}
            </li>
          ))}
          {action && (
            <li id={`${id}-${options.length}`} role="option" aria-selected={false} className={'pick-opt is-action' + (at === options.length ? ' is-at' : '')} onClick={() => choose(options.length)}>
              {action.icon}
              <span className="pick-name">{action.label}</span>
            </li>
          )}
        </ul>
      ) : <p className="muted" role="status">{t('ven.none')}</p>)}
    </div>
  );
}

/** The user's accounts with money in them: cash, banks, exchanges and brokers. */
export function WalletField({ wallets, value, onChange, label, exclude, cash, none }: { wallets: Wallet[]; value: string; onChange: (id: string) => void; label: string; exclude?: string; /** Balances: shown for exchanges and brokers, whose cash is what a trade is paid from (0.18.0). */ cash?: Map<string, number>; /** The account may stay unchosen (a repeating item, 0.19.0): a first row takes a choice back. */ none?: boolean }) {
  const { t, lang, unit, hideBalances } = useSettings();
  return (
    <PickField
      label={label}
      placeholder={t('cmb.pick')}
      value={value}
      onChange={onChange}
      options={[...(none && value ? [{ id: '', name: t('due.noAccount') }] : []), ...wallets.filter((w) => isMoney(w) && w.id !== exclude).map((w) => ({ id: w.id, name: walletName(w, lang), mark: <WalletMark w={w} size={28} />, end: isVenue(w) && cash ? <small className="num muted">{hideBalances ? HIDDEN : `${(cash.get(w.id) ?? 0) < 0 ? '−' : ''}${formatMoney(cash.get(w.id) ?? 0, unit, lang)}`}</small> : <CardTail w={w} /> }))]}
    />
  );
}

/** An Iranian bank, by its logo and name. `first` = the rows for "none", "don't know" or "not a bank". */
export function BankField({ value, onChange, label, placeholder, first }: { value: string; onChange: (code: string) => void; label: string; placeholder?: string; first: PickOption | PickOption[] }) {
  const { lang } = useSettings();
  const top = Array.isArray(first) ? first : [first];
  return (
    <PickField
      label={label} placeholder={placeholder ?? label} value={bankByCode(value)?.code ?? value} onChange={onChange}
      options={[...top, ...BANKS.filter((b) => !top.some((f) => f.id === b.code)).map((b) => ({ id: b.code, name: defaultBankName(b, lang), mark: <BankBadge code={b.code} size={28} /> }))]}
    />
  );
}
