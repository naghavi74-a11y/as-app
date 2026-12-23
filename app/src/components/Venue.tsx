/**
 * Exchanges and brokers (0.18.0, Shahab): the searchable list with their logos, and the form that adds or edits such an
 * account. An exchange is for coins, a broker for stocks; both hold cash too (lib/trade.ts).
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Pencil, Plus, Search } from 'lucide-react';
import { searchVenues, venueByCode, venueKey, type VenueKind } from '../data/venues';
import type { Wallet } from '../lib/db';
import { formatNumber, fromRials, toRials } from '../lib/money';
import { accountTotals } from '../lib/ledger';
import { HIDDEN, useSettings } from '../lib/settings';
import { saveWallet, setCashNow, useEntries, venueName, walletName } from '../lib/store';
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

/**
 * What an account at an exchange or broker is made of: its cash and what is held there, one line each, with a bar of their
 * shares (Shahab, 0.18.3: two boxes side by side broke long amounts into two lines). The cash can be written here.
 */
export function VenueSplit({ w, cash, held, heldName, show }: { w: Wallet; cash: number; held: number; heldName: string; show: (rials: number) => string }) {
  const { t, lang, hideBalances } = useSettings();
  const [editing, setEditing] = useState(false);
  const part = Math.max(0, cash) + held > 0 ? Math.max(0, cash) / (Math.max(0, cash) + held) : 0;
  // Never 0% of something that is there, and the two always make 100.
  const cashPct = part > 0 && part < 1 ? Math.min(99, Math.max(1, Math.round(part * 100))) : part * 100;
  const pct = (x: number) => (hideBalances || !(cash > 0 || held > 0) ? '' : `${formatNumber(x, lang)}${lang === 'fa' ? '٪' : '%'}`);
  const text = (rials: number) => (hideBalances ? HIDDEN : `${rials < 0 ? '−' : ''}${show(Math.abs(rials))}`);
  const amount = (rials: number) => <b className={'split-amount num-mixed' + (rials < 0 && !hideBalances ? ' is-out' : '')} style={{ '--n': text(rials).length } as CSSProperties}>{text(rials)}</b>;
  return (
    <div className="split">
      <div className="split-bar" aria-hidden="true" style={{ '--part': `${hideBalances ? 50 : part * 100}%` } as CSSProperties}><i /></div>
      <button type="button" className="split-row" onClick={() => setEditing(true)} aria-label={`${t('ven.cash')}: ${text(cash)}. ${t('ven.setCash')}`}>
        <span className="split-dot is-cash" aria-hidden="true" />
        <span className="split-name">{t('ven.cash')} <small>{pct(cashPct)}</small></span>
        {cash === 0 && !hideBalances ? <span className="split-add"><Plus size={16} aria-hidden="true" /> {t('ven.addCash')}</span> : <>{amount(cash)}<Pencil size={15} className="split-pen" aria-hidden="true" /></>}
      </button>
      <div className="split-row">
        <span className="split-dot" aria-hidden="true" />
        <span className="split-name">{heldName} <small>{pct(100 - cashPct)}</small></span>
        {amount(held)}
      </div>
      <CashSheet w={w} cash={cash} open={editing} onClose={() => setEditing(false)} />
    </div>
  );
}

/** How much cash is in the account now. */
function CashSheet({ w, cash, open, onClose }: { w: Wallet; cash: number; open: boolean; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const [value, setValue] = useState(0);
  const start = Math.max(0, fromRials(cash, unit));
  useEffect(() => {
    if (open) setValue(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const form = useForm([open], () => []);
  const save = form.save(async () => {
    if (value !== start || cash < 0) await setCashNow(w.id, toRials(value, unit));
    toast({ text: t('wallets.saved'), tone: 'ok' });
    onClose();
  });
  return (
    <Sheet open={open} onClose={onClose} title={`${t('ven.cash')} · ${walletName(w, lang)}`} form={form} footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}>
      <div className="field">
        <span className="field-label">{t('ven.cashNow')}</span>
        <AmountInput value={value} onChange={setValue} label={t('ven.cashNow')} />
      </div>
      <p className="hint">{t('ven.cashNote')}</p>
    </Sheet>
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
  const entries = useEntries();
  /** The cash there now, as it is shown (0.18.3: the form asks for today's cash, not for what it once started with). */
  const now = useMemo(() => (wallet ? Math.max(0, fromRials((wallet.initialBalance || 0) + (accountTotals(entries).get('w:' + wallet.id) ?? 0), unit)) : 0), [wallet, entries, unit]);
  useEffect(() => {
    if (!open) return;
    setKind(wallet?.type === 'exchange' || wallet?.type === 'broker' ? wallet.type : '');
    setPick(wallet ? { code: wallet.venue, name: wallet.name } : null);
    setName(wallet?.name ?? '');
    setCash(now);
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
      ...(wallet ? {} : { initialBalance: toRials(cash, unit) }),
      // Only a fee of the user's own is kept, so a corrected usual fee reaches everybody else.
      tradeFee: kind === 'exchange' && fee !== usual ? fee : undefined,
    });
    if (wallet && cash !== now) await setCashNow(id, toRials(cash, unit));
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
            <span className="field-label">{t('ven.cashNow')}</span>
            <AmountInput value={cash} onChange={setCash} label={t('ven.cashNow')} big={false} />
          </div>
          {kind === 'exchange' && <NumBox label={t('ven.feePercent')} unit={lang === 'fa' ? '٪' : '%'} value={fee} text={formatNumber(fee, lang, 4)} onChange={setFee} />}
        </>
      )}
    </Sheet>
  );
}
