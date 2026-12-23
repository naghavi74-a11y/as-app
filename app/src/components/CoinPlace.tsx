/**
 * Where an asset is kept: a coin at an exchange or in a digital wallet (0.13.0), a stock at a broker (`BrokerField`, 0.18.4). Used by the buy / sell form, combined rows and "add an
 * asset". Exchanges are the user's exchange accounts (0.18.0, Shahab): one added here is in Accounts too, with its cash.
 */
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { holdsCoins, type Entry, type Wallet } from '../lib/db';
import { qtyText } from '../lib/assets';
import { coinSym, isCoinKey } from '../lib/crypto/coins';
import { placeMode, type CoinRow } from '../lib/crypto/holdings';
import { assetMoves } from '../lib/ledger';
import { useSettings } from '../lib/settings';
import { saveWallet, useWallets, walletName } from '../lib/store';
import type { VenueKind } from '../data/venues';
import { WalletMark } from './Bank';
import { FieldError, need, useForm } from './Form';
import { PickField } from './PickField';
import { VenueList, type VenuePick } from './Venue';
import { Sheet } from './ui';

export function CoinPlaceField({ coinKey, row, side, value, onChange, entries, exclude, error }: { coinKey: string; row?: CoinRow; side: 'buy' | 'sell'; value: string; onChange: (id: string) => void; entries: Entry[]; exclude?: string; error?: string }) {
  const { t, lang, hideBalances } = useSettings();
  const wallets = useWallets().filter((w) => holdsCoins(w) && w.id !== exclude && (isCoinKey(coinKey) || w.type !== 'exchange'));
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
  const label = t('coin.keepIn');
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <PickField
        label={label}
        placeholder={t('cmb.pick')}
        value={value}
        onChange={onChange}
        options={list.map((w) => ({ id: w.id, name: walletName(w, lang), mark: <WalletMark w={w} size={28} />, end: qtyAt(w.id) > 0 && !hideBalances ? <small className="num muted">{qtyText(qtyAt(w.id), `sym:${coinSym(coinKey)}`, t, lang)}</small> : undefined }))}
        action={side === 'buy' ? { label: t('coin.newPlace'), icon: <Plus size={18} />, run: () => setAdding(true) } : undefined}
      />
      <FieldError text={error} />
      {/* About money: this buy won't add to the quantity. */}
      {side === 'buy' && picked && placeMode(picked, coinKey, entries) === 'read' && <p className="hint">{t('coin.readBuy')}</p>}
      <NewPlaceSheet kind="exchange" open={adding} taken={wallets} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); onChange(id); }} />
    </div>
  );
}

/** The broker a stock is at. It looks and works like the exchange of a coin; it may be left empty. */
export function BrokerField({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { t, lang } = useSettings();
  const wallets = useWallets().filter((w) => w.type === 'broker');
  const [adding, setAdding] = useState(false);
  return (
    <div className="field">
      <span className="field-label">{t('ven.at')} <small>({t('optional')})</small></span>
      <PickField
        label={t('ven.at')}
        placeholder={t('cmb.pick')}
        value={value}
        onChange={(id) => onChange(id === NONE ? '' : id)}
        options={[...(value ? [{ id: NONE, name: t('ven.noBroker') }] : []), ...wallets.map((w) => ({ id: w.id, name: walletName(w, lang), mark: <WalletMark w={w} size={28} /> }))]}
        action={{ label: t('ven.newBroker'), icon: <Plus size={18} />, run: () => setAdding(true) }}
      />
      <NewPlaceSheet kind="broker" open={adding} taken={wallets} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); onChange(id); }} />
    </div>
  );
}
const NONE = '-';

/** A new exchange, wallet or broker: a name is enough; an address can be added later on its own screen. */
function NewPlaceSheet({ kind, open, taken, onClose, onAdded }: { kind: VenueKind; open: boolean; taken: Wallet[]; onClose: () => void; onAdded: (id: string) => void }) {
  const { t } = useSettings();
  const [name, setName] = useState('');
  useEffect(() => setName(''), [open]);
  const add = async (n: string) => onAdded(await saveWallet({ type: 'digital', name: n.trim() }));
  const addVenue = async (v: VenuePick) => onAdded(await saveWallet({ type: kind, venue: v.code, name: v.name ?? '' }));
  const form = useForm([open], () => [need(!name.trim(), 'name', t('form.needName'))]);
  const list = <VenueList kind={kind} skip={taken.flatMap((w) => w.venue ?? [])} onPick={addVenue} />;
  if (kind === 'broker') return <Sheet open={open} onClose={onClose} title={t('ven.newBroker')}>{list}</Sheet>;
  return (
    <Sheet open={open} onClose={onClose} title={t('coin.newPlace')} form={form} footer={<button type="button" className="btn-primary is-block" onClick={form.save(() => add(name))}>{t('save')}</button>}>
      <label className="field">
        <span className="field-label">{t('coin.placeName')}</span>
        <input className="input" value={name} placeholder={t('coin.placePh')} onChange={(e) => setName(e.target.value)} />
        <FieldError text={form.err('name')} />
      </label>
      {/* Last: the list is long, and the page scrolls as one (Shahab, 0.18.3). */}
      {list}
    </Sheet>
  );
}
