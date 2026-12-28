import type { CSSProperties } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { formatMoney, unitLabel } from '../lib/format';
import { useSettings } from '../lib/settings';

/**
 * Two amounts and what is left between them (0.21.0, Shahab: long amounts broke out of the three small boxes): one card, one
 * amount per line over the full width. All three share one text size, made smaller only when the longest one needs it (`--n`).
 * The bars compare the two. Used by the month in Transactions and by Debts and credits (0.27.0).
 * `signed`: the last line shows a minus; off when its words already say which way it is.
 */
export function SumCard({ into, out, net, signed = true }: { into: { label: string; value: number }; out: { label: string; value: number }; net: string; signed?: boolean }) {
  const { lang, unit } = useSettings();
  const left = into.value - out.value;
  const money = (r: number) => formatMoney(r, unit, lang);
  const last = (left < 0 && signed ? '−' : '') + money(signed ? left : Math.abs(left));
  const most = Math.max(into.value, out.value);
  /** A label longer than "Expense" takes room from its amount. */
  const room = (label: string, text: string) => text.length + Math.max(0, label.length - 8) * 0.8;
  const n = Math.max(room(into.label, money(into.value)), room(out.label, money(out.value)), room(net, last));
  const amount = (text: string) => <b><span className="num">{text}</span> <small>{unitLabel(unit, lang)}</small></b>;
  const row = (kind: 'in' | 'out', { label, value }: { label: string; value: number }) => (
    <div className={'month-line is-' + kind}>
      <span className="month-ico" aria-hidden="true">{kind === 'in' ? <ArrowDown size={20} /> : <ArrowUp size={20} />}</span>
      <p><span>{label}</span>{amount(money(value))}</p>
      <span className="month-bar-line" aria-hidden="true"><span style={{ width: `${most ? (value / most) * 100 : 0}%` }} /></span>
    </div>
  );
  return (
    <section className="card month-sum" style={{ '--n': n } as CSSProperties}>
      {row('in', into)}
      {row('out', out)}
      <div className={'month-net' + (left < 0 ? ' is-out' : '')}><p><span>{net}</span>{amount(last)}</p></div>
    </section>
  );
}
