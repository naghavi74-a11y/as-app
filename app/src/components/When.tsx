import { useState } from 'react';
import { CalendarDays, Clock, RotateCcw } from 'lucide-react';
import type { Wallet } from '../lib/db';
import { addDaysISO, todayISO } from '../lib/jalali';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { defaultWhen, isOtherThanNow, nowTime, rememberWhen } from '../lib/when';
import { AmountInput, formatJalali, JalaliCalendar, WalletSelect } from './Inputs';
import { Sheet } from './ui';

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

/** "Bank fee" tick box; when ticked, the fee amount (and, in combined entries, which account pays it). */
export function FeeField({
  on,
  setOn,
  value,
  onChange,
  wallets,
  walletId,
  setWalletId,
}: {
  on: boolean;
  setOn: (v: boolean) => void;
  value: number;
  onChange: (v: number) => void;
  wallets?: Wallet[];
  walletId?: string;
  setWalletId?: (v: string) => void;
}) {
  const { t } = useSettings();
  return (
    <div className="field fee-field">
      <label className="check is-strong">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>{t('fee.check')}</span>
      </label>
      {on && (
        <>
          <AmountInput value={value} onChange={onChange} tone="expense" label={t('fee.amount')} big={false} />
          {wallets && setWalletId && (
            <div className="field">
              <span className="field-label">{t('fee.wallet')}</span>
              <WalletSelect wallets={wallets} value={walletId ?? ''} onChange={setWalletId} />
            </div>
          )}
          <p className="hint">{wallets ? t('fee.hintPick') : t('fee.hint')}</p>
        </>
      )}
    </div>
  );
}
