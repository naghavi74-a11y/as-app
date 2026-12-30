/**
 * Forms of Part 3: a repeating item and a cheque, and the small pieces the forms share (repeat, due date, reminder, a part
 * of a form, the instalment table). Loans and instalment purchases: PlanForm.tsx.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, CalendarDays, ChevronDown, FileText, Handshake, Pencil, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { db, newId, type Cheque, type PlanRow, type Recurring, type Repeat } from '../lib/db';
import { rowAmount, saveCheque, validSayad } from '../lib/due';
import { isoToJalali, todayISO } from '../lib/jalali';
import { digitsOnly, formatNumber, fromRials, localDigits, toRials } from '../lib/money';
import { formatMoney } from '../lib/format';
import { useSettings } from '../lib/settings';
import { categoryPath, useCategories, usePeople, useWallets } from '../lib/store';
import { FieldError, need, useForm } from './Form';
import { AmountInput, CategoryField, formatJalali, JalaliCalendar, PersonField } from './Inputs';
import { BankField, PickField, WalletField } from './PickField';
import { Segmented, Sheet, useToast } from './ui';

// =====================================================================================
// Small shared fields
// =====================================================================================
/** A date button that opens the Jalali calendar (any date, past or future). */
export function DueDateField({ value, onChange, label, clearable, quiet, error }: { value: string; onChange: (iso: string) => void; label: string; clearable?: boolean; /** Without "(optional)": the part it stands in says so. */ quiet?: boolean; error?: string }) {
  const { t, lang } = useSettings();
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <span className="field-label">{label}{clearable && !quiet && <small> ({t('optional')})</small>}</span>
      <div className="due-date">
        <button type="button" className={'when-btn' + (value ? '' : ' is-empty')} onClick={() => setOpen(true)}>
          <CalendarDays size={18} className="muted" />
          <span>{value ? formatJalali(value, lang, true) : t('due.pickDate')}</span>
        </button>
        {clearable && value && (
          <button type="button" className="icon-btn" onClick={() => onChange('')} aria-label={t('due.clearDate')} title={t('due.clearDate')}><X size={18} /></button>
        )}
      </div>
      <FieldError text={error} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <JalaliCalendar value={value} onPick={(iso) => { onChange(iso); setOpen(false); }} />
      </Sheet>
    </div>
  );
}

/** "Every [n] [month]". Months and years repeat on the start date's Jalali day. */
export function RepeatField({ value, onChange }: { value: Repeat; onChange: (r: Repeat) => void }) {
  const { t, lang } = useSettings();
  return (
    <div className="field">
      <span className="field-label">{t('due.repeat')}</span>
      <div className="repeat-row">
        <span>{t('due.every')}</span>
        <input
          className="input num-input repeat-n"
          inputMode="numeric"
          aria-label={t('due.everyN')}
          value={localDigits(String(value.n || ''), lang)}
          onChange={(e) => onChange({ ...value, n: Math.min(99, Number(digitsOnly(e.target.value)) || 0) })}
          onBlur={() => !value.n && onChange({ ...value, n: 1 })}
        />
        <PickField
          label={t('due.repeat')} placeholder={t('due.repeat')} value={value.unit} onChange={(u) => onChange({ ...value, unit: u as Repeat['unit'] })}
          options={(['day', 'week', 'month', 'year'] as const).map((u) => ({ id: u, name: t(`due.unit.${u}`) }))}
        />
      </div>
    </div>
  );
}

export const REMIND_DAYS = [0, 1, 3, 7];
/** When to remind (0.19.0, Shahab): every choice in one row, on the smallest phone too. */
export function RemindField({ value, onChange, label }: { value: number; onChange: (v: number) => void; /** Off where the card's title says it already. */ label?: false }) {
  const { t, lang } = useSettings();
  // A plan saved with another number of days still shows it.
  const days = REMIND_DAYS.includes(value) ? REMIND_DAYS : [...REMIND_DAYS, value].sort((a, b) => a - b);
  return (
    <div className="field">
      {label !== false && <span className="field-label">{t('due.remind')}</span>}
      <div className="remind-row" role="radiogroup" aria-label={t('due.remind')}>
        {days.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={value === d} aria-label={d ? t('due.remindDays').replace('{n}', formatNumber(d, lang)) : t('due.remindSameDay')} className={'remind-opt' + (value === d ? ' is-on' : '')} onClick={() => onChange(d)}>
            <b aria-hidden="true">{d ? formatNumber(d, lang) : <Bell size={18} />}</b>
            <span aria-hidden="true">{d ? t('due.daysBefore') : t('due.remindSameDay')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// =====================================================================================
// Repeating item
// =====================================================================================
export interface RecurringSheetState {
  open: boolean;
  edit?: Recurring;
}
export function RecurringSheet({ state, onClose }: { state: RecurringSheetState; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const cats = useCategories();
  const [kind, setKind] = useState<Recurring['kind']>('expense');
  const [amount, setAmount] = useState(0);
  const [walletId, setWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [repeat, setRepeat] = useState<Repeat>({ unit: 'month', n: 1 });
  const [next, setNext] = useState(todayISO());
  const [until, setUntil] = useState('');
  const [remind, setRemind] = useState(1);
  const [paused, setPaused] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!state.open) return;
    const r = state.edit;
    setKind(r?.kind ?? 'expense');
    setAmount(r ? fromRials(r.amount, unit) : 0);
    // Ali (0.10.4): a new item starts with no account chosen.
    setWalletId(r?.walletId ?? '');
    setToWalletId(r?.toWalletId ?? '');
    setCategoryId(r?.categoryId);
    setRepeat(r?.repeat ?? { unit: 'month', n: 1 });
    setNext(r?.next ?? todayISO());
    setUntil(r?.until ?? '');
    setRemind(r?.remind ?? 1);
    setPaused(!!r?.paused);
    setNote(r?.note ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit]);

  const move = kind === 'transfer';
  const form = useForm([state.open, state.edit], () => [
    need(!amount, 'amount', t('tx.needAmount')),
    need(!move && !categoryId, 'category', t('tx.needCategory')),
    need(move && !!toWalletId && toWalletId === walletId, 'to', t('tx.sameWallet')),
    need(until && until < next, 'until', t('due.untilBefore')),
  ]);

  const submit = form.save(async () => {
    const rec: Recurring = {
      id: state.edit?.id ?? newId(),
      kind,
      amount: toRials(amount, unit),
      walletId: walletId || undefined,
      toWalletId: (kind === 'transfer' && toWalletId) || undefined,
      categoryId: kind === 'transfer' ? undefined : categoryId,
      repeat: { ...repeat, n: repeat.n || 1, day: repeat.unit === 'month' || repeat.unit === 'year' ? isoToJalali(next)[2] : undefined },
      next,
      until: until || undefined,
      remind,
      paused: paused || undefined,
      tags: undefined,
      note: note.trim() || undefined,
      createdAt: state.edit?.createdAt ?? Date.now(),
    };
    await db.recurring.put(rec);
    toast({ text: t('due.saved') });
    onClose();
  });

  const remove = async () => {
    const r = state.edit;
    if (!r) return;
    await db.recurring.delete(r.id);
    onClose();
    toast({ text: t('due.recDeleted'), action: { label: t('undo'), run: () => db.recurring.put(r) } });
  };

  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={state.edit ? t('due.recEdit') : t('due.recNew')}
      full
      form={form}
      footer={
        <div className="foot-row">
          {state.edit && <button type="button" className="btn-ghost is-danger" onClick={remove} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>}
          <button type="button" className={'btn-primary is-block tone-' + kind} onClick={submit}>{t('save')}</button>
        </div>
      }
    >
      <Segmented<Recurring['kind']>
        label={t('tx.title')}
        value={kind}
        onChange={(k) => { setKind(k); setCategoryId(undefined); form.reset(); }}
        tone
        options={[
          { value: 'expense', label: t('kind.expense'), tone: 'expense' },
          { value: 'income', label: t('kind.income'), tone: 'income' },
          { value: 'transfer', label: t('kind.transfer'), tone: 'transfer' },
        ]}
      />
      <AmountInput value={amount} onChange={setAmount} tone={kind} label={t('tx.amount')} error={form.err('amount')} />
      {kind !== 'transfer' ? (
        <>
          <div className="field">
            <span className="field-label">{t('tx.category')}</span>
            <CategoryField cats={cats} kind={kind} value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
            <FieldError text={form.err('category')} />
          </div>
          <div className="field">
            {/* Optional (0.19.0, Shahab): without one, it is asked when the item is recorded. */}
            <span className="field-label">{t(kind === 'expense' ? 'tx.walletExpense' : 'tx.walletIncome')} <small>({t('optional')})</small></span>
            <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t(kind === 'expense' ? 'tx.walletExpense' : 'tx.walletIncome')} none />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <span className="field-label">{t('tx.from')} <small>({t('optional')})</small></span>
            <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.from')} none />
          </div>
          <div className="field">
            <span className="field-label">{t('tx.to')} <small>({t('optional')})</small></span>
            <WalletField wallets={wallets} value={toWalletId} onChange={setToWalletId} label={t('tx.to')} exclude={walletId} none />
            <FieldError text={form.err('to')} />
          </div>
        </>
      )}
      <RepeatField value={repeat} onChange={setRepeat} />
      <DueDateField value={next} onChange={setNext} label={state.edit ? t('due.nextDate') : t('due.firstDate')} />
      <DueDateField value={until} onChange={setUntil} label={t('due.until')} clearable error={form.err('until')} />
      <RemindField value={remind} onChange={setRemind} />
      {state.edit && (
        <label className="check-row"><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> <span>{t('due.paused')}</span></label>
      )}
      <label className="field">
        <span className="field-label">{t('due.recName')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={t('due.recNamePh')} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Sheet>
  );
}

// =====================================================================================
// Pieces of the loan / instalment purchase form (PlanForm.tsx) and page
// =====================================================================================
/** One part of a long form: a quiet card with its icon and title. */
export function FormPart({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="card form-part">
      <h3><span className="form-part-icon" aria-hidden="true">{icon}</span>{title}</h3>
      {children}
    </section>
  );
}

export type InstalmentState = 'paid' | 'late' | 'next' | 'open';
/**
 * The instalments (form and plan details), year by year: number, date, amount, state. A paid one is green all over and says
 * only "Paid", whether it was paid in the app or before it (Shahab, 0.18.5). `editing`: a pencil on those that can be changed.
 */
export function ScheduleTable({ rows, state, onRow, canOpen = () => true, editing, sub }: { rows: PlanRow[]; state: (r: PlanRow) => InstalmentState; onRow?: (r: PlanRow) => void; canOpen?: (r: PlanRow) => boolean; editing?: boolean; /** A word more about a row. */ sub?: (r: PlanRow) => string }) {
  const { t, lang, unit } = useSettings();
  const years: { y: number; rows: PlanRow[] }[] = [];
  for (const r of rows) {
    const y = isoToJalali(r.due)[0];
    if (years[years.length - 1]?.y === y) years[years.length - 1].rows.push(r);
    else years.push({ y, rows: [r] });
  }
  return (
    <section className="card sched-card">
      <table className="sched">
        <thead className="sr-only">
          <tr><th>{t('due.inst')}</th><th>{t('rp.date')}</th><th>{t('tx.amount')}</th>{editing && <th>{t('edit')}</th>}</tr>
        </thead>
        {years.map(({ y, rows: list }) => (
          <tbody key={`${y}:${list[0].n}`}>
            <tr className="sched-year"><th colSpan={editing ? 4 : 3} scope="rowgroup">{localDigits(String(y), lang)}</th></tr>
            {list.map((r) => {
              const s = state(r);
              const words = [s === 'open' ? '' : t(s === 'paid' ? 'due.paid' : s === 'late' ? 'due.overdue' : 'due.nextOne'), sub?.(r)].filter(Boolean).join(' · ');
              const open = onRow && canOpen(r) ? () => onRow(r) : undefined;
              return (
                <tr key={r.n} className={`is-${s}` + (open ? ' is-link' : '')} tabIndex={open ? 0 : undefined} onClick={open} onKeyDown={open ? (e) => e.key === 'Enter' && open() : undefined}>
                  <td className="sched-n"><span>{formatNumber(r.n, lang)}</span></td>
                  <td className="sched-date"><b>{formatJalali(r.due, lang, false, false)}</b>{words && <small>{words}</small>}</td>
                  <td className="sched-amount"><span className="num">{formatMoney(rowAmount(r), unit, lang)}</span></td>
                  {editing && <td className="sched-edit">{open && <Pencil size={16} aria-label={t('edit')} />}</td>}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </section>
  );
}

// =====================================================================================
// Cheque
// =====================================================================================
export interface ChequeSheetState {
  open: boolean;
  edit?: Cheque;
  dir?: Cheque['dir'];
}
export function ChequeSheet({ state, onClose, onSaved }: { state: ChequeSheetState; onClose: () => void; onSaved?: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople();
  const banks = wallets.filter((w) => w.type === 'bank');
  const [dir, setDir] = useState<Cheque['dir']>('out');
  const [amount, setAmount] = useState(0);
  const [due, setDue] = useState('');
  const [personId, setPersonId] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [walletId, setWalletId] = useState('');
  const [bank, setBank] = useState('');
  const [sayad, setSayad] = useState('');
  const [serial, setSerial] = useState('');
  const [issued, setIssued] = useState('');
  const [registered, setRegistered] = useState(false);
  const [remind, setRemind] = useState(3);
  const [note, setNote] = useState('');
  /** What it is for: a category, or an old debt between the two (then it has no category, and clearing it settles that debt). */
  const [settles, setSettles] = useState(false);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!state.open) return;
    const c = state.edit;
    setDir(c?.dir ?? state.dir ?? 'out');
    setAmount(c ? fromRials(c.amount, unit) : 0);
    setDue(c?.due ?? '');
    setPersonId(c?.personId ?? '');
    setCategoryId(c?.categoryId);
    setWalletId(c?.walletId ?? '');
    setBank(c?.bank ?? '');
    setSayad(c?.sayad ?? '');
    setSerial(c?.serial ?? '');
    setIssued(c?.issued ?? '');
    setRegistered(!!c?.registered);
    setRemind(c?.remind ?? 3);
    setNote(c?.note ?? '');
    setSettles(!!c?.personId && !c.categoryId);
    setMore(!!(c && (c.sayad || c.serial || c.issued || c.note)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit, state.dir]);

  const out = dir === 'out';
  // An issued one is on one of the user's own bank accounts; who has none in the app picks the bank itself.
  const onAccount = out && (banks.length > 0 || !!walletId);
  // A cheque saved before a field was required (0.34.0) can still be edited without it.
  const old = state.edit?.dir === dir ? state.edit : undefined;
  const form = useForm([state.open, state.edit, state.dir], () => [
    need(!amount, 'amount', t('tx.needAmount')),
    need(!due, 'due', t('due.needDue')),
    need(!personId && (!old || old.personId || !categoryId), 'person', t(out ? 'due.needPayee' : 'due.needDrawer')),
    need(!categoryId && !settles, 'for', t('due.needFor')),
    need(onAccount ? !walletId && (!old || old.walletId) : !bank && (!old || old.bank), 'bank', t('due.needBank')),
    need(sayad && !validSayad(sayad), 'sayad', t('due.badSayad').replace('{n}', formatNumber(16 - sayad.length, lang))),
  ]);
  // A wrong Sayad ID is never hidden behind the closed part.
  const badSayad = !!form.err('sayad');
  useEffect(() => { if (badSayad) setMore(true); }, [badSayad]);

  const submit = form.save(async () => {
    const c: Cheque = {
      ...(state.edit ?? { status: 'waiting', createdAt: Date.now() }),
      id: state.edit?.id ?? newId(),
      dir,
      amount: toRials(amount, unit),
      due,
      issued: issued || undefined,
      personId: personId || undefined,
      categoryId: settles ? undefined : categoryId,
      walletId: out ? walletId || undefined : state.edit?.walletId,
      bank: onAccount ? undefined : bank || undefined,
      sayad: sayad || undefined,
      serial: serial.trim() || undefined,
      registered: registered || undefined,
      remind,
      tags: undefined,
      note: note.trim() || undefined,
    } as Cheque;
    await saveCheque(c);
    toast({ text: t('due.chqSaved') });
    onClose();
    onSaved?.(c.id);
  });

  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={state.edit ? t('due.chqEdit') : t('due.chqNew')}
      full
      form={form}
      footer={<button type="button" className={'btn-primary is-block tone-' + (out ? 'expense' : 'income')} onClick={submit}>{t('save')}</button>}
    >
      <Segmented<Cheque['dir']>
        label={t('due.chqDir')}
        value={dir}
        onChange={(d) => { setDir(d); setCategoryId(undefined); setSettles(false); form.reset(); }}
        tone
        options={[{ value: 'out', label: t('due.chqOut'), tone: 'expense' }, { value: 'in', label: t('due.chqIn'), tone: 'income' }]}
      />
      <FormPart icon={<FileText size={18} />} title={t('due.chqBasic')}>
        <AmountInput value={amount} onChange={setAmount} tone={out ? 'expense' : 'income'} label={t('tx.amount')} error={form.err('amount')} />
        <DueDateField value={due} onChange={setDue} label={t('due.chqDue')} error={form.err('due')} />
        <div className="field">
          <span className="field-label">{t(out ? 'due.payee' : 'due.drawer')}</span>
          <PersonField people={people} value={personId} onChange={setPersonId} />
          <FieldError text={form.err('person')} />
        </div>
        <div className="field">
          <span className="field-label">{t('due.chqFor')}</span>
          {!settles && <CategoryField cats={cats} kind={out ? 'expense' : 'income'} value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />}
          {/* Not for a category but for an old debt between the two. */}
          <button type="button" className={'chip is-select chq-settles' + (settles ? ' is-on' : '')} aria-pressed={settles} onClick={() => setSettles(!settles)}><Handshake size={16} aria-hidden="true" /> {t(out ? 'due.chqSettleOut' : 'due.chqSettleIn')}</button>
          <FieldError text={form.err('for')} />
        </div>
        <div className="field">
          <span className="field-label">{t('due.chqBank')}</span>
          {onAccount
            ? <WalletField wallets={banks} value={walletId} onChange={setWalletId} label={t('due.chqBank')} />
            : <BankField label={t('due.chqBank')} placeholder={t('cmb.pick')} value={bank} onChange={setBank} first={[]} />}
          <FieldError text={form.err('bank')} />
        </div>
        <label className="check-row">
          <input type="checkbox" checked={registered} onChange={(e) => setRegistered(e.target.checked)} />
          <span>{t(out ? 'due.registeredOut' : 'due.registeredIn')}</span>
        </label>
        <RemindField value={remind} onChange={setRemind} />
      </FormPart>
      <section className={'card form-part form-more' + (more ? ' is-open' : '')}>
        <button type="button" className="form-more-head" aria-expanded={more} onClick={() => setMore(!more)}>
          <span className="form-part-icon" aria-hidden="true"><SlidersHorizontal size={18} /></span>
          <b>{t('due.chqAdvanced')}</b>
          <ChevronDown size={20} aria-hidden="true" />
        </button>
        {more && (
          <>
            <label className="field">
              <span className="field-label">{t('due.sayad')}</span>
              <input className="input num-input" inputMode="numeric" dir="ltr" value={localDigits(sayad, lang)} placeholder={localDigits('0000000000000000', lang)} onChange={(e) => setSayad(digitsOnly(e.target.value).slice(0, 16))} />
              <FieldError text={form.err('sayad')} />
            </label>
            <label className="field">
              <span className="field-label">{t('due.serial')}</span>
              <input className="input num-input" dir="ltr" value={serial} onChange={(e) => setSerial(e.target.value.slice(0, 30))} />
            </label>
            <DueDateField value={issued} onChange={setIssued} label={t('due.issued')} clearable quiet />
            <label className="field">
              <span className="field-label">{t('tx.note')}</span>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </>
        )}
      </section>
    </Sheet>
  );
}
