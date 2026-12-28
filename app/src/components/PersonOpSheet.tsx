import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { isCash, OPENING_ACCOUNT, type Entry, type PersonOp } from '../lib/db';
import { fromRials, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { categoryPath, deleteEntry, restoreEntry, saveEntry, useCategories, usePeople, useWallets } from '../lib/store';
import { FieldError, need, useForm } from './Form';
import { AmountInput, CategoryField, PersonField } from './Inputs';
import { WalletField } from './PickField';
import { FeeField, useWhen, WhenField } from './When';
import { feePlan, loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { ConfirmPopup, DeleteButton, Segmented, Sheet, useSavedToast, useToast } from './ui';
import { KindPicker, type AddKind } from './KindPicker';
import { SmsKindRow, SmsSource } from './SmsKindSheet';

type Via = 'wallet' | 'category' | 'opening';

export interface PersonSheetState {
  open: boolean;
  personId?: string;
  op?: PersonOp;
  /** Settling (0.27.0): the amount in rials, filled in to the last rial; the account and the date are still asked. */
  settle?: number;
  edit?: Entry;
}

/** Records one debit or credit against a person's account, always balanced by a wallet or a category. */
export function PersonOpSheet({ state, onClose, onKind, onSmsKind }: { state: PersonSheetState; onClose: () => void; onKind?: (k: AddKind) => void; onSmsKind: (id: string, k: AddKind) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const everyone = usePeople(true);
  const wallets = useWallets();
  const cats = useCategories();

  const [asking, setAsking] = useState(false);
  const [op, setOp] = useState<PersonOp | ''>('');
  const [personId, setPersonId] = useState('');
  const people = everyone.filter((p) => !p.archived || p.id === personId); // a deleted person still names their old records
  const [amount, setAmount] = useState(0);
  const [via, setVia] = useState<Via>('wallet');
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [fee, setFeeState] = useState<FeeState>(newFee);
  const setFee = (patch: Partial<FeeState>) => setFeeState((f) => ({ ...f, ...patch }));
  const when = useWhen();
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => {
    if (!state.open) return;
    const e = state.edit;
    if (e && e.meta.form === 'person') {
      const m = e.meta;
      setOp((m.op as string) === 'iOwe' ? 'receive' : (m.op as string) === 'theyOwe' ? 'pay' : m.op);
      setPersonId(m.personId);
      setAmount(fromRials(m.amount, unit));
      const isWallet = m.counter.startsWith('w:');
      setVia(isWallet ? 'wallet' : m.counter.startsWith('e:') ? 'opening' : 'category');
      if (isWallet) setWalletId(m.counter.slice(2));
      else if (m.counter.startsWith('c:')) setCategoryId(m.counter.slice(2));
      setFeeState(loadFee(m.fee, m.feeType, unit));
      when.reset(e);
      setNote(e.note ?? '');
      setTags(e.tags ?? []);
    } else {
      // Ali (0.10.4): nothing chosen by default (pay or receive, account); from a person's screen the tile they tapped counts.
      setOp(state.op ?? '');
      setPersonId(state.personId ?? '');
      setAmount(state.settle ? fromRials(state.settle, unit) : 0);
      setVia('wallet');
      setWalletId('');
      setCategoryId(undefined);
      setFeeState(newFee());
      when.reset();
      setNote('');
      setTags([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, state.edit, state.personId, state.op, state.settle]);

  const useVia = via;
  // The money and its fee (0.11.4): an amount paid out may already hold the fee.
  const hadFee = state.edit?.meta.form === 'person' && !!state.edit.meta.fee && state.edit.meta.counter === 'w:' + walletId;
  const feeShown = useVia === 'wallet' && (!isCash(wallets, walletId) || hadFee); // cash has no bank fee (Shahab, 22 Dec)
  const withFee = fee.on && feeShown;
  const plan = feePlan(withFee ? fee : newFee(), amount, unit, when.date, op !== 'receive');

  const counter = useVia === 'opening' ? OPENING_ACCOUNT : useVia === 'wallet' ? (walletId ? 'w:' + walletId : '') : categoryId ? 'c:' + categoryId : '';
  const form = useForm([state.open, state.edit, state.personId, state.op, state.settle], () => [
    need(!personId, 'person', t('op.needPerson')),
    need(!op, 'op', t('op.needOp')),
    need(!amount, 'amount', t('tx.needAmount')),
    need(!counter, 'counter', t(useVia === 'category' ? 'tx.needCategory' : op === 'receive' ? 'tx.needToWalletIn' : 'tx.needWallet')),
    need(amount && withFee && !plan.fee, 'fee', t('fee.need')),
    need(amount && plan.sent <= 0, 'fee', t('fee.tooBig')),
  ]);

  const submit = form.save(async () => {
    if (!op) return;
    const { date, time } = when.commit();
    const res = await saveEntry({
      id: state.edit?.id,
      kind: 'person',
      date,
      time,
      note: note.trim(),
      tags,
      meta: { form: 'person', op, personId, amount: toRials(plan.sent, unit), counter, fee: withFee ? toRials(plan.fee, unit) : undefined, feeType: withFee ? fee.type : undefined },
    });
    savedToast(res, state.edit ? t('tx.updated') : t('tx.saved'));
    onClose();
  });

  const del = async () => {
    if (!state.edit) return;
    const old = await deleteEntry(state.edit.id);
    onClose();
    if (old) toast({ text: t('tx.deleted'), action: { label: t('undo'), run: () => restoreEntry(old) } });
  };

  // Red when money leaves you or your debt grows (paying out; buying on credit); green otherwise.
  const tone = op === 'pay' ? (useVia === 'category' ? 'income' : useVia === 'opening' ? 'income' : 'expense') : useVia === 'wallet' ? 'income' : 'expense';
  const ops: { op: PersonOp; icon: ReactNode; cls: string }[] = [
    { op: 'pay', icon: <ArrowUpRight size={20} />, cls: 'is-expense' },
    { op: 'receive', icon: <ArrowDownLeft size={20} />, cls: 'is-income' },
  ];

  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={state.settle && !state.edit ? t('people.settleWith').replace('{name}', everyone.find((p) => p.id === state.personId)?.name ?? '') : t('people.newOp')}
      full
      form={form}
      footer={
        <button type="button" className={'btn-primary is-block tone-' + tone} onClick={submit}>{t('save')}</button>
      }
    >
      {/* 0.10.3 (Ali): receivables & payables is its own kind of "+", no longer under Transfer. */}
      {!state.edit && !state.personId && onKind && <KindPicker value="person" onPick={onKind} />}
      <SmsKindRow entry={state.edit} onKind={onSmsKind} />
      <SmsSource entry={state.edit} />
      <div className="field">
        <span className="field-label">{t('people.pick')}</span>
        <PersonField people={people} value={personId} onChange={setPersonId} />
        <FieldError text={form.err('person')} />
      </div>

      <div className="field">
        <div className="op-grid" role="radiogroup" aria-label={t('people.newOp')}>
          {ops.map((o) => (
            <button key={o.op} type="button" role="radio" aria-checked={op === o.op} className={'op-tile ' + o.cls + (op === o.op ? ' is-on' : '')} onClick={() => setOp(o.op)}>
              <span className="choice-icon">{o.icon}</span>
              <strong>{t(`op.${o.op}`)}</strong>
            </button>
          ))}
        </div>
        <FieldError text={form.err('op')} />
      </div>

      <AmountInput value={amount} onChange={setAmount} tone={tone} label={t('tx.amount')} error={form.err('amount')} />

      <WhenField when={when} />

      <div className="field">
        <span className="field-label">{t('op.via')}</span>
        <Segmented<Via>
          label={t('op.via')}
          value={via}
          onChange={setVia}
          options={[{ value: 'wallet', label: t('op.viaWallet') }, { value: 'category', label: t('op.viaCategory') }, { value: 'opening', label: t('op.viaOpening') }]}
        />
      </div>

      {useVia === 'opening' ? null : useVia === 'wallet' ? (
        <div className="field">
          <span className="field-label">{op === 'pay' ? t('op.walletFrom') : t('op.walletTo')}</span>
          <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={op === 'pay' ? t('op.walletFrom') : t('op.walletTo')} />
          <FieldError text={form.err('counter')} />
        </div>
      ) : (
        <div className="field">
          <span className="field-label">{op === 'pay' ? t('op.saleCategory') : t('op.buyCategory')}</span>
          <CategoryField cats={cats} kind={op === 'pay' ? 'income' : 'expense'} value={categoryId} onChange={setCategoryId} path={categoryPath(cats, categoryId, lang)} />
          <FieldError text={form.err('counter')} />
        </div>
      )}

      {feeShown && <FeeField fee={fee} setFee={setFee} amount={amount} date={when.date} incoming={op === 'receive'} error={form.err('fee')} />}

      <label className="field">
        <span className="field-label">{t('op.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={op === 'pay' ? t('op.notePhPay') : t('op.notePhReceive')} onChange={(e) => setNote(e.target.value)} />
      </label>

      {state.edit && <DeleteButton label={t('people.delRecord')} onClick={() => setAsking(true)} />}
      <ConfirmPopup open={asking} onClose={() => setAsking(false)} title={t('people.delRecordQ')} yes={[{ label: t('delete'), run: del }]} />
    </Sheet>
  );
}
