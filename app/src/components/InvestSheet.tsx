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
import { db, isCash, isVenue, type Entry } from '../lib/db';
import { feeSide, qtyText, roundQty, sellLegs } from '../lib/assets';
import { coinSideOf, isCoinId } from '../lib/crypto/holdings';
import { feePlan, loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { formatMoney, unitLabel } from '../lib/format';
import { accountTotals, isUnlinkedInvestment, walletBalances } from '../lib/ledger';
import { fromRials, parseDecimal, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { deleteEntry, restoreEntry, saveEntry, useEntries, useWallets } from '../lib/store';
import { AssetField, readyAsset, useInvestables } from './AssetField';
import { FieldError, need, useForm } from './Form';
import { WalletField } from './PickField';
import { TagFields } from './TagFields';
import { CashLeft, PriceFields, TradeFeeField } from './TradeMoney';
import { groupsAt, fits, lastKind, loadSum, newSum, pricePerUnit, tradePlan, type TradeAt, type TradeSum } from '../lib/trade';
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
  /** Price, total and trading fee (0.18.0): filled in from today's price until the user types. */
  const [sum, setSum] = useState<TradeSum>(newSum);
  const [walletId, setWalletId] = useState('');
  const [fee, setFeeState] = useState<FeeState>(newFee);
  const setFee = (patch: Partial<FeeState>) => setFeeState((f) => ({ ...f, ...patch }));
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);

  const edit = state.edit;
  // Linking: an old "Investment" expense, or any expense the user turns into a buy; money in from a bank SMS becomes a
  // sale (0.13.0).
  const linking = !!edit && !edit.aq && edit.meta.form === 'simple' && (edit.kind === 'expense' || edit.kind === 'income');

  useEffect(() => {
    if (!state.open) return;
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
        const { fee: tf, feeKind } = edit.aq;
        const load = (paid: number, account: string) => setSum(loadSum(paid + (sell ? 1 : -1) * (tf ?? 0), unit, tf ?? (wallets.some((w) => w.id === account && isVenue(w)) ? 0 : undefined), feeKind, { price: edit.aq!.price, q: Math.abs(edit.aq!.q) }));
        if (m.form === 'simple') {
          load(m.amount, m.walletId);
          setWalletId(m.walletId);
          setFeeState(loadFee(m.fee, m.feeType, unit));
        } else if (m.form === 'combined') {
          const to = m.legs.find((l) => l.side === 'to' && l.type === 'wallet');
          load(to?.amount ?? 0, to?.ref ?? '');
          setWalletId(to?.ref ?? '');
          setFeeState(newFee());
        }
      } else if (m.form === 'simple') {
        // Linking an old Investment expense: its amount, account and fee stay; the user adds asset and quantity.
        setMode(edit.kind === 'income' ? 'sell' : 'buy');
        setAssetId('');
        setAt('');
        setQty('');
        setSum(loadSum(m.amount, unit));
        setWalletId(m.walletId);
        setFeeState(loadFee(m.fee, m.feeType, unit));
      }
    } else {
      setMode(state.mode ?? 'buy');
      setAssetId(state.assetId ?? '');
      // Opened from an exchange's or broker's own page (0.18.0): that is the account; stocks have no place to pick.
      const from = wallets.find((w) => w.id === state.at);
      setAt(from?.type === 'broker' ? '' : state.at ?? '');
      setQty('');
      setSum(newSum());
      setWalletId(from && isVenue(from) ? from.id : ''); // else nothing chosen by default (Ali, 0.10.4)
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
  const price = asset?.price ?? 0;
  const account = wallets.find((w) => w.id === walletId);
  const venue = account && isVenue(account) ? account : undefined;
  const last = useMemo(() => (assetId ? lastKind(assetId, others) : undefined), [assetId, others]);
  const trade: TradeAt = { side: mode, date: when.date, asset: asset?.w.asset, venue, last };
  const deal = tradePlan(sum, q, price, unit, trade);
  const amount = fromRials(deal.gross, unit);
  const cash = useMemo(() => walletBalances(wallets, accountTotals(others)), [wallets, others]);
  // The money paid and its bank fee (0.11.4): the amount typed may already hold the fee.
  const hadFee = edit?.meta.form === 'simple' && !!edit.meta.fee && edit.meta.walletId === walletId;
  // Cash has no bank fee (Shahab, 22 Dec); an exchange or broker takes its own trading fee instead (0.18.0).
  const feeShown = mode === 'buy' && !venue && (!isCash(wallets, walletId) || hadFee);
  const feeUsed = feeShown && fee.on;
  const plan = feePlan(feeUsed ? fee : newFee(), amount, unit, when.date);
  /** What the asset costs / brings: the money sent, or at an exchange or broker the trade with its fee. */
  const rials = deal.hasFee ? deal.net : toRials(plan.sent, unit);
  const over = mode === 'sell' && have !== undefined && q > have + 1e-9;
  const sale = mode === 'sell' && asset && q > 0 && rials && !over ? inv.sale(asset, q, rials, placeIs) : undefined;
  const gain = sale ? rials - sale.cost - sale.open : 0;

  /** Coins on an exchange are usually paid from its cash, and the other way round: one pick fills the other when it is empty. */
  const pickAccount = (id: string) => {
    setWalletId(id);
    if (coin && !at && mode === 'buy' && wallets.some((w) => w.id === id && w.type === 'exchange')) setAt(id);
  };
  const pickPlace = async (id: string) => {
    setAt(id);
    // Read from the database: an exchange just added isn't in `wallets` yet.
    if (id && !walletId && (await db.wallets.get(id))?.type === 'exchange') setWalletId((now) => now || id);
  };
  const pickAsset = (id: string) => {
    setAssetId(id);
    if (id === assetId) return;
    if (!state.at) setAt('');
    // Another asset has another price; and coins can't be paid from a broker, nor stocks from an exchange.
    if (!edit) setSum(newSum());
    else setSum((s) => ({ ...s, kind: undefined, fee: undefined })); // and another fee (0.26.0)
    const group = isCoinId(id) ? 'crypto' : wallets.find((w) => w.id === id)?.asset?.group;
    if (account && !fits(account, group)) setWalletId('');
  };

  const switchMode = (m: InvestMode) => {
    setMode(m);
    form.reset();
    if (m === 'sell' && asset && asset.qty <= 0) setAssetId('');
    setAt('');
  };

  const form = useForm([state.open, edit, state.mode, state.assetId, state.at], () => [
    need(!asset, 'asset', t(mode === 'buy' ? 'as.needAsset' : inv.options('sell', '').length ? 'inv.needSold' : 'inv.nothingToSell')),
    need(coin && !at, 'at', t(mode === 'buy' ? 'coin.needKeep' : 'coin.needFrom')),
    need(asset && !(q > 0), 'qty', t('as.needQty')),
    need(asset && over, 'qty', t('as.tooMuch').replace('{q}', asset ? qtyText(have ?? 0, asset.unit, t, lang) : '')),
    need(!amount, 'amount', t(mode === 'buy' ? 'as.needPaid' : 'as.needReceived')),
    need(!walletId, 'wallet', t(mode === 'buy' ? 'tx.needWallet' : 'tx.needToWalletIn')),
    need(amount && feeUsed && !plan.fee, 'fee', t('fee.need')),
    need(amount && plan.sent <= 0, 'fee', t('fee.tooBig')),
    need(deal.hasFee && deal.gross && deal.net <= 0, 'fee', t('tr.feeTooBig')),
  ]);

  const submit = form.save(async () => {
    if (!asset) return;
    const { date, time } = when.commit();
    const base = { id: edit?.id, date, time, note: note.trim(), tags };
    await readyAsset(asset.id);
    // Stocks bought or sold at a broker are kept there; one paid from a bank account keeps the broker it already names.
    const home = !coin && !venue && was?.w === asset.id && was.at && !edit!.accts.includes('w:' + was.at) ? was.at : venue?.id;
    const side = { ...(coin ? coinSideOf(at, placeIs, sale?.openQ) : home ? { at: home } : {}), ...feeSide(deal.fee, deal.kind) };
    const each = pricePerUnit(sum, deal, deal.hasFee ? deal.gross : rials, q);
    const res =
      mode === 'buy'
        ? await saveEntry({
            ...base,
            kind: 'transfer',
            meta: { form: 'simple', amount: rials, walletId, toWalletId: asset.id, fee: feeUsed ? toRials(plan.fee, unit) : undefined, feeType: feeUsed ? fee.type : undefined },
            aq: { w: asset.id, q: roundQty(q), price: each, ...side },
          })
        : await saveEntry({
            ...base,
            kind: 'combined',
            meta: { form: 'combined', legs: sellLegs(asset.id, walletId, rials, sale!.cost, sale!.open) },
            aq: { w: asset.id, q: -roundQty(q), price: each, ...side },
          });
    savedToast(res, edit ? t('tx.updated') : t('tx.saved'));
    onClose();
  });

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
      form={form}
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
        only={venue && groupsAt(venue)}
        inv={inv}
        entries={others}
        side={mode}
        value={assetId}
        onChange={pickAsset}
        at={at}
        onAt={pickPlace}
        qty={qty}
        onQty={setQty}
        was={was}
        err={form.err}
      />
      <PriceFields sum={sum} setSum={setSum} plan={deal} q={q} live={price} unitKey={asset?.unit ?? 'unit'} side={mode} error={form.err('amount')} />
      <div className="field">
        <span className="field-label">{t(mode === 'buy' ? 'as.payFrom' : 'as.payInto')}</span>
        <WalletField wallets={wallets.filter((w) => w.id === walletId || fits(w, asset?.w.asset?.group))} value={walletId} onChange={pickAccount} label={t(mode === 'buy' ? 'as.payFrom' : 'as.payInto')} cash={cash} />
        <FieldError text={form.err('wallet')} />
        {mode === 'buy' && <CashLeft wallet={venue} cash={cash.get(walletId) ?? 0} needs={rials} />}
      </div>
      <TradeFeeField sum={sum} setSum={setSum} plan={deal} at={trade} q={q} live={price} error={form.err('fee')} />
      {feeShown && <FeeField fee={fee} setFee={setFee} amount={amount} date={when.date} error={form.err('fee')} />}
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
    </Sheet>
  );
}
