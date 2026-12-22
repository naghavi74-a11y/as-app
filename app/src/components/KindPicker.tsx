/**
 * The six kinds of "+" (0.10.3, Ali): Expense, Income, Transfer, Investment, Receivables & payables, Combined. Six
 * separate kinds, none a sub-option of another; a combined transaction can mix all of them in its rows. Shown at the
 * top of every new-entry form (not when editing), so the user can switch kind in one tap.
 */
import type { ReactNode } from 'react';
import { ArrowLeftRight, HandCoins, Layers, Minus, Plus, TrendingUp } from 'lucide-react';
import { useSettings } from '../lib/settings';
import type { Key } from '../lib/i18n';

export type AddKind = 'expense' | 'income' | 'transfer' | 'invest' | 'person' | 'combined';

export const ADD_KINDS: { k: AddKind; label: Key; icon: ReactNode }[] = [
  { k: 'expense', label: 'kind.expense', icon: <Minus size={18} strokeWidth={2.4} /> },
  { k: 'income', label: 'kind.income', icon: <Plus size={18} strokeWidth={2.4} /> },
  { k: 'transfer', label: 'kind.transfer', icon: <ArrowLeftRight size={17} /> },
  { k: 'invest', label: 'inv.title', icon: <TrendingUp size={17} /> },
  { k: 'person', label: 'tx.personLink', icon: <HandCoins size={17} /> },
  { k: 'combined', label: 'kind.combined', icon: <Layers size={17} /> },
];

/** `only`: just these kinds (an SMS of money out can't be an income). */
export function KindPicker({ value, onPick, only }: { value?: AddKind; onPick: (k: AddKind) => void; only?: AddKind[] }) {
  const { t } = useSettings();
  return (
    <div className="kind-pick" role="radiogroup" aria-label={t('tx.title')}>
      {ADD_KINDS.filter((x) => !only || only.includes(x.k)).map(({ k, label, icon }) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={`kind-opt is-${k}` + (value === k ? ' is-on' : '')} onClick={() => value !== k && onPick(k)}>
          <span className="kind-ico">{icon}</span>
          <span>{t(label)}</span>
        </button>
      ))}
    </div>
  );
}
