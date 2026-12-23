import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { CatIcon } from '../components/CatIcon';
import { AmountInput, CategoryPicker } from '../components/Inputs';
import { need, useForm } from '../components/Form';
import { Sheet, SubScreen, useToast } from '../components/ui';
import { formatMoney, unitLabel } from '../lib/format';
import { MonthName } from '../components/MonthName';
import { finMonthOf, todayISO } from '../lib/jalali';
import { fromRials, toRials } from '../lib/money';
import { budgetStatus, type BudgetStatus } from '../lib/reports';
import { useSettings } from '../lib/settings';
import { catName, categoryPath, removeBudget, setBudget, useBudgets, useCategories, useEntries } from '../lib/store';

/** Progress of one budget. Red once spending passes the limit. */
export function BudgetBar({ s, name, icon }: { s: BudgetStatus; name: string; icon?: string }) {
  const { t, lang, unit } = useSettings();
  const money = (r: number) => formatMoney(r, unit, lang);
  const ratio = s.budget.amount ? s.spent / s.budget.amount : 0;
  const left = s.budget.amount - s.spent;
  return (
    <div className={'budget' + (s.over ? ' is-over' : '')}>
      <div className="budget-top">
        {icon && <span className="cat-icon is-small"><CatIcon name={icon} size={18} /></span>}
        <b>{name}</b>
        <span className="num">{money(s.spent)} <small className="muted">/ {money(s.budget.amount)}</small></span>
      </div>
      <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={s.budget.amount} aria-valuenow={s.spent} aria-label={name}>
        <span style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <small className={s.over ? 'is-out' : 'muted'}>
        {s.over ? `${t('bud.over')} ${money(-left)} ${unitLabel(unit, lang)}` : `${t('bud.left')} ${money(left)} ${unitLabel(unit, lang)}`}
      </small>
    </div>
  );
}

export function BudgetsScreen({ onBack, add, onAddOpened }: { onBack: () => void; /** Opened to add a budget (long press on the app's icon). */ add?: boolean; onAddOpened?: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const budgets = useBudgets();
  const cats = useCategories();
  const entries = useEntries();
  const [y, m] = finMonthOf(todayISO());
  const status = useMemo(() => budgetStatus(budgets, entries, cats, y, m), [budgets, entries, cats, y, m]);
  const total = status.find((s) => s.budget.id === 'total');
  const perCat = status.filter((s) => s.budget.id !== 'total').sort((a, b) => b.spent / b.budget.amount - a.spent / a.budget.amount);
  const [edit, setEdit] = useState<{ id: string; amount: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const form = useForm([edit?.id], () => [need(!edit?.amount, 'amount', t('tx.needAmount'))]);
  useEffect(() => {
    if (!add) return;
    setPicking(true);
    onAddOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [add]);

  const nameOf = (id: string) => (id === 'total' ? t('bud.total') : categoryPath(cats, id.slice(2), lang));

  return (
    <SubScreen title={t('bud.title')} onBack={onBack}>
      <div className="month-bar is-only"><MonthName y={y} m={m} /></div>

      <section className="card">
        <div className="card-head">
          <h2>{t('bud.total')}</h2>
          <button type="button" className="icon-btn" onClick={() => setEdit({ id: 'total', amount: total ? fromRials(total.budget.amount, unit) : 0 })} aria-label={t('bud.set')} title={t('bud.set')}>
            {total ? <Pencil size={18} /> : <Plus size={18} />}
          </button>
        </div>
        {total ? <BudgetBar s={total} name={t('bud.totalName')} /> : <p className="muted small">{t('bud.none')}</p>}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{t('bud.cats')}</h2>
          <button type="button" className="btn-primary is-small" onClick={() => setPicking(true)}><Plus size={18} /> {t('add')}</button>
        </div>
        {perCat.length === 0 ? (
          <p className="muted small">{t('bud.none')}</p>
        ) : (
          <div className="budget-list">
            {perCat.map((s) => {
              const c = cats.find((x) => x.id === s.budget.id.slice(2));
              return (
                <button key={s.budget.id} type="button" className="budget-btn" onClick={() => setEdit({ id: s.budget.id, amount: fromRials(s.budget.amount, unit) })}>
                  <BudgetBar s={s} name={catName(c, lang)} icon={c?.icon} />
                </button>
              );
            })}
          </div>
        )}
      </section>

      <CategoryPicker
        open={picking}
        onClose={() => setPicking(false)}
        cats={cats}
        kind="expense"
        onPick={(id) => {
          setPicking(false);
          const existing = budgets.find((b) => b.id === 'c:' + id);
          setEdit({ id: 'c:' + id, amount: existing ? fromRials(existing.amount, unit) : 0 });
        }}
      />

      <Sheet
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit ? nameOf(edit.id) : ''}
        form={form}
        footer={
          <div className="foot-row">
            {edit && budgets.some((b) => b.id === edit.id) && (
              <button type="button" className="btn-ghost is-danger" onClick={async () => { await removeBudget(edit.id); setEdit(null); }} aria-label={t('bud.remove')} title={t('bud.remove')}><Trash2 size={20} /></button>
            )}
            <button
              type="button"
              className="btn-primary is-block"
              onClick={form.save(async () => {
                if (!edit) return;
                await setBudget(edit.id, toRials(edit.amount, unit));
                setEdit(null);
                toast({ text: t('bud.saved'), tone: 'ok' });
              })}
            >
              {t('save')}
            </button>
          </div>
        }
      >
        {edit && (
          <div className="field">
            <span className="field-label">{t('bud.limit')}</span>
            <AmountInput value={edit.amount} onChange={(v) => setEdit({ ...edit, amount: v })} label={t('bud.limit')} error={form.err('amount')} />
          </div>
        )}
      </Sheet>
    </SubScreen>
  );
}
