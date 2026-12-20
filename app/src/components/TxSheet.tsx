import { useEffect, useState } from 'react';
import { Layers, MessageSquareText, TrendingUp, Trash2, Users } from 'lucide-react';
import { db, newId, type Entry, type EntryKind, type Repeat, isMoney } from '../lib/db';
import { addRepeat } from '../lib/due';
import { isoToJalali } from '../lib/jalali';
import { AutoField, RepeatField } from './DueForms';
import { fromRials, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { categoryPath, deleteEntry, restoreEntry, saveEntry, useCategories, useWallets } from '../lib/store';
import { AmountInput, CategoryField, WalletChips } from './Inputs';
import { FeeField, useWhen, WhenField } from './When';
import { loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { TagFields } from './TagFields';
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
  onInvest,
}: {
  state: TxSheetState;
  onClose: () => void;
  onCombined: () => void;
  onPerson: () => void;
  /** Investment is its own section (0.10.2, Ali): reachable from "+"; an expense being edited (e.g. from a bank SMS) can become a buy. */
  onInvest: (convert?: Entry) => void;
}) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const wallets = useWallets();
  const cats = useCategories();
  const money = wallets.filter((w) => isMoney(w));

  const [kind, setKind] = useState<SimpleKind>('expense');
  const [amount, setAmount] = useState(0);
  const [fee, setFeeState] = useState<FeeState>(newFee);
  const setFee = (patch: Partial<FeeState>) => setFeeState((f) => ({ ...f, ...patch }));
  const [walletId, setWalletId] = useState('cash');
  const [toWalletId, setToWalletId] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const when = useWhen();
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [repeatOn, setRepeatOn] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>({ unit: 'month', n: 1 });
  const [auto, setAuto] = useState(false);

  useEffect(() => {
    if (!state.open) return;
    setError('');
    setRepeatOn(false);
    setRepeat({ unit: 'month', n: 1 });
    setAuto(false);
    const e = state.edit;
    if (e && e.meta.form === 'simple') {
      const m = e.meta;
      setKind(e.kind as SimpleKind);
      setAmount(fromRials(m.amount, unit));
      setFeeState(loadFee(m.fee, m.feeType, unit));
      setWalletId(m.walletId);
      setToWalletId(m.toWalletId ?? '');
      // From a bank SMS and not sorted yet: no category chosen, so the user picks one.
      setCategoryId(m.categoryId?.startsWith('unsorted.') ? undefined : m.categoryId);
      when.reset(e);
      setNote(e.note ?? '');
      setTags(e.tags ?? []);
    } else {
      setKind(state.kind);
      setAmount(0);
      setFeeState(newFee());
      when.reset();
      setNote('');
      setTags([]);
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

  // Bank fees belong to money going out; income has none (an old income that had one still shows it, to remove).
  const feeShown = kind !== 'income' || (state.edit?.meta.form === 'simple' && !!state.edit.meta.fee);
  const feeUsed = feeShown && fee.on;

  const submit = async () => {
    if (!amount) return setError(t('tx.needAmount'));
    if (kind !== 'transfer' && !categoryId) return setError(t('tx.needCategory'));
    if (kind === 'transfer') {
      if (money.length < 2) return setError(t('tx.needTwoWallets'));
      if (!toWalletId || toWalletId === walletId) return setError(t('tx.sameWallet'));
    }
    if (feeUsed && !fee.value) return setError(t('fee.need'));
    const { date, time } = when.commit();
    // "Repeat this": the entry is the first time; the repeating item starts from the next date.
    let src: Entry['src'];
    if (repeatOn && !state.edit) {
      const rep: Repeat = { unit: repeat.unit, n: repeat.n || 1, day: repeat.unit === 'month' || repeat.unit === 'year' ? isoToJalali(date)[2] : undefined };
      const id = newId();
      await db.recurring.put({
        id, kind, amount: toRials(amount, unit), walletId, toWalletId: kind === 'transfer' ? toWalletId : undefined, categoryId: kind === 'transfer' ? undefined : categoryId,
        repeat: rep, next: addRepeat(date, rep), auto, remind: 1, note: note.trim() || undefined, createdAt: Date.now(),
      });
      src = { kind: 'rec', id, due: date };
    }
    // An entry from a bank SMS: saving the form means its details are added.
    if (state.edit?.src?.kind === 'sms') {
      const { act: _done, ...rest } = state.edit.src;
      src = rest;
    }
    const res = await saveEntry({
      src,
      id: state.edit?.id,
      kind: kind as EntryKind,
      date,
      time,
      note: note.trim(),
      tags,
      meta: {
        form: 'simple',
        amount: toRials(amount, unit),
        walletId,
        toWalletId: kind === 'transfer' ? toWalletId : undefined,
        categoryId: kind === 'transfer' ? undefined : categoryId,
        fee: feeUsed && fee.value ? toRials(fee.value, unit) : undefined,
        feeType: feeUsed && fee.value ? fee.type : undefined,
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
          <button type="button" className="chip" onClick={() => onInvest()}><TrendingUp size={16} /> {t('inv.title')}</button>
          {/* Shahab (0.8.4): receivables and payables only as a sub-option of Transfers. */}
          {kind === 'transfer' && <button type="button" className="chip" onClick={onPerson}><Users size={16} /> {t('tx.personLink')}</button>}
        </div>
      )}

      {state.edit && state.edit.meta.form === 'simple' && kind === 'expense' && (
        <div className="chips">
          <button type="button" className="chip" onClick={() => onInvest(state.edit)}><TrendingUp size={16} /> {t('inv.convert')}</button>
        </div>
      )}
      {state.edit?.src?.kind === 'sms' && (
        <details className="sms-source">
          <summary><MessageSquareText size={16} /> {t('sms.fromSms')}{state.edit.src.act === 'todo' ? ` · ${t('sms.needDetails')}` : ''}</summary>
          <pre dir="rtl">{state.edit.src.text}</pre>
        </details>
      )}

      <AmountInput value={amount} onChange={setAmount} tone={kind} label={t('tx.amount')} />

      <WhenField when={when} />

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

      {feeShown && <FeeField fee={fee} setFee={setFee} amount={amount} />}

      {!state.edit && (
        <div className="repeat-box">
          <label className="check-row"><input type="checkbox" checked={repeatOn} onChange={(e) => setRepeatOn(e.target.checked)} /> <span>{t('due.repeatThis')}</span></label>
          {repeatOn && (
            <>
              <RepeatField value={repeat} onChange={setRepeat} />
              <AutoField value={auto} onChange={setAuto} />
            </>
          )}
        </div>
      )}

      <TagFields value={tags} onChange={setTags} date={when.date} />

      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={t('tx.notePh')} onChange={(e) => setNote(e.target.value)} />
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}
