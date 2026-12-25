/**
 * Choosing several bank SMS for one combined transaction (0.21.0, Shahab 25 Dec). A list by day with a tick on each row; what
 * is chosen is counted and added up at the bottom, always in view. SMS without details come first (they are what the user is
 * here for); "All" also shows the ones already sorted, with what they were.
 */
import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { formatMoney, unitLabel } from '../lib/format';
import { formatNumber, localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import type { SmsPick } from '../lib/sms-group';
import { smsWaiting } from '../lib/sms-kind';
import { catName, useCategories, usePeople, useWallets, walletName } from '../lib/store';
import { WalletMark } from './Bank';
import { FieldError, need, useForm } from './Form';
import { formatJalali } from './Inputs';
import { entryText, type Lookups } from './TxRow';
import { Segmented, Sheet } from './ui';

/** Rows shown at first, and with each "older". */
const PAGE = 60;

export function SmsPicker({ open, list, value, onClose, onPick }: { open: boolean; /** Newest first. */ list: SmsPick[]; value: SmsPick[]; onClose: () => void; onPick: (next: SmsPick[]) => void }) {
  const { t, lang, unit } = useSettings();
  const wallets = useWallets(true);
  const cats = useCategories();
  const people = usePeople(true);
  const look: Lookups = useMemo(
    () => ({ cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(people.map((p) => [p.id, p])) }),
    [cats, wallets, people],
  );
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [show, setShow] = useState<'todo' | 'all'>('todo');
  const [max, setMax] = useState(PAGE);
  /** Without details, or already inside the entry being edited. */
  const isTodo = (x: SmsPick) => !x.entry || smsWaiting(x.entry);
  useEffect(() => {
    if (!open) return;
    setIds(new Set(value.map((x) => x.part.id)));
    setShow(list.some((x) => x.entry && smsWaiting(x.entry)) ? 'todo' : 'all');
    setMax(PAGE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const chosen = list.filter((x) => ids.has(x.part.id));
  const form = useForm([open], () => [need(!chosen.length && !value.length, 'sms', t('sms.grp.need'))]);
  const shown = show === 'all' ? list : list.filter((x) => isTodo(x) || ids.has(x.part.id));
  const days = new Map<string, SmsPick[]>();
  for (const x of shown.slice(0, max)) days.set(x.part.date, [...(days.get(x.part.date) ?? []), x]);

  const toggle = (id: string) =>
    setIds((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const sum = (dir: 'in' | 'out') => chosen.reduce((s, x) => (x.part.dir === dir ? s + x.part.amount : s), 0);
  const total = (dir: 'in' | 'out') => {
    const v = sum(dir);
    return v ? <p className={'sms-pick-sum is-' + dir}><span>{t(`sms.grp.${dir}`)}</span><b><span className="num">{formatMoney(v, unit, lang)}</span> <small>{unitLabel(unit, lang)}</small></b></p> : null;
  };
  const n = chosen.length;
  /** What an SMS was, when the user had already said it: its category, person or the other account. */
  const said = (x: SmsPick) => {
    if (!x.entry || smsWaiting(x.entry)) return '';
    const m = x.entry.meta;
    return (m.form === 'simple' && m.categoryId && catName(look.cats.get(m.categoryId), lang)) || entryText(x.entry, look, t, lang).title;
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('sms.grp.title')}
      full
      form={form}
      footer={
        <div className="sms-pick-foot">
          {n > 0 && <div aria-live="polite"><span className="sr-only">{t('sms.grp.count').replace('{n}', formatNumber(n, lang))}</span>{total('out')}{total('in')}</div>}
          <button type="button" className="btn-primary is-block" onClick={form.save(() => onPick(chosen))}>
            {n > 1 ? t('sms.grp.use').replace('{n}', formatNumber(n, lang)) : n === 1 ? t('sms.grp.useOne') : t(value.length ? 'sms.grp.useNone' : 'sms.grp.title')}
          </button>
        </div>
      }
    >
      <Segmented<'todo' | 'all'> label={t('sms.grp.show')} value={show} onChange={(v) => { setShow(v); setMax(PAGE); }} options={[{ value: 'todo', label: t('sms.grp.todo') }, { value: 'all', label: t('all') }]} />
      <FieldError text={form.err('sms')} />
      {!shown.length && <p className="muted center">{t('sms.grp.emptyTodo')}</p>}
      {[...days].map(([date, rows]) => (
        <section key={date} className="sms-pick-day">
          <h3>{formatJalali(date, lang, true, false)}</h3>
          <div className="sms-pick-list">
            {rows.map((x) => {
              const { part: p } = x;
              const w = look.wallets.get(p.walletId);
              const on = ids.has(p.id);
              return (
                <button key={p.id} type="button" role="checkbox" aria-checked={on} className={'sms-pick' + (on ? ' is-on' : '')} onClick={() => toggle(p.id)}>
                  <span className="sms-pick-tick" aria-hidden="true">{on && <Check size={16} strokeWidth={3} />}</span>
                  {w && <WalletMark w={w} size={36} />}
                  <span className="sms-pick-main">
                    <b>{walletName(w, lang)}</b>
                    <small>{[p.time ? localDigits(p.time, lang) : '', said(x), p.note ?? ''].filter(Boolean).join(' · ')}</small>
                  </span>
                  <b className={'sms-pick-amount is-' + p.dir}><span className="num">{p.dir === 'out' ? '−' : '+'}{formatMoney(p.amount, unit, lang)}</span></b>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {shown.length > max && <button type="button" className="btn-ghost is-block" onClick={() => setMax(max + PAGE)}>{t('sms.grp.more')}</button>}
    </Sheet>
  );
}
