import { useEffect, useState } from 'react';
import { Layers, Trash2, Users } from 'lucide-react';
import type { Entry, EntryKind } from '../lib/db';
import { todayISO } from '../lib/jalali';
import { fromRials, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { categoryPath, deleteEntry, restoreEntry, saveEntry, useCategories, useWallets } from '../lib/store';
import { AmountInput, CategoryField, DateField, TimeField, WalletChips } from './Inputs';
import { Segmented, Sheet, useSavedToast, useToast } from './ui';

type SimpleKind = 'expense' | 'income' | 'transfer';
const LAST_KEY = 'as.lastPicks.v1';
type LastPicks = Partial<Record<SimpleKind, { walletId?: string; categoryId?: string; toWalletId?: string }>>;
const loadLast = (): LastPicks => {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) || '{}');
  } catch {
    return {};
  }
};
const saveLast = (p: LastPicks) => {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
};

export interface TxSheetState {
  open: boolean;
  kind: SimpleKind;
  edit?: Entry;
}

export function TxSheet({
  state,
  onClose,
  onCombined,
  onPerson,
}: {
  state: TxSheetState;
  onClose: () => void;
  onCombined: () => void;
  onPerson: () => void;
}) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const wallets = useWallets();
  const cats = useCategories();
  const money = wallets.filter((w) => w.type !== 'digital');

  const [kind, setKind] = useState<SimpleKind>('expense');
  const [amount, setAmount] = useState(0);
  const [fee, setFee] = useState(0);
  const [walletId, setWalletId] = useState('cash');
  const [toWalletId, setToWalletId] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState<string | undefined>();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!state.open) return;
    setError('');
    const e = state.edit;
    if (e && e.meta.form === 'simple') {
      const m = e.meta;
      setKind(e.kind as SimpleKind);
      setAmount(fromRials(m.amount, unit));
      setFee(fromRials(m.fee ?? 0, unit));
      setWalletId(m.walletId);
      setToWalletId(m.toWalletId ?? '');
      setCategoryId(m.categoryId);
      setDate(e.date);
      setTime(e.time);
      setNote(e.note ?? '');
    } else {
      setKind(state.kind);
      setAmount(0);
      setFee(0);
      setDate(todayISO());
      setTime(undefined);
      setNote('');
      applyDefaults(state.kind);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit, state.kind]);

  function applyDefaults(k: SimpleKind) {
    const last = loadLast()[k] ?? {};
    const exists = (id?: string) => !!id && money.some((w) => w.id === id);
    const from = exists(last.walletId) ? last.walletId! : money[0]?.id ?? 'cash';
    setWalletId(from);
    setToWalletId(exists(last.toWalletId) && last.toWalletId !== from ? last.toWalletId! : money.find((w) => w.id !== from)?.id ?? '');
    setCategoryId(k === 'transfer' ? undefined : last.categoryId && cats.some((c) => c.id === last.categoryId && !c.archived) ? last.categoryId : undefined);
  }

  const switchKind = (k: SimpleKind) => {
    setKind(k);
    setError('');
    if (!state.edit) applyDefaults(k);
    else setCategoryId(undefined);
  };

  const submit = async () => {
    if (!amount) return setError(t('tx.needAmount'));
    if (kind !== 'transfer' && !categoryId) return setError(t('tx.needCategory'));
    if (kind === 'transfer') {
      if (money.length < 2) return setError(t('tx.needTwoWallets'));
      if (!toWalletId || toWalletId === walletId) return setError(t('tx.sameWallet'));
    }
    const res = await saveEntry({
      id: state.edit?.id,
      kind: kind as EntryKind,
      date,
      time,
      note: note.trim(),
      meta: {
        form: 'simple',
        amount: toRials(amount, unit),
        walletId,
        toWalletId: kind === 'transfer' ? toWalletId : undefined,
        categoryId: kind === 'transfer' ? undefined : categoryId,
        fee: kind === 'transfer' && fee ? toRials(fee, unit) : undefined,
      },
    });
    const last = loadLast();
    last[kind] = { walletId, categoryId, toWalletId };
    saveLast(last);
    savedToast(res, state.edit ? t('tx.updated') : t('tx.saved'));
    onClose();
  };

  const remove = async () => {
    if (!state.edit) return;
    const old = await deleteEntry(state.edit.id);
    onClose();
    if (old) toast({ text: t('tx.deleted'), action: { label: t('undo'), run: () => restoreEntry(old) } });
  };

  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={state.edit ? t('tx.editTitle') : t(`tx.new.${kind}`)}
      full
      footer={
        <div className="foot-row">
          {state.edit && (
            <button type="button" className="btn-ghost is-danger" onClick={remove} aria-label={t('delete')} title={t('delete')}>
              <Trash2 size={20} />
            </button>
          )}
          <button type="button" className={'btn-primary is-block tone-' + kind} onClick={submit}>
            {t('save')}
          </button>
        </div>
      }
    >
      <Segmented<SimpleKind>
        label={t('tx.title')}
        value={kind}
        onChange={switchKind}
        tone
        options={[
          { value: 'expense', label: t('kind.expense'), tone: 'expense' },
          { value: 'income', label: t('kind.income'), tone: 'income' },
          { value: 'transfer', label: t('kind.transfer'), tone: 'transfer' },
        ]}
      />
      {!state.edit && (
        <div className="chips">
          <button type="button" className="chip" onClick={onCombined}><Layers size={16} /> {t('tx.combinedLink')}</button>
          <button type="button" className="chip" onClick={onPerson}><Users size={16} /> {t('tx.personLink')}</button>
        </div>
      )}

      <AmountInput value={amount} onChange={setAmount} tone={kind} label={t('tx.amount')} />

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
          <div className="field">
            <span className="field-label">{t('tx.fee')} <small>({t('optional')})</small></span>
            <AmountInput value={fee} onChange={setFee} tone="expense" label={t('tx.fee')} big={false} />
            <p className="hint">{t('tx.feeHint')}</p>
          </div>
        </>
      )}

      <div className="field">
        <span className="field-label">{t('tx.date')}</span>
        <DateField value={date} onChange={setDate} />
        <TimeField value={time} onChange={setTime} />
      </div>

      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={t('tx.notePh')} onChange={(e) => setNote(e.target.value)} />
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}
