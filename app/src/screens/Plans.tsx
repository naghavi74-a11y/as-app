/** Loans and instalment purchases (0.31.0, Shahab): the list with what is left in all, and the page of one of them. */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { CalendarClock, CheckCircle2, ChevronDown, ChevronUp, Landmark, ShoppingBag, Trash2, TriangleAlert } from 'lucide-react';
import { BankBadge, ProviderBadge } from '../components/Bank';
import { ScheduleTable, type InstalmentState } from '../components/DueForms';
import { formatJalali } from '../components/Inputs';
import { BigAmount, ConfirmPopup, Sheet, useToast } from '../components/ui';
import { wayOf } from '../data/bnpl';
import { db, type Entry, type Plan, type PlanRow } from '../lib/db';
import { daysBetween, deletePlan, isStartEntry, planStatus, rowAmount, type DueItem } from '../lib/due';
import { dueDay, lenderName, namedByLender, type DueLook } from '../lib/due-text';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { finMonthOf, finMonthRange, todayISO } from '../lib/jalali';
import { formatNumber, localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { restoreEntry, useEntries } from '../lib/store';

type Status = ReturnType<typeof planStatus>;

/** Whose it is, by its logo: Snapp Pay, DigiPay, the bank; a loan or a purchase without one gets its own icon. */
export function PlanMark({ p, size = 40 }: { p: Plan; size?: number }) {
  if (p.provider) return <ProviderBadge code={p.provider} size={size} />;
  if (p.bank) return <BankBadge code={p.bank} size={size} />;
  return <span className="plan-mark" style={{ width: size, height: size }} aria-hidden="true">{p.kind === 'loan' ? <Landmark size={size * 0.5} /> : <ShoppingBag size={size * 0.5} />}</span>;
}

/** One piece for each instalment: green = paid, red = late. More than 24 are one bar. */
function PlanBar({ p, st, today }: { p: Plan; st: Status; today: string }) {
  if (p.rows.length > 24) return <span className="mini-bar plan-bar-long" aria-hidden="true"><span style={{ width: `${(st.done / p.rows.length) * 100}%` }} /></span>;
  return (
    <span className="plan-bar" aria-hidden="true">
      {p.rows.map((r) => <i key={r.n} className={r.pre || st.paid.has(r.n) ? 'is-paid' : r.due < today ? 'is-late' : ''} />)}
    </span>
  );
}

const lateOnes = (st: Status, today: string) => st.left.filter((r) => r.due < today).length;

// =====================================================================================
// The list
// =====================================================================================
export function PlanList({ list, entries, onOpen, actions }: { list: Plan[]; entries: Entry[]; onOpen: (id: string) => void; /** The add buttons, under the card. */ actions: ReactNode }) {
  const { t, lang, unit } = useSettings();
  const [old, setOld] = useState(false);
  const today = todayISO();
  const fmt = (r: number) => formatMoney(r, unit, lang);
  const u = unitLabel(unit, lang);
  const all = list.map((p) => ({ p, st: planStatus(p, entries) })).sort((a, b) => (a.st.next?.due ?? '').localeCompare(b.st.next?.due ?? ''));
  const open = all.filter((x) => !x.st.finished);
  const done = all.filter((x) => x.st.finished);
  const sum = (rows: PlanRow[]) => rows.reduce((s, r) => s + rowAmount(r), 0);
  // This month (0.34.0, Shahab): what is still to pay, late ones too, and under it everything that was or is due in it.
  const [monthStart, monthEnd] = finMonthRange(...finMonthOf(today));
  const left = sum(open.flatMap((x) => x.st.left).filter((r) => r.due <= monthEnd));
  const paid = sum(all.flatMap((x) => x.p.rows.filter((r) => r.due >= monthStart && r.due <= monthEnd && !x.st.left.includes(r))));

  const card = ({ p, st }: (typeof all)[number]) => {
    const late = lateOnes(st, today);
    return (
      <li key={p.id}>
        <button type="button" className={'card plan-card' + (st.finished ? ' is-done' : '')} onClick={() => onOpen(p.id)}>
          <PlanMark p={p} size={44} />
          <span className="plan-card-main">
            <b>{p.name}</b>
            <small className={late ? 'is-out' : undefined}>
              {st.next ? <>{late ? <TriangleAlert size={14} /> : <CalendarClock size={14} />} {dueDay(st.next.due, daysBetween(today, st.next.due), t, lang)}</> : <><CheckCircle2 size={14} /> {t('due.paid')}</>}
            </small>
          </span>
          {st.next && <span className="plan-card-each num">{fmt(rowAmount(st.next))}</span>}
          <span className="plan-card-foot">
            <PlanBar p={p} st={st} today={today} />
            <small>{t('due.paidOf').replace('{n}', formatNumber(st.done, lang)).replace('{of}', formatNumber(p.rows.length, lang))}</small>
          </span>
          {!st.finished && <span className="plan-card-left"><small>{t('due.leftToPay')}</small><b className="num">{fmt(st.leftTotal)} <small>{u}</small></b></span>}
        </button>
      </li>
    );
  };
  const group = (key: Key, rows: typeof all) => rows.length > 0 && (
    <section key={key}>
      <div className="section-head"><h2>{t(key)}</h2></div>
      <ul className="plan-cards">{rows.map(card)}</ul>
    </section>
  );

  return (
    <>
      {open.length > 0 && (
        <section className="card hero plan-sum">
          <p className="plan-main" style={{ '--n': t('due.monthLeft').length * 0.6 + fmt(left).length + u.length * 0.6 } as CSSProperties}><span>{t('due.monthLeft')}</span><b className="num">{fmt(left)} <small>{u}</small></b></p>
          <p className="plan-month" style={{ '--n': t('due.monthTotal').length + fmt(left + paid).length + u.length } as CSSProperties}><span>{t('due.monthTotal')}</span><b className="num">{fmt(left + paid)} <small>{u}</small></b></p>
        </section>
      )}
      {actions}
      {!all.length && <div className="empty"><Landmark size={36} className="muted" /><p>{t('due.planEmpty')}</p></div>}
      {group('due.loans', open.filter((x) => x.p.kind === 'loan'))}
      {group('due.purchases', open.filter((x) => x.p.kind === 'purchase'))}
      {done.length > 0 && (
        <section>
          <button type="button" className="btn-ghost is-block" aria-expanded={old} onClick={() => setOld(!old)}>{old ? <ChevronUp size={18} /> : <ChevronDown size={18} />} {t('due.finished')} ({formatNumber(done.length, lang)})</button>
          {old && <ul className="plan-cards">{done.map(card)}</ul>}
        </section>
      )}
    </>
  );
}

// =====================================================================================
// One of them
// =====================================================================================
export function PlanDetail({ id, look, onClose, onPay, onEdit, onOpenEntry }: { id: string | null; look: DueLook; onClose: () => void; onPay: (i: DueItem) => void; onEdit: (p: Plan) => void; onOpenEntry?: (e: Entry) => void }) {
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
  const late = lateOnes(st, today);
  const way = wayOf(p);
  const percent = (n: number) => `${localDigits(String(n), lang)}${lang === 'fa' ? '٪' : '%'}`;
  /** Instalments recorded in the app: deleting asks what happens to them. */
  const paidHere = st.paid.size > 0;
  // A loan named after its bank doesn't say the bank twice.
  const who = namedByLender(p) ? '' : lenderName(p, look);
  const kind = way ? t(`due.way.${p.provider}.${way.id}` as Key) : t(p.kind === 'loan' ? 'due.kindLoan' : 'due.kindPurchase');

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
    const keep = await db.entries.filter((e) => e.src?.kind === 'plan' && e.src.id === p.id && (withPayments || isStartEntry(e))).toArray();
    await deletePlan(p, withPayments);
    onClose();
    toast({ text: t('due.planDeleted'), action: { label: t('undo'), run: async () => { await db.plans.put(p); for (const e of keep) await restoreEntry(e); } } });
  };

  /** Amounts as numbers (their digits in columns); dates and words as they are. */
  const facts: [label: string, value: string, look?: 'num' | 'num is-out'][] = [];
  const amount = (label: string, r: number, out?: boolean) => facts.push([label, fmt(r), out ? 'num is-out' : 'num']);
  if (!p.noTotal) {
    amount(t(p.kind === 'loan' || way?.id === 'credit' ? 'due.loanAmount' : 'due.buyAmount'), p.price ?? p.principal);
    if (p.down) amount(t('due.down'), p.down);
    if (st.totalInterest) amount(`${t(way?.fee ? 'due.fee' : way ? 'due.interestOnly' : 'due.totalInterest')}${p.feePct ? ` (${percent(p.feePct)})` : ''}`, st.totalInterest, true);
    if (p.fee) amount(t(p.provider ? 'due.subscription' : 'due.loanFee'), p.fee, true);
    if (st.leftPrincipal && st.leftPrincipal !== st.leftTotal) amount(t('due.leftPrincipal'), st.leftPrincipal);
    if (p.rate) facts.push([t('due.rate'), percent(p.rate)]);
  }
  if (p.boughtOn) facts.push([t('due.boughtOn'), formatJalali(p.boughtOn, lang)]);
  if (total > 1) facts.push([t('due.lastInst'), formatJalali(p.rows[total - 1].due, lang)]);
  if (p.note) facts.push([t('tx.note'), p.note]);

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
      <section className="card hero plan-hero">
        <div className="plan-hero-top">
          <PlanMark p={p} size={44} />
          <p><b>{kind}</b>{who && <small>{who}</small>}</p>
          {late > 0 && <span className="plan-late"><TriangleAlert size={14} /> {t('due.lateN').replace('{n}', formatNumber(late, lang))}</span>}
        </div>
        {st.finished ? <p className="plan-over"><CheckCircle2 size={22} /> {t('due.planDone')}</p> : <><p className="muted small">{t('due.leftToPay')}</p><BigAmount value={fmt(st.leftTotal)} unit={u} tone="is-out" /></>}
        <PlanBar p={p} st={st} today={today} />
        <p className="muted small">{t('due.paidOf').replace('{n}', formatNumber(st.done, lang)).replace('{of}', formatNumber(total, lang))}</p>
      </section>
      {st.next && (
        <button type="button" className="card plan-next" onClick={() => onRow(st.next!)}>
          <span className={'plan-mark' + (late ? ' is-late' : '')} aria-hidden="true"><CalendarClock size={20} /></span>
          <span className="plan-card-main"><small>{t('due.nextOneIs')}</small><b className={late ? 'is-out' : undefined}>{dueDay(st.next.due, daysBetween(today, st.next.due), t, lang)}</b></span>
          <span className="plan-card-each num">{fmt(rowAmount(st.next))} <small>{u}</small></span>
        </button>
      )}
      {facts.length > 0 && (
        <section className="card plan-facts">
          <dl className="facts">{facts.map(([label, value, look]) => <div key={label}><dt>{label}</dt><dd className={look}>{value}</dd></div>)}</dl>
        </section>
      )}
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
