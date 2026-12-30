import type { CSSProperties, ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { formatMoney, unitLabel } from '../lib/format';
import { useSettings } from '../lib/settings';

/** `change`: how it moved since the period before (`Change`), next to the label; `len` = its number of characters. */
interface Side { label: string; value: number; change?: { node: ReactNode; len: number } }

/**
 * Two amounts and what is left between them (0.21.0, Shahab: long amounts broke out of the three small boxes): one card, one
 * amount per line over the full width. All three share one text size, made smaller only when the longest one needs it (`--n`).
 * The bars compare the two. Used by Debts and credits (0.27.0), cheques, What's due and Reports; not by Transactions any more (0.35.2).
 * `signed`: the last line shows a minus; off when its words already say which way it is.
 */
export function SumCard(props: SumProps) {
  return <section className="card"><SumLines {...props} /></section>;
}

/** `net`: the words of the last line; without it only the two amounts are shown (sums that don't belong together, like cheques to pay and to receive). */
interface SumProps { into: Side; out: Side; net?: string; signed?: boolean }
/** The same lines inside a card that holds more (Reports, 0.32.0). */
export function SumLines({ into, out, net, signed = true }: SumProps) {
  const { lang, unit } = useSettings();
  const left = into.value - out.value;
  const money = (r: number) => formatMoney(r, unit, lang);
  const last = (left < 0 && signed ? '−' : '') + money(signed ? left : Math.abs(left));
  const most = Math.max(into.value, out.value);
  /** A label longer than "Expense" takes room from its amount. */
  const room = (label: string, text: string, change = 0) => text.length + Math.max(0, label.length + (change && change + 5) * 0.8 - 8) * 0.8;
  const n = Math.max(room(into.label, money(into.value), into.change?.len), room(out.label, money(out.value), out.change?.len), net ? room(net, last) : 0);
  const amount = (text: string) => <b><span className="num">{text}</span> <small>{unitLabel(unit, lang)}</small></b>;
  const row = (kind: 'in' | 'out', { label, value, change }: Side) => (
    <div className={'month-line is-' + kind}>
      <span className="month-ico" aria-hidden="true">{kind === 'in' ? <ArrowDown size={20} /> : <ArrowUp size={20} />}</span>
      <p><span>{label}{change && <> {change.node}</>}</span>{amount(money(value))}</p>
      <span className="month-bar-line" aria-hidden="true"><span style={{ width: `${most ? (value / most) * 100 : 0}%` }} /></span>
    </div>
  );
  return (
    <div className="month-sum" style={{ '--n': n } as CSSProperties}>
      {row('in', into)}
      {row('out', out)}
      {net && <div className={'month-net' + (left < 0 ? ' is-out' : '')}><p><span>{net}</span>{amount(last)}</p></div>}
    </div>
  );
}
