/**
 * Assets (0.9.7, Ali 18 Dec): everything the user owns in one place — cash and accounts, crypto (digital wallets),
 * gold and metals, gold coins, currencies, stocks, funds (commodity, fixed-income, equity), bonds and anything else.
 * Each item has an eye: it decides whether the item shows on Home under the accounts.
 * Buying moves money from an account into the asset; selling moves it back with the profit or loss (lib/assets.ts).
 */
import { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Minus, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { WalletMark } from '../components/Bank';
import { AmountInput, formatJalali, WalletChips } from '../components/Inputs';
import { Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import { useWhen, WhenField } from '../components/When';
import { ASSET_GROUPS, ASSET_PRESETS, EXCHANGE_GROUPS, FUND_KINDS, GROUP_UNIT, OFFICIAL_NAME_GROUPS, presetById, type FundKind } from '../data/assets';
import {
  addAsset, assetRow, buyAsset, costOf, lastPriceReport, priceKey, quote, refreshAssetPrices, roundQty, searchTse, sellAsset, setTypedPrice,
  type AssetRow, type Quote, type TseHit, type TseSearch,
} from '../lib/assets';
import { ASSET_GAIN_CATEGORY, ASSET_LOSS_CATEGORY, db, isMoney, type AssetInfo, type AssetSource, type Entry, type Wallet } from '../lib/db';
import type { Key } from '../lib/i18n';
import { accountTotals, walletBalances } from '../lib/ledger';
import { formatMoney, unitLabel } from '../lib/format';
import { formatNumber, fromRials, localDigits, parseDecimal, toRials } from '../lib/money';
import { HIDDEN, useSettings } from '../lib/settings';
import { deleteEntry, digitalValue, restoreEntry, useEntries, usePrices, useWallets, walletName } from '../lib/store';

type Group = AssetInfo['group'];

/** "2.5 grams", "3 pieces". */
export function qtyText(q: number, unit: string, t: (k: Key) => string, lang: 'fa' | 'en') {
  return `${formatNumber(q, lang, 4)} ${t(`as.unit.${unit}` as Key)}`;
}

/** Every asset row with its value, and the money / crypto totals. */
export function useAssetData() {
  const wallets = useWallets();
  const entries = useEntries();
  const prices = usePrices();
  return useMemo(() => {
    const totals = accountTotals(entries);
    const balances = walletBalances(wallets, totals);
    const assets = wallets.filter((w) => w.type === 'asset' && w.asset).map((w) => assetRow(w, entries, totals, prices));
    const money = wallets.filter(isMoney).map((w) => ({ w, value: balances.get(w.id) ?? 0 }));
    const crypto = wallets.filter((w) => w.type === 'digital').map((w) => ({ w, value: digitalValue(w, prices).rials }));
    const total = assets.reduce((s, a) => s + a.value, 0) + money.reduce((s, m) => s + m.value, 0) + crypto.reduce((s, c) => s + c.value, 0);
    return { assets, money, crypto, total, entries, prices };
  }, [wallets, entries, prices]);
}

/** Shown on Home? (missing = yes) */
export const onHome = (w: Wallet) => w.home !== false;
const toggleHome = (w: Wallet) => db.wallets.update(w.id, { home: !onHome(w) });

export function AssetsScreen({ onBack, onOpenWallet, onOpenAsset }: { onBack: () => void; onOpenWallet: (id: string) => void; onOpenAsset: (id: string) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const d = useAssetData();
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(false);
  const money = (r: number) => (hideBalances ? HIDDEN : `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`);
  const u = unitLabel(unit, lang);

  const refresh = async (force: boolean) => {
    setLoading(true);
    try {
      const n = await refreshAssetPrices(force);
      if (force) toast(n ? t('as.pricesUpdated') : t('as.pricesNone'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.assets.length]);

  const Eye2 = ({ w }: { w: Wallet }) => (
    <button type="button" className="icon-btn is-quiet" onClick={() => toggleHome(w)} aria-pressed={onHome(w)} aria-label={onHome(w) ? t('as.hideHome') : t('as.showHome')} title={onHome(w) ? t('as.hideHome') : t('as.showHome')}>
      {onHome(w) ? <Eye size={18} /> : <EyeOff size={18} className="muted" />}
    </button>
  );

  const simple = (title: string, rows: { w: Wallet; value: number }[]) =>
    rows.length > 0 && (
      <section className="card list asset-group">
        <div className="asset-group-head"><h2 className="list-title">{title}</h2><b className="num">{money(rows.reduce((s, r) => s + r.value, 0))}</b></div>
        {rows.map(({ w, value }) => (
          <div key={w.id} className="asset-row">
            <button type="button" className="list-row" onClick={() => onOpenWallet(w.id)}>
              <WalletMark w={w} size={36} />
              <span className="list-main"><b>{walletName(w, lang)}</b></span>
              <b className={'num' + (value < 0 && !hideBalances ? ' is-out' : '')}>{money(value)}</b>
            </button>
            <Eye2 w={w} />
          </div>
        ))}
      </section>
    );

  // Funds are shown by kind (fixed-income, commodity, equity) so each is easy to find.
  const sections = ASSET_GROUPS.flatMap((g) =>
    g === 'fund' ? FUND_KINDS.map((k) => ({ key: `fund.${k}`, title: t(`as.fund.${k}Title` as Key), rows: d.assets.filter((a) => a.w.asset!.group === 'fund' && (a.w.asset!.sub ?? 'equity') === k) })) : [{ key: g, title: t(`as.g.${g}` as Key), rows: d.assets.filter((a) => a.w.asset!.group === g) }],
  ).filter((x) => x.rows.length);
  const report = lastPriceReport();
  const priceNote = [report?.market, report?.exchange].includes('server-old') ? t('as.fail.server-old') : report?.market === 'approx' ? t('as.note.approx') : report?.market === 'unreachable' || report?.exchange === 'unreachable' ? t('as.note.unreachable') : '';

  return (
    <SubScreen
      title={t('as.title')}
      onBack={onBack}
      action={
        <button type="button" className="btn-primary is-small" onClick={() => setAdding(true)}>
          <Plus size={18} /> {t('add')}
        </button>
      }
    >
      <section className="card balance-card hero">
        <div className="balance-top">
          <p className="muted small">{t('as.total')}</p>
          <button type="button" className="icon-btn is-quiet" onClick={() => refresh(true)} disabled={loading} aria-label={t('as.refresh')} title={t('as.refresh')}>
            <RefreshCw size={18} className={loading ? 'spin' : undefined} />
          </button>
        </div>
        <p className="balance-value">{loading && !d.total ? <span className="skeleton" aria-label={t('as.refresh')} /> : <><span className="num">{money(d.total)}</span> <span className="unit">{u}</span></>}</p>
        <p className="muted small">{t('as.homeHint')}</p>
      </section>

      {simple(t('as.money'), d.money)}
      {simple(t('as.crypto'), d.crypto)}
      {priceNote && d.assets.length > 0 && <p className="hint is-warn">{priceNote}</p>}
      {sections.map(({ key, title, rows }) => (
        <section key={key} className="card list asset-group">
          <div className="asset-group-head"><h2 className="list-title">{title}</h2><b className="num">{money(rows.reduce((s, r) => s + r.value, 0))}</b></div>
          {rows.map((a) => (
            <div key={a.w.id} className="asset-row">
              <button type="button" className="list-row" onClick={() => onOpenAsset(a.w.id)}>
                <WalletMark w={a.w} size={36} />
                <span className="list-main">
                  <b>{walletName(a.w, lang)}</b>
                  <small>{[a.w.asset!.fullName, qtyText(a.qty, a.w.asset!.unit, t, lang), a.price.from === 'none' ? t('as.noPrice') : a.price.approx ? t('as.approx') : ''].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="asset-val">
                  <b className="num">{money(a.value)}</b>
                  {a.gain !== 0 && !hideBalances && <small className={'num ' + (a.gain > 0 ? 'is-in' : 'is-out')}>{a.gain > 0 ? '+' : '−'}{formatMoney(Math.abs(a.gain), unit, lang)}</small>}
                </span>
              </button>
              <Eye2 w={a.w} />
            </div>
          ))}
        </section>
      ))}
      {!d.assets.length && (
        <div className="empty">
          <p>{t('as.empty')}</p>
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}><Plus size={18} /> {t('as.add')}</button>
        </div>
      )}
      <AddAssetSheet open={adding} onClose={() => setAdding(false)} onAdded={(id) => onOpenAsset(id)} />
    </SubScreen>
  );
}

// =====================================================================================
// Adding an asset
// =====================================================================================
type How = 'buy' | 'own';

/** A quantity box. With `max` (selling): what the user has, an "All" button, and a red line at once when more is typed. */
export function QtyInput({ value, onChange, label, unit, max }: { value: string; onChange: (v: string) => void; label: string; unit: string; max?: number }) {
  const { t, lang } = useSettings();
  const over = max !== undefined && parseDecimal(value) > max + 1e-9;
  return (
    <div className="field">
      <label className="field-label" htmlFor="qty-in">{label}</label>
      <span className="qty-row">
        <input id="qty-in" className={'input num-input' + (over ? ' is-bad' : '')} inputMode="decimal" value={localDigits(value, lang)} placeholder={localDigits('0', lang)} aria-invalid={over}
          onChange={(e) => onChange(e.target.value.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٫,]/g, '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 14))} />
        <span className="muted">{t(`as.unit.${unit}` as Key)}</span>
      </span>
      {max !== undefined && (
        <span className="qty-have">
          <small className="muted">{t('as.youHave').replace('{q}', qtyText(max, unit, t, lang))}</small>
          <button type="button" className="link-btn" onClick={() => onChange(String(roundQty(max)))}>{t('as.sellAll')}</button>
        </span>
      )}
      {over && <small className="is-out" role="alert">{t('as.tooMuch').replace('{q}', qtyText(max!, unit, t, lang))}</small>}
    </div>
  );
}

/**
 * Adding an asset. `only`: just these kinds; `pickOnly`: only create it, with nothing owned and no buy (the expense
 * form records the buy itself, 0.10.1).
 */
export function AddAssetSheet({ open, onClose, onAdded, only, pickOnly = false }: { open: boolean; onClose: () => void; onAdded: (id: string) => void; only?: Group[]; pickOnly?: boolean }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const when = useWhen();
  const [group, setGroup] = useState<Group>('metal');
  const [preset, setPreset] = useState('gold18');
  const [sub, setSub] = useState<FundKind>('fixed');
  const [name, setName] = useState('');
  const [hit, setHit] = useState<TseHit | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<TseSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [unitKey, setUnitKey] = useState('unit');
  const [qty, setQty] = useState('');
  const [how, setHow] = useState<How>('buy');
  const [paid, setPaid] = useState(0);
  const [walletId, setWalletId] = useState('');
  const [typed, setTyped] = useState(0);
  const [quoteNow, setQuoteNow] = useState<Quote | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const g0 = only?.[0] ?? 'metal';
    setGroup(g0); setPreset(ASSET_PRESETS.find((x) => x.group === g0)?.id ?? ''); setSub('fixed'); setName(''); setHit(null); setQuery(''); setFound(null); setQty(''); setHow('buy');
    setPaid(0); setTyped(0); setError(''); setUnitKey('unit'); setQuoteNow(null);
    setWalletId(wallets.find((w) => w.type === 'bank')?.id ?? wallets.find(isMoney)?.id ?? 'cash');
    when.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const presets = ASSET_PRESETS.filter((p) => p.group === group);
  const exchange = EXCHANGE_GROUPS.has(group);
  const p = presets.length ? presetById(preset) : undefined;
  const unitOf = p?.unit ?? (group === 'other' ? unitKey : GROUP_UNIT[group]);
  const src: AssetSource = p ? p.src : hit ? { kind: 'tse', insCode: hit.insCode, symbol: hit.symbol } : { kind: 'none' };
  const nameBox = !OFFICIAL_NAME_GROUPS.has(group);
  const finalName = exchange ? hit?.symbol ?? '' : p && !nameBox ? (lang === 'fa' ? p.fa : p.en) : name.trim() || (p ? (lang === 'fa' ? p.fa : p.en) : '');
  const q = parseDecimal(qty);
  const live = quoteNow?.rials ?? 0;

  // Today's price of what was picked, to fill in the amount (and the cost of something owned before).
  useEffect(() => {
    if (!open) return;
    let stop = false;
    setQuoteNow(null);
    if (src.kind === 'none') return;
    quote(src, p?.id).then((r) => !stop && setQuoteNow(r));
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preset, group, hit?.insCode]);

  // Search as the user types (stocks, funds, bonds).
  useEffect(() => {
    if (!open || !exchange || hit) return;
    const term = query.trim();
    if (term.length < 2) return setFound(null);
    let stop = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const r = await searchTse(term);
      if (!stop) {
        setFound(r);
        setSearching(false);
      }
    }, 450);
    return () => {
      stop = true;
      clearTimeout(timer);
      setSearching(false);
    };
  }, [query, open, exchange, hit]);

  const pickGroup = (g: Group) => {
    setGroup(g);
    const first = ASSET_PRESETS.find((x) => x.group === g);
    setPreset(first?.id ?? '');
    setHit(null); setFound(null); setQuery(''); setError(''); setName('');
  };

  const submit = async () => {
    if (exchange && !hit) return setError(t('as.needSymbol'));
    if (!finalName) return setError(t('as.needName'));
    if (!pickOnly) {
      if (!(q > 0)) return setError(t('as.needQty'));
      if (how === 'buy' && !paid) return setError(t('as.needPaid'));
      if (how === 'buy' && !walletId) return setError(t('as.needAccount'));
    }
    const info: Omit<AssetInfo, 'qty0'> = {
      group, preset: p?.id ?? 'custom', unit: unitOf, src,
      ...(group === 'fund' ? { sub } : {}),
      ...(hit?.name ? { fullName: hit.name } : {}),
      ...(typed ? { price: toRials(typed, unit), priceAt: Date.now() } : {}),
    };
    // Owned before with no cost given: today's value stands in for the cost, so profit counts from today.
    const unitNow = live || (typed ? toRials(typed, unit) : 0);
    const cost0 = how === 'own' ? toRials(paid, unit) || Math.round(unitNow * q) : 0;
    const own = how === 'own' && !pickOnly;
    const w = await addAsset({ name: finalName, info: { ...info, ...(own && !cost0 ? { costTBD: true } : {}) }, qty0: own ? q : 0, cost0: own ? cost0 : 0 });
    if (quoteNow && priceKey(src)) await db.prices.put({ asset: priceKey(src)!, rials: quoteNow.rials, change24: quoteNow.change24, at: Date.now(), src: quoteNow.src });
    if (how === 'buy' && !pickOnly) {
      const { date, time } = when.commit();
      await buyAsset(w, { qty: q, amount: toRials(paid, unit), walletId, date, time, note: `${t('as.bought')} ${finalName}` });
    }
    refreshAssetPrices(true);
    toast(t('as.added'));
    onClose();
    onAdded(w.id);
  };

  const searchNote = found?.why ? t(`as.fail.${found.why}` as Key) : found && !found.hits.length ? t('as.noHits') : '';

  return (
    <Sheet open={open} onClose={onClose} title={t('as.add')} full footer={<button type="button" className="btn-primary is-block" onClick={submit}>{t('save')}</button>}>
      <div className="field">
        <span className="field-label">{t('as.kind')}</span>
        <div className="chips" role="radiogroup" aria-label={t('as.kind')}>
          {ASSET_GROUPS.filter((g) => !only || only.includes(g)).map((g) => (
            <button key={g} type="button" role="radio" aria-checked={group === g} className={'chip is-select' + (group === g ? ' is-on' : '')} onClick={() => pickGroup(g)}>{t(g === 'fund' ? 'as.g.fundChip' : (`as.g.${g}` as Key))}</button>
          ))}
        </div>
      </div>

      {group === 'fund' && (
        <div className="field">
          <span className="field-label">{t('as.fundKind')}</span>
          <div className="chips" role="radiogroup" aria-label={t('as.fundKind')}>
            {FUND_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={sub === k} className={'chip is-select' + (sub === k ? ' is-on' : '')} onClick={() => setSub(k)}>{t(`as.fund.${k}` as Key)}</button>
            ))}
          </div>
          <p className="hint">{t(`as.fund.${sub}Hint` as Key)}</p>
        </div>
      )}
      {group === 'bond' && <p className="hint">{t('as.bondHint')}</p>}

      {presets.length > 0 && (
        <div className="field">
          <span className="field-label">{t('as.which')}</span>
          <div className="chips" role="radiogroup" aria-label={t('as.which')}>
            {presets.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={preset === x.id} className={'chip is-select' + (preset === x.id ? ' is-on' : '')} onClick={() => setPreset(x.id)}>{lang === 'fa' ? x.fa : x.en}</button>
            ))}
          </div>
          {p?.src.kind === 'tgjuUsd' && <p className="hint">{t('as.worldPrice')}</p>}
        </div>
      )}

      {exchange && (
        <div className="field">
          <span className="field-label">{t('as.symbol')}</span>
          {hit ? (
            <div className="picked">
              <span><b>{hit.symbol}</b>{hit.name && <small className="muted">{hit.name}</small>}</span>
              <button type="button" className="link-btn" onClick={() => { setHit(null); setFound(null); setQuery(''); }}>{t('as.otherSymbol')}</button>
            </div>
          ) : (
            <>
              <div className="search-row">
                <Search size={18} className="muted" />
                <input className="input" value={query} autoFocus placeholder={t(group === 'stock' ? 'as.symbolPhStock' : group === 'bond' ? 'as.symbolPhBond' : (`as.fund.${sub}Ph` as Key))} onChange={(e) => setQuery(e.target.value)} />
                {searching && <RefreshCw size={16} className="spin muted" />}
              </div>
              {searchNote && <p className={'hint' + (found?.why ? ' is-warn' : '')}>{searchNote}</p>}
              {found && found.hits.length > 0 && (
                <ul className="hit-list">
                  {found.hits.map((h) => (
                    <li key={h.insCode}><button type="button" className="list-row" onClick={() => { setHit(h); setError(''); }}><span className="list-main"><b>{h.symbol}</b><small>{h.name}</small></span></button></li>
                  ))}
                </ul>
              )}
              <p className="hint">{t('as.symbolHint')}</p>
            </>
          )}
        </div>
      )}

      {group === 'other' && (
        <div className="field">
          <span className="field-label">{t('as.unit')}</span>
          <div className="chips">
            {['unit', 'piece', 'gram', 'kg'].map((x) => (
              <button key={x} type="button" className={'chip is-select' + (unitKey === x ? ' is-on' : '')} onClick={() => setUnitKey(x)}>{t(`as.unit.${x}` as Key)}</button>
            ))}
          </div>
        </div>
      )}

      {nameBox && (
        <label className="field">
          <span className="field-label">{t('as.name')}{p && <small> ({t('optional')})</small>}</span>
          <input className="input" value={name} placeholder={p ? (lang === 'fa' ? p.fa : p.en) : t('as.namePh')} onChange={(e) => setName(e.target.value)} />
        </label>
      )}

      {quoteNow && (
        <p className="hint">
          {t('as.todayPrice').replace('{u}', t(`as.unit.${unitOf}` as Key))}: <b className="num">{formatMoney(quoteNow.rials, unit, lang)}</b> {unitLabel(unit, lang)}
          {quoteNow.src === 'approx' && ` (${t('as.approx')})`}
        </p>
      )}

      {!pickOnly && <>
      <QtyInput value={qty} onChange={setQty} label={t('as.qty')} unit={unitOf} />

      <div className="field">
        <span className="field-label">{t('as.how')}</span>
        <Segmented<How> label={t('as.how')} value={how} onChange={setHow} options={[{ value: 'buy', label: t('as.howBuy') }, { value: 'own', label: t('as.howOwn') }]} />
        <p className="hint">{how === 'buy' ? t('as.howBuyHint') : t('as.howOwnHint')}</p>
      </div>
      {how === 'buy' ? (
        <>
          <AmountInput value={paid} onChange={setPaid} tone="transfer" label={t('as.paid')} big={false} />
          {live > 0 && q > 0 && <button type="button" className="link-btn" onClick={() => setPaid(Math.round(fromRials(live * q, unit)))}>{t('as.useLive').replace('{v}', formatMoney(Math.round(live * q), unit, lang))}</button>}
          <div className="field">
            <span className="field-label">{t('as.payFrom')}</span>
            <WalletChips wallets={wallets} value={walletId} onChange={setWalletId} label={t('as.payFrom')} />
          </div>
          <WhenField when={when} />
        </>
      ) : (
        <>
          <AmountInput value={paid} onChange={setPaid} tone="transfer" label={t('as.cost0')} big={false} />
          <p className="hint">{t('as.cost0Hint')}</p>
        </>
      )}
      </>}
      {src.kind === 'none' && group === 'other' && (
        <>
          <AmountInput value={typed} onChange={setTyped} label={t('as.typedPrice')} big={false} />
          <p className="hint">{t('as.typedPriceHint')}</p>
        </>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}

// =====================================================================================
// One asset
// =====================================================================================
/** One sale's profit (+) or loss (−): its gain row, or minus its loss row (0.10.1). */
function saleGain(e: Entry): number {
  if (!e.aq || e.aq.q >= 0 || e.meta.form !== 'combined') return 0;
  const legs = e.meta.legs;
  const sum = (ref: string) => legs.filter((l) => l.type === 'category' && l.ref === ref).reduce((s, l) => s + l.amount, 0);
  return sum(ASSET_GAIN_CATEGORY) - sum(ASSET_LOSS_CATEGORY.id);
}

export function AssetDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const d = useAssetData();
  const a = d.assets.find((x) => x.w.id === id);
  const [trade, setTrade] = useState<'buy' | 'sell' | null>(null);
  const [priceOpen, setPriceOpen] = useState(false);
  const [rename, setRename] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    refreshAssetPrices(false);
  }, [id]);
  if (!a) return <SubScreen title={t('as.title')} onBack={onBack}><p className="muted">{t('as.gone')}</p></SubScreen>;
  const w = a.w;
  const info = w.asset!;
  const money = (r: number) => (hideBalances ? HIDDEN : `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`);
  const u = unitLabel(unit, lang);
  const trades = d.entries.filter((e) => e.aq?.w === id).sort((x, y) => (y.date + (y.time ?? '')).localeCompare(x.date + (x.time ?? '')));
  // Realized profit/loss: each sale's own (its gain or loss row); their sum is the total on sales.
  const realized = trades.reduce((s, e) => s + saleGain(e), 0);
  const sold = trades.some((e) => e.aq!.q < 0);
  const avg = a.qty > 0 ? a.cost / a.qty : 0;
  const pct = a.cost > 0 && a.price.rials ? (a.gain / a.cost) * 100 : 0;
  const srcText = info.src.kind === 'tse' ? `tsetmc · ${info.src.symbol}` : info.src.kind === 'none' ? '' : a.price.approx ? t('as.approxSrc') : 'tgju';
  const canRename = !OFFICIAL_NAME_GROUPS.has(info.group);

  const removeTrade = async (e: Entry) => {
    await deleteEntry(e.id);
    toast({ text: t('as.tradeDeleted'), action: { label: t('undo'), run: () => restoreEntry(e) } });
  };
  const removeAsset = async () => {
    const gone = trades;
    for (const e of gone) await deleteEntry(e.id);
    await db.wallets.delete(w.id);
    toast({ text: t('as.deleted'), action: { label: t('undo'), run: async () => { await db.wallets.put(w); for (const e of gone) await restoreEntry(e); } } });
    onBack();
  };

  return (
    <SubScreen title={walletName(w, lang)} onBack={onBack}>
      {info.fullName && <p className="muted small">{info.fullName}</p>}
      <section className="card balance-card hero">
        <div className="balance-top">
          <p className="muted small">{t('as.value')}</p>
          <button type="button" className="icon-btn is-quiet" onClick={() => toggleHome(w)} aria-pressed={onHome(w)} aria-label={onHome(w) ? t('as.hideHome') : t('as.showHome')} title={onHome(w) ? t('as.hideHome') : t('as.showHome')}>
            {onHome(w) ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>
        </div>
        <p className="balance-value"><span className="num">{money(a.value)}</span> <span className="unit">{u}</span></p>
        <div className="tiles">
          <div className="tile"><small>{t('as.qty')}</small><b>{qtyText(a.qty, info.unit, t, lang)}</b></div>
          <div className="tile"><small>{t('as.cost')}</small><b className="num">{money(a.cost)}</b></div>
          <div className="tile"><small>{t('as.avgCost')}</small><b className="num">{money(Math.round(avg))}</b><small>{t('as.perUnit').replace('{u}', t(`as.unit.${info.unit}` as Key))}</small></div>
          <div className="tile"><small>{t('as.gain')}</small><b className={'num ' + (a.gain > 0 ? 'is-in' : a.gain < 0 ? 'is-out' : '')}>{a.price.rials ? `${a.gain > 0 ? '+' : a.gain < 0 ? '−' : ''}${hideBalances ? HIDDEN : formatMoney(Math.abs(a.gain), unit, lang)}` : '—'}</b>{pct !== 0 && <small className={pct > 0 ? 'is-in' : 'is-out'}>{formatNumber(pct, lang, 1)}٪</small>}</div>
          {sold && <div className="tile"><small>{t('as.realized')}</small><b className={'num ' + (realized > 0 ? 'is-in' : realized < 0 ? 'is-out' : '')}>{`${realized > 0 ? '+' : realized < 0 ? '−' : ''}${hideBalances ? HIDDEN : formatMoney(Math.abs(realized), unit, lang)}`}</b></div>}
        </div>
        <p className="hint">{t('as.gainHint')}</p>
      </section>

      <section className="card">
        <div className="asset-price">
          <span>
            <small className="muted">{t('as.price').replace('{u}', t(`as.unit.${info.unit}` as Key))}</small>
            <b className="num">{a.price.rials ? `${formatMoney(a.price.rials, unit, lang)} ${u}` : t('as.noPrice')}</b>
            <small className="muted">
              {a.price.from === 'live' ? `${a.price.approx ? t('as.approx') : t('as.live')} · ${srcText}${a.price.at ? ' · ' + new Date(a.price.at).toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}` : a.price.from === 'typed' ? t('as.typed') : info.src.kind === 'none' ? t('as.noSource') : t('as.liveMissing')}
            </small>
          </span>
          <button type="button" className="chip" onClick={() => setPriceOpen(true)}>{t('as.setPrice')}</button>
        </div>
      </section>

      <div className="range-row">
        <button type="button" className="btn-primary tone-transfer" onClick={() => setTrade('buy')}><Plus size={18} /> {t('as.buy')}</button>
        <button type="button" className="btn-ghost" onClick={() => setTrade('sell')} disabled={a.qty <= 0}><Minus size={18} /> {t('as.sell')}</button>
      </div>

      <section className="card">
        <h2 className="list-title">{t('as.trades')}</h2>
        {info.qty0 > 0 && <p className="muted small">{t('as.ownedBefore').replace('{q}', qtyText(info.qty0, info.unit, t, lang))}</p>}
        {trades.length ? (
          <ul className="tx-list">
            {trades.map((e) => (
              <li key={e.id} className="trade-row">
                <span className="trade-q">{e.aq!.q > 0 ? '+' : '−'}{qtyText(Math.abs(e.aq!.q), info.unit, t, lang)}</span>
                <span className="muted small">{formatJalali(e.date, lang)} · {t(e.aq!.q > 0 ? 'as.bought' : 'as.sold')} · {formatMoney(e.aq!.price, unit, lang)}/{t(`as.unit.${info.unit}` as Key)}</span>
                {e.aq!.q < 0 && (() => {
                  const g = saleGain(e);
                  return <small className={'num trade-gain ' + (g > 0 ? 'is-in' : g < 0 ? 'is-out' : 'muted')}>{g >= 0 ? t('as.profit') : t('as.loss')} {g > 0 ? '+' : g < 0 ? '−' : ''}{hideBalances ? HIDDEN : formatMoney(Math.abs(g), unit, lang)}</small>;
                })()}
                <button type="button" className="icon-btn is-quiet" onClick={() => removeTrade(e)} aria-label={t('delete')} title={t('delete')}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">{t('as.noTrades')}</p>
        )}
      </section>

      <div className="foot-row">
        {asking ? (
          <div className="confirm-box">
            <span className="muted small">{t('as.deleteQ')}</span>
            <button type="button" className="chip is-danger" onClick={removeAsset}>{t('delete')}</button>
            <button type="button" className="chip" onClick={() => setAsking(false)}>{t('cancel')}</button>
          </div>
        ) : (
          <>
            <button type="button" className="btn-ghost is-danger" onClick={() => setAsking(true)} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
            {canRename && <button type="button" className="btn-ghost" onClick={() => setRename(w.name)}>{t('as.rename')}</button>}
          </>
        )}
      </div>

      <TradeSheet mode={trade} a={a} onClose={() => setTrade(null)} />
      <Sheet open={priceOpen} onClose={() => setPriceOpen(false)} title={t('as.setPrice')}>
        <PriceForm a={a} onDone={() => setPriceOpen(false)} />
      </Sheet>
      <Sheet open={rename !== null} onClose={() => setRename(null)} title={t('as.rename')} footer={<button type="button" className="btn-primary is-block" onClick={async () => { if (rename?.trim()) await db.wallets.update(w.id, { name: rename.trim() }); setRename(null); }}>{t('save')}</button>}>
        <input className="input" value={rename ?? ''} onChange={(e) => setRename(e.target.value)} aria-label={t('as.name')} />
      </Sheet>
    </SubScreen>
  );
}

function PriceForm({ a, onDone }: { a: AssetRow; onDone: () => void }) {
  const { t, unit } = useSettings();
  const [v, setV] = useState(a.w.asset!.price ? fromRials(a.w.asset!.price, unit) : 0);
  return (
    <>
      <AmountInput value={v} onChange={setV} label={t('as.typedPrice')} big={false} />
      <p className="hint">{a.w.asset!.src.kind === 'none' ? t('as.typedPriceHint') : t('as.typedOverLive')}</p>
      <div className="foot-row">
        {a.w.asset!.price && <button type="button" className="btn-ghost" onClick={async () => { await setTypedPrice(a.w, 0); onDone(); }}>{t('as.clearPrice')}</button>}
        <button type="button" className="btn-primary is-block" onClick={async () => { await setTypedPrice(a.w, toRials(v, unit)); onDone(); }}>{t('save')}</button>
      </div>
    </>
  );
}

function TradeSheet({ mode, a, onClose }: { mode: 'buy' | 'sell' | null; a: AssetRow; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const when = useWhen();
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState(0);
  const [walletId, setWalletId] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!mode) return;
    setQty(''); setAmount(0); setError('');
    setWalletId(wallets.find((w) => w.type === 'bank')?.id ?? wallets.find(isMoney)?.id ?? 'cash');
    when.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  if (!mode) return null;
  const info = a.w.asset!;
  const q = parseDecimal(qty);
  const rials = toRials(amount, unit);
  const cost = mode === 'sell' ? costOf(q, a.qty, a.cost) : 0;
  const gain = mode === 'sell' && q > 0 && rials ? rials - cost : 0;

  const submit = async () => {
    if (!(q > 0)) return setError(t('as.needQty'));
    if (mode === 'sell' && q > a.qty + 1e-9) return setError(t('as.tooMuch').replace('{q}', qtyText(a.qty, info.unit, t, lang)));
    if (!rials) return setError(mode === 'buy' ? t('as.needPaid') : t('as.needReceived'));
    if (!walletId) return setError(t('as.needAccount'));
    const { date, time } = when.commit();
    const note = `${t(mode === 'buy' ? 'as.bought' : 'as.sold')} ${walletName(a.w, lang)}`;
    if (mode === 'buy') await buyAsset(a.w, { qty: q, amount: rials, walletId, date, time, note });
    else await sellAsset(a.w, { qty: roundQty(Math.min(q, a.qty)), amount: rials, walletId, date, time, note }, a.qty, a.cost);
    toast({ text: t('tx.saved'), tone: 'ok' });
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title={`${t(mode === 'buy' ? 'as.buy' : 'as.sell')} — ${walletName(a.w, lang)}`} footer={<button type="button" className={'btn-primary is-block ' + (mode === 'buy' ? 'tone-transfer' : 'tone-income')} onClick={submit}>{t('save')}</button>}>
      <QtyInput value={qty} onChange={(v) => { setQty(v); setError(''); }} label={t('as.qty')} unit={info.unit} max={mode === 'sell' ? a.qty : undefined} />
      <AmountInput value={amount} onChange={setAmount} tone={mode === 'buy' ? 'transfer' : 'income'} label={t(mode === 'buy' ? 'as.paid' : 'as.received')} big={false} />
      {a.price.rials > 0 && q > 0 && <button type="button" className="link-btn" onClick={() => setAmount(Math.round(fromRials(a.price.rials * q, unit)))}>{t('as.useLive').replace('{v}', formatMoney(Math.round(a.price.rials * q), unit, lang))}</button>}
      <div className="field">
        <span className="field-label">{t(mode === 'buy' ? 'as.payFrom' : 'as.payInto')}</span>
        <WalletChips wallets={wallets} value={walletId} onChange={setWalletId} label={t('as.payFrom')} />
      </div>
      <WhenField when={when} />
      {mode === 'sell' && q > 0 && rials > 0 && (
        <p className={'hint ' + (gain > 0 ? 'is-in' : gain < 0 ? 'is-out' : '')}>
          {t('as.costOfSold').replace('{v}', formatMoney(cost, unit, lang))} · {gain >= 0 ? t('as.profit') : t('as.loss')}: {formatMoney(Math.abs(gain), unit, lang)} {unitLabel(unit, lang)}
        </p>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}

/** Home: the assets the user chose, under the accounts. */
export function HomeAssets({ onOpen, onAll }: { onOpen: (id: string) => void; onAll: () => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const d = useAssetData();
  const shown = d.assets.filter((a) => onHome(a.w));
  useEffect(() => {
    if (shown.length) refreshAssetPrices(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.length]);
  if (!shown.length) return null;
  return (
    <section className="home-wallets">
      <div className="section-head">
        <h2>{t('as.title')}</h2>
        <button type="button" className="link-btn" onClick={onAll}>{t('home.seeAll')}</button>
      </div>
      <div className="wallet-strip">
        {shown.map((a) => (
          <button key={a.w.id} type="button" className="wallet-tile" onClick={() => onOpen(a.w.id)}>
            <span className="wallet-tile-top"><WalletMark w={a.w} size={28} /><small className="muted">{qtyText(a.qty, a.w.asset!.unit, t, lang)}</small></span>
            <span className="wallet-tile-name">{walletName(a.w, lang)}</span>
            <b className="num">{hideBalances ? HIDDEN : formatMoney(a.value, unit, lang)}</b>
          </button>
        ))}
      </div>
    </section>
  );
}
