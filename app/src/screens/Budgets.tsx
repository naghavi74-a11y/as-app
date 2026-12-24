import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { CircleAlert, Gauge, Pencil, Plus, Trash2 } from 'lucide-react';
import { CatIcon } from '../components/CatIcon';
import { AmountInput, CategoryPicker } from '../components/Inputs';
import { need, useForm } from '../components/Form';
import { ActRow, BigAmount, ConfirmPopup, Sheet, SubScreen, useToast } from '../components/ui';
import { formatMoney, unitLabel } from '../lib/format';
import { MonthName } from '../components/MonthName';
import { finMonthOf, finMonthRange, todayISO } from '../lib/jalali';
import { formatNumber, fromRials, toRials } from '../lib/money';
import { budgetPct, budgetStatus, NEAR_LIMIT, type BudgetStatus } from '../lib/reports';
import { useSettings } from '../lib/settings';
import { catName, categoryPath, removeBudget, setBudget, useBudgets, useCategories, useEntries } from '../lib/store';

/** Progress of one budget. Red from 85% of the limit, with a red badge once the limit is reached (0.20.0, Shahab). */
export function BudgetBar({ s, name, icon }: { s: BudgetStatus; name: string; icon?: string }) {
  const { t, lang, unit } = useSettings();
  const money = (r: number) => formatMoney(r, unit, lang);
  const ratio = s.budget.amount ? s.spent / s.budget.amount : 0;
  const left = s.budget.amount - s.spent;
  return (
    <div className={'budget' + (s.level ? ' is-over' : '')}>
      <div className="budget-top">
        {icon && <span className="cat-icon is-small"><CatIcon name={icon} size={18} /></span>}
        <b>{name}</b>
        <span className="num">{money(s.spent)} <small className="muted">/ {money(s.budget.amount)}</small></span>
      </div>
      <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={s.budget.amount} aria-valuenow={s.spent} aria-label={name}>
        <span style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <div className="budget-foot">
        <small className={s.over ? 'is-out' : 'muted'}>
          {s.over ? `${t('bud.over')} ${money(-left)} ${unitLabel(unit, lang)}` : `${t('bud.left')} ${money(left)} ${unitLabel(unit, lang)}`}
        </small>
        {s.level === 2 && <FullBadge />}
      </div>
    </div>
  );
}

const FullBadge = () => {
  const { t } = useSettings();
  return <span className="budget-badge"><CircleAlert size={14} aria-hidden="true" /> {t('bud.reached')}</span>;
};

/** Half a circle of radius 88 around (100, 100); its length counts as 100, so a dash is a percent. */
const ARC = 'M12 100A88 88 0 0 1 188 100';
/** Where the red part starts, as a point on the arc. */
const nearAt = (r: number) => {
  const a = Math.PI * (1 - NEAR_LIMIT / 100);
  return `${(100 + r * Math.cos(a)).toFixed(1)} ${(100 - r * Math.sin(a)).toFixed(1)}`;
};

/**
 * The limit of the whole month (0.20.0, Shahab: not like the categories' bars): a dial that fills up to the limit with a
 * mark at 85%, what is left in big, and what that is per day.
 */
function TotalBudget({ s, to, onEdit }: { s?: BudgetStatus; /** Last day of this financial month. */ to: string; onEdit: () => void }) {
  const { t, lang, unit } = useSettings();
  if (!s) {
    return (
      <section className="card budget-total is-none">
        <span className="budget-none" aria-hidden="true"><Gauge size={26} /></span>
        <h2>{t('bud.total')}</h2>
        <button type="button" className="btn-primary" onClick={onEdit}><Plus size={18} aria-hidden="true" /> {t('bud.set')}</button>
      </section>
    );
  }
  const money = (r: number) => `${formatMoney(r, unit, lang)} ${unitLabel(unit, lang)}`;
  const pct = budgetPct(s.spent, s.budget.amount);
  const left = s.budget.amount - s.spent;
  const days = Math.round((Date.parse(to) - Date.parse(todayISO())) / 86400000) + 1;
  return (
    <section className={'card budget-total' + (s.level ? ' is-near' : '')}>
      <div className="card-head">
        <h2>{t('bud.total')}</h2>
        <button type="button" className="icon-btn" onClick={onEdit} aria-label={t('bud.set')} title={t('bud.set')}><Pencil size={18} /></button>
      </div>
      <div className="dial" role="meter" aria-label={t('bud.total')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} aria-valuetext={t('bud.used').replace('{p}', formatNumber(pct, lang))}>
        <svg viewBox="0 0 200 110" aria-hidden="true">
          <path className="dial-track" d={ARC} pathLength={100} />
          {s.spent > 0 && <path className="dial-fill" d={ARC} pathLength={100} style={{ '--p': Math.min(100, (s.spent / s.budget.amount) * 100) } as CSSProperties} />}
          <path className="dial-mark" d={`M${nearAt(79)}L${nearAt(97)}`} />
        </svg>
        <div className="dial-in"><b>{formatNumber(pct, lang)}{lang === 'fa' ? '٪' : '%'}</b><small>{t('bud.spent')}</small></div>
      </div>
      <div className="budget-total-left">
        {s.level === 2 && <FullBadge />}
        <small className="muted">{t(left < 0 ? 'bud.over' : 'bud.left')}</small>
        <BigAmount value={formatMoney(Math.abs(left), unit, lang)} unit={unitLabel(unit, lang)} tone={left < 0 ? 'is-out' : ''} />
      </div>
      <dl className="budget-facts">
        <div><dt>{t('bud.spent')}</dt><dd>{money(s.spent)}</dd></div>
        <div><dt>{t('bud.limit')}</dt><dd>{money(s.budget.amount)}</dd></div>
        {left > 0 && <div><dt>{t('bud.perDay').replace('{n}', formatNumber(days, lang))}</dt><dd>{money(Math.floor(left / days))}</dd></div>}
      </dl>
    </section>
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
  const [ask, setAsk] = useState(false);
  const remove = async () => {
    const b = budgets.find((x) => x.id === edit?.id);
    if (!b) return;
    await removeBudget(b.id);
    setEdit(null);
    toast({ text: t('bud.removed'), action: { label: t('undo'), run: () => setBudget(b.id, b.amount) } });
  };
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

      <TotalBudget s={total} to={finMonthRange(y, m)[1]} onEdit={() => setEdit({ id: 'total', amount: total ? fromRials(total.budget.amount, unit) : 0 })} />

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
        }
      >
        {edit && (
          <div className="field">
            <span className="field-label">{t('bud.limit')}</span>
            <AmountInput value={edit.amount} onChange={(v) => setEdit({ ...edit, amount: v })} label={t('bud.limit')} error={form.err('amount')} />
          </div>
        )}
        {edit && budgets.some((b) => b.id === edit.id) && (
          <div className="act-list"><ActRow icon={<Trash2 size={20} />} label={t('bud.remove')} danger onClick={() => setAsk(true)} /></div>
        )}
      </Sheet>
      <ConfirmPopup open={ask} title={t('bud.removeQ')} yes={[{ label: t('delete'), run: remove }]} onClose={() => setAsk(false)} />
    </SubScreen>
  );
}
