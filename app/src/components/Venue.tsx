/**
 * Exchanges and brokers (0.18.0, Shahab): the searchable list with their logos, and the form that adds or edits such an
 * account. An exchange is for coins, a broker for stocks; both hold cash too (lib/trade.ts).
 */
import { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { searchVenues, venueByCode, venueKey, type VenueKind } from '../data/venues';
import type { Wallet } from '../lib/db';
import { formatNumber, fromRials, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { saveWallet, venueName } from '../lib/store';
import { VenueBadge } from './Bank';
import { FieldError, need, useForm } from './Form';
import { AmountInput } from './Inputs';
import { NumBox } from './TradeMoney';
import { Segmented, Sheet, useToast } from './ui';

/** A picked exchange or broker: its code, or only a name when it isn't in the list. */
export interface VenuePick { code?: string; name?: string }

/** Search box and list: Iranian or global exchanges (a search looks in both). A name that isn't there can be added as typed. */
export function VenueList({ kind, onPick, skip = [], error }: { kind: VenueKind; onPick: (v: VenuePick) => void; /** Codes left out (already the user's). */ skip?: string[]; error?: string }) {
  const { t, lang } = useSettings();
  const [q, setQ] = useState('');
  const [world, setWorld] = useState(false);
  useEffect(() => { setQ(''); setWorld(false); }, [kind]);
  const hits = searchVenues(q, kind).filter((v) => !skip.includes(v.code));
  const typed = q.trim();
  const browsing = kind === 'exchange' && !typed;
  const exact = hits.some((v) => venueKey(v.fa) === venueKey(typed) || venueKey(v.en) === venueKey(typed));
  const groups = [{ title: t('ven.iran'), rows: hits.filter((v) => !v.world) }, { title: t('ven.world'), rows: hits.filter((v) => v.world) }].filter((g) => g.rows.length && (!browsing || (g.title === t('ven.world')) === world));
  return (
    <div className="field">
      <div className="search-row">
        <Search size={18} className="muted" aria-hidden="true" />
        <input className="input" type="search" value={q} placeholder={t(`ven.search.${kind}`)} aria-label={t(`ven.search.${kind}`)} onChange={(e) => setQ(e.target.value)} />
      </div>
      <FieldError text={error} />
      {browsing && (
        <div className="chips venue-where" role="group" aria-label={t('ven.exchange')}>
          {[false, true].map((x) => <button key={String(x)} type="button" className={'chip is-select' + (world === x ? ' is-on' : '')} aria-pressed={world === x} onClick={() => setWorld(x)}>{t(x ? 'ven.world' : 'ven.iran')}</button>)}
        </div>
      )}
      <ul key={String(world)} className="hit-list venue-list">
        {groups.map((g) => (
          <li key={g.title}>
            {groups.length > 1 && <h3 className="venue-group">{g.title}</h3>}
            <ul>
              {g.rows.map((v) => (
                <li key={v.code}>
                  <button type="button" className="list-row" onClick={() => onPick({ code: v.code })}>
                    <VenueBadge code={v.code} size={32} />
                    <span className="list-main"><b>{lang === 'fa' ? v.fa : v.en}</b></span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
        {typed.length > 1 && !exact && (
          <li><button type="button" className="list-row" onClick={() => onPick({ name: typed })}><Plus size={18} aria-hidden="true" /><span className="list-main"><b>{t('ven.addOther').replace('{q}', typed)}</b></span></button></li>
        )}
        {!hits.length && typed.length < 2 && <li><p className="hint">{t('ven.none')}</p></li>}
      </ul>
    </div>
  );
}

/** Adds or edits an exchange or broker account. */
export function VenueForm({ open, wallet, onClose, onSaved }: { open: boolean; wallet?: Wallet; onClose: () => void; onSaved: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const [kind, setKind] = useState<VenueKind | ''>('');
  const [pick, setPick] = useState<VenuePick | null>(null);
  const [name, setName] = useState('');
  const [cash, setCash] = useState(0);
  const [fee, setFee] = useState(0);
  useEffect(() => {
    if (!open) return;
    setKind(wallet?.type === 'exchange' || wallet?.type === 'broker' ? wallet.type : '');
    setPick(wallet ? { code: wallet.venue, name: wallet.name } : null);
    setName(wallet?.name ?? '');
    setCash(wallet ? fromRials(wallet.initialBalance, unit) : 0);
    setFee(wallet?.tradeFee ?? venueByCode(wallet?.venue)?.fee ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, wallet?.id]);

  const choose = (v: VenuePick) => {
    setPick(v);
    setName(v.name ?? '');
    setFee(venueByCode(v.code)?.fee ?? 0);
  };
  const form = useForm([open], () => [
    need(!kind, 'kind', t('ven.needWhich')),
    need(kind && !pick, 'venue', kind ? t(`ven.needVenue.${kind}`) : ''),
    need(pick && !pick.code && !name.trim(), 'name', t('wallets.needName')),
  ]);
  const save = form.save(async () => {
    if (!kind || !pick) return;
    const usual = venueByCode(pick.code)?.fee ?? 0;
    const id = await saveWallet({
      ...(wallet ? { id: wallet.id } : {}),
      type: kind,
      venue: pick.code,
      name: name.trim(),
      initialBalance: toRials(cash, unit),
      // Only a fee of the user's own is kept, so a corrected usual fee reaches everybody else.
      tradeFee: kind === 'exchange' && fee !== usual ? fee : undefined,
    });
    toast({ text: t('wallets.saved'), tone: 'ok' });
    onSaved(id);
  });
  const shown = pick && kind ? venueName(pick.code, lang) || pick.name || '' : '';

  return (
    <Sheet open={open} onClose={onClose} title={t('ven.type')} full form={form} footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}>
      {!wallet && (
        <div className="field">
          <span className="field-label">{t('ven.which')}</span>
          <Segmented<VenueKind | ''> label={t('ven.which')} value={kind} onChange={(k) => { setKind(k); setPick(null); form.reset(); }} options={[{ value: 'exchange', label: t('ven.exchange') }, { value: 'broker', label: t('ven.broker') }]} />
          <FieldError text={form.err('kind')} />
        </div>
      )}
      {kind && !pick && <VenueList kind={kind} onPick={choose} error={form.err('venue')} />}
      {kind && pick && (
        <>
          <div className="picked venue-picked">
            <VenueBadge code={pick.code} name={name || shown} size={40} />
            <b>{shown || name}</b>
            <button type="button" className="link-btn" onClick={() => setPick(null)}>{t('ven.change')}</button>
          </div>
          <label className="field">
            <span className="field-label">{t('name')}{pick.code && <small> ({t('optional')})</small>}</span>
            <input className="input" value={name} placeholder={shown} onChange={(e) => setName(e.target.value)} />
            <FieldError text={form.err('name')} />
          </label>
          <div className="field">
            <span className="field-label">{t(wallet ? 'ven.cashStart' : 'ven.cashNow')}</span>
            <AmountInput value={cash} onChange={setCash} label={t(wallet ? 'ven.cashStart' : 'ven.cashNow')} big={false} />
          </div>
          {kind === 'exchange' && <NumBox label={t('ven.feePercent')} unit={lang === 'fa' ? '٪' : '%'} value={fee} text={formatNumber(fee, lang, 4)} onChange={setFee} />}
        </>
      )}
    </Sheet>
  );
}
