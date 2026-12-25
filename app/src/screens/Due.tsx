/**
 * Part 3 — "What's due": upcoming list, repeating items, loans & instalment purchases, cheques.
 * Also the small pieces used elsewhere: the Home card, the watcher that brings in a loan on its day and
 * shows notifications, and the sheets that record a due item.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CheckCircle2, Bell, BellOff, BellRing, CalendarClock, CalendarPlus, Check, CircleDot, FileText, Landmark, Pencil, Plus, Repeat as RepeatIcon, ShoppingBag, SkipForward, Trash2, TriangleAlert, Undo2, X,
} from 'lucide-react';
import { BankBadge, WalletMark } from '../components/Bank';
import { CatIcon } from '../components/CatIcon';
import { ChequeSheet, PlanSheet, RecurringSheet, ScheduleTable, type ChequeSheetState, type InstalmentState, type PlanSheetState, type RecurringSheetState } from '../components/DueForms';
import { FieldError, FormAlert, need, useForm } from '../components/Form';
import { AmountInput, CategoryField, formatJalali, JalaliCalendar, PersonField } from '../components/Inputs';
import { WalletField } from '../components/PickField';
import { BigAmount, ConfirmPopup, DeleteButton, Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import { bankByCode, defaultBankName } from '../data/banks';
import { db, isMoney, type Cheque, type ChequeStatus, type Entry, type Plan, type PlanRow, type Recurring } from '../lib/db';
import {
  advanceRecurring, buildIcs, cashCheque, chequeEntries, chequeStatus, daysBetween, deletePlan, doneToday, dueItems, needsAttention, notifyDue, notifyOn, notifySupported, NOTIFY_ON_KEY,
  passCheque, payInstalment, planStatus, recordRecurring, returnedCheques, rowAmount, setChequeState, startPlans, type DueItem,
} from '../lib/due';
import { syncNow } from '../lib/sync';
import { chequeName, chequeStatusKey, dueDay, instalmentLabel, itemTitle, lenderName, lookMaps, namedByLender, recurringName, relDays, repeatText, type DueLook } from '../lib/due-text';
import { share } from '../lib/export/share';
import { formatMoney, unitLabel } from '../lib/format';
import { todayISO } from '../lib/jalali';
import { amountInWords, formatNumber, fromRials, localDigits, toRials } from '../lib/money';
import { useKept } from '../lib/back';
import { useSettings } from '../lib/settings';
import { categoryPath, catName, deleteEntry, restoreEntry, useCategories, useCheques, useEntries, usePeople, usePlans, useRecurring, useWallets, walletName } from '../lib/store';

// =====================================================================================
// Data
// =====================================================================================
export function useDue(horizon = 60) {
  const { t, lang } = useSettings();
  const recurring = useRecurring();
  const plans = usePlans();
  const cheques = useCheques();
  const entries = useEntries();
  const cats = useCategories();
  const wallets = useWallets(true);
  const people = usePeople(true);
  const look: DueLook = useMemo(
    () => ({ t, lang, cats: lookMaps(cats), wallets: lookMaps(wallets), people: lookMaps(people), recurring: lookMaps(recurring), plans: lookMaps(plans), cheques: lookMaps(cheques) }),
    [t, lang, cats, wallets, people, recurring, plans, cheques],
  );
  // Today's date is part of the key, so the list moves on after midnight (local time, like todayISO()).
  const today = todayISO();
  const items = useMemo(() => dueItems({ recurring, plans, cheques, entries }, today, horizon), [recurring, plans, cheques, entries, horizon, today]);
  const done = useMemo(() => doneToday({ recurring, plans, cheques, entries }, today), [recurring, plans, cheques, entries, today]);
  const attention = useMemo(() => items.filter(needsAttention), [items]);
  const returned = useMemo(() => returnedCheques(cheques, entries, today), [cheques, entries, today]);
  return { items, attention, done, returned, look, recurring, plans, cheques, entries, wallets, cats, people };
}

const ToneIcon = ({ i, look }: { i: DueItem; look: DueLook }) => {
  if (i.returned) return <TriangleAlert size={20} />;
  if (i.type === 'cheque') return <FileText size={20} />;
  if (i.type === 'plan') return look.plans.get(i.id)?.kind === 'purchase' ? <ShoppingBag size={20} /> : <Landmark size={20} />;
  const r = look.recurring.get(i.id);
  if (r?.kind === 'transfer') return <ArrowLeftRight size={20} />;
  return <CatIcon name={look.cats.get(r?.categoryId ?? '')?.icon} />;
};

function DueRow({ i, look, onOpen, withAccount, plain }: { i: DueItem; look: DueLook; onOpen: (i: DueItem) => void; withAccount?: boolean; plain?: boolean }) {
  const { t, lang, unit } = useSettings();
  const kind = i.tone === 'out' ? 'kind-expense' : i.tone === 'in' ? 'kind-income' : 'kind-transfer';
  // The day is said once, the same on Home and in "What's due" (dueDay); only a late one also says how late.
  const sub = [dueDay(i.date, i.days, t, lang)];
  if (i.done) sub.push(t(i.tone === 'out' ? 'due.paidDone' : 'due.doneToday'));
  else if (i.days < 0 && !i.returned) sub.push(relDays(i.days, t, lang));
  if (withAccount && i.walletId) sub.push(walletName(look.wallets.get(i.walletId), lang));
  return (
    <li>
      <button type="button" className={'tx-row' + (i.done ? ' is-done' : i.returned ? ' is-returned' : '')} onClick={() => onOpen(i)}>
        <span className={'tx-icon ' + kind}>{i.done ? <CheckCircle2 size={20} /> : <ToneIcon i={i} look={look} />}</span>
        <span className="tx-main">
          <b>{itemTitle(i, look)}</b>
          <small className={i.days < 0 || i.returned ? 'is-out' : undefined}>{sub.join(' · ')}</small>
        </span>
        <span className={'tx-amount ' + (i.returned ? 'is-out' : plain ? 'is-plain' : 'is-' + i.tone)}>
          <span className="num">{plain || i.returned ? '' : i.tone === 'out' ? '−' : i.tone === 'in' ? '+' : ''}{formatMoney(i.amount, unit, lang)}</span>
        </span>
      </button>
    </li>
  );
}

// =====================================================================================
// Recording a due item
// =====================================================================================
type Confirm = { item: DueItem } | null;

function ConfirmDueSheet({ state, look, onClose, onEdit }: { state: Confirm; look: DueLook; onClose: () => void; onEdit: (i: DueItem) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [walletId, setWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [pick, setPick] = useState(false);
  const i = state?.item;
  const rec = i?.type === 'rec' ? look.recurring.get(i.id) : undefined;
  const plan = i?.type === 'plan' ? look.plans.get(i.id) : undefined;
  const row = plan?.rows.find((r) => r.n === i?.n);
  const move = rec?.kind === 'transfer';

  useEffect(() => {
    if (!i) return;
    const today = todayISO();
    setAmount(fromRials(i.amount, unit));
    setDate(i.date <= today ? i.date : today);
    // An instalment has no account of its own: the user says it at each payment (0.19.0, Shahab).
    setWalletId(rec?.walletId ?? '');
    setToWalletId(rec?.toWalletId ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i?.key]);

  const form = useForm([i?.key], () => [
    need(!amount, 'amount', t('tx.needAmount')),
    need(!walletId, 'wallet', t(move ? 'tx.needFromWallet' : i?.tone === 'in' ? 'tx.needToWalletIn' : 'tx.needWallet')),
    need(move && (!toWalletId || toWalletId === walletId), 'to', t(wallets.filter(isMoney).length < 2 ? 'tx.needTwoWallets' : 'tx.needToWallet')),
  ]);
  if (!i || (!rec && !plan)) return null;
  const tone = i.tone === 'out' ? 'expense' : i.tone === 'in' ? 'income' : 'transfer';
  const rials = toRials(amount, unit);

  const record = form.save(async () => {
    if (rec) await recordRecurring(rec, i.date, { amount: rials, date, walletId, toWalletId: move ? toWalletId : undefined });
    else if (plan && row) await payInstalment(plan, row, { amount: rials, date, walletId, noteLabel: instalmentLabel(row.n, plan.rows.length, t, lang) });
    toast({ text: t('tx.saved') });
    onClose();
  });
  const skip = async () => {
    if (!rec) return;
    await advanceRecurring(rec, i.date);
    toast({ text: t('due.skipped'), action: { label: t('undo'), run: () => db.recurring.update(rec.id, { next: rec.next }) } });
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={itemTitle(i, look)}
      form={form}
      footer={
        <div className="foot-row">
          {rec && <button type="button" className="btn-ghost" onClick={skip}><SkipForward size={18} /> {t('due.skip')}</button>}
          <button type="button" className={'btn-primary is-block tone-' + tone} onClick={record}><Check size={18} /> {t('due.record')}</button>
        </div>
      }
    >
      <p className="muted">
        {t('due.dueOn')} {dueDay(i.date, i.days, t, lang)}{i.days < 0 && <> · <span className="is-out">{relDays(i.days, t, lang)}</span></>}
      </p>
      <AmountInput value={amount} onChange={setAmount} tone={tone} label={t('tx.amount')} error={form.err('amount')} />
      <div className="field">
        <span className="field-label">{t('tx.date')}</span>
        <button type="button" className="when-btn" onClick={() => setPick(true)}>{formatJalali(date, lang, true)}</button>
      </div>
      <Sheet open={pick} onClose={() => setPick(false)} title={t('tx.date')}>
        <JalaliCalendar value={date} onPick={(d) => { setDate(d); setPick(false); }} />
      </Sheet>
      <div className="field">
        <span className="field-label">{t(move ? 'tx.from' : i.tone === 'in' ? 'tx.walletIncome' : 'tx.walletExpense')}</span>
        <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t(move ? 'tx.from' : i.tone === 'in' ? 'tx.walletIncome' : 'tx.walletExpense')} />
        <FieldError text={form.err('wallet')} />
      </div>
      {move && (
        <div className="field">
          <span className="field-label">{t('tx.to')}</span>
          <WalletField wallets={wallets} value={toWalletId} onChange={setToWalletId} label={t('tx.to')} exclude={walletId} />
          <FieldError text={form.err('to')} />
        </div>
      )}
      <button type="button" className="link-btn" onClick={() => onEdit(i)}>{rec ? t('due.editItem') : t('due.openPlan')}</button>
    </Sheet>
  );
}

/** Everything needed to act on due items from any screen: open(item) and the sheets. */
export function useDueActions(look: DueLook, onOpenEntry?: (e: Entry) => void) {
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [recSheet, setRecSheet] = useState<RecurringSheetState>({ open: false });
  const [planSheet, setPlanSheet] = useState<PlanSheetState>({ open: false });
  const [chqSheet, setChqSheet] = useState<ChequeSheetState>({ open: false });
  const [planId, setPlanId] = useState<string | null>(null);
  const [chqId, setChqId] = useState<string | null>(null);
  const open = (i: DueItem) => (i.type === 'cheque' ? setChqId(i.id) : i.type === 'plan' && i.n === 0 ? setPlanId(i.id) : setConfirm({ item: i }));
  const edit = (i: DueItem) => {
    setConfirm(null);
    if (i.type === 'rec') setRecSheet({ open: true, edit: look.recurring.get(i.id) });
    else if (i.type === 'plan') setPlanId(i.id);
  };
  const sheets = (
    <>
      <ConfirmDueSheet state={confirm} look={look} onClose={() => setConfirm(null)} onEdit={edit} />
      <RecurringSheet state={recSheet} onClose={() => setRecSheet({ open: false })} />
      <PlanSheet state={planSheet} onClose={() => setPlanSheet({ open: false })} />
      <ChequeSheet state={chqSheet} onClose={() => setChqSheet({ open: false })} />
      <PlanDetail id={planId} look={look} onClose={() => setPlanId(null)} onPay={(item) => setConfirm({ item })} onEdit={(p) => setPlanSheet({ open: true, edit: p })} onOpenEntry={onOpenEntry} />
      <ChequeDetail id={chqId} look={look} onClose={() => setChqId(null)} onEdit={(c) => setChqSheet({ open: true, edit: c })} />
    </>
  );
  return {
    open,
    sheets,
    newRecurring: () => setRecSheet({ open: true }),
    editRecurring: (r: Recurring) => setRecSheet({ open: true, edit: r }),
    newPlan: () => setPlanSheet({ open: true }),
    openPlan: (id: string) => setPlanId(id),
    newCheque: (dir: Cheque['dir'] = 'out') => setChqSheet({ open: true, dir }),
    openCheque: (id: string) => setChqId(id),
  };
}

// =====================================================================================
// Plan details
// =====================================================================================
function PlanDetail({ id, look, onClose, onPay, onEdit, onOpenEntry }: { id: string | null; look: DueLook; onClose: () => void; onPay: (i: DueItem) => void; onEdit: (p: Plan) => void; onOpenEntry?: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const entries = useEntries();
  const [asking, setAsking] = useState(false);
  const p = id ? look.plans.get(id) : undefined;
  useEffect(() => setAsking(false), [id]);
  if (!id || !p) return null;
  const st = planStatus(p, entries);
  const today = todayISO();
  const fmt = (r: number) => formatMoney(r, unit, lang);
  const u = unitLabel(unit, lang);
  const total = p.rows.length;
  /** Instalments recorded in the app: deleting asks what happens to them. */
  const paidHere = st.paid.size > 0;
  // A loan named after its bank doesn't say the bank twice.
  const who = namedByLender(p) ? '' : lenderName(p, look);

  const state = (r: PlanRow): InstalmentState => (r.pre || st.paid.has(r.n) ? 'paid' : r.due < today ? 'late' : r.n === st.next?.n ? 'next' : 'open');
  const onRow = (r: PlanRow) => {
    if (r.pre) return;
    const e = st.paid.get(r.n);
    if (e) {
      if (onOpenEntry) {
        onClose();
        onOpenEntry(e);
      }
      return;
    }
    onPay({ key: `plan:${p.id}:${r.n}`, type: 'plan', id: p.id, n: r.n, date: r.due, amount: rowAmount(r), tone: 'out', remind: p.remind, days: daysBetween(today, r.due) });
  };
  const remove = async (withPayments: boolean) => {
    const keep = await db.entries.filter((e) => e.src?.kind === 'plan' && e.src.id === p.id && (withPayments || e.src.act === 'start' || e.src.act === 'down')).toArray();
    await deletePlan(p, withPayments);
    onClose();
    toast({ text: t('due.planDeleted'), action: { label: t('undo'), run: async () => { await db.plans.put(p); for (const e of keep) await restoreEntry(e); } } });
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={p.name}
      full
      footer={
        <div className="foot-row">
          <button type="button" className="btn-ghost is-danger" onClick={() => setAsking(true)} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
          <button type="button" className="btn-ghost" onClick={() => onEdit(p)}>{t('edit')}</button>
          {st.next && <button type="button" className="btn-primary is-block tone-expense" onClick={() => onRow(st.next!)}>{t('due.payNext')}</button>}
        </div>
      }
    >
      <p className="muted">
        {[t(p.kind === 'loan' ? 'due.kindLoan' : 'due.kindPurchase'), who, p.rate ? `${t('due.rate')} ${localDigits(String(p.rate), lang)}٪` : ''].filter(Boolean).join(lang === 'fa' ? '، ' : ', ')}
      </p>
      <div className="tiles">
        <div className="tile"><small>{t('due.leftToPay')}</small><b className="num is-out">{fmt(st.leftTotal)}</b><small>{u}</small></div>
        <div className="tile"><small>{t('due.leftPrincipal')}</small><b className="num">{fmt(st.leftPrincipal)}</b><small>{u}</small></div>
        <div className="tile"><small>{t('due.progress')}</small><b>{formatNumber(st.done, lang)} / {formatNumber(total, lang)}</b><small>{t('due.instalments')}</small></div>
        <div className="tile"><small>{t('due.totalInterest')}</small><b className="num is-out">{fmt(st.totalInterest)}</b><small>{u}</small></div>
      </div>
      <span className="mini-bar is-big" aria-hidden="true"><span style={{ width: `${(st.done / total) * 100}%` }} /></span>
      {st.finished && <p className="hint is-in">{t('due.planDone')}</p>}
      <ScheduleTable rows={p.rows} state={state} onRow={onRow} canOpen={(r) => !r.pre} />
      <ConfirmPopup
        open={asking}
        onClose={() => setAsking(false)}
        title={t('deleteAsk').replace('{name}', p.name)}
        text={paidHere ? t('due.deletePlanQ') : undefined}
        yes={paidHere ? [{ label: t('due.deletePlanOnly'), run: () => remove(false) }, { label: t('due.deletePlanAll'), run: () => remove(true) }] : [{ label: t('delete'), run: () => remove(false) }]}
      />
    </Sheet>
  );
}

// =====================================================================================
// Cheque details and actions
// =====================================================================================
type ChqAction = null | 'cash' | 'pass';

function ChequeDetail({ id, look, onClose, onEdit }: { id: string | null; look: DueLook; onClose: () => void; onEdit: (c: Cheque) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const entries = useEntries();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople();
  const [action, setAction] = useState<ChqAction>(null);
  const [asking, setAsking] = useState(false);
  const [date, setDate] = useState(todayISO());
  const [walletId, setWalletId] = useState('');
  const [toPerson, setToPerson] = useState('');
  const [toCat, setToCat] = useState<string | undefined>();
  const [pick, setPick] = useState(false);
  const c = id ? look.cheques.get(id) : undefined;
  useEffect(() => {
    setAction(null);
    setAsking(false);
    if (!c) return;
    const today = todayISO();
    setDate(c.due < today ? c.due : today);
    setWalletId(c.walletId ?? ''); // the cheque's own account, else none chosen (Ali, 0.10.4)
    setToPerson('');
    setToCat(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const form = useForm([id, action], () =>
    action === 'pass'
      ? [need(!toPerson && !toCat, 'to', t('due.needPassTo'))]
      : [need(!walletId, 'wallet', t(c?.dir === 'in' ? 'tx.needToWalletIn' : 'tx.needWallet'))],
  );
  if (!id || !c) return null;
  const status = chequeStatus(c, entries);
  const fmt = (r: number) => formatMoney(r, unit, lang);
  const note = chequeName(c, look) + (c.sayad ? ` · ${t('due.sayadShort')} ${c.sayad.slice(-6)}` : '');

  const doCash = form.save(async () => {
    await cashCheque(c, { date, walletId, note });
    toast({ text: t('due.chqCashedToast') });
    setAction(null);
  });
  const doPass = form.save(async () => {
    await passCheque(c, { date, toPersonId: toPerson || undefined, toCategory: toCat, note: `${note} → ${people.find((p) => p.id === toPerson)?.name ?? catName(look.cats.get(toCat ?? ''), lang)}` });
    toast({ text: t('due.chqPassedToast') });
    setAction(null);
  });
  const doState = async (s: 'bounced' | 'cancelled' | 'waiting') => {
    const before = { ...c };
    const gone = chequeEntries(c, entries);
    await setChequeState(c, s, todayISO());
    toast({
      text: t(chequeStatusKey(s)),
      action: { label: t('undo'), run: async () => { await db.cheques.put(before); for (const e of gone) await restoreEntry(e); } },
    });
  };
  const doDelete = async () => {
    const gone = chequeEntries(c, entries);
    for (const e of gone) await deleteEntry(e.id);
    await db.cheques.delete(c.id);
    onClose();
    toast({ text: t('due.chqDeleted'), action: { label: t('undo'), run: async () => { await db.cheques.put(c); for (const e of gone) await restoreEntry(e); } } });
  };

  const today = todayISO();
  const days = daysBetween(today, c.due);
  const out = c.dir === 'out';
  const wallet = c.walletId ? look.wallets.get(c.walletId) : undefined;
  const acc = wallet ? walletName(wallet, lang) : '';
  const bank = out ? undefined : bankByCode(c.bank);
  const who = look.people.get(c.personId ?? '')?.name ?? '';
  const facts: [string, string][] = [];
  if (c.categoryId) facts.push([t(out ? 'due.chqFor' : 'due.chqForIn'), categoryPath(cats, c.categoryId, lang)]);
  if (!out && status === 'cashed' && acc) facts.push([t('due.depositedTo'), acc]);
  if (status === 'passed' && (c.passedTo || c.passedCategory)) facts.push([t('due.passedTo'), look.people.get(c.passedTo ?? '')?.name ?? catName(look.cats.get(c.passedCategory ?? ''), lang)]);
  if (c.serial) facts.push([t('due.serial'), localDigits(c.serial, lang)]);
  if (c.issued) facts.push([t('due.issued'), formatJalali(c.issued, lang)]);
  facts.push([t(out ? 'due.registeredOutShort' : 'due.registeredInShort'), t(c.registered ? 'due.yes' : 'due.no')]);
  if (c.note) facts.push([t('tx.note'), c.note]);

  const dateBtn = (
    <div className="field">
      <span className="field-label">{t('tx.date')}</span>
      <button type="button" className="when-btn" onClick={() => setPick(true)}>{formatJalali(date, lang, true)}</button>
      <Sheet open={pick} onClose={() => setPick(false)} title={t('tx.date')}>
        <JalaliCalendar value={date} onPick={(d) => { setDate(d); setPick(false); }} />
      </Sheet>
    </div>
  );

  return (
    <Sheet
      open onClose={onClose} title={chequeName(c, look)} full
      action={<button type="button" className="icon-btn" onClick={() => onEdit(c)} aria-label={t('due.chqEdit')} title={t('due.chqEdit')}><Pencil size={20} /></button>}
    >
      {/* The cheque itself, laid out like the paper one: bank and status, amount and words, who and when, Sayad ID. */}
      <section className={'chq-paper ' + (status === 'bounced' ? 'is-returned' : out ? 'is-out' : 'is-in')}>
        <div className="chq-top">
          {wallet && out ? <WalletMark w={wallet} size={36} /> : bank ? <BankBadge code={bank.code} size={36} /> : <span className={'tx-icon ' + (out ? 'kind-expense' : 'kind-income')}><FileText size={20} /></span>}
          <span className="chq-bank">
            <small>{t(out ? 'due.chqOut' : 'due.chqIn')}</small>
            <b>{out ? acc || t('due.addCheque') : bank ? defaultBankName(bank, lang) : t('due.addCheque')}</b>
          </span>
          <span className={'chq-status st-' + status}>{status === 'bounced' && <TriangleAlert size={16} aria-hidden="true" />}{t(chequeStatusKey(status))}</span>
        </div>
        <BigAmount value={fmt(c.amount)} unit={unitLabel(unit, lang)} tone={out || status === 'bounced' ? 'is-out' : 'is-in'} />
        <p className="chq-words">{amountInWords(fromRials(c.amount, unit), unit, lang)}</p>
        <dl className="chq-lines">
          <div><dt>{t(out ? 'due.payee' : 'due.drawer')}</dt><dd>{who || '—'}</dd></div>
          <div>
            <dt>{t('due.chqDue')}</dt>
            <dd>{dueDay(c.due, days, t, lang)}{status === 'waiting' && days < 0 && <small className="is-out">{relDays(days, t, lang)}</small>}</dd>
          </div>
          {c.sayad && <div><dt>{t('due.sayadShort')}</dt><dd className="num" dir="ltr">{localDigits(c.sayad.replace(/(\d{4})(?=\d)/g, '$1 '), lang)}</dd></div>}
        </dl>
      </section>

      {action === 'cash' && (
        <section className="card action-card">
          <h3>{c.dir === 'out' ? t('due.cashOut') : t('due.cashIn')}</h3>
          {dateBtn}
          <div className="field">
            <span className="field-label">{c.dir === 'out' ? t('due.chqAccount') : t('due.depositTo')}</span>
            <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('due.depositTo')} />
            <FieldError text={form.err('wallet')} />
          </div>
          <FormAlert form={form} inline />
          <div className="foot-row">
            <button type="button" className="btn-ghost" onClick={() => setAction(null)}>{t('cancel')}</button>
            <button type="button" className={'btn-primary is-block tone-' + (c.dir === 'out' ? 'expense' : 'income')} onClick={doCash}>{t('due.record')}</button>
          </div>
        </section>
      )}
      {action === 'pass' && (
        <section className="card action-card">
          <h3>{t('due.passTitle')}</h3>
          {dateBtn}
          <div className="field">
            <span className="field-label">{t('due.passToPerson')}</span>
            <PersonField people={people.filter((p) => p.id !== c.personId)} value={toPerson} onChange={setToPerson} />
            <FieldError text={form.err('to')} />
          </div>
          <div className="field">
            <span className="field-label">{toPerson ? t('due.passForCat') : t('due.passToCat')} <small>({t('optional')})</small></span>
            <CategoryField cats={cats} kind="expense" value={toCat} onChange={setToCat} path={categoryPath(cats, toCat, lang)} />
          </div>
          <FormAlert form={form} inline />
          <div className="foot-row">
            <button type="button" className="btn-ghost" onClick={() => setAction(null)}>{t('cancel')}</button>
            <button type="button" className="btn-primary is-block" onClick={doPass}>{t('due.passBtn')}</button>
          </div>
        </section>
      )}

      {/* What happened to it. A returned cheque can still be paid later, so clearing it stays the main button. */}
      {!action && (
        <div className="chq-actions">
          {(status === 'waiting' || status === 'bounced') && (
            <button type="button" className={'btn-primary is-block tone-' + (out ? 'expense' : 'income')} onClick={() => setAction('cash')}><Check size={18} aria-hidden="true" /> {t(out ? 'due.cashOut' : 'due.cashIn')}</button>
          )}
          <div className="chq-more">
            {status === 'waiting' && !out && <button type="button" className="btn-ghost" onClick={() => setAction('pass')}><ArrowLeftRight size={18} aria-hidden="true" /> {t('due.passBtn')}</button>}
            {(status === 'waiting' || status === 'passed') && <button type="button" className="btn-ghost is-danger" onClick={() => doState('bounced')}><TriangleAlert size={18} aria-hidden="true" /> {t(status === 'passed' ? 'due.bouncedAfterPass' : 'due.markBounced')}</button>}
            {(status === 'waiting' || status === 'bounced') && <button type="button" className="btn-ghost" onClick={() => doState('cancelled')}><X size={18} aria-hidden="true" /> {t(out ? 'due.markCancelledOut' : 'due.markCancelledIn')}</button>}
            {status !== 'waiting' && <button type="button" className="btn-ghost" onClick={() => doState('waiting')}><Undo2 size={18} aria-hidden="true" /> {t('due.backToWaiting')}</button>}
          </div>
        </div>
      )}

      <dl className="facts chq-facts">
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>

      {(c.history?.length ?? 0) > 0 && (
        <section>
          <h3 className="list-title">{t('due.history')}</h3>
          <ul className="chq-history">
            {[...(c.history ?? [])].reverse().map((h, k) => (
              <li key={k} className={'st-' + h.status}><CircleDot size={14} aria-hidden="true" /> <span>{t(chequeStatusKey(h.status))}</span> <small>{formatJalali(h.date, lang)}</small></li>
            ))}
          </ul>
        </section>
      )}

      <DeleteButton label={t('due.chqDelete')} onClick={() => setAsking(true)} />
      <ConfirmPopup open={asking} onClose={() => setAsking(false)} title={t('due.chqDeleteQ')} yes={[{ label: t('delete'), run: doDelete }]} />
    </Sheet>
  );
}

// =====================================================================================
// Watcher: a loan arriving on its day, notifications, the badge
// =====================================================================================
export function DueWatcher({ onCount }: { onCount: (n: number) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const { attention, look } = useDue(31);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    // What other devices did meanwhile comes first (at once when offline or not logged in).
    syncNow().then(() => startPlans()).then((n) => {
      if (n) toast({ text: t('due.started') });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => onCount(attention.length), [attention.length, onCount]);

  useEffect(() => {
    const send = () =>
      notifyDue(
        attention.map((i) => ({
          key: i.key,
          title: itemTitle(i, look),
          body: `${formatMoney(i.amount, unit, lang)} ${unitLabel(unit, lang)} · ${dueDay(i.date, i.days, t, lang)}${i.days < 0 ? ` · ${relDays(i.days, t, lang)}` : ''}`,
        })),
      );
    send();
    const onVis = () => document.visibilityState === 'visible' && send();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [attention, look, unit, lang, t]);
  return null;
}

// =====================================================================================
// Home card
// =====================================================================================

/**
 * Home: one card for everything due (Shahab, 0.8.2: the old "What's due" and "Today's instalments and cheques"
 * cards showed the same things; now merged), right under the account cards. Sections: today (all of today's
 * items, including ones already recorded, marked done), overdue, and coming up. No item is shown twice.
 */
export function HomeDueCard({ onSeeAll, onOpenEntry }: { onSeeAll: () => void; onOpenEntry: (e: Entry) => void }) {
  const { t, lang } = useSettings();
  const due = useDue(31);
  const { look, items, attention, done, returned, entries } = due;
  const act = useDueActions(look, onOpenEntry);
  const today = [...items.filter((i) => i.days === 0), ...done];
  const overdue = items.filter((i) => i.days < 0);
  const ahead = attention.filter((i) => i.days > 0);
  const soon = ahead.length ? ahead.slice(0, 4) : items.filter((i) => i.days > 0 && i.days <= 7).slice(0, 3);
  const next = items.find((i) => i.days > 0);
  const hidden = ahead.length - Math.min(ahead.length, soon.length);
  const open = (i: DueItem) => {
    if (i.done && i.entryId) {
      const e = entries.find((x) => x.id === i.entryId);
      if (e) return onOpenEntry(e);
    }
    act.open(i);
  };
  const list = (l: DueItem[]) => <ul className="tx-list">{l.map((i) => <DueRow key={i.key + (i.done ? ':done' : '')} i={i} look={look} onOpen={open} withAccount plain />)}</ul>;
  return (
    <>
      <section className="card due-card today-card">
        <div className="card-head">
          <h2><CalendarClock size={18} /> {t('due.homeTitle')}</h2>
          <button type="button" className="link-btn" onClick={onSeeAll}>{t('home.seeAll')}</button>
        </div>
        <h3 className="due-sub">{t('due.today')}</h3>
        {today.length ? list(today) : <p className="muted small">{t('due.todayEmpty')}</p>}
        {overdue.length > 0 && (
          <>
            <h3 className="due-sub is-out">{t('due.overdue')}</h3>
            {list(overdue)}
          </>
        )}
        {returned.length > 0 && (
          <>
            <h3 className="due-sub is-out">{t('due.returned')}</h3>
            {list(returned)}
          </>
        )}
        <h3 className="due-sub">{t('due.comingUp')}</h3>
        {soon.length ? list(soon) : <p className="muted small">{next ? t('due.nothingSoon').replace('{d}', dueDay(next.date, next.days, t, lang)) : t('due.nothingAhead')}</p>}
        {hidden > 0 && <button type="button" className="link-btn" onClick={onSeeAll}>{t('due.more').replace('{n}', formatNumber(hidden, lang))}</button>}
      </section>
      {act.sheets}
    </>
  );
}

// =====================================================================================
// The screen
// =====================================================================================
type DueTab = 'upcoming' | 'recurring' | 'plans' | 'cheques';

export function DueScreen({ onBack, onOpenEntry }: { onBack: () => void; onOpenEntry: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const [tab, setTab] = useKept<DueTab>('due.tab', 'upcoming');
  const data = useDue(60);
  const { items, returned, look, recurring, plans, cheques, entries } = data;
  const act = useDueActions(look, onOpenEntry);
  const fmt = (r: number) => formatMoney(r, unit, lang);
  const u = unitLabel(unit, lang);

  const exportCalendar = async () => {
    const all = dueItems({ recurring, plans, cheques, entries }, todayISO(), 366).filter((i) => i.days >= -31);
    if (!all.length) return toast({ text: t('due.calEmpty') });
    const blob = buildIcs(
      all.map((i) => ({ key: i.key, date: i.date, title: `${itemTitle(i, look)} — ${fmt(i.amount)} ${u}`, detail: `TraWealth · ${t(i.type === 'cheque' ? 'due.tabCheques' : i.type === 'plan' ? 'due.tabPlans' : 'due.tabRecurring')}`, remind: i.remind })),
      t('due.calName'),
    );
    const r = await share(blob, 'TraWealth-due.ics', t('due.calName'));
    if (r !== 'cancelled') toast({ text: t('due.calDone') });
  };

  return (
    <SubScreen
      title={t('due.title')}
      onBack={onBack}
      action={
        <button type="button" className="icon-btn" onClick={exportCalendar} aria-label={t('due.addCalendar')} title={t('due.addCalendar')}><CalendarPlus size={20} /></button>
      }
    >
      <Segmented<DueTab>
        label={t('due.title')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'upcoming', label: t('due.tabUpcoming') },
          { value: 'recurring', label: t('due.tabRecurring') },
          { value: 'plans', label: t('due.tabPlans') },
          { value: 'cheques', label: t('due.tabCheques') },
        ]}
      />
      {tab === 'upcoming' && <Upcoming items={items} returned={returned} look={look} act={act} onCalendar={exportCalendar} empty={!recurring.length && !plans.length && !cheques.length} />}
      {tab === 'recurring' && <RecurringList list={recurring} look={look} act={act} />}
      {tab === 'plans' && <PlanList list={plans} entries={entries} look={look} act={act} />}
      {tab === 'cheques' && <ChequeList list={cheques} entries={entries} look={look} act={act} />}
      {act.sheets}
    </SubScreen>
  );
}

type Act = ReturnType<typeof useDueActions>;

function AddRow({ act }: { act: Act }) {
  const { t } = useSettings();
  return (
    <div className="chips due-add">
      <button type="button" className="chip" onClick={act.newRecurring}><RepeatIcon size={16} /> {t('due.addRecurring')}</button>
      <button type="button" className="chip" onClick={act.newPlan}><Landmark size={16} /> {t('due.addPlan')}</button>
      <button type="button" className="chip" onClick={() => act.newCheque()}><FileText size={16} /> {t('due.addCheque')}</button>
    </div>
  );
}

function NotifyCard() {
  const { t } = useSettings();
  const toast = useToast();
  const [, force] = useState(0);
  if (!notifySupported()) return <p className="hint">{t('due.notifyUnsupported')}</p>;
  const perm = Notification.permission;
  const on = notifyOn();
  const turnOn = async () => {
    const p = perm === 'granted' ? 'granted' : await Notification.requestPermission();
    if (p === 'granted') {
      localStorage.setItem(NOTIFY_ON_KEY, '1');
      toast({ text: t('due.notifyOnToast') });
    } else toast({ text: t('due.notifyBlocked') });
    force((n) => n + 1);
  };
  const turnOff = () => {
    localStorage.removeItem(NOTIFY_ON_KEY);
    force((n) => n + 1);
  };
  return (
    <div className="notify-row">
      {on ? <BellRing size={18} className="is-in" /> : perm === 'denied' ? <BellOff size={18} className="muted" /> : <Bell size={18} className="muted" />}
      <span className="small">{on ? t('due.notifyOn') : perm === 'denied' ? t('due.notifyBlocked') : t('due.notifyAsk')}</span>
      {on ? (
        <button type="button" className="link-btn" onClick={turnOff}>{t('due.notifyTurnOff')}</button>
      ) : perm !== 'denied' ? (
        <button type="button" className="chip" onClick={turnOn}>{t('due.notifyTurnOn')}</button>
      ) : null}
    </div>
  );
}

/** What there is to pay (red) and to receive (green): each on its own row, words and amount on one line at any size. */
function SumRows({ out, in: into }: Record<'out' | 'in', [label: string, amount: number]>) {
  const { lang, unit } = useSettings();
  const u = unitLabel(unit, lang);
  // One size for both rows: the longer one decides (--n = its number of characters).
  const n = Math.max(...[out, into].map(([label, amount]) => label.length + formatMoney(amount, unit, lang).length + u.length));
  const row = (dir: Cheque['dir'], [label, amount]: [string, number]) => (
    <div className={'sum-row is-' + dir}>
      <span className="stat-icon" aria-hidden="true">{dir === 'out' ? <ArrowUpFromLine size={16} /> : <ArrowDownToLine size={16} />}</span>
      <span className="sum-line"><span>{label}</span><b className="num">{formatMoney(amount, unit, lang)} <small>{u}</small></b></span>
    </div>
  );
  return <div className="sum-rows" style={{ '--n': n } as CSSProperties}>{row('out', out)}{row('in', into)}</div>;
}

function Upcoming({ items, returned, look, act, onCalendar, empty }: { items: DueItem[]; returned: DueItem[]; look: DueLook; act: Act; onCalendar: () => void; empty: boolean }) {
  const { t } = useSettings();
  if (empty) {
    return (
      <div className="empty">
        <CalendarClock size={40} className="muted" />
        <h2>{t('due.emptyTitle')}</h2>
        <p>{t('due.emptyText')}</p>
        <AddRow act={act} />
      </div>
    );
  }
  const groups: { key: string; title: string; list: DueItem[]; cls?: string }[] = [
    { key: 'returned', title: t('due.returned'), list: returned, cls: 'is-out' },
    { key: 'late', title: t('due.gLate'), list: items.filter((i) => i.days < 0), cls: 'is-out' },
    { key: 'today', title: t('today'), list: items.filter((i) => i.days === 0) },
    { key: 'week', title: t('due.gWeek'), list: items.filter((i) => i.days > 0 && i.days <= 7) },
    { key: 'month', title: t('due.gMonth'), list: items.filter((i) => i.days > 7 && i.days <= 31) },
    { key: 'later', title: t('due.gLater'), list: items.filter((i) => i.days > 31) },
  ];
  const sum = (tone: 'out' | 'in') => items.filter((i) => i.tone === tone && i.days <= 31).reduce((s, i) => s + i.amount, 0);
  return (
    <>
      <section className="card due-top">
        <h2 className="list-title">{t('due.next30')}</h2>
        <SumRows out={[t('rp.due.list.pay'), sum('out')]} in={[t('rp.due.list.get'), sum('in')]} />
        <NotifyCard />
        <button type="button" className="chip" onClick={onCalendar}><CalendarPlus size={16} /> {t('due.addCalendar')}</button>
      </section>
      {items.length === 0 && <p className="muted center">{t('due.nothing60')}</p>}
      {groups.filter((g) => g.list.length).map((g) => (
        <section key={g.key} className="card">
          <h2 className={'list-title ' + (g.cls ?? '')}>{g.title}</h2>
          <ul className="tx-list">{g.list.map((i) => <DueRow key={i.key} i={i} look={look} onOpen={act.open} />)}</ul>
        </section>
      ))}
      <AddRow act={act} />
    </>
  );
}

function RecurringList({ list, look, act }: { list: Recurring[]; look: DueLook; act: Act }) {
  const { t, lang, unit } = useSettings();
  const sorted = [...list].sort((a, b) => Number(!!a.paused) - Number(!!b.paused) || a.next.localeCompare(b.next));
  return (
    <>
      {sorted.length ? (
        <ul className="card tx-list">
          {sorted.map((r) => {
            const kind = r.kind === 'expense' ? 'kind-expense' : r.kind === 'income' ? 'kind-income' : 'kind-transfer';
            const tone = r.kind === 'expense' ? 'out' : r.kind === 'income' ? 'in' : 'move';
            const ended = r.until && r.next > r.until;
            return (
              <li key={r.id}>
                <button type="button" className={'tx-row' + (r.paused || ended ? ' is-dim' : '')} onClick={() => act.editRecurring(r)}>
                  <span className={'tx-icon ' + kind}>{r.kind === 'transfer' ? <ArrowLeftRight size={20} /> : <CatIcon name={look.cats.get(r.categoryId ?? '')?.icon} />}</span>
                  <span className="tx-main">
                    <b>{recurringName(r, look)}</b>
                    <small>{[repeatText(r.repeat, t, lang), r.paused ? t('due.pausedShort') : ended ? t('due.ended') : `${t('due.nextShort')} ${dueDay(r.next, daysBetween(todayISO(), r.next), t, lang)}`].join(' · ')}</small>
                  </span>
                  <span className={'tx-amount is-' + tone}><span className="num">{formatMoney(r.amount, unit, lang)}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="empty"><RepeatIcon size={36} className="muted" /><p>{t('due.recEmpty')}</p></div>
      )}
      <button type="button" className="btn-primary is-block" onClick={act.newRecurring}><Plus size={18} /> {t('due.addRecurring')}</button>
    </>
  );
}

function PlanList({ list, entries, look, act }: { list: Plan[]; entries: Entry[]; look: DueLook; act: Act }) {
  const { t, lang, unit } = useSettings();
  const rows = list.map((p) => ({ p, st: planStatus(p, entries) })).sort((a, b) => Number(a.st.finished) - Number(b.st.finished) || (a.st.next?.due ?? '').localeCompare(b.st.next?.due ?? ''));
  return (
    <>
      {rows.length ? (
        <ul className="card tx-list">
          {rows.map(({ p, st }) => (
            <li key={p.id}>
              <button type="button" className={'tx-row' + (st.finished ? ' is-dim' : '')} onClick={() => act.openPlan(p.id)}>
                {p.bank ? <BankBadge code={p.bank} size={40} /> : <span className="tx-icon kind-expense">{p.kind === 'loan' ? <Landmark size={20} /> : <ShoppingBag size={20} />}</span>}
                <span className="tx-main">
                  <b>{p.name}</b>
                  <small>{[`${formatNumber(st.done, lang)}/${formatNumber(p.rows.length, lang)}`, st.next ? `${t('due.nextShort')} ${dueDay(st.next.due, daysBetween(todayISO(), st.next.due), t, lang)}` : t('due.planDone'), namedByLender(p) ? '' : lenderName(p, look)].filter(Boolean).join(' · ')}</small>
                  <span className="mini-bar" aria-hidden="true"><span style={{ width: `${(st.done / p.rows.length) * 100}%` }} /></span>
                </span>
                <span className="tx-amount is-out"><span className="num">{formatMoney(st.leftTotal, unit, lang)}</span><small>{t('due.left')}</small></span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty"><Landmark size={36} className="muted" /><p>{t('due.planEmpty')}</p></div>
      )}
      <button type="button" className="btn-primary is-block" onClick={act.newPlan}><Plus size={18} /> {t('due.addPlan')}</button>
    </>
  );
}

/** One cheque in the list. A returned one stays, in red with a warning sign (0.19.0, Shahab). */
function ChequeRow({ c, status, look, onOpen }: { c: Cheque; status: ChequeStatus; look: DueLook; onOpen: () => void }) {
  const { t, lang, unit } = useSettings();
  const returned = status === 'bounced';
  const open = status === 'waiting';
  const days = daysBetween(todayISO(), c.due);
  const sub = [open || returned ? '' : t(chequeStatusKey(status)), dueDay(c.due, days, t, lang), open && days < 0 ? relDays(days, t, lang) : ''].filter(Boolean);
  return (
    <li>
      <button type="button" className={'tx-row' + (returned ? ' is-returned' : open ? '' : ' is-settled')} onClick={onOpen}>
        <span className={'tx-icon ' + (returned || c.dir === 'out' ? 'kind-expense' : 'kind-income')}>{returned ? <TriangleAlert size={20} /> : open ? <FileText size={20} /> : status === 'cancelled' ? <X size={20} /> : <CheckCircle2 size={20} />}</span>
        <span className="tx-main">
          <b>{chequeName(c, look)}</b>
          <small className={returned || (open && days < 0) ? 'is-out' : undefined}>{sub.join(' · ')}</small>
        </span>
        <span className={'tx-amount is-' + (returned || c.dir === 'out' ? 'out' : 'in')}><span className="num">{formatMoney(c.amount, unit, lang)}</span></span>
      </button>
    </li>
  );
}

/** How many settled cheques show before "n more". */
const SETTLED = 5;

function ChequeList({ list, entries, look, act }: { list: Cheque[]; entries: Entry[]; look: DueLook; act: Act }) {
  const { t, lang } = useSettings();
  const [kind, setKind] = useKept<'all' | Cheque['dir']>('due.chequeKind', 'all');
  const [allSettled, setAllSettled] = useState(false);
  const rows = list.map((c) => ({ c, s: chequeStatus(c, entries) }));
  const waiting = (d: Cheque['dir']) => rows.filter(({ c, s }) => c.dir === d && s === 'waiting').reduce((sum, { c }) => sum + c.amount, 0);
  const shown = rows.filter(({ c }) => kind === 'all' || c.dir === kind);
  const settled = shown.filter(({ s }) => s !== 'waiting' && s !== 'bounced').sort((a, b) => b.c.due.localeCompare(a.c.due));
  const groups = [
    { key: 'returned', title: t('due.returned'), cls: 'is-out', of: shown.filter(({ s }) => s === 'bounced').sort((a, b) => b.c.due.localeCompare(a.c.due)) },
    { key: 'waiting', title: t('due.st.waiting'), cls: '', of: shown.filter(({ s }) => s === 'waiting').sort((a, b) => a.c.due.localeCompare(b.c.due)) },
    { key: 'settled', title: t('due.settled'), cls: '', of: allSettled ? settled : settled.slice(0, SETTLED) },
  ].filter((g) => g.of.length);
  return (
    <>
      <SumRows out={[t('due.chqOutWaiting'), waiting('out')]} in={[t('due.chqInWaiting'), waiting('in')]} />
      <div className="seg-tight">
        <Segmented<'all' | Cheque['dir']>
          label={t('due.chqDir')}
          value={kind}
          onChange={(k) => { setKind(k); setAllSettled(false); }}
          options={[{ value: 'all', label: t('rp.all') }, { value: 'out', label: t('due.chqOutTab') }, { value: 'in', label: t('due.chqInTab') }]}
        />
      </div>
      {groups.map((g) => (
        <section key={g.key} className="card">
          <h2 className={'list-title ' + g.cls}>{g.title}</h2>
          <ul className="tx-list">{g.of.map(({ c, s }) => <ChequeRow key={c.id} c={c} status={s} look={look} onOpen={() => act.openCheque(c.id)} />)}</ul>
          {g.key === 'settled' && settled.length > g.of.length && <button type="button" className="link-btn" onClick={() => setAllSettled(true)}>{t('due.more').replace('{n}', formatNumber(settled.length - g.of.length, lang))}</button>}
        </section>
      ))}
      {!groups.length && <div className="empty"><FileText size={36} className="muted" /><p>{list.length ? t('due.chqNoneHere') : t('due.chqEmpty')}</p></div>}
      <div className="chq-add">
        {kind !== 'in' && <button type="button" className="btn-primary tone-expense" onClick={() => act.newCheque('out')}><Plus size={18} aria-hidden="true" /> {t('due.chqOut')}</button>}
        {kind !== 'out' && <button type="button" className="btn-primary tone-income" onClick={() => act.newCheque('in')}><Plus size={18} aria-hidden="true" /> {t('due.chqIn')}</button>}
      </div>
    </>
  );
}
