/**
 * Where a coin is kept (0.13.0): a digital wallet or an exchange. Used by the buy / sell form, combined rows and "add an
 * asset". An exchange is a digital wallet with a name and no address: its coins are counted in the app.
 */
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { CRYPTO_PLACES } from '../data/assets';
import type { Entry, Wallet } from '../lib/db';
import { qtyText } from '../lib/assets';
import { coinSym } from '../lib/crypto/coins';
import { placeMode, type CoinRow } from '../lib/crypto/holdings';
import { assetMoves } from '../lib/ledger';
import { useSettings } from '../lib/settings';
import { saveWallet, useWallets, walletName } from '../lib/store';
import { WalletMark } from './Bank';
import { Sheet } from './ui';

export function CoinPlaceField({ coinKey, row, side, value, onChange, entries, exclude }: { coinKey: string; row?: CoinRow; side: 'buy' | 'sell'; value: string; onChange: (id: string) => void; entries: Entry[]; exclude?: string }) {
  const { t, lang } = useSettings();
  const wallets = useWallets().filter((w) => w.type === 'digital' && w.id !== exclude);
  const [adding, setAdding] = useState(false);
  const qtyAt = (id: string) => row?.places.find((p) => p.w.id === id)?.qty ?? 0;
  // Selling: where the coin is, and where it was put before (an address may already show it gone).
  const traded = new Set(entries.flatMap(assetMoves).filter((m) => m.at && m.w === row?.w.id).map((m) => m.at));
  const list = side === 'buy' ? wallets : wallets.filter((w) => qtyAt(w.id) > 0 || traded.has(w.id) || w.id === value);
  const only = side === 'sell' && list.length === 1 ? list[0].id : '';
  // One possible place: nothing to choose.
  useEffect(() => {
    if (only && !value) onChange(only);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only, value]);
  const picked = list.find((w) => w.id === value);
  const label = t(side === 'buy' ? 'coin.keepIn' : 'coin.takeFrom');
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="chips" role="radiogroup" aria-label={label}>
        {list.map((w) => (
          <button key={w.id} type="button" role="radio" aria-checked={value === w.id} className={'chip is-select has-mark' + (value === w.id ? ' is-on' : '')} onClick={() => onChange(w.id)}>
            <WalletMark w={w} size={22} />
            {walletName(w, lang)}
            {qtyAt(w.id) > 0 && <small className="num muted">{qtyText(qtyAt(w.id), `sym:${coinSym(coinKey)}`, t, lang)}</small>}
          </button>
        ))}
        {side === 'buy' && <button type="button" className="chip" onClick={() => setAdding(true)}><Plus size={16} /> {t('coin.newPlace')}</button>}
      </div>
      {/* About money: this buy won't add to the quantity. */}
      {side === 'buy' && picked && placeMode(picked, coinKey, entries) === 'read' && <p className="hint">{t('coin.readBuy')}</p>}
      <NewPlaceSheet open={adding} taken={wallets} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); onChange(id); }} />
    </div>
  );
}

/** A new exchange or wallet: a name is enough; an address can be added later on its own screen. */
function NewPlaceSheet({ open, taken, onClose, onAdded }: { open: boolean; taken: Wallet[]; onClose: () => void; onAdded: (id: string) => void }) {
  const { t, lang } = useSettings();
  const [name, setName] = useState('');
  useEffect(() => setName(''), [open]);
  const names = CRYPTO_PLACES.map((p) => p[lang]).filter((n) => !taken.some((w) => w.name === n));
  const save = async (n: string) => {
    if (n.trim()) onAdded(await saveWallet({ type: 'digital', name: n.trim() }));
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('coin.newPlace')} footer={<button type="button" className="btn-primary is-block" disabled={!name.trim()} onClick={() => save(name)}>{t('save')}</button>}>
      <div className="chips">
        {names.map((n) => <button key={n} type="button" className="chip" onClick={() => save(n)}>{n}</button>)}
      </div>
      <label className="field">
        <span className="field-label">{t('coin.placeName')}</span>
        <input className="input" value={name} placeholder={t('coin.placePh')} onChange={(e) => setName(e.target.value)} />
      </label>
    </Sheet>
  );
}
