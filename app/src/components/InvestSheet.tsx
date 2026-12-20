/**
 * Investment (0.10.2, Ali): its own section, not an expense. Buy or sell an asset from a money account; opened from
 * "+" (Home quick add and the add form) and from Assets. Also edits a buy / sale, and links an old expense recorded
 * under "Investment" (before 0.10.2) to an asset, which turns it into a buy. Several accounts or assets at once:
 * "Combined", where a row can be an asset.
 */
import { useEffect, useMemo, useState } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import type { Entry, EntrySource } from '../lib/db';
import { isMoney } from '../lib/db';
import { assetCost, assetQty, costOf, roundQty, sellLegs, unitPrice } from '../lib/assets';
import { loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { formatMoney, unitLabel } from '../lib/format';
import { accountTotals, isUnlinkedInvestment } from '../lib/ledger';
import { fromRials, parseDecimal, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { deleteEntry, restoreEntry, saveEntry, useEntries, usePrices, useWallets, walletName } from '../lib/store';
import { AddAssetSheet, QtyInput, qtyText } from '../screens/Assets';
import { WalletMark } from './Bank';
import { AmountInput, WalletChips } from './Inputs';
import { TagFields } from './TagFields';
import { Segmented, Sheet, useSavedToast, useToast } from './ui';
import { FeeField, useWhen, WhenField } from './When';

export type InvestMode = 'buy' | 'sell';
export interface InvestState {
  open: boolean;
  mode?: InvestMode;
  assetId?: string;
  /** A buy / sale to edit, or an old "Investment" expense to link to an asset. */
  edit?: Entry;
}

export { isUnlinkedInvestment };

export function InvestSheet({ state, onClose, onCombined }: { state: InvestState; onClose: () => void; onCombined: (mode: InvestMode, assetId?: string) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const wallets = useWallets();
  const entries = useEntries();
  const prices = usePrices();
  const when = useWhen();
  const [mode, setMode] = useState<InvestMode>('buy');
  const [assetId, setAssetId] = useState('');
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState(0);
  const [walletId, setWalletId] = useState('');
  const [fee, setFeeState] = useState<FeeState>(newFee);
  const setFee = (patch: Partial<FeeState>) => setFeeState((f) => ({ ...f, ...patch }));
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  const edit = state.edit;
  // Linking: an old "Investment" expense, or any expense the user turns into a buy (e.g. one from a bank SMS).
  const linking = !!edit && !edit.aq && edit.meta.form === 'simple' && edit.kind === 'expense';

  useEffect(() => {
    if (!state.open) return;
    setError('');
    const firstMoney = wallets.find((w) => w.type === 'bank')?.id ?? wallets.find(isMoney)?.id ?? 'cash';
    if (edit) {
      const m = edit.meta;
      when.reset(edit);
      setNote(edit.note ?? '');
      setTags(edit.tags ?? []);
      if (edit.aq) {
        const sell = edit.aq.q < 0;
        setMode(sell ? 'sell' : 'buy');
        setAssetId(edit.aq.w);
        setQty(String(Math.abs(edit.aq.q)));
        if (m.form === 'simple') {
          setAmount(fromRials(m.amount, unit));
          setWalletId(m.walletId);
          setFeeState(loadFee(m.fee, m.feeType, unit));
        } else if (m.form === 'combined') {
          const to = m.legs.find((l) => l.side === 'to' && l.type === 'wallet');
          setAmount(fromRials(to?.amount ?? 0, unit));
          setWalletId(to?.ref ?? firstMoney);
          setFeeState(newFee());
        }
      } else if (m.form === 'simple') {
        // Linking an old Investment expense: its amount, account and fee stay; the user adds asset and quantity.
        setMode('buy');
        setAssetId('');
        setQty('');
        setAmount(fromRials(m.amount, unit));
        setWalletId(m.walletId);
        setFeeState(loadFee(m.fee, m.feeType, unit));
      }
    } else {
      setMode(state.mode ?? 'buy');
      setAssetId(state.assetId ?? '');
      setQty('');
      setAmount(0);
      setWalletId(firstMoney);
      setFeeState(newFee());
      setNote('');
      setTags([]);
      when.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, edit, state.mode, state.assetId]);

  // What is held now, leaving out the entry being edited (so a sale can be changed up to what was there).
  const others = useMemo(() => (edit ? entries.filter((e) => e.id !== edit.id) : entries), [entries, edit]);
  const totals = useMemo(() => accountTotals(others), [others]);
  const assets = wallets.filter((w) => w.type === 'asset' && w.asset);
  const held = (id: string) => {
    const w = assets.find((x) => x.id === id);
    return w ? assetQty(w, others) : 0;
  };
  const choices = mode === 'sell' ? assets.filter((w) => held(w.id) > 0 || w.id === assetId) : assets;
  const asset = assets.find((w) => w.id === assetId);
  const have = asset ? held(asset.id) : 0;
  const cost = asset ? assetCost(asset, totals) : 0;
  const q = parseDecimal(qty);
  const rials = toRials(amount, unit);
  const price = asset ? unitPrice(asset, prices).rials : 0;
  const soldCost = mode === 'sell' && asset ? costOf(q, have, cost) : 0;
  const gain = mode === 'sell' && q > 0 && rials ? rials - soldCost : 0;

  const switchMode = (m: InvestMode) => {
    setMode(m);
    setError('');
    if (m === 'sell' && asset && held(asset.id) <= 0) setAssetId('');
  };

  const submit = async () => {
    if (!asset) return setError(t('as.needAsset'));
    if (!(q > 0)) return setError(t('as.needQty'));
    if (mode === 'sell' && q > have + 1e-9) return setError(t('as.tooMuch').replace('{q}', qtyText(have, asset.asset!.unit, t, lang)));
    if (!rials) return setError(mode === 'buy' ? t('as.needPaid') : t('as.needReceived'));
    if (!walletId) return setError(t('as.needAccount'));
    const feeUsed = mode === 'buy' && fee.on;
    if (feeUsed && !fee.value) return setError(t('fee.need'));
    const { date, time } = when.commit();
    // An entry from a bank SMS: saving the form means its details are added.
    let src: EntrySource | undefined = edit?.src;
    if (src?.kind === 'sms') {
      const { act: _done, ...rest } = src;
      src = rest;
    }
    const base = { id: edit?.id, src, date, time, note: note.trim(), tags };
    const res =
      mode === 'buy'
        ? await saveEntry({
            ...base,
            kind: 'transfer',
            meta: { form: 'simple', amount: rials, walletId, toWalletId: asset.id, fee: feeUsed ? toRials(fee.value, unit) : undefined, feeType: feeUsed ? fee.type : undefined },
            aq: { w: asset.id, q: roundQty(q), price: Math.round(rials / q) },
          })
        : await saveEntry({
            ...base,
            kind: 'combined',
            meta: { form: 'combined', legs: sellLegs(asset.id, walletId, rials, costOf(Math.min(q, have), have, cost)) },
            aq: { w: asset.id, q: -roundQty(Math.min(q, have)), price: Math.round(rials / q) },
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

  const title = linking ? t('inv.linkTitle') : edit ? t('inv.edit') : t('inv.new');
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
      {linking && <p className="hint">{t(isUnlinkedInvestment(edit!) ? 'inv.linkHint' : 'inv.convertHint')}</p>}
      {!linking && (
        <Segmented<InvestMode> label={t('inv.title')} value={mode} onChange={switchMode} options={[{ value: 'buy', label: t('as.buy') }, { value: 'sell', label: t('as.sell') }]} />
      )}
      {!edit && (
        <div className="chips">
          <button type="button" className="chip" onClick={() => onCombined(mode, assetId || undefined)}><Layers size={16} /> {t('inv.combined')}</button>
        </div>
      )}

      <div className="field">
        <span className="field-label">{t('as.whichAsset')}</span>
        <div className="chips" role="radiogroup" aria-label={t('as.whichAsset')}>
          {choices.map((w) => (
            <button key={w.id} type="button" role="radio" aria-checked={assetId === w.id} className={'chip is-select has-mark' + (assetId === w.id ? ' is-on' : '')} onClick={() => { setAssetId(w.id); setError(''); }}>
              <WalletMark w={w} size={26} />
              {walletName(w, lang)}
            </button>
          ))}
          {mode === 'buy' && <button type="button" className="chip" onClick={() => setAdding(true)}><Plus size={16} /> {t('as.newAsset')}</button>}
        </div>
        {!choices.length && <p className="hint">{t(mode === 'sell' ? 'inv.nothingToSell' : 'inv.noAssets')}</p>}
      </div>

      {asset && (
        <QtyInput value={qty} onChange={(v) => { setQty(v); setError(''); }} label={t('as.qty')} unit={asset.asset!.unit} max={mode === 'sell' ? have : undefined} />
      )}
      <AmountInput value={amount} onChange={(v) => { setAmount(v); setError(''); }} tone={mode === 'buy' ? 'transfer' : 'income'} label={t(mode === 'buy' ? 'as.paid' : 'as.received')} big={false} />
      <p className="hint">{t(mode === 'buy' ? 'inv.paidHint' : 'inv.receivedHint')}</p>
      {price > 0 && q > 0 && (
        <button type="button" className="link-btn" onClick={() => setAmount(Math.round(fromRials(price * q, unit)))}>{t('as.useLive').replace('{v}', formatMoney(Math.round(price * q), unit, lang))}</button>
      )}
      <div className="field">
        <span className="field-label">{t(mode === 'buy' ? 'as.payFrom' : 'as.payInto')}</span>
        <WalletChips wallets={wallets} value={walletId} onChange={setWalletId} label={t('as.payFrom')} />
      </div>
      {mode === 'buy' && <FeeField fee={fee} setFee={setFee} amount={amount} />}
      <WhenField when={when} />
      {mode === 'sell' && asset && q > 0 && rials > 0 && q <= have + 1e-9 && (
        <p className={'hint ' + (gain > 0 ? 'is-in' : gain < 0 ? 'is-out' : '')}>
          {t('as.costOfSold').replace('{v}', formatMoney(soldCost, unit, lang))} · {gain >= 0 ? t('as.profit') : t('as.loss')}: {formatMoney(Math.abs(gain), unit, lang)} {unitLabel(unit, lang)}
        </p>
      )}
      <TagFields value={tags} onChange={setTags} date={when.date} />
      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <AddAssetSheet open={adding} onClose={() => setAdding(false)} onAdded={(id) => { setAssetId(id); setError(''); }} pickOnly />
    </Sheet>
  );
}
