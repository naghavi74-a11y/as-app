/**
 * Part 3 — "What's due": upcoming list, repeating items, loans & instalment purchases, cheques.
 * Also the small pieces used elsewhere: the Home card, the watcher that records automatic items and
 * shows notifications, and the sheets that record a due item.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight, CheckCircle2, Bell, BellOff, BellRing, CalendarClock, CalendarPlus, Check, CircleDot, FileText, Landmark, Plus, Repeat as RepeatIcon, ShoppingBag, SkipForward, Trash2, Undo2,
} from 'lucide-react';
import { BankBadge } from '../components/Bank';
import { CatIcon } from '../components/CatIcon';
import { ChequeSheet, PlanSheet, RecurringSheet, ScheduleTable, type ChequeSheetState, type PlanSheetState, type RecurringSheetState } from '../components/DueForms';
import { FieldError, FormAlert, need, useForm } from '../components/Form';
import { AmountInput, CategoryField, formatJalali, JalaliCalendar, PersonField } from '../components/Inputs';
import { WalletField } from '../components/PickField';
import { Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import { bankByCode, defaultBankName } from '../data/banks';
import { db, type Cheque, type Entry, type Plan, type PlanRow, type Recurring } from '../lib/db';
import {
  advanceRecurring, buildIcs, cashCheque, chequeEntries, chequeStatus, deletePlan, doneToday, dueItems, needsAttention, notifyDue, notifyOn, notifySupported, NOTIFY_ON_KEY,
  passCheque, payInstalment, planStatus, recordRecurring, rowAmount, runAuto, setChequeState, type DueItem,
} from '../lib/due';
import { chequeName, chequeStatusKey, instalmentLabel, itemTitle, lenderName, lookMaps, recurringName, relDays, repeatText, type DueLook } from '../lib/due-text';
import { share } from '../lib/export/share';
import { exactMoney, unitLabel } from '../lib/format';
import { todayISO } from '../lib/jalali';
import { formatNumber, fromRials, localDigits, toRials } from '../lib/money';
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
  return { items, attention, done, look, recurring, plans, cheques, entries, wallets, cats, people };
}

const ToneIcon = ({ i, look }: { i: DueItem; look: DueLook }) => {
  if (i.type === 'cheque') return <FileText size={20} />;
  if (i.type === 'plan') return look.plans.get(i.id)?.kind === 'purchase' ? <ShoppingBag size={20} /> : <Landmark size={20} />;
  const r = look.recurring.get(i.id);
  if (r?.kind === 'transfer') return <ArrowLeftRight size={20} />;
  return <CatIcon name={look.cats.get(r?.categoryId ?? '')?.icon} />;
};

/** The account an instalment is paid from / a cheque is drawn on or deposited to. */
const itemWalletId = (i: DueItem, look: DueLook) =>
  i.type === 'plan' ? look.plans.get(i.id)?.walletId : i.type === 'cheque' ? look.cheques.get(i.id)?.walletId : look.recurring.get(i.id)?.walletId;

function DueRow({ i, look, onOpen, withAccount, plain }: { i: DueItem; look: DueLook; onOpen: (i: DueItem) => void; withAccount?: boolean; plain?: boolean }) {
  const { t, lang, unit } = useSettings();
  const kind = i.tone === 'out' ? 'kind-expense' : i.tone === 'in' ? 'kind-income' : 'kind-transfer';
  const when = relDays(i.days, t, lang);
  const sub = [formatJalali(i.date, lang, true, false), when];
  if (withAccount) {
    const wid = itemWalletId(i, look);
    const acc = wid ? walletName(look.wallets.get(wid), lang) : '';
    if (acc) sub.push(acc);
  }
  if (i.done) sub.splice(1, 1, t(i.tone === 'out' ? 'due.paidDone' : 'due.doneToday'));
  else if (i.auto) sub.push(t('due.autoShort'));
  return (
    <li>
      <button type="button" className={'tx-row' + (i.done ? ' is-done' : '')} onClick={() => onOpen(i)}>
        <span className={'tx-icon ' + kind}>{i.done ? <CheckCircle2 size={20} /> : <ToneIcon i={i} look={look} />}</span>
        <span className="tx-main">
          <b>{itemTitle(i, look)}</b>
          <small className={i.days < 0 ? 'is-out' : undefined}>{sub.join(' · ')}</small>
        </span>
        <span className={'tx-amount ' + (plain ? 'is-plain' : 'is-' + (i.tone === 'move' ? 'move' : i.tone))}>
          <span className="num">{plain ? '' : i.tone === 'out' ? '−' : i.tone === 'in' ? '+' : ''}{exactMoney(i.amount, unit, lang)}</span>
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
  const [pick, setPick] = useState(false);
  const i = state?.item;
  const rec = i?.type === 'rec' ? look.recurring.get(i.id) : undefined;
  const plan = i?.type === 'plan' ? look.plans.get(i.id) : undefined;
  const row = plan?.rows.find((r) => r.n === i?.n);

  useEffect(() => {
    if (!i) return;
    const today = todayISO();
    setAmount(fromRials(i.amount, unit));
    setDate(i.date <= today ? i.date : today);
    setWalletId(rec?.walletId ?? plan?.walletId ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i?.key]);

  const form = useForm([i?.key], () => [
    need(!amount, 'amount', t('tx.needAmount')),
    need(rec?.kind !== 'transfer' && !walletId, 'wallet', t(i?.tone === 'in' ? 'tx.needToWalletIn' : 'tx.needWallet')),
  ]);
  if (!i || (!rec && !plan)) return null;
  const tone = i.tone === 'out' ? 'expense' : i.tone === 'in' ? 'income' : 'transfer';
  const rials = toRials(amount, unit);

  const record = form.save(async () => {
    if (rec) await recordRecurring(rec, i.date, { amount: rials, date, walletId });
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
  const principal = row ? Math.min(rials, row.principal) : 0;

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
        {t('due.dueOn')} {formatJalali(i.date, lang, true)}{lang === 'fa' ? '، ' : ', '}<span className={i.days < 0 ? 'is-out' : undefined}>{relDays(i.days, t, lang)}</span>
      </p>
      <AmountInput value={amount} onChange={setAmount} tone={tone} label={t('tx.amount')} error={form.err('amount')} />
      {row && (
        <p className="hint">
          {t('due.principalPart')}: <span className="num">{exactMoney(principal, unit, lang)}</span> · {t('due.interestPart')}: <span className="num">{exactMoney(Math.max(0, rials - principal), unit, lang)}</span> {unitLabel(unit, lang)}
        </p>
      )}
      <div className="field">
        <span className="field-label">{t('tx.date')}</span>
        <button type="button" className="when-btn" onClick={() => setPick(true)}>{formatJalali(date, lang, true)}</button>
      </div>
      <Sheet open={pick} onClose={() => setPick(false)} title={t('tx.date')}>
        <JalaliCalendar value={date} onPick={(d) => { setDate(d); setPick(false); }} />
      </Sheet>
      {rec?.kind !== 'transfer' && (
        <div className="field">
          <span className="field-label">{i.tone === 'in' ? t('tx.walletIncome') : t('tx.walletExpense')}</span>
          <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.walletExpense')} />
          <FieldError text={form.err('wallet')} />
        </div>
      )}
      {rec?.kind === 'transfer' && <p className="muted">{recurringName({ ...rec, note: undefined }, look)}</p>}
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
  const fmt = (r: number) => exactMoney(r, unit, lang);
  const u = unitLabel(unit, lang);
  const total = p.rows.length;
  const who = lenderName(p, look);

  const status = (r: PlanRow) => {
    if (r.pre) return { text: t('due.paidBefore'), cls: 'muted' };
    if (st.paid.has(r.n)) return { text: '✓ ' + t('due.paid'), cls: 'is-in' };
    if (r.due < today) return { text: t('due.overdue'), cls: 'is-out' };
    if (r.n === st.next?.n) return { text: t('due.nextOne'), cls: 'is-warn-text' };
    return { text: '' };
  };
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
    onPay({ key: `plan:${p.id}:${r.n}`, type: 'plan', id: p.id, n: r.n, date: r.due, amount: rowAmount(r), tone: 'out', remind: p.remind, auto: p.auto, days: Math.round((Date.parse(r.due) - Date.parse(today)) / 864e5) });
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
        asking ? (
          <div className="confirm-box">
            <span className="muted small">{t('due.deletePlanQ')}</span>
            <button type="button" className="chip is-danger" onClick={() => remove(false)}>{t('due.deletePlanOnly')}</button>
            <button type="button" className="chip is-danger" onClick={() => remove(true)}>{t('due.deletePlanAll')}</button>
            <button type="button" className="chip" onClick={() => setAsking(false)}>{t('cancel')}</button>
          </div>
        ) : (
          <div className="foot-row">
            <button type="button" className="btn-ghost is-danger" onClick={() => setAsking(true)} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
            <button type="button" className="btn-ghost" onClick={() => onEdit(p)}>{t('edit')}</button>
            {st.next && <button type="button" className="btn-primary is-block tone-expense" onClick={() => onRow(st.next!)}>{t('due.payNext')}</button>}
          </div>
        )
      }
    >
      <p className="muted">
        {[t(p.kind === 'loan' ? 'due.kindLoan' : 'due.kindPurchase'), who, p.rate ? `${t('due.rate')} ${localDigits(String(p.rate), lang)}٪` : '', p.auto ? t('due.modeAuto') : t('due.modeAsk')].filter(Boolean).join(lang === 'fa' ? '، ' : ', ')}
      </p>
      <div className="tiles">
        <div className="tile"><small>{t('due.leftToPay')}</small><b className="num is-out">{fmt(st.leftTotal)}</b><small>{u}</small></div>
        <div className="tile"><small>{t('due.leftPrincipal')}</small><b className="num">{fmt(st.leftPrincipal)}</b><small>{u}</small></div>
        <div className="tile"><small>{t('due.progress')}</small><b>{formatNumber(st.done, lang)} / {formatNumber(total, lang)}</b><small>{t('due.instalments')}</small></div>
        <div className="tile"><small>{t('due.totalInterest')}</small><b className="num is-out">{fmt(st.totalInterest)}</b><small>{u}</small></div>
      </div>
      <span className="mini-bar is-big" aria-hidden="true"><span style={{ width: `${(st.done / total) * 100}%` }} /></span>
      {st.finished && <p className="hint is-in">{t('due.planDone')}</p>}
      <ScheduleTable rows={p.rows} status={status} onRow={onRow} />
    </Sheet>
  );
}

// =====================================================================================
// Cheque details and actions
// =====================================================================================
type ChqAction = null | 'cash' | 'pass' | 'delete';

function ChequeDetail({ id, look, onClose, onEdit }: { id: string | null; look: DueLook; onClose: () => void; onEdit: (c: Cheque) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const entries = useEntries();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople();
  const [action, setAction] = useState<ChqAction>(null);
  const [date, setDate] = useState(todayISO());
  const [walletId, setWalletId] = useState('');
  const [toPerson, setToPerson] = useState('');
  const [toCat, setToCat] = useState<string | undefined>();
  const [pick, setPick] = useState(false);
  const c = id ? look.cheques.get(id) : undefined;
  useEffect(() => {
    setAction(null);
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
  const fmt = (r: number) => exactMoney(r, unit, lang);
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

  const bank = c.dir === 'in' ? bankByCode(c.bank) : undefined;
  const acc = c.walletId ? walletName(look.wallets.get(c.walletId), lang) : '';
  const facts: [string, string][] = [
    [t('due.chqDue'), `${formatJalali(c.due, lang, true)}${lang === 'fa' ? '، ' : ', '}${relDays(Math.round((Date.parse(c.due) - Date.parse(todayISO())) / 864e5), t, lang)}`],
    [c.dir === 'out' ? t('due.payee') : t('due.drawer'), look.people.get(c.personId ?? '')?.name ?? '—'],
  ];
  if (c.categoryId) facts.push([c.dir === 'out' ? t('due.chqFor') : t('due.chqForIn'), categoryPath(cats, c.categoryId, lang)]);
  if (c.dir === 'out' && acc) facts.push([t('due.chqAccount'), acc]);
  if (bank) facts.push([t('due.chqBank'), defaultBankName(bank, lang)]);
  if (c.dir === 'in' && status === 'cashed' && acc) facts.push([t('due.depositedTo'), acc]);
  if (c.sayad) facts.push([t('due.sayad'), localDigits(c.sayad, lang)]);
  facts.push([c.dir === 'out' ? t('due.registeredOutShort') : t('due.registeredInShort'), c.registered ? t('due.yes') : t('due.no')]);
  if (c.serial) facts.push([t('due.serial'), localDigits(c.serial, lang)]);
  if (c.issued) facts.push([t('due.issued'), formatJalali(c.issued, lang)]);
  if (status === 'passed' && (c.passedTo || c.passedCategory)) facts.push([t('due.passedTo'), look.people.get(c.passedTo ?? '')?.name ?? catName(look.cats.get(c.passedCategory ?? ''), lang)]);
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
    <Sheet open onClose={onClose} title={chequeName(c, look)} full>
      <div className="chq-head">
        <b className={'chq-amount num ' + (c.dir === 'out' ? 'is-out' : 'is-in')}>{c.dir === 'out' ? '−' : '+'}{fmt(c.amount)} <small>{unitLabel(unit, lang)}</small></b>
        <span className={'chq-status st-' + status}>{t(chequeStatusKey(status))}</span>
      </div>
      <dl className="facts">
        {facts.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>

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

      {!action && (
        <div className="chq-actions">
          {status === 'waiting' ? (
            <>
              <button type="button" className={'btn-primary tone-' + (c.dir === 'out' ? 'expense' : 'income')} onClick={() => setAction('cash')}><Check size={18} /> {c.dir === 'out' ? t('due.cashOut') : t('due.cashIn')}</button>
              {c.dir === 'in' && <button type="button" className="btn-ghost" onClick={() => setAction('pass')}><ArrowLeftRight size={18} /> {t('due.passBtn')}</button>}
              <button type="button" className="btn-ghost is-danger" onClick={() => doState('bounced')}>{t('due.markBounced')}</button>
              <button type="button" className="btn-ghost" onClick={() => doState('cancelled')}>{c.dir === 'out' ? t('due.markCancelledOut') : t('due.markCancelledIn')}</button>
            </>
          ) : (
            <button type="button" className="btn-ghost" onClick={() => doState('waiting')}><Undo2 size={18} /> {t('due.backToWaiting')}</button>
          )}
          {status === 'passed' && <button type="button" className="btn-ghost is-danger" onClick={() => doState('bounced')}>{t('due.bouncedAfterPass')}</button>}
        </div>
      )}

      {(c.history?.length ?? 0) > 0 && (
        <section>
          <h3 className="list-title">{t('due.history')}</h3>
          <ul className="chq-history">
            {[...(c.history ?? [])].reverse().map((h, k) => (
              <li key={k}><CircleDot size={12} /> {formatJalali(h.date, lang)} — {t(chequeStatusKey(h.status))}</li>
            ))}
          </ul>
        </section>
      )}

      <div className="foot-row chq-foot">
        {action === 'delete' ? (
          <div className="confirm-box">
            <span className="muted small">{t('due.chqDeleteQ')}</span>
            <button type="button" className="chip is-danger" onClick={doDelete}>{t('delete')}</button>
            <button type="button" className="chip" onClick={() => setAction(null)}>{t('cancel')}</button>
          </div>
        ) : (
          <>
            <button type="button" className="btn-ghost is-danger" onClick={() => setAction('delete')} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
            <button type="button" className="btn-ghost" onClick={() => onEdit(c)}>{t('edit')}</button>
          </>
        )}
      </div>
    </Sheet>
  );
}

// =====================================================================================
// Watcher: automatic items, notifications, the badge
// =====================================================================================
export function DueWatcher({ onCount }: { onCount: (n: number) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const { attention, look } = useDue(31);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    runAuto((n, of) => instalmentLabel(n, of, t, lang)).then((n) => {
      if (n) toast({ text: t('due.autoDone').replace('{n}', formatNumber(n, lang)) });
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
          body: `${exactMoney(i.amount, unit, lang)} ${unitLabel(unit, lang)} · ${formatJalali(i.date, lang, true)} (${relDays(i.days, t, lang)})`,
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
  const { look, items, attention, done, entries } = due;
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
        <h3 className="due-sub">{t('due.comingUp')}</h3>
        {soon.length ? list(soon) : <p className="muted small">{next ? t('due.nothingSoon').replace('{d}', formatJalali(next.date, lang, false, false)) : t('due.nothingAhead')}</p>}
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
  const { items, look, recurring, plans, cheques, entries } = data;
  const act = useDueActions(look, onOpenEntry);
  const fmt = (r: number) => exactMoney(r, unit, lang);
  const u = unitLabel(unit, lang);

  const exportCalendar = async () => {
    const all = dueItems({ recurring, plans, cheques, entries }, todayISO(), 366).filter((i) => i.days >= -31);
    if (!all.length) return toast({ text: t('due.calEmpty') });
    const blob = buildIcs(
      all.map((i) => ({ key: i.key, date: i.date, title: `${itemTitle(i, look)} — ${fmt(i.amount)} ${u}`, detail: `A&S · ${t(i.type === 'cheque' ? 'due.tabCheques' : i.type === 'plan' ? 'due.tabPlans' : 'due.tabRecurring')}`, remind: i.remind })),
      t('due.calName'),
    );
    const r = await share(blob, 'A&S-due.ics', t('due.calName'));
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
      {tab === 'upcoming' && <Upcoming items={items} look={look} act={act} onCalendar={exportCalendar} empty={!recurring.length && !plans.length && !cheques.length} />}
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

function Upcoming({ items, look, act, onCalendar, empty }: { items: DueItem[]; look: DueLook; act: Act; onCalendar: () => void; empty: boolean }) {
  const { t, lang, unit } = useSettings();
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
        <div className="balance-split">
          <div className="stat is-out"><span><small>{t('due.toPay30')}</small><b className="num">{exactMoney(sum('out'), unit, lang)}</b></span></div>
          <div className="stat is-in"><span><small>{t('due.toGet30')}</small><b className="num">{exactMoney(sum('in'), unit, lang)}</b></span></div>
        </div>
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
                    <small>{[repeatText(r.repeat, t, lang), r.paused ? t('due.pausedShort') : ended ? t('due.ended') : `${t('due.nextShort')} ${formatJalali(r.next, lang, false, false)}`, r.auto ? t('due.autoShort') : t('due.askShort')].join(' · ')}</small>
                  </span>
                  <span className={'tx-amount is-' + tone}><span className="num">{exactMoney(r.amount, unit, lang)}</span></span>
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
                  <small>{[`${formatNumber(st.done, lang)}/${formatNumber(p.rows.length, lang)}`, st.next ? `${t('due.nextShort')} ${formatJalali(st.next.due, lang, false, false)}` : t('due.planDone'), lenderName(p, look)].filter(Boolean).join(' · ')}</small>
                  <span className="mini-bar" aria-hidden="true"><span style={{ width: `${(st.done / p.rows.length) * 100}%` }} /></span>
                </span>
                <span className="tx-amount is-out"><span className="num">{exactMoney(st.leftTotal, unit, lang)}</span><small>{t('due.left')}</small></span>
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

function ChequeList({ list, entries, look, act }: { list: Cheque[]; entries: Entry[]; look: DueLook; act: Act }) {
  const { t, lang, unit } = useSettings();
  // One filter at a time: all, written by me, received by me, or pending (waiting) only.
  const [filter, setFilter] = useKept<'all' | Cheque['dir'] | 'waiting'>('due.cheques', 'waiting');
  const onlyOpen = filter === 'waiting';
  const shown = list
    .map((c) => ({ c, s: chequeStatus(c, entries) }))
    .filter(({ c, s }) => (filter === 'all' || filter === 'waiting' || c.dir === filter) && (!onlyOpen || s === 'waiting'))
    .sort((a, b) => (onlyOpen ? a.c.due.localeCompare(b.c.due) : b.c.due.localeCompare(a.c.due)));
  const waiting = (d: Cheque['dir']) => list.filter((c) => c.dir === d && chequeStatus(c, entries) === 'waiting').reduce((s, c) => s + c.amount, 0);
  return (
    <>
      <section className="card">
        <div className="balance-split">
          <div className="stat is-out"><span><small>{t('due.chqOutWaiting')}</small><b className="num">{exactMoney(waiting('out'), unit, lang)}</b></span></div>
          <div className="stat is-in"><span><small>{t('due.chqInWaiting')}</small><b className="num">{exactMoney(waiting('in'), unit, lang)}</b></span></div>
        </div>
      </section>
      <div className="chips">
        {(['all', 'out', 'in', 'waiting'] as const).map((d) => (
          <button key={d} type="button" className={'chip is-select' + (filter === d ? ' is-on' : '')} aria-pressed={filter === d} onClick={() => setFilter(d)}>
            {t(d === 'all' ? 'rp.all' : d === 'out' ? 'due.chqOut' : d === 'in' ? 'due.chqIn' : 'due.onlyWaiting')}
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="card tx-list">
          {shown.map(({ c, s }) => (
            <li key={c.id}>
              <button type="button" className={'tx-row' + (s !== 'waiting' ? ' is-dim' : '')} onClick={() => act.openCheque(c.id)}>
                <span className={'tx-icon ' + (c.dir === 'out' ? 'kind-expense' : 'kind-income')}><FileText size={20} /></span>
                <span className="tx-main">
                  <b>{chequeName(c, look)}</b>
                  <small>{[formatJalali(c.due, lang, false, true), t(chequeStatusKey(s)), c.sayad ? `${t('due.sayadShort')} …${localDigits(c.sayad.slice(-4), lang)}` : ''].filter(Boolean).join(' · ')}</small>
                </span>
                <span className={'tx-amount is-' + (c.dir === 'out' ? 'out' : 'in')}><span className="num">{c.dir === 'out' ? '−' : '+'}{exactMoney(c.amount, unit, lang)}</span></span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty"><FileText size={36} className="muted" /><p>{list.length ? t('due.chqNoneHere') : t('due.chqEmpty')}</p></div>
      )}
      <div className="range-row">
        <button type="button" className="btn-primary tone-expense" onClick={() => act.newCheque('out')}><Plus size={18} /> {t('due.chqOut')}</button>
        <button type="button" className="btn-primary tone-income" onClick={() => act.newCheque('in')}><Plus size={18} /> {t('due.chqIn')}</button>
      </div>
    </>
  );
}
