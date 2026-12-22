/**
 * Investment (0.10.2, Ali): its own section, not an expense. Buy or sell an asset from a money account; opened from
 * "+" (Home quick add and the add form) and from Assets. Also edits a buy / sale, and links an old expense recorded
 * under "Investment" (before 0.10.2) to an asset, which turns it into a buy. Several accounts or assets at once:
 * "Combined", where a row can be an asset.
 */
import { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { KindPicker, type AddKind } from './KindPicker';
import { SmsKindRow, SmsSource } from './SmsKindSheet';
import { fromSms } from '../lib/sms-kind';
import { isCash, type Entry } from '../lib/db';
import { qtyText, roundQty, sellLegs } from '../lib/assets';
import { coinSideOf, isCoinId } from '../lib/crypto/holdings';
import { feePlan, loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { formatMoney, unitLabel } from '../lib/format';
import { isUnlinkedInvestment, pricePer } from '../lib/ledger';
import { fromRials, parseDecimal, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { deleteEntry, restoreEntry, saveEntry, useEntries, useWallets } from '../lib/store';
import { AssetField, readyAsset, useInvestables } from './AssetField';
import { AmountInput } from './Inputs';
import { WalletField } from './PickField';
import { TagFields } from './TagFields';
import { Segmented, Sheet, useSavedToast, useToast } from './ui';
import { FeeField, useWhen, WhenField } from './When';

export type InvestMode = 'buy' | 'sell';
export interface InvestState {
  open: boolean;
  mode?: InvestMode;
  assetId?: string;
  /** Coins (0.13.0): the digital wallet or exchange the form was opened from. */
  at?: string;
  /** A buy / sale to edit, or an old "Investment" expense to link to an asset. */
  edit?: Entry;
}

export { isUnlinkedInvestment };

export function InvestSheet({ state, onClose, onKind, onSmsKind }: { state: InvestState; onClose: () => void; onKind: (k: AddKind) => void; onSmsKind: (id: string, k: AddKind) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const wallets = useWallets();
  const entries = useEntries();
  const when = useWhen();
  const [mode, setMode] = useState<InvestMode>('buy');
  const [assetId, setAssetId] = useState('');
  /** Coins: the digital wallet or exchange they are kept in. */
  const [at, setAt] = useState('');
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState(0);
  const [walletId, setWalletId] = useState('');
  const [fee, setFeeState] = useState<FeeState>(newFee);
  const setFee = (patch: Partial<FeeState>) => setFeeState((f) => ({ ...f, ...patch }));
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState('');

  const edit = state.edit;
  // Linking: an old "Investment" expense, or any expense the user turns into a buy; money in from a bank SMS becomes a
  // sale (0.13.0).
  const linking = !!edit && !edit.aq && edit.meta.form === 'simple' && (edit.kind === 'expense' || edit.kind === 'income');

  useEffect(() => {
    if (!state.open) return;
    setError('');
    if (edit) {
      const m = edit.meta;
      when.reset(edit);
      setNote(edit.note ?? '');
      setTags(edit.tags ?? []);
      if (edit.aq) {
        const sell = edit.aq.q < 0;
        setMode(sell ? 'sell' : 'buy');
        setAssetId(edit.aq.w);
        setAt(edit.aq.at ?? '');
        setQty(String(Math.abs(edit.aq.q)));
        if (m.form === 'simple') {
          setAmount(fromRials(m.amount, unit));
          setWalletId(m.walletId);
          setFeeState(loadFee(m.fee, m.feeType, unit));
        } else if (m.form === 'combined') {
          const to = m.legs.find((l) => l.side === 'to' && l.type === 'wallet');
          setAmount(fromRials(to?.amount ?? 0, unit));
          setWalletId(to?.ref ?? '');
          setFeeState(newFee());
        }
      } else if (m.form === 'simple') {
        // Linking an old Investment expense: its amount, account and fee stay; the user adds asset and quantity.
        setMode(edit.kind === 'income' ? 'sell' : 'buy');
        setAssetId('');
        setAt('');
        setQty('');
        setAmount(fromRials(m.amount, unit));
        setWalletId(m.walletId);
        setFeeState(loadFee(m.fee, m.feeType, unit));
      }
    } else {
      setMode(state.mode ?? 'buy');
      setAssetId(state.assetId ?? '');
      setAt(state.at ?? '');
      setQty('');
      setAmount(0);
      setWalletId(''); // Ali (0.10.4): nothing chosen by default
      setFeeState(newFee());
      setNote('');
      setTags([]);
      when.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, edit, state.mode, state.assetId, state.at]);

  // What is held now, leaving out the entry being edited (so a sale can be changed up to what was there).
  const others = useMemo(() => (edit ? entries.filter((e) => e.id !== edit.id) : entries), [entries, edit]);
  const inv = useInvestables(others);
  const asset = assetId ? inv.get(assetId) : undefined;
  const coin = !!asset && isCoinId(asset.id);
  const was = edit?.aq;
  const placeIs = coin ? inv.modeAt(asset.id, at, was) : 'hand';
  /** The most that can be sold here (undefined: an address, no limit). */
  const have = asset ? inv.have(asset.id, at, placeIs) : 0;
  const q = parseDecimal(qty);
  // The money paid and its fee (0.11.4): the amount typed may already hold the fee.
  const hadFee = edit?.meta.form === 'simple' && !!edit.meta.fee && edit.meta.walletId === walletId;
  const feeShown = mode === 'buy' && (!isCash(wallets, walletId) || hadFee); // cash has no bank fee (Shahab, 22 Dec)
  const feeUsed = feeShown && fee.on;
  const plan = feePlan(feeUsed ? fee : newFee(), amount, unit, when.date);
  const rials = toRials(plan.sent, unit);
  const price = asset?.price ?? 0;
  const over = mode === 'sell' && have !== undefined && q > have + 1e-9;
  const sale = mode === 'sell' && asset && q > 0 && rials && !over ? inv.sale(asset, q, rials, placeIs) : undefined;
  const gain = sale ? rials - sale.cost - sale.open : 0;

  const switchMode = (m: InvestMode) => {
    setMode(m);
    setError('');
    if (m === 'sell' && asset && asset.qty <= 0) setAssetId('');
    setAt('');
  };

  const submit = async () => {
    if (!asset) return setError(t('as.needAsset'));
    if (!(q > 0)) return setError(t('as.needQty'));
    if (coin && !at) return setError(t(mode === 'buy' ? 'coin.needKeep' : 'coin.needFrom'));
    if (over) return setError(t('as.tooMuch').replace('{q}', qtyText(have!, asset.unit, t, lang)));
    if (amount > 0 && plan.sent <= 0) return setError(t('fee.tooBig'));
    if (!rials) return setError(mode === 'buy' ? t('as.needPaid') : t('as.needReceived'));
    if (!walletId) return setError(t('as.needAccount'));
    if (feeUsed && !plan.fee) return setError(t('fee.need'));
    const { date, time } = when.commit();
    const base = { id: edit?.id, date, time, note: note.trim(), tags };
    await readyAsset(asset.id);
    const side = coin ? coinSideOf(at, placeIs, sale?.openQ) : {};
    const res =
      mode === 'buy'
        ? await saveEntry({
            ...base,
            kind: 'transfer',
            meta: { form: 'simple', amount: rials, walletId, toWalletId: asset.id, fee: feeUsed ? toRials(plan.fee, unit) : undefined, feeType: feeUsed ? fee.type : undefined },
            aq: { w: asset.id, q: roundQty(q), price: pricePer(rials, q), ...side },
          })
        : await saveEntry({
            ...base,
            kind: 'combined',
            meta: { form: 'combined', legs: sellLegs(asset.id, walletId, rials, sale!.cost, sale!.open) },
            aq: { w: asset.id, q: -roundQty(q), price: pricePer(rials, q), ...side },
          });
    savedToast(res, edit ? t('tx.updated') : t('tx.saved'));
    onClose();
  };

  const remove = async () => {
    if (!edit) return;
    const old = await deleteEntry(edit.id);
    onClose();
    if (old) toast({ text: t('tx.deleted'), action: { label: t('undo'), run: () => restoreEntry(old) } });
  };

  const title = linking && fromSms(edit) ? t(mode === 'buy' ? 'inv.newBuy' : 'inv.newSell') : linking ? t('inv.linkTitle') : edit ? t('inv.edit') : t('inv.new');
  return (
    <Sheet
      open={state.open}
      onClose={onClose}
      title={title}
      full
      footer={
        <div className="foot-row">
          {edit && (
            <button type="button" className="btn-ghost is-danger" onClick={remove} aria-label={t('delete')} title={t('delete')}>
              <Trash2 size={20} />
            </button>
          )}
          <button type="button" className={'btn-primary is-block ' + (mode === 'buy' ? 'tone-transfer' : 'tone-income')} onClick={submit}>{t('save')}</button>
        </div>
      }
    >
      {!edit && <KindPicker value="invest" onPick={onKind} />}
      <SmsKindRow entry={edit} value="invest" onKind={onSmsKind} />
      <SmsSource entry={edit} />
      {!linking && (
        <Segmented<InvestMode> label={t('inv.title')} value={mode} onChange={switchMode} options={[{ value: 'buy', label: t('as.buy') }, { value: 'sell', label: t('as.sell') }]} />
      )}

      <AssetField
        inv={inv}
        entries={others}
        side={mode}
        value={assetId}
        onChange={(id) => { setAssetId(id); if (id !== assetId && !state.at) setAt(''); setError(''); }}
        at={at}
        onAt={(id) => { setAt(id); setError(''); }}
        qty={qty}
        onQty={(v) => { setQty(v); setError(''); }}
        was={was}
      />
      <div className="field">
        <span className="field-label">{t(mode === 'buy' ? 'as.paid' : 'as.received')}</span>
        <AmountInput value={amount} onChange={(v) => { setAmount(v); setError(''); }} tone={mode === 'buy' ? 'transfer' : 'income'} label={t(mode === 'buy' ? 'as.paid' : 'as.received')} big={false} />
      </div>
      {price > 0 && q > 0 && (
        <button type="button" className="link-btn" onClick={() => setAmount(Math.round(fromRials(price * q, unit)))}>{t('as.useLive').replace('{v}', formatMoney(Math.round(price * q), unit, lang))}</button>
      )}
      <div className="field">
        <span className="field-label">{t(mode === 'buy' ? 'as.payFrom' : 'as.payInto')}</span>
        <WalletField wallets={wallets} value={walletId} onChange={setWalletId} label={t('as.payFrom')} />
      </div>
      {feeShown && <FeeField fee={fee} setFee={setFee} amount={amount} date={when.date} />}
      <WhenField when={when} />
      {sale && (
        <p className={'hint ' + (gain > 0 ? 'is-in' : gain < 0 ? 'is-out' : '')}>
          {t('as.costOfSold').replace('{v}', formatMoney(sale.cost, unit, lang))} · {gain >= 0 ? t('as.profit') : t('as.loss')}: {formatMoney(Math.abs(gain), unit, lang)} {unitLabel(unit, lang)}
        </p>
      )}
      {sale && sale.open > 0 && <p className="hint">{t('coin.costUnknown').replace('{q}', qtyText(sale.openQ, asset!.unit, t, lang))}</p>}
      <TagFields value={tags} onChange={setTags} date={when.date} />
      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}
