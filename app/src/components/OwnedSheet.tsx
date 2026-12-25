/**
 * One line of an asset's history that isn't a buy or sale: units the user already had, written down once (0.24.0, Shahab; the
 * list is lib/lots.ts). How many, what they cost and where they are can be changed; the button at the end takes only these away.
 */
import { useEffect, useState } from 'react';
import { removable, saveOwned } from '../lib/asset-edit';
import { coinKeyOf, qtyText, roundQty, unitOne } from '../lib/assets';
import type { OwnedLot, Wallet } from '../lib/db';
import { EXCHANGE_GROUPS } from '../data/assets';
import { parseDecimal, qtyStr } from '../lib/money';
import { useSettings } from '../lib/settings';
import { useEntries, useWallets } from '../lib/store';
import { loadSum, newSum, tradePlan, type TradeSum } from '../lib/trade';
import { QtyInput } from './AssetForm';
import { BrokerField, CoinPlaceField } from './CoinPlace';
import { need, useForm } from './Form';
import { PriceFields } from './TradeMoney';
import { ConfirmPopup, DeleteButton, Sheet, useToast } from './ui';

export function OwnedSheet({ w, lot, onClose }: { w: Wallet; lot: OwnedLot | null; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const entries = useEntries();
  const [qty, setQty] = useState('');
  const [at, setAt] = useState('');
  const [sum, setSum] = useState<TradeSum>(newSum);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!lot) return;
    setQty(qtyStr(lot.q));
    setAt(lot.at ?? w.asset!.broker ?? '');
    // No cost told: empty, never today's price by itself.
    setSum(lot.cost > 0 ? loadSum(lot.cost, unit, undefined, undefined, { price: lot.price ?? lot.cost / lot.q, q: lot.q }) : { by: 'price', price: 0, total: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lot]);

  const coin = coinKeyOf(w);
  const unitKey = w.asset!.unit;
  const q = parseDecimal(qty);
  const plan = tradePlan(sum, q, 0, unit, { side: 'buy', date: '', asset: w.asset });
  /** Units of it that were sold or sent on since: they can't be taken away. */
  const least = lot ? roundQty(Math.max(0, lot.q - removable(w, lot, wallets, entries, lang))) : 0;
  const tooFew = t('as.soldMore').replace('{q}', qtyText(least, unitKey, t, lang));
  const form = useForm([lot?.id], () => [
    need(coin && lot?.at && !at, 'at', t('coin.needKeep')),
    need(!(q > 0), 'qty', t('as.needQty')),
    need(q > 0 && (coin && at !== lot?.at ? least > 0 : q < least - 1e-9), 'qty', tooFew),
  ]);
  const done = (text: string, undo: () => Promise<void>) => {
    toast({ text, action: { label: t('undo'), run: undo } });
    onClose();
  };
  const submit = form.save(async () => {
    const price = sum.by === 'total' || !plan.price ? undefined : plan.price;
    done(t('tx.updated'), await saveOwned(w, lot!.id, { qty: q, cost: plan.gross, price, at: at || undefined }));
  });
  const remove = async () => done(t('tx.deleted'), await saveOwned(w, lot!.id));
  return (
    <Sheet open={!!lot} onClose={onClose} title={t(lot?.date ? 'as.lotAdded' : 'as.lotOwned')} form={form} footer={<button type="button" className="btn-primary is-block" onClick={submit}>{t('save')}</button>}>
      {coin ? <CoinPlaceField coinKey={coin} side="buy" value={at} onChange={setAt} entries={entries} error={form.err('at')} />
        : EXCHANGE_GROUPS.has(w.asset!.group) && <BrokerField value={at} onChange={setAt} />}
      <QtyInput value={qty} onChange={setQty} label={t('as.qty')} unit={unitKey} error={form.err('qty')} />
      <PriceFields sum={sum} setSum={setSum} plan={plan} q={q} live={0} unitKey={unitKey} side="buy" priceLabel={t('as.buyPrice').replace('{u}', unitOne(unitKey, t, lang))} label={t('as.totalPaid')} />
      <DeleteButton label={t('delete')} onClick={() => (least > 0 ? form.show('qty', tooFew) : setAsking(true))} />
      <ConfirmPopup open={asking} onClose={() => setAsking(false)} title={t('as.lotDelete').replace('{q}', qtyText(lot?.q ?? 0, unitKey, t, lang))} yes={[{ label: t('delete'), run: remove }]} />
    </Sheet>
  );
}
