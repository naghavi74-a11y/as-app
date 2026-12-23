/** Coins sent from one of the user's wallets or exchanges to another (0.13.0). Nothing is bought or sold. */
import { useEffect, useState } from 'react';
import { walletPortfolio } from '../lib/crypto/portfolio';
import { coinSym } from '../lib/crypto/coins';
import { moveCoins, placeMode, undoMove } from '../lib/crypto/holdings';
import type { Entry, Wallet } from '../lib/db';
import { parseDecimal } from '../lib/money';
import { useSettings } from '../lib/settings';
import { usePrices, useWallets } from '../lib/store';
import { QtyInput } from './AssetForm';
import { CoinPlaceField } from './CoinPlace';
import { need, useForm } from './Form';
import { Sheet, useToast } from './ui';

export function MoveSheet({ w, coin, entries, onClose, onMoved }: { w: Wallet; coin: string | null; entries: Entry[]; onClose: () => void; onMoved?: () => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const prices = usePrices();
  const [qty, setQty] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    setQty('');
    setTo('');
  }, [coin]);
  const q = parseDecimal(qty);
  const have = (coin && walletPortfolio(w, prices, lang, entries).lines.find((l) => l.coin === coin)?.amount) || 0;
  const fromMode = coin ? placeMode(w, coin, entries) : 'hand';
  const form = useForm([coin], () => [
    need(!to, 'to', t('coin.needTo')),
    need(!(q > 0), 'qty', t('as.needQty')),
    need(fromMode === 'hand' && q > have + 1e-9, 'qty', t('coin.moveTooMuch')),
  ]);
  if (!coin) return null;
  const save = form.save(async () => {
    const dest = wallets.find((x) => x.id === to)!;
    const move = await moveCoins({ key: coin, qty: q, from: w, to: dest, fromMode, toMode: placeMode(dest, coin, entries) });
    onClose();
    onMoved?.();
    toast({ text: t('coin.moveDone'), action: { label: t('undo'), run: () => undoMove(move) } });
  });
  return (
    <Sheet open onClose={onClose} title={`${t('coin.moveTitle')} · ${coinSym(coin)}`} form={form} footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}>
      <CoinPlaceField coinKey={coin} side="buy" value={to} onChange={setTo} entries={entries} exclude={w.id} error={form.err('to')} />
      <QtyInput value={qty} onChange={setQty} label={t('as.qty')} unit={`sym:${coinSym(coin)}`} max={fromMode === 'hand' ? have : undefined} error={form.err('qty')} />
    </Sheet>
  );
}
