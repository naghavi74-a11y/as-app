/**
 * The form of a loan or an instalment purchase, new or saved (0.31.0, Shahab). A loan or a purchase; a purchase is
 * from Snapp Pay, DigiPay (their days and money: data/bnpl.ts) or another shop, each with its own fields. A loan or a purchase can also be
 * kept with only the instalment and how many are left. An edit is worked out by `editRows()` (lib/plan-edit.ts).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, ChevronDown, ChevronUp, Landmark, Plus, ShoppingBag, Store, Wallet as WalletIcon } from 'lucide-react';
import { feeOf, providerByCode, wayDates, wayParts, wayRows, type WayId } from '../data/bnpl';
import { db, newId, type Entry, type Plan, type PlanRow } from '../lib/db';
import { buildSchedule, changeRow, firstFromNext, openPlan, paidRows, payInstalment, rowAmount, updatePlan } from '../lib/due';
import { bankNamed, instalmentLabel, lenderName, namedByLender, planName } from '../lib/due-text';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { DUE_EN, DUE_FA } from '../lib/i18n-due';
import { todayISO } from '../lib/jalali';
import { digitsOnly, formatNumber, fromRials, localDigits, parseDecimal, toRials } from '../lib/money';
import { addMonths, editRows, leftRows, type Parts } from '../lib/plan-edit';
import { useSettings, type Unit } from '../lib/settings';
import { categoryPath, useCategories, useEntries, usePeople, useWallets } from '../lib/store';
import { ProviderBadge } from './Bank';
import { DueDateField, FormPart, RemindField, ScheduleTable } from './DueForms';
import { FieldError, need, useForm } from './Form';
import { AmountInput, CategoryField, formatJalali } from './Inputs';
import { BankField, WalletField } from './PickField';
import { BigAmount, Segmented, Sheet, useToast } from './ui';

export type PlanKind = Plan['kind'];
/** A loan, a purchase from any other shop, or one of the companies. */
type PlanType = PlanKind | 'snapppay' | 'digipay';
/** Where something was bought: Snapp Pay and DigiPay belong to a purchase, never next to a loan (Shahab). */
const SHOPS: Exclude<PlanType, 'loan'>[] = ['snapppay', 'digipay', 'purchase'];
export interface PlanSheetState {
  open: boolean;
  edit?: Plan;
  /** What was tapped to open the form. */
  type?: PlanKind;
}
type How = 'rate' | 'amount';
type Mode = 'full' | 'left';
/** Keeps a typed percentage as plain digits with at most one dot (Persian digits and ٫ accepted). */
const cleanRate = (v: string) => {
  const s = v.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٫,/]/g, '.').replace(/[^\d.]/g, '');
  const [a, ...b] = s.split('.');
  return (b.length ? `${a}.${b.join('')}` : a).slice(0, 6);
};
const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** The names a plan without a bank or a name gets. */
const PLAIN_NAMES: string[] = [DUE_FA, DUE_EN].flatMap((x) => [x['due.kindLoan'], x['due.kindPurchase']]);

/** A loan or an instalment purchase. */
export function PlanTypes({ value, onPick }: { value?: PlanKind; onPick: (t: PlanKind) => void }) {
  const { t } = useSettings();
  return (
    <div className="op-grid is-compact plan-types" role={value ? 'radiogroup' : undefined} aria-label={t('due.planKind')}>
      {(['loan', 'purchase'] as const).map((k) => (
        <button key={k} type="button" role={value ? 'radio' : undefined} aria-checked={value ? value === k : undefined} className={'op-tile is-expense' + (value === k ? ' is-on' : '')} onClick={() => onPick(k)}>
          <span className="choice-icon">{k === 'loan' ? <Landmark size={18} /> : <ShoppingBag size={18} />}</span>
          <strong>{t(k === 'loan' ? 'due.kindLoan' : 'due.kindPurchase')}</strong>
        </button>
      ))}
    </div>
  );
}

export function PlanSheet({ state, onClose }: { state: PlanSheetState; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople(true);
  const entries = useEntries();
  const today = todayISO();
  const u = unitLabel(unit, lang);
  const fmt = (r: number) => formatMoney(r, unit, lang);
  const num = (n: number) => formatNumber(n, lang);
  const edit = state.edit;

  const [type, setType] = useState<PlanType>('loan');
  /** A purchase whose shop isn't picked yet: nothing else is asked before that. */
  const [noShop, setNoShop] = useState(false);
  const [mode, setMode] = useState<Mode>('full');
  const [name, setName] = useState('');
  /** Who gave the loan: a bank, or 'other' (then its name). Buying: only the seller's name. */
  const [bank, setBank] = useState('');
  const [lender, setLender] = useState('');
  /** Loan amount, or the price of a purchase (display unit). */
  const [money, setMoney] = useState(0);
  /** What is paid at the start: a purchase's down payment, a loan's fees, a credit's subscription (null = the provider's usual one). */
  const [down, setDown] = useState<number | null>(0);
  const [feeOpen, setFeeOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [start, setStart] = useState<'new' | 'old'>('new');
  /** How many are paid; null = what the dates say (Snapp Pay and DigiPay from before). */
  const [paid, setPaid] = useState<number | null>(null);
  const [downWalletId, setDownWalletId] = useState('');
  /** The account the loan money came into (the only account a loan asks for: 0.19.0, Shahab). */
  const [receiveWalletId, setReceiveWalletId] = useState('');
  /** The day the loan came in or the thing was bought. */
  const [startDate, setStartDate] = useState('');
  /** All instalments; with "only what is left", the ones left. */
  const [count, setCount] = useState(12);
  /** The first or next due date. Editing: empty until another one is picked. */
  const [first, setFirst] = useState('');
  const [how, setHow] = useState<How>('rate');
  const [rate, setRate] = useState('');
  const [inst, setInst] = useState(0);
  const [wayId, setWayId] = useState<WayId | ''>('');
  const [feePct, setFeePct] = useState('');
  const [remind, setRemind] = useState(3);
  const [note, setNote] = useState('');
  const [showAll, setShowAll] = useState(false);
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
      setType(f.type);
      setNoShop(false);
      setMode(f.mode);
      setName(namedByLender(edit) || (edit.noTotal && PLAIN_NAMES.includes(edit.name)) ? '' : edit.name);
      const who = f.type === 'loan' || f.type === 'purchase' ? lenderName(edit, { people: new Map(people.map((p) => [p.id, p])), lang }) : '';
      const isBank = edit.kind === 'loan' ? edit.bank ?? bankNamed(who) : undefined;
      setBank(isBank ?? (edit.kind === 'loan' && who ? 'other' : ''));
      setLender(isBank ? '' : who);
      setMoney(f.money);
      setDown(f.down);
      setCategoryId(edit.categoryId);
      setStart(f.start);
      setPaid(f.paid);
      setDownWalletId(f.downWalletId);
      setReceiveWalletId(f.receiveWalletId);
      setStartDate(f.startDate);
      setCount(f.count);
      setFirst('');
      setHow(f.how);
      setRate(f.rate);
      setInst(f.inst);
      setWayId(f.way);
      setFeePct(f.feePct);
      setMoreOpen(!!(edit.bank || edit.lender || edit.categoryId || edit.note));
      setRemind(edit.remind);
      setNote(edit.note ?? '');
      return;
    }
    setMode('full');
    setName('');
    setBank('');
    setLender('');
    setMoney(0);
    setCategoryId(undefined);
    setReceiveWalletId(''); // Ali (0.10.4): no account chosen by default
    setDownWalletId('');
    setHow('rate');
    setRate('23'); // Shahab: loans are worked out at 23% a year by default
    setInst(0);
    setMoreOpen(false);
    setRemind(3);
    setNote('');
    pickKind(state.type ?? 'loan');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, edit]);

  const provider = providerByCode(type);
  const way = provider?.ways.find((w) => w.id === wayId);
  const buying = type !== 'loan';
  /** Only the instalment and how many are left. */
  const left = !provider && !noShop && mode === 'left';
  const full = !provider && !noShop && !left;

  /** Everything whose meaning is another one with another kind starts again. */
  const pickType = (k: PlanType) => {
    const by = !!providerByCode(k);
    setType(k);
    setNoShop(false);
    setWayId('');
    setFeePct('');
    setChanged(new Map());
    if (edit) {
      // The day it was bought is asked when it was never said.
      if (was) setStartDate(k !== was.type && by ? was.known ?? '' : was.startDate);
      return;
    }
    setMode('full');
    setDown(by ? null : 0);
    setStart('new');
    setPaid(null);
    setCount(by ? 0 : 12);
    setFirst(''); // Shahab (0.25.1): picked by the user; its calendar opens on today, not a month ahead
    setStartDate(by ? today : '');
  };
  const pickKind = (k: PlanKind) => {
    // A saved purchase goes back to its own shop.
    if (k === 'purchase' && was && was.type !== 'loan') { pickType(was.type); return; }
    pickType(k);
    setNoShop(k === 'purchase');
  };
  const pickMode = (m: Mode) => {
    setMode(m);
    setChanged(new Map());
    if (edit) {
      setCount(Math.max(0, m === 'left' ? count - doneNow : count + doneNow));
      setPaid(doneNow);
    } else {
      setCount(m === 'left' ? 0 : 12);
      // Only two things to type (Shahab): the next one is in a month, unless another day is picked.
      setFirst(m === 'left' ? addMonths(today, 1) : '');
      setPaid(null);
    }
    form.reset();
  };
  /** After a way is picked the page moves on to the amount by itself (0.34.0, Shahab). */
  const amountAt = useRef<HTMLDivElement>(null);
  const goToAmount = () => requestAnimationFrame(() => amountAt.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  const pickWay = (id: WayId) => {
    const w = provider?.ways.find((x) => x.id === id);
    setWayId(id);
    setFeePct('');
    setCount(w?.counts[0] ?? 0);
    setDown(null);
    setChanged(new Map());
    // Paid once, at the end of the month (0.36.0, Shahab): only the day it was bought matters, never "started before".
    if (id === 'month' && !edit) {
      setStart('new');
      setPaid(null);
      setStartDate((d) => d || today);
    }
  };

  // ---- numbers ----
  const was = useMemo(() => (edit && state.open ? planForm(edit, entries, unit) : undefined), [edit, state.open, entries, unit]);
  const recorded = useMemo(() => new Set(edit ? paidRows(edit, entries).keys() : []), [edit, entries]);
  const doneNow = was?.paid ?? 0;
  const total = left ? count + doneNow : count;
  const financed = type === 'purchase' ? Math.max(0, money - (down ?? 0)) : money;
  // An amount that wasn't touched keeps its rials below a toman.
  const debt = was && was.type === type && was.financed === financed ? edit!.principal : toRials(financed, unit);
  const each = was && was.inst === inst ? was.instRials : toRials(inst, unit);
  const rateNum = parseDecimal(rate);
  const pct = parseDecimal(feePct);
  const feeKnown = !way?.fee || feePct !== '';
  /** A credit's subscription: typed, or the provider's usual one. */
  const usualSub = way?.subscription?.usual ? fromRials(feeOf(debt, way.subscription.usual), unit) : 0;
  const atStart = provider ? (way?.subscription && start === 'new' ? down ?? usualSub : 0) : down ?? 0;
  const same = !!was && was.type === type && was.mode === mode && edit!.rows.length === total && (left ? was.inst === inst
    : was.financed === financed && (provider ? was.way === wayId && (!way?.fee || parseDecimal(was.feePct) === pct) : was.how === how && (how === 'rate' ? parseDecimal(was.rate) === rateNum : was.inst === inst)));
  const ready = total > 0 && (left ? count > 0 && inst > 0 && (!!edit || !!first) : provider ? !!way && debt > 0 && !!startDate && feeKnown : financed > 0 && (!!edit || !!first));
  /** From before the app: what the days say is paid, until the user says it. */
  const passed = way && startDate && start === 'old' && !edit && total ? wayDates(way, startDate, total).filter((d) => d < today).length : 0;
  const paidNow = edit ? paid ?? doneNow : start === 'old' && !left ? paid ?? Math.min(passed, Math.max(0, total - 1)) : 0;

  const made = useMemo((): { rows: PlanRow[]; moved: Map<number, number> } => {
    if (!ready) return { rows: [], moved: new Map() };
    const typed = { rate: how === 'rate' && rateNum > 0 ? rateNum : undefined, amount: how === 'amount' && inst ? each : undefined };
    if (!edit) {
      const k = Math.min(paidNow, Math.max(0, total - 1));
      const rows = left ? leftRows(each, total, first)
        : way ? wayRows(way, { principal: debt, count: total, boughtOn: startDate, feePct: pct })
          : buildSchedule({ principal: debt, count: total, first: firstFromNext(first, k), ...typed });
      return { rows: rows.map((r) => (r.n <= k ? { ...r, pre: true } : r)), moved: new Map() };
    }
    const parts: Parts = (principal, n) => left ? Array.from({ length: n }, () => [each, 0])
      : way ? wayParts(way, principal, n, pct)
        : buildSchedule({ principal, count: n, first: today, ...typed }).map((r) => [r.principal, r.interest]);
    const r = editRows(edit, recorded, {
      paid: Math.min(total, Math.max(recorded.size, paidNow)), count: total, principal: debt, parts, same, next: provider ? undefined : first || undefined,
      anchor: provider ? 'fixed' : start === 'old' ? 'next' : 'start', today,
    });
    // Snapp Pay and DigiPay: the days are theirs, from the day of the purchase.
    if (!way || (was!.type === type && was!.way === wayId && was!.startDate === startDate && edit.rows.length === total)) return r;
    const days = wayDates(way, startDate, total);
    const kept = new Set([...recorded].map((n) => r.moved.get(n) ?? n));
    return { ...r, rows: r.rows.map((x, i) => (kept.has(x.n) || !days[i] ? x : { ...x, due: days[i] })) };
  }, [ready, edit, entries, recorded, was, type, left, provider, way, wayId, how, rateNum, inst, each, pct, paidNow, total, debt, first, startDate, start, same, today]);
  const settled = useMemo(() => new Set([...recorded].map((n) => made.moved.get(n) ?? n)), [recorded, made]);
  const isOpen = (r: PlanRow) => !r.pre && !settled.has(r.n);
  const rows = useMemo(() => made.rows.map((r) => (changed.has(r.n) && !r.pre && !settled.has(r.n) ? changeRow(r, changed.get(r.n)!) : r)), [made, changed, settled]);
  const next = rows.find(isOpen);
  const totalPay = rows.reduce((s, r) => s + rowAmount(r), 0);
  const totalInterest = rows.reduce((s, r) => s + r.interest, 0);
  const leftPay = rows.filter(isOpen).reduce((s, r) => s + rowAmount(r), 0);
  /** The part paid when buying is recorded with the purchase, from the account that is asked. */
  const payNow = !edit && !!way?.now && start === 'new' && !!startDate && startDate <= today;
  const asksWallet = start === 'new' && (payNow || (atStart > 0 && (provider ? true : full && buying)));

  /** Whose loan it is, or who sold it, as it is saved. */
  const who: Pick<Plan, 'bank' | 'lender' | 'provider'> = {
    provider: provider?.code,
    bank: !buying && bank !== 'other' ? bank || undefined : undefined,
    lender: type === 'purchase' || (!buying && bank === 'other') ? lender.trim() || undefined : undefined,
  };
  /** A loan saved before its bank was required (0.18.5) can still be edited without one. */
  const noBank = !!edit && edit.kind === 'loan' && !lenderName(edit, { people: new Map(people.map((p) => [p.id, p])), lang });
  const form = useForm([state.open, edit], () => {
    if (noShop) return [need(true, 'shop', t('due.needShop'))];
    const openRows = rows.filter(isOpen);
    const toCover = debt - rows.filter((r) => !isOpen(r)).reduce((s, r) => s + r.principal, 0);
    const downBad = type === 'purchase' && full && money > 0 && (down ?? 0) >= money;
    const fewer = !!edit && total > 0 && total < recorded.size;
    const n = (key: Key, x: number) => t(key).replace('{n}', num(x));
    return [
      need(left && !inst, 'inst', t('due.needInst')),
      need(left && !count, 'count', t('due.needLeft')),
      need(provider && !way, 'way', t('due.needWay')),
      need(!left && !money, 'money', t('tx.needAmount')),
      need(provider && way && !feeKnown, 'fee', t('due.needFee')),
      need(full && !buying && !bank && !noBank, 'bank', t('due.needBank')),
      need(!buying && bank === 'other' && !lender.trim(), 'lender', t('due.needLender')),
      need(full && (buying || (!bank && noBank)) && !name.trim(), 'name', t('due.needName')),
      need(!left && buying && !categoryId, 'category', t('tx.needCategory')),
      need(downBad, 'down', t('due.downTooBig')),
      need(provider && !startDate, 'bought', t('due.needBought')),
      need(full && !buying && start === 'new' && !receiveWalletId, 'receive', t('tx.needToWalletIn')),
      need(asksWallet && !downWalletId, 'downWallet', t(provider ? 'due.needPayFrom' : 'due.needDownWallet')),
      need(full && !count, 'count', t('due.needCount')),
      need(!left && fewer, 'count', n('due.countBelowPaid', recorded.size)),
      need(edit && !left && paidNow < recorded.size, 'paid', n('due.paidRecorded', recorded.size)),
      need(edit && !left && !fewer && total > 0 && paidNow > total, 'paid', n('due.paidOver', total)),
      need(!edit && !left && start === 'old' && total > 0 && paidNow >= total, 'paid', n('due.paidTooMany', total)),
      need(!provider && !first && !next && (!edit || !rows.length), 'first', t('due.needFirst')),
      need(full && how === 'amount' && !inst, 'inst', t('due.needInst')),
      need(full && !same && how === 'amount' && inst && openRows.length && each * openRows.length < toCover, 'inst', t('due.instTooSmall')),
    ];
  });

  const submit = form.save(async () => {
    /** A typed amount in rials; the saved one when it wasn't touched. */
    const keep = (v: number, old?: number) => (old !== undefined && fromRials(old, unit) === v ? old : toRials(v, unit));
    const plan: Plan = {
      id: edit?.id ?? newId(),
      kind: buying ? 'purchase' : 'loan',
      name: planName(name, who, lang) || t(buying ? 'due.kindPurchase' : 'due.kindLoan'),
      ...who,
      way: way?.id,
      boughtOn: provider ? startDate : undefined,
      feePct: way?.fee && pct > 0 ? pct : undefined,
      noTotal: left || undefined,
      walletId: (full && !buying && start === 'new' && receiveWalletId) || undefined,
      principal: left ? rows.reduce((s, r) => s + r.principal, 0) : debt,
      price: type === 'purchase' && full ? keep(money, edit?.price) : undefined,
      down: type === 'purchase' && full && down ? keep(down, edit?.down) : undefined,
      fee: (provider || (full && !buying)) && start === 'new' && atStart ? (provider && down === null ? feeOf(debt, way?.subscription?.usual) : keep(atStart, edit?.fee)) : undefined,
      categoryId: buying ? categoryId : undefined,
      rate: way ? way.rate : full && how === 'rate' && rateNum > 0 ? rateNum : undefined,
      interestCategory: edit?.interestCategory ?? 'loans.interest',
      rows,
      remind,
      tags: undefined,
      note: note.trim() || undefined,
      createdAt: edit?.createdAt ?? Date.now(),
      ...(edit?.pendingStart ? { pendingStart: edit.pendingStart } : {}),
    };
    const label = start === 'old' || left ? t('due.openingLabel') : buying ? t('due.downPaid') : t('due.loanReceived');
    const feeLabel = t(provider ? 'due.subscription' : 'due.loanFee');
    if (edit && was) {
      // The entries that opened the plan follow only when something about them was changed.
      const from = left ? 'old' : start;
      const moved = was.type !== type || was.start !== from || was.money !== money || was.down !== atStart || was.startDate !== startDate || was.receiveWalletId !== receiveWalletId || was.downWalletId !== downWalletId || (buying && edit.categoryId !== categoryId);
      await updatePlan(edit, plan, moved ? { start: from, date: startDate || today, receiveWalletId, downWalletId, label, feeLabel } : undefined, today, made.moved);
    } else {
      await db.plans.put(plan);
      // Just received / bought: the money moved today. From before, or only what is left: nothing is recorded (openPlan).
      await openPlan(plan, { start: left ? 'old' : start, date: (provider && startDate) || today, downWalletId, label, feeLabel });
      if (payNow) await payInstalment(plan, rows[0], { walletId: downWalletId, date: startDate, noteLabel: instalmentLabel(1, rows.length, t, lang) });
    }
    toast({ text: t(edit ? 'due.saved' : 'due.planSaved') });
    onClose();
  });

  const number = (v: number, set: (n: number) => void, label: string, max = 600, zero = false) => (
    <input className="input num-input" inputMode="numeric" aria-label={label} placeholder={localDigits('0', lang)} value={v || zero ? localDigits(String(v), lang) : ''} onChange={(e) => set(Math.min(max, Number(digitsOnly(e.target.value)) || 0))} />
  );
  const chips = (list: number[], value: number | undefined, set: (n: number) => void, sign = '') => list.map((n) => (
    <button key={n} type="button" className={'chip is-select' + (value === n ? ' is-on' : '')} aria-pressed={value === n} onClick={() => set(n)}>{num(n)}{sign}</button>
  ));
  const percent = lang === 'fa' ? '٪' : '%';

  // ---- fields that more than one kind has ----
  const nameField = (
    <label className="field">
      <span className="field-label">{t(buying ? 'due.planName' : 'due.loanName')}{!(full && buying) && <small> ({t('optional')})</small>}</span>
      <input className="input" value={name} placeholder={(type !== 'purchase' && planName('', who, lang)) || t(buying ? 'due.planNamePhBuy' : 'due.planNamePhLoan')} onChange={(e) => setName(e.target.value)} />
      <FieldError text={form.err('name')} />
    </label>
  );
  const bankFields = (
    <>
      {/* The lender is only to show (0.15.0, Ali), never a person in "Debts and credits". Its bank is required (Shahab, 0.18.5). */}
      <div className="field">
        <span className="field-label">{t('due.lender')}{left && <small> ({t('optional')})</small>}</span>
        <BankField label={t('due.lender')} placeholder={t('cmb.pick')} value={bank} onChange={setBank} first={{ id: 'other', name: t('due.lenderOther') }} />
        <FieldError text={form.err('bank')} />
      </div>
      {bank === 'other' && (
        <label className="field">
          <span className="field-label">{t('due.lenderName')}</span>
          <input className="input" value={lender} placeholder={t('due.lenderPh')} onChange={(e) => setLender(e.target.value)} />
          <FieldError text={form.err('lender')} />
        </label>
      )}
    </>
  );
  const categoryField = (
    <div className="field">
      <span className="field-label">{t('due.buyCategory')}{left && <small> ({t('optional')})</small>}</span>
      <CategoryField cats={cats} kind="expense" value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
      <FieldError text={form.err('category')} />
    </div>
  );
  const sellerField = (
    <label className="field">
      <span className="field-label">{t('due.seller')} <small>({t('optional')})</small></span>
      <input className="input" value={lender} placeholder={t('due.sellerPh')} onChange={(e) => setLender(e.target.value)} />
    </label>
  );
  const paidField = (
    <label className="field">
      <span className="field-label">{t('due.paidCount')}</span>
      {number(paidNow, (n) => { setPaid(n); setChanged(new Map()); }, t('due.paidCount'), 600, true)}
      <FieldError text={form.err('paid')} />
    </label>
  );
  const noteField = (
    <label className="field">
      <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
      <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
    </label>
  );
  const walletField = (label: Key) => (
    <div className="field">
      <span className="field-label">{t(label)}</span>
      <WalletField wallets={wallets} value={downWalletId} onChange={setDownWalletId} label={t(label)} />
      <FieldError text={form.err('downWallet')} />
    </div>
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
      <PlanTypes value={buying ? 'purchase' : 'loan'} onPick={(k) => { if ((k === 'purchase') !== buying) { pickKind(k); form.reset(); } }} />
      {buying && (
        <div className="field">
          <span className="field-label">{t('due.boughtFrom')}</span>
          <div className="op-grid is-three plan-shops" role="radiogroup" aria-label={t('due.boughtFrom')}>
            {SHOPS.map((k) => {
              const by = providerByCode(k);
              const on = !noShop && type === k;
              return (
                <button key={k} type="button" role="radio" aria-checked={on} className={'op-tile is-expense' + (on ? ' is-on' : '')} onClick={() => { if (!on) { pickType(k); form.reset(); } }}>
                  {by ? <ProviderBadge code={k} size={34} /> : <span className="choice-icon"><Store size={18} /></span>}
                  <strong>{by ? by[lang] : t('due.otherShop')}</strong>
                </button>
              );
            })}
          </div>
          <FieldError text={form.err('shop')} />
        </div>
      )}
      {/* A saved loan with an amount keeps it: taking it away would also take back the money that came in. */}
      {!provider && !noShop && (!edit || edit.noTotal) && (
        <Segmented<Mode> label={t('due.planKind')} value={mode} onChange={pickMode} options={[{ value: 'full', label: t('due.modeFull') }, { value: 'left', label: t('due.modeLeft') }]} />
      )}

      {left && (
        <>
          <div className="field">
            <span className="field-label">{t('due.instAmount')}</span>
            <AmountInput value={inst} onChange={setInst} tone="expense" label={t('due.instAmount')} error={form.err('inst')} />
          </div>
          <FormPart icon={<CalendarDays size={18} />} title={t('due.schedule')}>
            <div className="field">
              <span className="field-label">{t('due.leftCount')}</span>
              <div className="count-row">{number(count, setCount, t('due.leftCount'))}{chips([6, 12, 24], count, setCount)}</div>
              <FieldError text={form.err('count')} />
            </div>
            <DueDateField value={first || next?.due || ''} onChange={setFirst} label={t('due.nextInst')} error={form.err('first')} />
          </FormPart>
        </>
      )}

      {provider && (
        <>
          <FormPart icon={<WalletIcon size={18} />} title={t('due.secWay')}>
            <div className="field">
              <div className="way-list" role="radiogroup" aria-label={t('due.secWay')}>
                {provider.ways.filter((w) => !w.old || (was?.type === type && was.way === w.id)).map((w) => (
                  <button key={w.id} type="button" role="radio" aria-checked={wayId === w.id} className={'way-card' + (wayId === w.id ? ' is-on' : '')} onClick={() => { pickWay(w.id); goToAmount(); }}>
                    <span className="way-dot" aria-hidden="true" />
                    <strong>{t(`due.way.${provider.code}.${w.id}` as Key)}</strong>
                    <small>{t(`due.way.${provider.code}.${w.id}.sub` as Key)}</small>
                  </button>
                ))}
              </div>
              <FieldError text={form.err('way')} />
            </div>
          </FormPart>
          <div className="way-next" ref={amountAt}>
            <div className="field">
              <span className="field-label">{t(way?.id === 'credit' ? 'due.creditAmount' : 'due.buyAmount')}</span>
              <AmountInput value={money} onChange={setMoney} tone="expense" label={t(way?.id === 'credit' ? 'due.creditAmount' : 'due.buyAmount')} error={form.err('money')} />
            </div>
            {way && way.counts.length > 1 && (
              <div className="field">
                <span className="field-label">{t('due.count')}</span>
                <div className="count-row">{chips(way.counts, count, setCount)}</div>
                <FieldError text={form.err('count')} />
              </div>
            )}
            {way?.fee && (
              <div className="field">
                <span className="field-label">{t('due.feePct')}</span>
                <div className="count-row">
                  <span className="pct-box"><input className="input num-input" inputMode="decimal" aria-label={t('due.feePct')} value={localDigits(feePct, lang)} onChange={(e) => setFeePct(cleanRate(e.target.value))} /><span aria-hidden="true">{percent}</span></span>
                  {chips(way.fee.usual, feePct === '' ? undefined : pct, (n) => setFeePct(String(n)), percent)}
                </div>
                <FieldError text={form.err('fee')} />
              </div>
            )}
          </div>
          <FormPart icon={<ShoppingBag size={18} />} title={t('due.secBuy')}>
            {categoryField}
            {nameField}
          </FormPart>
          <FormPart icon={<CalendarDays size={18} />} title={t('due.secWhen')}>
            {!edit && way?.id !== 'month' && (
              <Segmented<'new' | 'old'>
                label={t('due.startWhen')} value={start}
                onChange={(s) => { setStart(s); setPaid(null); setStartDate(s === 'new' ? today : ''); }}
                options={[{ value: 'new', label: t('due.startNewBuy') }, { value: 'old', label: t('due.startOld') }]}
              />
            )}
            <DueDateField value={startDate} onChange={setStartDate} label={t('due.boughtOn')} error={form.err('bought')} />
            {way?.subscription && start === 'new' && (
              <div className="field">
                <span className="field-label">{t('due.subscription')}{!way.subscription.usual && <small> ({t('optional')})</small>}</span>
                <AmountInput value={atStart} onChange={setDown} tone="expense" label={t('due.subscription')} big={false} />
              </div>
            )}
            {asksWallet && walletField(payNow ? 'due.payFrom' : 'due.subFrom')}
            {way && way.id !== 'month' && (edit || (start === 'old' && total > 1)) && paidField}
          </FormPart>
        </>
      )}

      {full && (
        <>
          <div className="field">
            <span className="field-label">{t(buying ? 'due.price' : 'due.loanAmount')}</span>
            <AmountInput value={money} onChange={setMoney} tone={buying ? 'expense' : 'income'} label={t(buying ? 'due.price' : 'due.loanAmount')} error={form.err('money')} />
          </div>
          <FormPart icon={buying ? <ShoppingBag size={18} /> : <Landmark size={18} />} title={t(buying ? 'due.secBuy' : 'due.secLoan')}>
            {!buying && bankFields}
            {nameField}
            {buying && categoryField}
            {buying && sellerField}
          </FormPart>
          <FormPart icon={<WalletIcon size={18} />} title={t(buying ? 'due.secMoneyBuy' : 'due.secMoney')}>
            <Segmented<'new' | 'old'>
              label={t('due.startWhen')}
              value={start}
              onChange={setStart}
              options={[{ value: 'new', label: t(buying ? 'due.startNewBuy' : 'due.startNewLoan') }, { value: 'old', label: t('due.startOld') }]}
            />
            {edit && start === 'new' && (!buying || atStart > 0) && <DueDateField value={startDate} onChange={setStartDate} label={t(buying ? 'due.boughtOn' : 'due.receivedOn')} />}
            {start === 'new' && !buying && (
              <div className="field">
                <span className="field-label">{t('due.loanTo')}</span>
                <WalletField wallets={wallets} value={receiveWalletId} onChange={setReceiveWalletId} label={t('due.loanTo')} />
                <FieldError text={form.err('receive')} />
              </div>
            )}
            {/* Loans: most have no fee, so its box opens with a tap. */}
            {!buying && start === 'new' && !down && !feeOpen && <button type="button" className="link-btn plan-more" onClick={() => setFeeOpen(true)}><Plus size={16} /> {t('due.loanFee')}</button>}
            {(buying || (start === 'new' && (atStart > 0 || feeOpen))) && (
              <div className="field">
                <span className="field-label">{t(buying ? 'due.down' : 'due.loanFee')} <small>({t('optional')})</small></span>
                <AmountInput value={down ?? 0} onChange={setDown} tone="expense" label={t(buying ? 'due.down' : 'due.loanFee')} big={false} error={form.err('down')} />
              </div>
            )}
            {asksWallet && walletField('due.downFrom')}
          </FormPart>
          <FormPart icon={<CalendarDays size={18} />} title={t('due.schedule')}>
            <div className="field">
              <span className="field-label">{t('due.count')}</span>
              <div className="count-row">{number(count, setCount, t('due.count'))}{chips([12, 18, 24, 36], count, setCount)}</div>
              <FieldError text={form.err('count')} />
            </div>
            {(edit || start === 'old') && paidField}
            {(!edit || next || first) && <DueDateField value={first || next?.due || ''} onChange={setFirst} label={t(edit ? (paidNow > 0 ? 'due.nextInst' : 'due.firstInst') : start === 'old' ? 'due.nextInst' : 'due.firstInst')} error={form.err('first')} />}
            {!edit && start === 'old' && rows.length > 0 && <p className="hint">{t('due.startedOn').replace('{d}', formatJalali(rows[0].due, lang)).replace('{n}', num(rows.filter(isOpen).length))}</p>}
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
        </>
      )}

      {rows.length > 0 && (
        <section className="card hero plan-result" aria-label={t('due.schedule')}>
          <p className="muted small">{t(left ? 'due.leftToPay' : 'due.eachInst')}</p>
          <BigAmount value={fmt(left ? leftPay : rowAmount(next ?? rows[0]))} unit={u} tone="is-out" />
          {/* How much of what is paid back is the debt itself, and how much interest. */}
          {totalInterest > 0 && <span className="plan-split" aria-hidden="true"><span style={{ flexGrow: totalPay - totalInterest }} /><span className="is-interest" style={{ flexGrow: totalInterest }} /></span>}
          <dl className="facts">
            {!left && <div><dt>{totalInterest > 0 && <i className="key-dot" />}{t(!buying ? 'due.principal' : way?.id === 'credit' ? 'due.creditAmount' : 'due.buyAmount')}</dt><dd className="num">{fmt(totalPay - totalInterest)}</dd></div>}
            {totalInterest > 0 && <div><dt><i className="key-dot is-interest" />{t(way?.fee ? 'due.fee' : way ? 'due.interestOnly' : 'due.totalInterest')}</dt><dd className="num is-out">{fmt(totalInterest)}</dd></div>}
            {provider && atStart > 0 && <div><dt>{t('due.subscription')}</dt><dd className="num is-out">{fmt(toRials(atStart, unit))}</dd></div>}
            {!left && <div><dt>{t('due.totalPay')}</dt><dd className="num">{fmt(totalPay + (provider ? toRials(atStart, unit) : 0))}</dd></div>}
            <div><dt>{t('due.lastInst')}</dt><dd>{formatJalali(rows[rows.length - 1].due, lang)}</dd></div>
          </dl>
          <button type="button" className="btn-ghost is-block" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? <ChevronUp size={18} /> : <ChevronDown size={18} />} {showAll ? t('due.hideSchedule') : t('due.showSchedule')}</button>
        </section>
      )}
      {rows.length > 0 && showAll && <ScheduleTable rows={rows} canOpen={isOpen} onRow={setRow} editing state={(r) => (isOpen(r) ? 'open' : 'paid')} />}

      {left && !moreOpen && <button type="button" className="btn-ghost is-block" aria-expanded={false} onClick={() => setMoreOpen(true)}><Plus size={18} /> {t('due.secMore')}</button>}
      {left && moreOpen && (
        <FormPart icon={buying ? <ShoppingBag size={18} /> : <Landmark size={18} />} title={t('due.secMore')}>
          {buying ? <>{categoryField}{sellerField}</> : bankFields}
          {nameField}
          {noteField}
        </FormPart>
      )}
      {!noShop && (
        <FormPart icon={<Bell size={18} />} title={t('due.secRemind')}>
          <RemindField value={remind} onChange={setRemind} label={false} />
        </FormPart>
      )}
      {!left && !noShop && noteField}
      <InstalmentSheet row={row} of={rows.length} onClose={() => setRow(null)} onSave={(n, v) => { setChanged(new Map(changed).set(n, v)); setRow(null); }} />
    </Sheet>
  );
}

/** What the form shows for a saved plan. */
function planForm(p: Plan, entries: Entry[], unit: Unit) {
  const of = (act: string) => entries.find((e) => e.src?.kind === 'plan' && e.src.id === p.id && e.src.act === act);
  const walletOf = (e?: Entry) => (e?.meta.form === 'simple' ? e.meta.walletId : undefined);
  const received = of('start');
  const downEntry = of('down') ?? of('fee');
  const recorded = paidRows(p, entries);
  const open = p.rows.find((r) => !r.pre && !recorded.has(r.n));
  const paid = p.rows.filter((r) => r.pre || recorded.has(r.n)).length;
  const type: PlanType = providerByCode(p.provider) ? (p.provider as PlanType) : p.kind;
  const known = p.boughtOn ?? received?.date ?? downEntry?.date ?? p.pendingStart?.date;
  const start: 'new' | 'old' = !p.noTotal && (received || downEntry || p.pendingStart || p.fee || (p.kind === 'purchase' && !p.rows.some((r) => r.pre))) ? 'new' : 'old';
  const price = p.price ?? p.principal + (p.down ?? 0);
  const buys = type === 'purchase';
  const instRials = open || p.rows.length ? rowAmount(open ?? p.rows[p.rows.length - 1]) : 0;
  const mode: Mode = p.noTotal ? 'left' : 'full';
  return {
    type, mode, start, paid, instRials,
    count: p.noTotal ? p.rows.length - paid : p.rows.length,
    how: (p.rate ? 'rate' : 'amount') as How,
    money: p.noTotal ? 0 : fromRials(buys ? price : p.principal, unit),
    financed: p.noTotal ? 0 : buys ? Math.max(0, fromRials(price, unit) - fromRials(p.down ?? 0, unit)) : fromRials(p.principal, unit),
    down: fromRials((buys ? p.down : p.fee) ?? 0, unit),
    rate: p.rate ? String(p.rate) : '',
    inst: fromRials(instRials, unit),
    way: (p.way ?? '') as WayId | '',
    feePct: String(p.feePct ?? 0),
    known,
    startDate: known ?? dayOf(p.createdAt),
    receiveWalletId: walletOf(received) || (p.kind === 'loan' ? p.walletId : undefined) || '',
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
