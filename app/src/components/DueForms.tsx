/**
 * Forms of Part 3: a repeating item, a loan / instalment purchase, a cheque — and the small fields they share
 * (repeat, due date, reminder, record-by-itself or ask).
 */
import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Landmark, ShoppingBag, Trash2, X } from 'lucide-react';
import { BANKS, defaultBankName } from '../data/banks';
import { db, newId, type Cheque, type Plan, type PlanRow, type Recurring, type Repeat } from '../lib/db';
import { addRepeat, buildSchedule, rowAmount, runAuto, openPlan, validSayad } from '../lib/due';
import { instalmentLabel } from '../lib/due-text';
import { isoToJalali, todayISO } from '../lib/jalali';
import { digitsOnly, formatNumber, fromRials, localDigits, parseDecimal, toRials } from '../lib/money';
import { formatMoney, unitLabel } from '../lib/format';
import { useSettings } from '../lib/settings';
import { categoryPath, savePerson, useCategories, usePeople, useWallets } from '../lib/store';
import { AmountInput, CategoryField, formatJalali, JalaliCalendar, PersonField, WalletChips } from './Inputs';
import { TagFields } from './TagFields';
import { Segmented, Sheet, useToast } from './ui';

// =====================================================================================
// Small shared fields
// =====================================================================================
/** A date button that opens the Jalali calendar (any date, past or future). */
export function DueDateField({ value, onChange, label, clearable }: { value: string; onChange: (iso: string) => void; label: string; clearable?: boolean }) {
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
        <select className="input" value={value.unit} aria-label={t('due.repeat')} onChange={(e) => onChange({ ...value, unit: e.target.value as Repeat['unit'] })}>
          <option value="day">{t('due.unit.day')}</option>
          <option value="week">{t('due.unit.week')}</option>
          <option value="month">{t('due.unit.month')}</option>
          <option value="year">{t('due.unit.year')}</option>
        </select>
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
      <p className="hint">{value ? t('due.modeAutoHint') : t('due.modeAskHint')}</p>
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
  const money = wallets.filter((w) => w.type !== 'digital');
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
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!state.open) return;
    const r = state.edit;
    setError('');
    setKind(r?.kind ?? 'expense');
    setAmount(r ? fromRials(r.amount, unit) : 0);
    setWalletId(r?.walletId ?? money[0]?.id ?? 'cash');
    setToWalletId(r?.toWalletId ?? money[1]?.id ?? '');
    setCategoryId(r?.categoryId);
    setRepeat(r?.repeat ?? { unit: 'month', n: 1 });
    setNext(r?.next ?? todayISO());
    setUntil(r?.until ?? '');
    setAuto(r?.auto ?? false);
    setRemind(r?.remind ?? 1);
    setPaused(!!r?.paused);
    setTags(r?.tags ?? []);
    setNote(r?.note ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit]);

  const submit = async () => {
    if (!amount) return setError(t('tx.needAmount'));
    if (kind !== 'transfer' && !categoryId) return setError(t('tx.needCategory'));
    if (kind === 'transfer' && (!toWalletId || toWalletId === walletId)) return setError(t('tx.sameWallet'));
    if (until && until < next) return setError(t('due.untilBefore'));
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
      tags: tags.length ? tags : undefined,
      note: note.trim() || undefined,
      createdAt: state.edit?.createdAt ?? Date.now(),
    };
    await db.recurring.put(rec);
    const made = await runAuto((n, of) => instalmentLabel(n, of, t, lang));
    toast({ text: made ? t('due.savedAuto').replace('{n}', formatNumber(made, lang)) : t('due.saved') });
    onClose();
  };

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
        onChange={(k) => { setKind(k); setCategoryId(undefined); setError(''); }}
        tone
        options={[
          { value: 'expense', label: t('kind.expense'), tone: 'expense' },
          { value: 'income', label: t('kind.income'), tone: 'income' },
          { value: 'transfer', label: t('kind.transfer'), tone: 'transfer' },
        ]}
      />
      <AmountInput value={amount} onChange={setAmount} tone={kind} label={t('tx.amount')} />
      <p className="hint">{t('due.amountHint')}</p>
      {kind !== 'transfer' ? (
        <>
          <div className="field">
            <span className="field-label">{t('tx.category')}</span>
            <CategoryField cats={cats} kind={kind} value={categoryId} onChange={(id) => { setCategoryId(id); setError(''); }} path={categoryPath(cats, categoryId, lang)} />
          </div>
          <div className="field">
            <span className="field-label">{kind === 'expense' ? t('tx.walletExpense') : t('tx.walletIncome')}</span>
            <WalletChips wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.walletExpense')} />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <span className="field-label">{t('tx.from')}</span>
            <WalletChips wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.from')} />
          </div>
          <div className="field">
            <span className="field-label">{t('tx.to')}</span>
            <WalletChips wallets={wallets} value={toWalletId} onChange={setToWalletId} label={t('tx.to')} exclude={walletId} />
          </div>
        </>
      )}
      <RepeatField value={repeat} onChange={setRepeat} />
      <DueDateField value={next} onChange={setNext} label={state.edit ? t('due.nextDate') : t('due.firstDate')} />
      <DueDateField value={until} onChange={setUntil} label={t('due.until')} clearable />
      <AutoField value={auto} onChange={setAuto} />
      <RemindField value={remind} onChange={setRemind} />
      {state.edit && (
        <label className="check-row"><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> <span>{t('due.paused')}</span></label>
      )}
      <TagFields value={tags} onChange={setTags} date={next} />
      <label className="field">
        <span className="field-label">{t('due.recName')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={t('due.recNamePh')} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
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
  const people = usePeople();
  const money = wallets.filter((w) => w.type !== 'digital');
  const u = unitLabel(unit, lang);
  const fmt = (r: number) => formatMoney(r, unit, lang);
  const edit = state.edit;

  const [kind, setKind] = useState<Plan['kind']>('loan');
  const [name, setName] = useState('');
  const [personId, setPersonId] = useState('');
  const [principal, setPrincipal] = useState(0); // loan amount, or price for purchases (display unit)
  const [down, setDown] = useState(0);
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [start, setStart] = useState<'new' | 'old'>('new');
  const [startDate, setStartDate] = useState(todayISO());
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
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!state.open) return;
    setError('');
    setShowAll(false);
    if (edit) {
      setKind(edit.kind);
      setName(edit.name);
      setPersonId(edit.personId);
      setWalletId(edit.walletId);
      setAuto(edit.auto);
      setRemind(edit.remind);
      setTags(edit.tags ?? []);
      setNote(edit.note ?? '');
      return;
    }
    const today = todayISO();
    setKind('loan');
    setName('');
    setPersonId('');
    setPrincipal(0);
    setDown(0);
    setCategoryId(undefined);
    setStart('new');
    setStartDate(today);
    setPaidBefore(0);
    setWalletId(money.find((w) => w.type === 'bank')?.id ?? money[0]?.id ?? 'cash');
    setDownWalletId(money[0]?.id ?? 'cash');
    setCount(12);
    setFirst(addRepeat(today, { unit: 'month', n: 1 }));
    setHow('rate');
    setRate('');
    setInst(0);
    setAuto(false);
    setRemind(3);
    setTags([]);
    setNote('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, edit]);

  const financed = kind === 'purchase' ? Math.max(0, principal - down) : principal;
  const rateNum = parseDecimal(rate);
  const rows: PlanRow[] = useMemo(() => {
    if (edit || !financed || !count || !first) return [];
    return buildSchedule({
      principal: toRials(financed, unit),
      count,
      first,
      rate: how === 'rate' && rateNum > 0 ? rateNum : undefined,
      amount: how === 'amount' && inst ? toRials(inst, unit) : undefined,
    });
  }, [edit, financed, count, first, how, rateNum, inst, unit]);
  const totalPay = rows.reduce((s, r) => s + rowAmount(r), 0);
  const totalInterest = rows.reduce((s, r) => s + r.interest, 0);

  // When the plan started before today, suggest how many instalments were already paid.
  useEffect(() => {
    if (start === 'old' && rows.length && !edit) setPaidBefore(rows.filter((r) => r.due < todayISO()).length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, first, count]);

  const submit = async () => {
    if (edit) {
      if (!name.trim()) return setError(t('due.needName'));
      await db.plans.update(edit.id, { name: name.trim(), walletId, auto, remind, tags: tags.length ? tags : undefined, note: note.trim() || undefined });
      await runAuto((n, of) => instalmentLabel(n, of, t, lang));
      toast({ text: t('due.saved') });
      return onClose();
    }
    if (!name.trim()) return setError(t('due.needName'));
    if (!personId) return setError(kind === 'loan' ? t('due.needLender') : t('due.needSeller'));
    if (!principal) return setError(t('tx.needAmount'));
    if (kind === 'purchase' && !categoryId) return setError(t('tx.needCategory'));
    if (kind === 'purchase' && down >= principal) return setError(t('due.downTooBig'));
    if (!count || count > 600) return setError(t('due.needCount'));
    if (how === 'amount' && inst && toRials(inst, unit) * count < toRials(financed, unit)) return setError(t('due.instTooSmall'));
    if (!rows.length) return setError(t('due.needCount'));
    const id = newId();
    const k = start === 'old' ? Math.min(paidBefore, rows.length) : 0;
    const plan: Plan = {
      id,
      kind,
      name: name.trim(),
      personId,
      walletId,
      principal: toRials(financed, unit),
      price: kind === 'purchase' ? toRials(principal, unit) : undefined,
      down: kind === 'purchase' && down ? toRials(down, unit) : undefined,
      fee: kind === 'loan' && start === 'new' && down ? toRials(down, unit) : undefined,
      categoryId: kind === 'purchase' ? categoryId : undefined,
      rate: how === 'rate' && rateNum > 0 ? rateNum : undefined,
      interestCategory: 'loans.interest',
      rows: rows.map((r) => (r.n <= k ? { ...r, pre: true } : r)),
      auto,
      remind,
      tags: tags.length ? tags : undefined,
      note: note.trim() || undefined,
      createdAt: Date.now(),
    };
    await db.plans.put(plan);
    await openPlan(plan, { start, date: start === 'old' ? todayISO() : startDate, downWalletId, label: start === 'old' ? t('due.openingLabel') : kind === 'loan' ? t('due.loanReceived') : t('due.downPaid'), feeLabel: t('due.loanFee') });
    const person = people.find((p) => p.id === personId);
    if (person && person.role === 'other') await savePerson({ ...person, role: 'lender' });
    const made = await runAuto((n, of) => instalmentLabel(n, of, t, lang));
    toast({ text: made ? t('due.savedAuto').replace('{n}', formatNumber(made, lang)) : t('due.planSaved') });
    onClose();
  };

  const num = (v: number, set: (n: number) => void, label: string, max = 600) => (
    <input className="input num-input" inputMode="numeric" aria-label={label} placeholder={localDigits('0', lang)} value={v ? localDigits(String(v), lang) : ''} onChange={(e) => set(Math.min(max, Number(digitsOnly(e.target.value)) || 0))} />
  );

  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={edit ? t('due.planEdit') : t('due.planNew')}
      full
      footer={<button type="button" className="btn-primary is-block tone-expense" onClick={submit}>{t('save')}</button>}
    >
      {!edit && (
        <div className="op-grid" role="radiogroup" aria-label={t('due.planKind')}>
          {(['loan', 'purchase'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={'op-tile is-expense' + (kind === k ? ' is-on' : '')} onClick={() => { setKind(k); setError(''); }}>
              <span className="choice-icon">{k === 'loan' ? <Landmark size={20} /> : <ShoppingBag size={20} />}</span>
              <strong>{t(k === 'loan' ? 'due.kindLoan' : 'due.kindPurchase')}</strong>
              <small>{t(k === 'loan' ? 'due.kindLoanHint' : 'due.kindPurchaseHint')}</small>
            </button>
          ))}
        </div>
      )}

      <label className="field">
        <span className="field-label">{t('due.planName')}</span>
        <input className="input" value={name} placeholder={kind === 'loan' ? t('due.planNamePhLoan') : t('due.planNamePhBuy')} onChange={(e) => setName(e.target.value)} />
      </label>

      {!edit && (
        <>
          <div className="field">
            <span className="field-label">{kind === 'loan' ? t('due.lender') : t('due.seller')}</span>
            <PersonField people={people} value={personId} onChange={(id) => { setPersonId(id); setError(''); }} />
          </div>

          <AmountInput value={principal} onChange={setPrincipal} tone={kind === 'loan' ? 'income' : 'expense'} label={kind === 'loan' ? t('due.loanAmount') : t('due.price')} big={false} />
          <p className="hint">{kind === 'loan' ? t('due.loanAmountHint') : t('due.priceHint')}</p>

          {kind === 'loan' && start === 'new' && (
            <div className="field">
              <span className="field-label">{t('due.loanFee')} <small>({t('optional')})</small></span>
              <AmountInput value={down} onChange={setDown} tone="expense" label={t('due.loanFee')} big={false} />
            </div>
          )}
          {kind === 'purchase' && (
            <>
              <div className="field">
                <span className="field-label">{t('due.buyCategory')}</span>
                <CategoryField cats={cats} kind="expense" value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
              </div>
              <div className="field">
                <span className="field-label">{t('due.down')} <small>({t('optional')})</small></span>
                <AmountInput value={down} onChange={setDown} tone="expense" label={t('due.down')} big={false} />
              </div>
            </>
          )}

          <div className="field">
            <span className="field-label">{t('due.startWhen')}</span>
            <Segmented<'new' | 'old'>
              label={t('due.startWhen')}
              value={start}
              onChange={setStart}
              options={[{ value: 'new', label: kind === 'loan' ? t('due.startNewLoan') : t('due.startNewBuy') }, { value: 'old', label: t('due.startOld') }]}
            />
            <p className="hint">{start === 'new' ? (kind === 'loan' ? t('due.startNewLoanHint') : t('due.startNewBuyHint')) : t('due.startOldHint')}</p>
          </div>
          {start === 'new' && <DueDateField value={startDate} onChange={setStartDate} label={kind === 'loan' ? t('due.receivedOn') : t('due.boughtOn')} />}
          {start === 'new' && kind === 'purchase' && down > 0 && (
            <div className="field">
              <span className="field-label">{t('due.downFrom')}</span>
              <WalletChips wallets={wallets} value={downWalletId} onChange={setDownWalletId} label={t('due.downFrom')} />
            </div>
          )}
        </>
      )}

      <div className="field">
        <span className="field-label">{!edit && start === 'new' && kind === 'loan' ? t('due.walletLoan') : t('due.walletPay')}</span>
        <WalletChips wallets={wallets} value={walletId} onChange={setWalletId} label={t('due.walletPay')} />
      </div>

      {!edit && (
        <section className="card plan-calc">
          <h3>{t('due.schedule')}</h3>
          <div className="range-row">
            <label className="field">
              <span className="field-label">{t('due.count')}</span>
              {num(count, setCount, t('due.count'))}
            </label>
            {start === 'old' ? (
              <label className="field">
                <span className="field-label">{t('due.paidBefore')}</span>
                {num(paidBefore, setPaidBefore, t('due.paidBefore'), count)}
              </label>
            ) : <span />}
          </div>
          <DueDateField value={first} onChange={setFirst} label={t('due.firstInst')} />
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
              <small className="hint">{t('due.rateHint')}</small>
            </label>
          ) : (
            <div className="field">
              <span className="field-label">{t('due.instAmount')}</span>
              <AmountInput value={inst} onChange={setInst} tone="expense" label={t('due.instAmount')} big={false} />
              <small className="hint">{t('due.instAmountHint')}</small>
            </div>
          )}
          {rows.length > 0 && (
            <div className="plan-preview">
              <div className="tiles">
                <div className="tile"><small>{t('due.eachInst')}</small><b className="num is-out">{fmt(rowAmount(rows[0]))}</b><small>{u}</small></div>
                <div className="tile"><small>{t('due.totalInterest')}</small><b className="num is-out">{fmt(totalInterest)}</b><small>{u}</small></div>
                <div className="tile"><small>{t('due.totalPay')}</small><b className="num">{fmt(totalPay)}</b><small>{u}</small></div>
                <div className="tile"><small>{t('due.lastInst')}</small><b>{formatJalali(rows[rows.length - 1].due, lang)}</b></div>
              </div>
              <button type="button" className="link-btn" onClick={() => setShowAll(!showAll)}>{showAll ? t('due.hideSchedule') : t('due.showSchedule')}</button>
              {showAll && <ScheduleTable rows={rows} />}
            </div>
          )}
        </section>
      )}
      {edit && <p className="hint">{t('due.editLimited')}</p>}

      <AutoField value={auto} onChange={setAuto} />
      <RemindField value={remind} onChange={setRemind} />
      <TagFields value={tags} onChange={setTags} date={first || todayISO()} />
      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}

/** The instalment table (preview and plan details). */
export function ScheduleTable({ rows, status, onRow }: { rows: PlanRow[]; status?: (r: PlanRow) => { text: string; cls?: string }; onRow?: (r: PlanRow) => void }) {
  const { t, lang, unit } = useSettings();
  const fmt = (r: number) => formatMoney(r, unit, lang);
  return (
    <div className="rtable-wrap">
      <table className="rtable">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>{t('rp.date')}</th>
            <th className="num">{t('due.inst')}</th>
            <th className="num">{t('due.principalPart')}</th>
            <th className="num">{t('due.interestPart')}</th>
            {status && <th>{t('due.status')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const s = status?.(r);
            return (
              <tr key={r.n} className={onRow ? 'is-link' : undefined} tabIndex={onRow ? 0 : undefined} onClick={onRow ? () => onRow(r) : undefined} onKeyDown={onRow ? (e) => e.key === 'Enter' && onRow(r) : undefined}>
                <td className="num">{formatNumber(r.n, lang)}</td>
                <td className="rt-date">{formatJalali(r.due, lang)}</td>
                <td className="num is-out">{fmt(rowAmount(r))}</td>
                <td className="num">{fmt(r.principal)}</td>
                <td className="num">{fmt(r.interest)}</td>
                {s && <td className={s.cls}>{s.text}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!state.open) return;
    const c = state.edit;
    setError('');
    setDir(c?.dir ?? state.dir ?? 'out');
    setAmount(c ? fromRials(c.amount, unit) : 0);
    setDue(c?.due ?? todayISO());
    setPersonId(c?.personId ?? '');
    setCategoryId(c?.categoryId);
    setWalletId(c?.walletId ?? banks[0]?.id ?? '');
    setBank(c?.bank ?? '');
    setSayad(c?.sayad ?? '');
    setSerial(c?.serial ?? '');
    setIssued(c?.issued ?? '');
    setRegistered(!!c?.registered);
    setRemind(c?.remind ?? 3);
    setTags(c?.tags ?? []);
    setNote(c?.note ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit, state.dir]);

  const submit = async () => {
    if (!amount) return setError(t('tx.needAmount'));
    if (dir === 'in' && !personId) return setError(t('due.needDrawer'));
    if (dir === 'out' && !personId && !categoryId) return setError(t('due.needPayee'));
    if (sayad && !validSayad(sayad)) return setError(t('due.badSayad'));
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
      tags: tags.length ? tags : undefined,
      note: note.trim() || undefined,
    } as Cheque;
    await db.cheques.put(c);
    toast({ text: t('due.chqSaved') });
    onClose();
    onSaved?.(c.id);
  };

  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={state.edit ? t('due.chqEdit') : t('due.chqNew')}
      full
      footer={<button type="button" className={'btn-primary is-block tone-' + (dir === 'out' ? 'expense' : 'income')} onClick={submit}>{t('save')}</button>}
    >
      <Segmented<Cheque['dir']>
        label={t('due.chqDir')}
        value={dir}
        onChange={(d) => { setDir(d); setCategoryId(undefined); setError(''); }}
        tone
        options={[{ value: 'out', label: t('due.chqOut'), tone: 'expense' }, { value: 'in', label: t('due.chqIn'), tone: 'income' }]}
      />
      {state.edit && state.edit.status !== 'waiting' && <p className="hint is-warn">{t('due.chqEditDone')}</p>}
      <AmountInput value={amount} onChange={setAmount} tone={dir === 'out' ? 'expense' : 'income'} label={t('tx.amount')} />
      <DueDateField value={due} onChange={setDue} label={t('due.chqDue')} />
      <div className="field">
        <span className="field-label">{dir === 'out' ? t('due.payee') : t('due.drawer')}{dir === 'out' && <small> ({t('optional')})</small>}</span>
        <PersonField people={people} value={personId} onChange={(id) => { setPersonId(id); setError(''); }} />
      </div>
      <div className="field">
        <span className="field-label">{dir === 'out' ? t('due.chqFor') : t('due.chqForIn')} <small>({t('optional')})</small></span>
        <CategoryField cats={cats} kind={dir === 'out' ? 'expense' : 'income'} value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
        <small className="hint">{dir === 'out' ? t('due.chqForHint') : t('due.chqForInHint')}</small>
        {categoryId && <button type="button" className="link-btn" onClick={() => setCategoryId(undefined)}>{t('due.clearCategory')}</button>}
      </div>
      {dir === 'out' ? (
        <div className="field">
          <span className="field-label">{t('due.chqAccount')}</span>
          {banks.length ? <WalletChips wallets={banks} value={walletId} onChange={setWalletId} label={t('due.chqAccount')} /> : <p className="hint">{t('due.noBankAccount')}</p>}
        </div>
      ) : (
        <label className="field">
          <span className="field-label">{t('due.chqBank')} <small>({t('optional')})</small></span>
          <select className="input" value={bank} onChange={(e) => setBank(e.target.value)}>
            <option value="">—</option>
            {BANKS.map((b) => <option key={b.code} value={b.code}>{defaultBankName(b, lang)}</option>)}
          </select>
        </label>
      )}
      <label className="field">
        <span className="field-label">{t('due.sayad')} <small>({t('optional')})</small></span>
        <input className="input num-input" inputMode="numeric" dir="ltr" value={localDigits(sayad, lang)} placeholder={localDigits('0000000000000000', lang)} onChange={(e) => setSayad(digitsOnly(e.target.value).slice(0, 16))} />
        <small className={'hint' + (sayad && !validSayad(sayad) ? ' is-bad' : '')}>{t('due.sayadHint')}</small>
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
      <TagFields value={tags} onChange={setTags} date={due} />
      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}
