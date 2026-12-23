import { useEffect, useState } from 'react';
import { TrendingUp, Trash2 } from 'lucide-react';
import { db, newId, type Entry, type EntryKind, type Repeat, isCash, isMoney } from '../lib/db';
import { addRepeat } from '../lib/due';
import { isoToJalali } from '../lib/jalali';
import { AutoField, RepeatField } from './DueForms';
import { fromRials, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { categoryPath, deleteEntry, restoreEntry, saveEntry, useCategories, useWallets } from '../lib/store';
import { FieldError, need, useForm } from './Form';
import { AmountInput, CategoryField } from './Inputs';
import { WalletField } from './PickField';
import { FeeField, useWhen, WhenField } from './When';
import { feePlan, loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { TagFields } from './TagFields';
import { KindPicker, type AddKind } from './KindPicker';
import { SmsKindRow, SmsSource } from './SmsKindSheet';
import { foldTwin, smsCore } from '../lib/sms-kind';
import { Segmented, Sheet, useSavedToast, useToast } from './ui';

type SimpleKind = 'expense' | 'income' | 'transfer';
// 0.10.4 (Ali): no "last picks" any more: a new entry starts with nothing chosen.

export interface TxSheetState {
  open: boolean;
  kind: SimpleKind;
  edit?: Entry;
}

export function TxSheet({
  state,
  onClose,
  onKind,
  onInvest,
  onSmsKind,
}: {
  state: TxSheetState;
  onClose: () => void;
  /** Another kind of "+" (investment, receivables & payables, combined): App opens its form. */
  onKind: (k: AddKind) => void;
  /** Investment is its own section (0.10.2, Ali): reachable from "+"; an expense being edited (e.g. from a bank SMS) can become a buy. */
  onInvest: (convert?: Entry) => void;
  /** An entry from a bank SMS becomes another kind (0.13.0). */
  onSmsKind: (id: string, k: AddKind) => void;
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
  const [walletId, setWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const when = useWhen();
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [repeatOn, setRepeatOn] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>({ unit: 'month', n: 1 });
  const [auto, setAuto] = useState(false);

  useEffect(() => {
    if (!state.open) return;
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

  // Ali (0.10.4): a new entry starts with nothing chosen (no account, no category): the user picks each one, so a
  // quick entry never goes to a wrong default.
  function applyDefaults(_k: SimpleKind) {
    setWalletId('');
    setToWalletId('');
    setCategoryId(undefined);
  }

  const switchKind = (k: SimpleKind) => {
    setKind(k);
    form.reset();
    if (!state.edit) applyDefaults(k);
    else setCategoryId(undefined);
  };

  // Bank fees belong to money going out of a bank account: income has none, and cash has none (Shahab, 22 Dec). An old
  // entry that already has one still shows it, to remove.
  const hadFee = state.edit?.meta.form === 'simple' && !!state.edit.meta.fee && state.edit.meta.walletId === walletId;
  const feeShown = (kind !== 'income' && !isCash(wallets, walletId)) || hadFee;
  const feeUsed = feeShown && fee.on;
  // The money sent and its fee (0.11.4): the amount typed may already hold the fee.
  const plan = feePlan(feeUsed ? fee : newFee(), amount, unit, when.date, kind !== 'income');
  const bankOf = (id: string) => money.find((w) => w.id === id)?.bankCode;
  const sameBank = kind === 'transfer' && !!toWalletId && !!bankOf(walletId) && bankOf(walletId) === bankOf(toWalletId);

  const move = kind === 'transfer';
  const form = useForm([state.open, state.edit, state.kind], () => [
    need(!amount, 'amount', t('tx.needAmount')),
    need(!move && !categoryId, 'category', t('tx.needCategory')),
    need(!walletId, 'wallet', t(move ? 'tx.needFromWallet' : kind === 'income' ? 'tx.needToWalletIn' : 'tx.needWallet')),
    need(move && !toWalletId, 'to', t(money.length < 2 ? 'tx.needTwoWallets' : 'tx.needToWallet')),
    need(move && !!toWalletId && toWalletId === walletId, 'to', t('tx.sameWallet')),
    need(amount && feeUsed && !plan.fee, 'fee', t('fee.need')),
    need(amount && plan.sent <= 0, 'fee', t('fee.tooBig')),
  ]);

  const submit = form.save(async () => {
    const { date, time } = when.commit();
    // "Repeat this": the entry is the first time; the repeating item starts from the next date.
    let src: Entry['src'];
    if (repeatOn && !state.edit) {
      const rep: Repeat = { unit: repeat.unit, n: repeat.n || 1, day: repeat.unit === 'month' || repeat.unit === 'year' ? isoToJalali(date)[2] : undefined };
      const id = newId();
      await db.recurring.put({
        id, kind, amount: toRials(plan.sent, unit), walletId, toWalletId: kind === 'transfer' ? toWalletId : undefined, categoryId: kind === 'transfer' ? undefined : categoryId,
        repeat: rep, next: addRepeat(date, rep), auto, remind: 1, note: note.trim() || undefined, createdAt: Date.now(),
      });
      src = { kind: 'rec', id, due: date };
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
        amount: toRials(plan.sent, unit),
        walletId,
        toWalletId: kind === 'transfer' ? toWalletId : undefined,
        categoryId: kind === 'transfer' ? undefined : categoryId,
        fee: feeUsed ? toRials(plan.fee, unit) : undefined,
        feeType: feeUsed ? fee.type : undefined,
      },
    });
    // From an SMS, between two own accounts: the other bank's waiting SMS is the same money (0.13.0).
    if (kind === 'transfer') await foldTwin(res.id);
    savedToast(res, state.edit ? t('tx.updated') : t('tx.saved'));
    onClose();
  });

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
      form={form}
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
      {state.edit && smsCore(state.edit) ? (
        <SmsKindRow entry={state.edit} onKind={onSmsKind} />
      ) : state.edit ? (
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
      ) : (
        // 0.10.3 (Ali): six separate kinds; expense / income / transfer switch here, the others open their own form.
        <KindPicker value={kind} onPick={(k) => (k === 'expense' || k === 'income' || k === 'transfer' ? switchKind(k) : onKind(k))} />
      )}

      {state.edit && !smsCore(state.edit) && state.edit.meta.form === 'simple' && kind === 'expense' && (
        <div className="chips">
          <button type="button" className="chip" onClick={() => onInvest(state.edit)}><TrendingUp size={16} /> {t('inv.convert')}</button>
        </div>
      )}
      <SmsSource entry={state.edit} />

      <AmountInput value={amount} onChange={setAmount} tone={kind} label={t('tx.amount')} error={form.err('amount')} />

      <WhenField when={when} />

      {kind !== 'transfer' ? (
        <>
          <div className="field">
            <span className="field-label">{t('tx.category')}</span>
            <CategoryField cats={cats} kind={kind} value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
            <FieldError text={form.err('category')} />
          </div>
          <div className="field">
            <span className="field-label">{kind === 'expense' ? t('tx.walletExpense') : t('tx.walletIncome')}</span>
            <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.walletExpense')} />
            <FieldError text={form.err('wallet')} />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <span className="field-label">{t('tx.from')}</span>
            <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('tx.from')} />
            <FieldError text={form.err('wallet')} />
          </div>
          <div className="field">
            <span className="field-label">{t('tx.to')}</span>
            <WalletField wallets={wallets} value={toWalletId} onChange={setToWalletId} label={t('tx.to')} exclude={walletId} />
            <FieldError text={form.err('to')} />
          </div>
        </>
      )}

      {feeShown && <FeeField fee={fee} setFee={setFee} amount={amount} date={when.date} incoming={kind === 'income'} sameBank={sameBank} error={form.err('fee')} />}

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

    </Sheet>
  );
}
