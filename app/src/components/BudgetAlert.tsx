import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CircleAlert, Gauge, X } from 'lucide-react';
import { newAlerts, readTold, saveTold } from '../lib/budget-alerts';
import { db, type Category } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { finMonthOf, finMonthRange, todayISO } from '../lib/jalali';
import { formatNumber } from '../lib/money';
import { budgetNote } from '../lib/phone';
import { budgetPct, budgetStatus, type BudgetStatus } from '../lib/reports';
import { useSettings } from '../lib/settings';
import { catName } from '../lib/store';

/** How long the message stays when nobody touches it, counted only while the app is on the screen. */
const STAY = 9000;

interface Pop { alerts: BudgetStatus[]; cats: Category[] }

/**
 * Tells the user when a budget reaches 85% and when it reaches its limit (0.20.0, Shahab), whatever changed the spending: a
 * form, a bank SMS, another device. On the screen: a message at the top of any page, over open windows too. When the app is
 * not on the screen: the phone's own notification (without amounts); if that isn't allowed, the message waits for the user.
 */
export function BudgetWatcher({ onOpen }: { onOpen: () => void }) {
  const { t, lang, unit, monthStart } = useSettings();
  const [pop, setPop] = useState<Pop | null>(null);
  const live = useLiveQuery(async () => {
    const budgets = await db.budgets.toArray();
    const [y, m] = finMonthOf(todayISO());
    if (!budgets.length) return { month: `${y}-${m}`, status: [], cats: [] };
    const [from, to] = finMonthRange(y, m);
    const [entries, cats] = await Promise.all([db.entries.where('date').between(from, to, true, true).toArray(), db.categories.toArray()]);
    return { month: `${y}-${m}`, status: budgetStatus(budgets, entries, cats, y, m), cats };
  }, [monthStart]);

  const lineOf = (s: BudgetStatus, cats: Category[]) => {
    const total = s.budget.id === 'total';
    const text = s.level === 2 ? (total ? 'bud.fullTotal' : 'bud.full') : total ? 'bud.nearTotal' : 'bud.near';
    return t(text).replace('{name}', catName(cats.find((c) => c.id === s.budget.id.slice(2)), lang)).replace('{p}', formatNumber(budgetPct(s.spent, s.budget.amount), lang));
  };
  const titleOf = ({ alerts, cats }: Pop) => (alerts.length === 1 ? lineOf(alerts[0], cats) : t('bud.many').replace('{n}', formatNumber(alerts.length, lang)));

  useEffect(() => {
    if (!live) return;
    const { alerts, told } = newAlerts(live.status, live.month, readTold());
    saveTold(told);
    if (!alerts.length) return;
    const next = { alerts, cats: live.cats };
    if (document.visibilityState === 'visible') return setPop(next);
    budgetNote(t('bud.title'), titleOf(next), alerts.length === 1 ? t('bud.open') : alerts.map((s) => lineOf(s, live.cats)).join(' · ')).then((shown) => { if (!shown) setPop(next); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const timer = useRef<number>(undefined);
  useEffect(() => {
    if (!pop) return;
    const run = () => {
      window.clearTimeout(timer.current);
      if (document.visibilityState === 'visible') timer.current = window.setTimeout(() => setPop(null), STAY);
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', run);
    };
  }, [pop]);

  if (!pop) return null;
  const one = pop.alerts.length === 1 ? pop.alerts[0] : undefined;
  const full = pop.alerts[0].level === 2;
  const left = one ? one.budget.amount - one.spent : 0;
  return createPortal(
    <div className={'budget-pop' + (full ? ' is-full' : '')} role="alert">
      <button type="button" className="budget-pop-main" onClick={() => { setPop(null); onOpen(); }}>
        <span className="budget-pop-icon" aria-hidden="true">{full ? <CircleAlert size={22} /> : <Gauge size={22} />}</span>
        <span className="budget-pop-text">
          <b>{titleOf(pop)}</b>
          {one
            ? <small>{t(left < 0 ? 'bud.over' : 'bud.left')}: {formatMoney(left, unit, lang)} {unitLabel(unit, lang)}</small>
            : pop.alerts.slice(0, 3).map((s) => <small key={s.budget.id}>{lineOf(s, pop.cats)}</small>)}
        </span>
      </button>
      <button type="button" className="budget-pop-x" onClick={() => setPop(null)} aria-label={t('close')} title={t('close')}><X size={20} aria-hidden="true" /></button>
    </div>,
    document.body,
  );
}
