/**
 * Forms of Part 3: a repeating item, a loan / instalment purchase, a cheque — and the small fields they share
 * (repeat, due date, reminder, record-by-itself or ask).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bell, CalendarDays, ChevronDown, ChevronUp, Landmark, Pencil, Plus, ShoppingBag, Trash2, Wallet as WalletIcon, X } from 'lucide-react';
import { db, isMoney, newId, type Cheque, type Entry, type Plan, type PlanRow, type Recurring, type Repeat } from '../lib/db';
import { addRepeat, buildSchedule, changeRow, firstFromNext, openPlan, paidRows, reschedule, rowAmount, runAuto, settledRows, updatePlan, validSayad } from '../lib/due';
import { bankNamed, instalmentLabel, lenderName, namedByLender, planName } from '../lib/due-text';
import { isoToJalali, todayISO } from '../lib/jalali';
import { digitsOnly, formatNumber, fromRials, localDigits, parseDecimal, toRials } from '../lib/money';
import { exactMoney, unitLabel } from '../lib/format';
import { useSettings, type Unit } from '../lib/settings';
import { categoryPath, useCategories, useEntries, usePeople, useWallets } from '../lib/store';
import { FieldError, need, useForm } from './Form';
import { AmountInput, CategoryField, formatJalali, JalaliCalendar, PersonField } from './Inputs';
import { BankField, PickField, WalletField } from './PickField';
import { BigAmount, Segmented, Sheet, useToast } from './ui';

// =====================================================================================
// Small shared fields
// =====================================================================================
/** A date button that opens the Jalali calendar (any date, past or future). */
export function DueDateField({ value, onChange, label, clearable, error }: { value: string; onChange: (iso: string) => void; label: string; clearable?: boolean; error?: string }) {
  const { t, lang } = useSettings();
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <span className="field-label">{label}{clearable && <small> ({t('optional')})</small>}</span>
      <div className="due-date">
        <button type="button" className={'when-btn' + (value ? '' : ' is-empty')} onClick={() => setOpen(true)}>
          <CalendarDays size={18} className="muted" />
          <span>{value ? formatJalali(value, lang, true) : t('pickDate')}</span>
        </button>
        {clearable && value && (
          <button type="button" className="icon-btn" onClick={() => onChange('')} aria-label={t('due.clearDate')} title={t('due.clearDate')}><X size={18} /></button>
        )}
      </div>
      <FieldError text={error} />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <JalaliCalendar value={value || todayISO()} onPick={(iso) => { onChange(iso); setOpen(false); }} />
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
export function RemindField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const { t, lang } = useSettings();
  return (
    <div className="field">
      <span className="field-label">{t('due.remind')}</span>
      <div className="chips" role="radiogroup" aria-label={t('due.remind')}>
        {REMIND_DAYS.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={value === d} className={'chip is-select' + (value === d ? ' is-on' : '')} onClick={() => onChange(d)}>
            {d === 0 ? t('due.remindSameDay') : t('due.remindDays').replace('{n}', formatNumber(d, lang))}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Record by itself on the due date, or ask first. */
export function AutoField({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const { t } = useSettings();
  return (
    <div className="field">
      <span className="field-label">{t('due.mode')}</span>
      <Segmented<'auto' | 'ask'>
        label={t('due.mode')}
        value={value ? 'auto' : 'ask'}
        onChange={(v) => onChange(v === 'auto')}
        options={[{ value: 'ask', label: t('due.modeAsk') }, { value: 'auto', label: t('due.modeAuto') }]}
      />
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
  const [auto, setAuto] = useState(false);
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
    setAuto(r?.auto ?? false);
    setRemind(r?.remind ?? 1);
    setPaused(!!r?.paused);
    setNote(r?.note ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit]);

  const move = kind === 'transfer';
  const form = useForm([state.open, state.edit], () => [
    need(!amount, 'amount', t('tx.needAmount')),
    need(!move && !categoryId, 'category', t('tx.needCategory')),
    need(!walletId, 'wallet', t(move ? 'tx.needFromWallet' : kind === 'income' ? 'tx.needToWalletIn' : 'tx.needWallet')),
    need(move && !toWalletId, 'to', t(wallets.filter(isMoney).length < 2 ? 'tx.needTwoWallets' : 'tx.needToWallet')),
    need(move && !!toWalletId && toWalletId === walletId, 'to', t('tx.sameWallet')),
    need(until && until < next, 'until', t('due.untilBefore')),
  ]);

  const submit = form.save(async () => {
    const rec: Recurring = {
      id: state.edit?.id ?? newId(),
      kind,
      amount: toRials(amount, unit),
      walletId,
      toWalletId: kind === 'transfer' ? toWalletId : undefined,
      categoryId: kind === 'transfer' ? undefined : categoryId,
      repeat: { ...repeat, n: repeat.n || 1, day: repeat.unit === 'month' || repeat.unit === 'year' ? isoToJalali(next)[2] : undefined },
      next,
      until: until || undefined,
      auto,
      remind,
      paused: paused || undefined,
      tags: undefined,
      note: note.trim() || undefined,
      createdAt: state.edit?.createdAt ?? Date.now(),
    };
    await db.recurring.put(rec);
    const made = await runAuto((n, of) => instalmentLabel(n, of, t, lang));
    toast({ text: made ? t('due.savedAuto').replace('{n}', formatNumber(made, lang)) : t('due.saved') });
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
            <span className="field-label">{kind === 'expense' ? t('tx.walletExpense') : t('tx.walletIncome')}</span>
            <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.walletExpense')} />
            <FieldError text={form.err('wallet')} />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <span className="field-label">{t('tx.from')}</span>
            <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.from')} />
            <FieldError text={form.err('wallet')} />
          </div>
          <div className="field">
            <span className="field-label">{t('tx.to')}</span>
            <WalletField wallets={wallets} value={toWalletId} onChange={setToWalletId} label={t('tx.to')} exclude={walletId} />
            <FieldError text={form.err('to')} />
          </div>
        </>
      )}
      <RepeatField value={repeat} onChange={setRepeat} />
      <DueDateField value={next} onChange={setNext} label={state.edit ? t('due.nextDate') : t('due.firstDate')} />
      <DueDateField value={until} onChange={setUntil} label={t('due.until')} clearable error={form.err('until')} />
      <AutoField value={auto} onChange={setAuto} />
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
// Loan taken / bought in instalments
// =====================================================================================
export interface PlanSheetState {
  open: boolean;
  edit?: Plan;
}
type How = 'rate' | 'amount';
/** Keeps a typed percentage as plain digits with at most one dot (Persian digits and ٫ accepted). */
const cleanRate = (v: string) => {
  const s = v.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٫,/]/g, '.').replace(/[^\d.]/g, '');
  const [a, ...b] = s.split('.');
  return (b.length ? `${a}.${b.join('')}` : a).slice(0, 6);
};

export function PlanSheet({ state, onClose }: { state: PlanSheetState; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople(true);
  const entries = useEntries();
  const u = unitLabel(unit, lang);
  const fmt = (r: number) => exactMoney(r, unit, lang);
  const edit = state.edit;

  const [kind, setKind] = useState<Plan['kind']>('loan');
  const [name, setName] = useState('');
  /** Who gave the loan: a bank, or 'other' (then its name). Buying: only the seller's name. */
  const [bank, setBank] = useState('');
  const [lender, setLender] = useState('');
  const [principal, setPrincipal] = useState(0); // loan amount, or price for purchases (display unit)
  const [down, setDown] = useState(0);
  const [feeOpen, setFeeOpen] = useState(false);
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [start, setStart] = useState<'new' | 'old'>('new');
  const [paidBefore, setPaidBefore] = useState(0);
  const [walletId, setWalletId] = useState('');
  const [downWalletId, setDownWalletId] = useState('');
  const [count, setCount] = useState(12);
  const [first, setFirst] = useState('');
  const [how, setHow] = useState<How>('rate');
  const [rate, setRate] = useState('');
  const [inst, setInst] = useState(0);
  const [auto, setAuto] = useState(false);
  const [remind, setRemind] = useState(3);
  const [note, setNote] = useState('');
  const [showAll, setShowAll] = useState(false);
  /** Editing: where and when the loan came in / the down payment was paid. */
  const [receiveWalletId, setReceiveWalletId] = useState('');
  const [startDate, setStartDate] = useState('');
  /** Single instalments with another date or amount. */
  const [changed, setChanged] = useState<Map<number, { due: string; amount: number }>>(new Map());
  const [row, setRow] = useState<PlanRow | null>(null);

  useEffect(() => {
    if (!state.open) return;
    setShowAll(!!edit);
    setChanged(new Map());
    setRow(null);
    setFeeOpen(false);
    if (edit) {
      const f = planForm(edit, entries, unit);
      setKind(edit.kind);
      setName(namedByLender(edit) ? '' : edit.name);
      const who = lenderName(edit, { people: new Map(people.map((p) => [p.id, p])), lang });
      const isBank = edit.kind === 'loan' ? edit.bank ?? bankNamed(who) : undefined;
      setBank(isBank ?? (edit.kind === 'loan' && who ? 'other' : ''));
      setLender(isBank ? '' : who);
      setPrincipal(f.principal);
      setDown(f.down);
      setCategoryId(edit.categoryId);
      setStart(f.start);
      setPaidBefore(f.pre);
      setWalletId(edit.walletId);
      setDownWalletId(f.downWalletId);
      setReceiveWalletId(f.receiveWalletId);
      setStartDate(f.startDate);
      setCount(edit.rows.length);
      setFirst(f.next);
      setHow(f.how);
      setRate(f.rate);
      setInst(f.inst);
      setAuto(edit.auto);
      setRemind(edit.remind);
      setNote(edit.note ?? '');
      return;
    }
    const today = todayISO();
    setKind('loan');
    setName('');
    setBank('');
    setLender('');
    setPrincipal(0);
    setDown(0);
    setCategoryId(undefined);
    setStart('new');
    setPaidBefore(0);
    setWalletId(''); // Ali (0.10.4): no account chosen by default
    setDownWalletId('');
    setCount(12);
    setFirst(addRepeat(today, { unit: 'month', n: 1 }));
    setHow('rate');
    setRate('23'); // Shahab: loans are worked out at 23% a year by default
    setInst(0);
    setAuto(false);
    setRemind(3);
    setNote('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, edit]);

  const financed = kind === 'purchase' ? Math.max(0, principal - down) : principal;
  const rateNum = parseDecimal(rate);
  // New: the picked date is the first instalment. From before: the picked date is the NEXT instalment, and the
  // first one is worked out from how many were already paid (Shahab, 0.8.4).
  const k = start === 'old' ? Math.min(paidBefore, Math.max(0, count - 1)) : 0;
  const firstDue = first ? firstFromNext(first, k) : '';
  // Editing: the paid instalments stay as they are; the others are worked out again only when something about them changed.
  const was = useMemo(() => (edit && state.open ? planForm(edit, entries, unit) : undefined), [edit, state.open, entries, unit]);
  const settled = useMemo(() => (edit ? settledRows(edit, entries, k) : new Set<number>()), [edit, entries, k]);
  const debt = was && was.kind === kind && was.financed === financed ? edit!.principal : toRials(financed, unit);
  const sameRows = !!was && was.kind === kind && was.financed === financed && was.pre === k && edit!.rows.length === count && was.next === first && was.how === how && (how === 'rate' ? parseDecimal(was.rate) === rateNum : was.inst === inst);
  const base: PlanRow[] = useMemo(() => {
    if (sameRows) return edit!.rows;
    if (!financed || !count || !firstDue) return [];
    const o = { principal: debt, count, rate: how === 'rate' && rateNum > 0 ? rateNum : undefined, amount: how === 'amount' && inst ? toRials(inst, unit) : undefined };
    if (edit) return Math.max(0, ...settled) > count ? [] : reschedule(edit, entries, { ...o, next: first, pre: k });
    return buildSchedule({ ...o, first: firstDue }).map((r) => (r.n <= k ? { ...r, pre: true } : r));
  }, [sameRows, edit, entries, settled, financed, debt, count, first, firstDue, how, rateNum, inst, unit, k]);
  const isOpen = (r: PlanRow) => !r.pre && !settled.has(r.n);
  const rows = useMemo(() => base.map((r) => (changed.has(r.n) && !r.pre && !settled.has(r.n) ? changeRow(r, changed.get(r.n)!) : r)), [base, changed, settled]);
  const totalPay = rows.reduce((s, r) => s + rowAmount(r), 0);
  const totalInterest = rows.reduce((s, r) => s + r.interest, 0);
  const paid = useMemo(() => (edit ? paidRows(edit, entries) : new Map()), [edit, entries]);

  const buying = kind === 'purchase';
  /** Whose loan it is, or who sold it, as it is saved. */
  const who: Pick<Plan, 'bank' | 'lender'> = { bank: !buying && bank !== 'other' ? bank || undefined : undefined, lender: buying || bank === 'other' ? lender.trim() || undefined : undefined };
  /** A loan saved before its bank was required (0.18.5) can still be edited without one. */
  const noBank = !!edit && edit.kind === 'loan' && !lenderName(edit, { people: new Map(people.map((p) => [p.id, p])), lang });
  const form = useForm([state.open, edit], () => {
    const last = Math.max(0, ...settled);
    const left = debt - rows.filter((r) => !isOpen(r)).reduce((s, r) => s + r.principal, 0);
    const downBad = buying && principal > 0 && down >= principal;
    const countBad = !count || last > count;
    return [
      need(!principal, 'principal', t('tx.needAmount')),
      need(!buying && !bank && !noBank, 'bank', t('due.needBank')),
      need(!buying && bank === 'other' && !lender.trim(), 'lender', t('due.needLender')),
      need((buying || (!bank && noBank)) && !name.trim(), 'name', t('due.needName')),
      need(buying && !categoryId, 'category', t('tx.needCategory')),
      need(downBad, 'down', t('due.downTooBig')),
      need(edit && start === 'new' && !buying && !receiveWalletId, 'receive', t('tx.needToWalletIn')),
      need(start === 'new' && buying && down > 0 && !downWalletId, 'downWallet', t('due.needDownWallet')),
      need(!walletId, 'wallet', t(!edit && start === 'new' && !buying ? 'tx.needToWalletIn' : 'tx.needWallet')),
      need(!count, 'count', t('due.needCount')),
      need(count && last > count, 'count', t('due.countBelowPaid').replace('{n}', formatNumber(last, lang))),
      need(!first, 'first', t('due.needFirst')),
      need(how === 'amount' && !inst, 'inst', t('due.needInst')),
      need(!sameRows && how === 'amount' && inst && rows.length && toRials(inst, unit) * rows.filter(isOpen).length < left, 'inst', t('due.instTooSmall')),
      // Nothing above explains it: no schedule could be made.
      need(principal && !downBad && !countBad && first && !rows.length, 'count', t('due.needCount')),
    ];
  });

  const submit = form.save(async () => {
    /** A typed amount in rials; the saved one when it wasn't touched (rials below a toman stay). */
    const keep = (v: number, old?: number) => (old !== undefined && fromRials(old, unit) === v ? old : toRials(v, unit));
    const plan: Plan = {
      id: edit?.id ?? newId(),
      kind,
      name: planName(name, who, lang),
      ...who,
      walletId,
      principal: debt,
      price: kind === 'purchase' ? keep(principal, edit?.price) : undefined,
      down: kind === 'purchase' && down ? keep(down, edit?.down) : undefined,
      fee: kind === 'loan' && start === 'new' && down ? keep(down, edit?.fee) : undefined,
      categoryId: kind === 'purchase' ? categoryId : undefined,
      rate: how === 'rate' && rateNum > 0 ? rateNum : undefined,
      interestCategory: edit?.interestCategory ?? 'loans.interest',
      rows,
      auto,
      remind,
      tags: undefined,
      note: note.trim() || undefined,
      createdAt: edit?.createdAt ?? Date.now(),
      ...(edit?.pendingStart ? { pendingStart: edit.pendingStart } : {}),
    };
    const label = start === 'old' ? t('due.openingLabel') : kind === 'loan' ? t('due.loanReceived') : t('due.downPaid');
    if (edit && was) {
      // The entries that opened the plan follow only when something about them was changed.
      const moved = was.kind !== kind || was.start !== start || was.principal !== principal || was.down !== down || was.startDate !== startDate || was.receiveWalletId !== receiveWalletId || was.downWalletId !== downWalletId || (kind === 'purchase' && edit.categoryId !== categoryId);
      await updatePlan(edit, plan, moved ? { start, date: startDate || todayISO(), receiveWalletId, downWalletId, label, feeLabel: t('due.loanFee') } : undefined);
    } else {
      await db.plans.put(plan);
      // Just received / bought: the money moved today. From before: nothing is recorded (openPlan).
      await openPlan(plan, { start, date: todayISO(), downWalletId, label, feeLabel: t('due.loanFee') });
    }
    const made = await runAuto((n, of) => instalmentLabel(n, of, t, lang));
    toast({ text: made ? t('due.savedAuto').replace('{n}', formatNumber(made, lang)) : edit ? t('due.saved') : t('due.planSaved') });
    onClose();
  });

  const num = (v: number, set: (n: number) => void, label: string, max = 600) => (
    <input className="input num-input" inputMode="numeric" aria-label={label} placeholder={localDigits('0', lang)} value={v ? localDigits(String(v), lang) : ''} onChange={(e) => set(Math.min(max, Number(digitsOnly(e.target.value)) || 0))} />
  );

  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={edit ? t('due.planEdit') : t('due.planNew')}
      full
      form={form}
      footer={<button type="button" className="btn-primary is-block tone-expense" onClick={submit}>{t('save')}</button>}
    >
      <div className="op-grid is-compact" role="radiogroup" aria-label={t('due.planKind')}>
        {(['loan', 'purchase'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={'op-tile is-expense' + (kind === k ? ' is-on' : '')} onClick={() => { setKind(k); form.reset(); }}>
            <span className="choice-icon">{k === 'loan' ? <Landmark size={18} /> : <ShoppingBag size={18} />}</span>
            <strong>{t(k === 'loan' ? 'due.kindLoan' : 'due.kindPurchase')}</strong>
          </button>
        ))}
      </div>

      <div className="field">
        <span className="field-label">{t(buying ? 'due.price' : 'due.loanAmount')}</span>
        <AmountInput value={principal} onChange={setPrincipal} tone={buying ? 'expense' : 'income'} label={t(buying ? 'due.price' : 'due.loanAmount')} error={form.err('principal')} />
      </div>

      <FormPart icon={buying ? <ShoppingBag size={18} /> : <Landmark size={18} />} title={t(buying ? 'due.secBuy' : 'due.secLoan')}>
        {/* The lender is only to show (0.15.0, Ali), never a person in "Debts and credits". Its bank is required (Shahab, 0.18.5). */}
        {!buying && (
          <div className="field">
            <span className="field-label">{t('due.lender')}</span>
            <BankField label={t('due.lender')} placeholder={t('cmb.pick')} value={bank} onChange={setBank} first={{ id: 'other', name: t('due.lenderOther') }} />
            <FieldError text={form.err('bank')} />
          </div>
        )}
        {!buying && bank === 'other' && (
          <label className="field">
            <span className="field-label">{t('due.lenderName')}</span>
            <input className="input" value={lender} placeholder={t('due.lenderPh')} onChange={(e) => setLender(e.target.value)} />
            <FieldError text={form.err('lender')} />
          </label>
        )}
        <label className="field">
          <span className="field-label">{t(buying ? 'due.planName' : 'due.loanName')}{!buying && <small> ({t('optional')})</small>}</span>
          <input className="input" value={name} placeholder={buying ? t('due.planNamePhBuy') : planName('', who, lang) || t('due.planNamePhLoan')} onChange={(e) => setName(e.target.value)} />
          <FieldError text={form.err('name')} />
        </label>
        {buying && (
          <>
            <div className="field">
              <span className="field-label">{t('due.buyCategory')}</span>
              <CategoryField cats={cats} kind="expense" value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
              <FieldError text={form.err('category')} />
            </div>
            <label className="field">
              <span className="field-label">{t('due.seller')} <small>({t('optional')})</small></span>
              <input className="input" value={lender} placeholder={t('due.sellerPh')} onChange={(e) => setLender(e.target.value)} />
            </label>
          </>
        )}
      </FormPart>

      <FormPart icon={<WalletIcon size={18} />} title={t('due.secMoney')}>
        <Segmented<'new' | 'old'>
          label={t('due.startWhen')}
          value={start}
          onChange={setStart}
          options={[{ value: 'new', label: t(buying ? 'due.startNewBuy' : 'due.startNewLoan') }, { value: 'old', label: t('due.startOld') }]}
        />
        {edit && start === 'new' && (!buying || down > 0) && <DueDateField value={startDate} onChange={setStartDate} label={t(buying ? 'due.boughtOn' : 'due.receivedOn')} />}
        {edit && start === 'new' && !buying && (
          <div className="field">
            <span className="field-label">{t('due.loanTo')}</span>
            <WalletField wallets={wallets} value={receiveWalletId} onChange={setReceiveWalletId} label={t('due.loanTo')} />
            <FieldError text={form.err('receive')} />
          </div>
        )}
        <div className="field">
          <span className="field-label">{t(!edit && start === 'new' && !buying ? 'due.walletLoan' : 'due.walletPay')}</span>
          <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('due.walletPay')} />
          <FieldError text={form.err('wallet')} />
        </div>
        {/* Loans: most have no fee, so its box opens with a tap. */}
        {!buying && start === 'new' && !down && !feeOpen && <button type="button" className="link-btn plan-more" onClick={() => setFeeOpen(true)}><Plus size={16} /> {t('due.loanFee')}</button>}
        {(buying || (start === 'new' && (down > 0 || feeOpen))) && (
          <div className="field">
            <span className="field-label">{t(buying ? 'due.down' : 'due.loanFee')} <small>({t('optional')})</small></span>
            <AmountInput value={down} onChange={setDown} tone="expense" label={t(buying ? 'due.down' : 'due.loanFee')} big={false} error={form.err('down')} />
          </div>
        )}
        {start === 'new' && buying && down > 0 && (
          <div className="field">
            <span className="field-label">{t('due.downFrom')}</span>
            <WalletField wallets={wallets} value={downWalletId} onChange={setDownWalletId} label={t('due.downFrom')} />
            <FieldError text={form.err('downWallet')} />
          </div>
        )}
      </FormPart>

      <FormPart icon={<CalendarDays size={18} />} title={t('due.schedule')}>
        <div className="field">
          <span className="field-label">{t('due.count')}</span>
          <div className="count-row">
            {num(count, setCount, t('due.count'))}
            {[12, 24, 36, 60].map((n) => (
              <button key={n} type="button" className={'chip is-select' + (count === n ? ' is-on' : '')} aria-pressed={count === n} onClick={() => setCount(n)}>{formatNumber(n, lang)}</button>
            ))}
          </div>
          <FieldError text={form.err('count')} />
        </div>
        {start === 'old' && (
          <label className="field">
            <span className="field-label">{t('due.paidBefore')}</span>
            {num(paidBefore, setPaidBefore, t('due.paidBefore'), count)}
          </label>
        )}
        <DueDateField value={first} onChange={setFirst} label={start === 'old' || settled.size > 0 ? t('due.nextInst') : t('due.firstInst')} error={form.err('first')} />
        {!edit && start === 'old' && firstDue && count > 0 && <p className="hint">{t('due.startedOn').replace('{d}', formatJalali(firstDue, lang)).replace('{n}', formatNumber(count - k, lang))}</p>}
        <div className="field">
          <span className="field-label">{t('due.how')}</span>
          <Segmented<How> label={t('due.how')} value={how} onChange={setHow} options={[{ value: 'rate', label: t('due.howRate') }, { value: 'amount', label: t('due.howAmount') }]} />
        </div>
        {how === 'rate' ? (
          <label className="field">
            <span className="field-label">{t('due.rate')}</span>
            <span className="rate-row">
              <input className="input num-input" inputMode="decimal" value={localDigits(rate, lang)} placeholder={localDigits('23', lang)} onChange={(e) => setRate(cleanRate(e.target.value))} />
              <span>{t('due.ratePct')}</span>
            </span>
          </label>
        ) : (
          <div className="field">
            <span className="field-label">{t('due.instAmount')}</span>
            <AmountInput value={inst} onChange={setInst} tone="expense" label={t('due.instAmount')} big={false} error={form.err('inst')} />
          </div>
        )}
      </FormPart>

      {rows.length > 0 && (
        <section className="card hero plan-result" aria-label={t('due.schedule')}>
          <p className="muted small">{t('due.eachInst')}</p>
          <BigAmount value={fmt(rowAmount(rows.find(isOpen) ?? rows[0]))} unit={u} tone="is-out" />
          {/* How much of what is paid back is the debt itself, and how much interest. */}
          <span className="plan-split" aria-hidden="true"><span style={{ flexGrow: totalPay - totalInterest }} /><span className="is-interest" style={{ flexGrow: totalInterest }} /></span>
          <dl className="facts">
            <div><dt><i className="key-dot" />{t('due.principal')}</dt><dd className="num">{fmt(totalPay - totalInterest)}</dd></div>
            <div><dt><i className="key-dot is-interest" />{t('due.totalInterest')}</dt><dd className="num is-out">{fmt(totalInterest)}</dd></div>
            <div><dt>{t('due.totalPay')}</dt><dd className="num">{fmt(totalPay)}</dd></div>
            <div><dt>{t('due.lastInst')}</dt><dd>{formatJalali(rows[rows.length - 1].due, lang)}</dd></div>
          </dl>
          <button type="button" className="btn-ghost is-block" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? <ChevronUp size={18} /> : <ChevronDown size={18} />} {showAll ? t('due.hideSchedule') : t('due.showSchedule')}</button>
        </section>
      )}
      {rows.length > 0 && showAll && <ScheduleTable rows={rows} canOpen={isOpen} onRow={setRow} editing state={(r) => (r.pre || paid.has(r.n) ? 'paid' : 'open')} />}

      <FormPart icon={<Bell size={18} />} title={t('due.secRemind')}>
        <AutoField value={auto} onChange={setAuto} />
        <RemindField value={remind} onChange={setRemind} />
        <label className="field">
          <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </FormPart>
      <InstalmentSheet row={row} of={rows.length} onClose={() => setRow(null)} onSave={(n, v) => { setChanged(new Map(changed).set(n, v)); setRow(null); }} />
    </Sheet>
  );
}

const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** What the form shows for a saved plan. */
function planForm(p: Plan, entries: Entry[], unit: Unit) {
  const of = (act: string) => entries.find((e) => e.src?.kind === 'plan' && e.src.id === p.id && e.src.act === act);
  const walletOf = (e?: Entry) => (e?.meta.form === 'simple' ? e.meta.walletId : undefined);
  const pre = p.rows.filter((r) => r.pre).length;
  const received = of('start');
  const downEntry = of('down');
  const paid = paidRows(p, entries);
  const open = p.rows.filter((r) => !r.pre && !paid.has(r.n));
  const last = p.rows[p.rows.length - 1];
  const start: 'new' | 'old' = received || downEntry || p.pendingStart || p.fee || (p.kind === 'purchase' && !pre) ? 'new' : 'old';
  const how: How = p.rate ? 'rate' : 'amount';
  return {
    kind: p.kind, start, pre, how,
    principal: fromRials(p.kind === 'purchase' ? p.price ?? p.principal + (p.down ?? 0) : p.principal, unit),
    financed: p.kind === 'purchase' ? Math.max(0, fromRials(p.price ?? p.principal + (p.down ?? 0), unit) - fromRials(p.down ?? 0, unit)) : fromRials(p.principal, unit),
    down: fromRials((p.kind === 'purchase' ? p.down : p.fee) ?? 0, unit),
    next: open[0]?.due ?? (last ? addRepeat(last.due, { unit: 'month', n: 1 }) : ''),
    rate: p.rate ? String(p.rate) : '',
    inst: fromRials(open[0] || last ? rowAmount(open[0] ?? last) : 0, unit),
    startDate: received?.date ?? downEntry?.date ?? p.pendingStart?.date ?? dayOf(p.createdAt),
    receiveWalletId: walletOf(received) ?? p.walletId,
    downWalletId: walletOf(downEntry) ?? p.pendingStart?.downWalletId ?? '',
  };
}

/** One instalment's own date and amount. */
function InstalmentSheet({ row, of, onClose, onSave }: { row: PlanRow | null; of: number; onClose: () => void; onSave: (n: number, v: { due: string; amount: number }) => void }) {
  const { t, lang, unit } = useSettings();
  const [due, setDue] = useState('');
  const [amount, setAmount] = useState(0);
  useEffect(() => {
    if (!row) return;
    setDue(row.due);
    setAmount(fromRials(rowAmount(row), unit));
  }, [row, unit]);
  const form = useForm([row], () => [need(!amount, 'amount', t('tx.needAmount'))]);
  return (
    <Sheet
      form={form}
      open={!!row}
      onClose={onClose}
      title={row ? instalmentLabel(row.n, of, t, lang) : ''}
      footer={<button type="button" className="btn-primary is-block tone-expense" onClick={form.save(() => row && onSave(row.n, { due, amount: fromRials(rowAmount(row), unit) === amount ? rowAmount(row) : toRials(amount, unit) }))}>{t('save')}</button>}
    >
      <DueDateField value={due} onChange={setDue} label={t('due.dueDate')} />
      <div className="field">
        <span className="field-label">{t('due.instAmount')}</span>
        <AmountInput value={amount} onChange={setAmount} tone="expense" label={t('due.instAmount')} big={false} error={form.err('amount')} />
      </div>
    </Sheet>
  );
}

/** One part of a long form: a quiet card with its icon and title. */
function FormPart({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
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
export function ScheduleTable({ rows, state, onRow, canOpen = () => true, editing }: { rows: PlanRow[]; state: (r: PlanRow) => InstalmentState; onRow?: (r: PlanRow) => void; canOpen?: (r: PlanRow) => boolean; editing?: boolean }) {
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
              const open = onRow && canOpen(r) ? () => onRow(r) : undefined;
              return (
                <tr key={r.n} className={`is-${s}` + (open ? ' is-link' : '')} tabIndex={open ? 0 : undefined} onClick={open} onKeyDown={open ? (e) => e.key === 'Enter' && open() : undefined}>
                  <td className="sched-n"><span>{formatNumber(r.n, lang)}</span></td>
                  <td className="sched-date"><b>{formatJalali(r.due, lang, false, false)}</b>{s !== 'open' && <small>{t(s === 'paid' ? 'due.paid' : s === 'late' ? 'due.overdue' : 'due.nextOne')}</small>}</td>
                  <td className="sched-amount"><span className="num">{exactMoney(rowAmount(r), unit, lang)}</span></td>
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
  const [due, setDue] = useState(todayISO());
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

  useEffect(() => {
    if (!state.open) return;
    const c = state.edit;
    setDir(c?.dir ?? state.dir ?? 'out');
    setAmount(c ? fromRials(c.amount, unit) : 0);
    setDue(c?.due ?? todayISO());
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit, state.dir]);

  const form = useForm([state.open, state.edit, state.dir], () => [
    need(!amount, 'amount', t('tx.needAmount')),
    need(dir === 'in' && !personId, 'person', t('due.needDrawer')),
    need(dir === 'out' && !personId && !categoryId, 'person', t('due.needPayee')),
    need(sayad && !validSayad(sayad), 'sayad', t('due.badSayad').replace('{n}', formatNumber(16 - sayad.length, lang))),
  ]);

  const submit = form.save(async () => {
    const c: Cheque = {
      ...(state.edit ?? { status: 'waiting', createdAt: Date.now() }),
      id: state.edit?.id ?? newId(),
      dir,
      amount: toRials(amount, unit),
      due,
      issued: issued || undefined,
      personId: personId || undefined,
      categoryId,
      walletId: dir === 'out' ? walletId || undefined : state.edit?.walletId,
      bank: dir === 'in' ? bank || undefined : undefined,
      sayad: sayad || undefined,
      serial: serial.trim() || undefined,
      registered: registered || undefined,
      remind,
      tags: undefined,
      note: note.trim() || undefined,
    } as Cheque;
    await db.cheques.put(c);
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
      footer={<button type="button" className={'btn-primary is-block tone-' + (dir === 'out' ? 'expense' : 'income')} onClick={submit}>{t('save')}</button>}
    >
      <Segmented<Cheque['dir']>
        label={t('due.chqDir')}
        value={dir}
        onChange={(d) => { setDir(d); setCategoryId(undefined); form.reset(); }}
        tone
        options={[{ value: 'out', label: t('due.chqOut'), tone: 'expense' }, { value: 'in', label: t('due.chqIn'), tone: 'income' }]}
      />
      {state.edit && state.edit.status !== 'waiting' && <p className="hint is-warn">{t('due.chqEditDone')}</p>}
      <AmountInput value={amount} onChange={setAmount} tone={dir === 'out' ? 'expense' : 'income'} label={t('tx.amount')} error={form.err('amount')} />
      <DueDateField value={due} onChange={setDue} label={t('due.chqDue')} />
      <div className="field">
        <span className="field-label">{dir === 'out' ? t('due.payee') : t('due.drawer')}{dir === 'out' && <small> ({t('optional')})</small>}</span>
        <PersonField people={people} value={personId} onChange={setPersonId} />
        <FieldError text={form.err('person')} />
      </div>
      <div className="field">
        <span className="field-label">{dir === 'out' ? t('due.chqFor') : t('due.chqForIn')} <small>({t('optional')})</small></span>
        <CategoryField cats={cats} kind={dir === 'out' ? 'expense' : 'income'} value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
        {categoryId && <button type="button" className="link-btn" onClick={() => setCategoryId(undefined)}>{t('due.clearCategory')}</button>}
      </div>
      {dir === 'out' ? (
        <div className="field">
          <span className="field-label">{t('due.chqAccount')} <small>({t('optional')})</small></span>
          {banks.length ? <WalletField wallets={banks} value={walletId} onChange={setWalletId} label={t('due.chqAccount')} /> : <p className="hint">{t('due.noBankAccount')}</p>}
        </div>
      ) : (
        <div className="field">
          <span className="field-label">{t('due.chqBank')} <small>({t('optional')})</small></span>
          <BankField label={t('due.chqBank')} placeholder="—" value={bank} onChange={setBank} first={{ id: '', name: '—' }} />
        </div>
      )}
      <label className="field">
        <span className="field-label">{t('due.sayad')} <small>({t('optional')})</small></span>
        <input className="input num-input" inputMode="numeric" dir="ltr" value={localDigits(sayad, lang)} placeholder={localDigits('0000000000000000', lang)} onChange={(e) => setSayad(digitsOnly(e.target.value).slice(0, 16))} />
        <FieldError text={form.err('sayad')} />
      </label>
      <label className="check-row">
        <input type="checkbox" checked={registered} onChange={(e) => setRegistered(e.target.checked)} />
        <span>{dir === 'out' ? t('due.registeredOut') : t('due.registeredIn')}</span>
      </label>
      <div className="range-row">
        <label className="field">
          <span className="field-label">{t('due.serial')} <small>({t('optional')})</small></span>
          <input className="input num-input" dir="ltr" value={serial} onChange={(e) => setSerial(e.target.value.slice(0, 30))} />
        </label>
        <span />
      </div>
      <DueDateField value={issued} onChange={setIssued} label={t('due.issued')} clearable />
      <RemindField value={remind} onChange={setRemind} />
      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Sheet>
  );
}
