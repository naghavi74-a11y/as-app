import { useState } from 'react';
import { CalendarDays, Clock, RotateCcw } from 'lucide-react';
import { addDaysISO, todayISO } from '../lib/jalali';
import { feePlan, feeRule, TRANSFER_TYPES, typeLimit, type FeeState, type TransferType } from '../lib/bank-fees';
import { formatNumber, fromRials, localDigits, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { defaultWhen, isOtherThanNow, nowTime, rememberWhen } from '../lib/when';
import { AmountInput, formatJalali, JalaliCalendar } from './Inputs';
import { Segmented, Sheet } from './ui';

/** Date + time state of an entry form. While untouched on a new entry, it saves the exact moment of saving. */
export function useWhen() {
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState<string | undefined>(nowTime());
  const [carried, setCarried] = useState(false);
  const [touched, setTouched] = useState(false);
  const [isEdit, setIsEdit] = useState(false);

  const reset = (edit?: { date: string; time?: string }) => {
    if (edit) {
      setDate(edit.date);
      setTime(edit.time);
      setCarried(false);
      setTouched(true);
      setIsEdit(true);
    } else {
      const d = defaultWhen();
      setDate(d.date);
      setTime(d.time);
      setCarried(d.carried);
      setTouched(false);
      setIsEdit(false);
    }
  };
  const change = (d: string, t: string | undefined) => {
    setDate(d);
    setTime(t);
    setTouched(true);
    setCarried(false);
  };
  const setNow = () => change(todayISO(), nowTime());
  /** The date/time to save; call when saving. Remembers it for the carry-over rule on new entries. */
  const commit = () => {
    const out = !touched && !carried ? { date: todayISO(), time: nowTime() } : { date, time };
    if (!isEdit) rememberWhen(out.date, out.time);
    return out;
  };
  return { date, time, carried, reset, change, setNow, commit };
}
export type When = ReturnType<typeof useWhen>;

/** One row: a date button and a time button, each opening a simple picker. */
export function WhenField({ when }: { when: When }) {
  const { t, lang } = useSettings();
  const [open, setOpen] = useState<'date' | 'time' | null>(null);
  const today = todayISO();
  const yesterday = addDaysISO(today, -1);
  const sep = lang === 'fa' ? '، ' : ', ';
  const day =
    when.date === today
      ? t('today') + sep + formatJalali(when.date, lang, false, false)
      : when.date === yesterday
        ? t('yesterday') + sep + formatJalali(when.date, lang, false, false)
        : formatJalali(when.date, lang, true, true);
  const notNow = isOtherThanNow(when.date, when.time);

  return (
    <div className="field">
      <span className="field-label">{t('tx.when')}</span>
      <div className="when">
        <button type="button" className="when-btn" onClick={() => setOpen('date')}>
          <CalendarDays size={18} />
          <span>{day}</span>
        </button>
        <button type="button" className="when-btn is-time" onClick={() => setOpen('time')}>
          <Clock size={18} />
          <span className="num">{when.time ? localDigits(when.time, lang) : t('when.noTime')}</span>
        </button>
      </div>
      {(when.carried || notNow) && (
        <div className="when-note">
          {when.carried && <span>{t('when.carried')}</span>}
          <button type="button" className="link-btn is-tiny" onClick={when.setNow}>
            <RotateCcw size={14} /> {t('when.backToNow')}
          </button>
        </div>
      )}

      <Sheet open={open === 'date'} onClose={() => setOpen(null)} title={t('tx.date')}>
        <div className="chips">
          {[
            { iso: today, label: t('today') },
            { iso: yesterday, label: t('yesterday') },
            { iso: addDaysISO(today, -2), label: t('when.dayBefore') },
          ].map((c) => (
            <button key={c.iso} type="button" className={'chip is-select' + (when.date === c.iso ? ' is-on' : '')} onClick={() => { when.change(c.iso, when.time); setOpen(null); }}>
              {c.label}
            </button>
          ))}
        </div>
        <JalaliCalendar value={when.date} onPick={(iso) => { when.change(iso, when.time); setOpen(null); }} />
      </Sheet>

      {open === 'time' && <TimeSheet value={when.time} onClose={() => setOpen(null)} onPick={(v) => { when.change(when.date, v); setOpen(null); }} />}
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const two = (n: number) => String(n).padStart(2, '0');

/** Tap an hour, tap the minutes (5-minute steps); the exact current minute is kept until a minute is tapped. */
function TimeSheet({ value, onClose, onPick }: { value?: string; onClose: () => void; onPick: (v: string) => void }) {
  const { t, lang } = useSettings();
  const start = value ?? nowTime();
  const [h, setH] = useState(Number(start.slice(0, 2)));
  const [m, setM] = useState(Number(start.slice(3, 5)));
  const d = (n: number) => localDigits(two(n), lang);
  return (
    <Sheet
      open
      onClose={onClose}
      title={t('tx.time')}
      footer={
        <button type="button" className="btn-primary is-block" onClick={() => onPick(`${two(h)}:${two(m)}`)}>
          {t('when.setTime')} <span className="num">{localDigits(`${two(h)}:${two(m)}`, lang)}</span>
        </button>
      }
    >
      <div className="time-big num" dir="ltr">{d(h)}:{d(m)}</div>
      <div className="chips is-center">
        <button type="button" className="chip" onClick={() => { const n = nowTime(); setH(+n.slice(0, 2)); setM(+n.slice(3, 5)); }}>
          {t('when.now')}
        </button>
      </div>
      <span className="field-label">{t('when.hour')}</span>
      <div className="time-grid is-hours">
        {HOURS.map((x) => (
          <button key={x} type="button" className={'time-cell' + (x === h ? ' is-on' : '')} onClick={() => setH(x)} aria-pressed={x === h}>
            {d(x)}
          </button>
        ))}
      </div>
      <span className="field-label">{t('when.minute')}</span>
      <div className="time-grid">
        {MINUTES.map((x) => (
          <button key={x} type="button" className={'time-cell' + (x === m ? ' is-on' : '')} onClick={() => setM(x)} aria-pressed={x === m}>
            {d(x)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/**
 * "Bank fee" tick box. When ticked: how the money is sent (card-to-card, Paya, Satna, Pol), which fills in the
 * default fee for this amount (`lib/bank-fees.ts`), and the fee amount, which the user can change.
 * 0.11.4 (Ali): the fee may already be inside the amount typed (the sum the bank took); the box says so, can be ticked
 * or unticked, and shows what is sent, the fee, and what leaves the account.
 */
export function FeeField({
  fee,
  setFee,
  amount,
  date,
  incoming,
  sameBank,
}: {
  fee: FeeState;
  setFee: (patch: Partial<FeeState>) => void;
  /** The amount as typed (it may already hold the fee: feePlan() in bank-fees.ts sorts that out). */
  amount: number;
  /** The entry's date: the Central Bank's tariff of that day is used (0.11.3). */
  date?: string;
  /** Money coming in: the fee is never inside the amount. */
  incoming?: boolean;
  /** Both accounts are in the same bank. */
  sameBank?: boolean;
}) {
  const { t, lang, unit } = useSettings();
  const plan = feePlan(fee, amount, unit, date, !incoming);
  // What the app would work out by itself, to go back to after typing another fee.
  const own = feePlan({ ...fee, auto: true, inside: undefined }, amount, unit, date, !incoming);
  const typeOptions = TRANSFER_TYPES.map((v) => ({ value: v, label: t(('fee.type.' + v) as 'fee.type.card') }));
  const unitName = t(unit === 'toman' ? 'unit.toman' : 'unit.rial');
  const n = (v: number) => formatNumber(v, lang);
  // The rule behind the default, in the user's unit: so the number can be checked against the bank's.
  const money = (rials: number) => n(Math.round(fromRials(rials, unit))) + ' ' + unitName;
  const rule = feeRule(fee.type, date);
  const ruleName = localDigits(rule.name, lang);
  const ruleText =
    fee.type === 'card'
      ? t('fee.ruleCard').replace('{name}', ruleName).replace('{base}', money(rule.baseFee!)).replaceAll('{limit}', money(rule.base!)).replace('{step}', money(rule.stepFee!))
      : t('fee.rulePct').replace('{name}', ruleName).replace('{pct}', formatNumber(rule.pct!, lang, 3)) +
        (rule.min ? t('fee.ruleMin').replace('{min}', money(rule.min)) : '') +
        (rule.max !== undefined ? t('fee.ruleMax').replace('{max}', money(rule.max)) : t('fee.ruleNoMax'));
  // Two accounts of one bank: usually free, and the limits between banks do not apply.
  const limit = sameBank ? undefined : typeLimit(fee.type, toRials(plan.sent, unit), date);
  return (
    <div className="field fee-field">
      <label className="check is-strong">
        <input type="checkbox" checked={fee.on} onChange={(e) => setFee({ on: e.target.checked })} />
        <span>{t('fee.check')}</span>
      </label>
      {fee.on && (
        <>
          <div className="field">
            <span className="field-label">{t('fee.type')}</span>
            {/* Choosing a type always puts its default fee back. */}
            <Segmented<TransferType> label={t('fee.type')} value={fee.type} onChange={(v) => setFee({ type: v, auto: true })} options={typeOptions} />
          </div>
          {/* A typed fee keeps where it sits (inside the amount or on top). */}
          <AmountInput value={plan.fee} onChange={(v) => setFee({ value: v, auto: false, inside: plan.inside || fee.inside })} tone="expense" label={t('fee.amount')} big={false} />
          {!fee.auto && amount > 0 && (plan.fee !== own.fee || plan.inside !== own.inside) && (
            <button type="button" className="link-btn is-tiny fee-default" onClick={() => setFee({ auto: true, inside: undefined })}>
              {t('fee.useDefault')} {n(own.fee)} {unitName}{own.inside ? ' ' + t('fee.insideShort') : ''}
            </button>
          )}
          {!incoming && (
            <label className="check fee-inside">
              <input type="checkbox" checked={plan.inside} onChange={(e) => setFee({ inside: e.target.checked })} />
              <span>{t('fee.inside')}</span>
            </label>
          )}
          {!incoming && amount > 0 && plan.fee > 0 && (
            <dl className="fee-sum">
              <div><dt>{t('fee.sent')}</dt><dd className="num">{n(plan.sent)}</dd></div>
              <div><dt>{t('tx.fee')}</dt><dd className="num is-out">{n(plan.fee)}</dd></div>
              <div className="is-total"><dt>{t('fee.leaves')}</dt><dd><span className="num">{n(plan.total)}</span> <small>{unitName}</small></dd></div>
            </dl>
          )}
          {sameBank && <p className="hint">{t('fee.sameBank')}</p>}
          {limit && <p className="hint">{t(limit.kind === 'max' ? 'fee.cardMax' : 'fee.satnaMin').replace('{v}', money(limit.rials))}</p>}
          <p className="hint fee-rule">{ruleText}</p>
          <p className="hint">{t('fee.typeHint')}</p>
        </>
      )}
    </div>
  );
}
