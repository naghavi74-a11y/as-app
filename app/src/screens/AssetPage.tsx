/**
 * One asset (0.18.4, Shahab): the same page for a coin, a stock, gold and everything else. What it is worth and the profit,
 * then four lines: how many, the average purchase price of one, the total paid, today's price; where it is; buy and sell;
 * the whole history. The pen changes everything about it, the button at the end deletes it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Minus, Pencil, Plus } from 'lucide-react';
import { AssetForm, kindName } from '../components/AssetForm';
import { CoinBadge, WalletMark } from '../components/Bank';
import { TradeList, historyOf } from '../components/TradeList';
import { BigAmount, ConfirmPopup, DeleteButton, SubScreen, useToast } from '../components/ui';
import { deleteAsset } from '../lib/asset-edit';
import { whenText } from '../components/Account';
import { avgCost, priceChange, priceKey, qtyText, refreshAssetPrices, unitOne } from '../lib/assets';
import { isCoinId, keyOfId } from '../lib/crypto/holdings';
import type { Entry, Wallet } from '../lib/db';
import { changeText, formatMoney, formatUnitPrice, unitLabel } from '../lib/format';
import { formatNumber } from '../lib/money';
import { oldPriceAt, refreshPrices } from '../lib/prices';
import { HIDDEN, useSettings } from '../lib/settings';
import { useWallets, walletName } from '../lib/store';
import { heldAt } from '../lib/trade';
import { kindOf } from '../lib/tse-kind';
import { useAssetData } from './Assets';

/** What the page shows, worked out the same way for a coin (its places and cost) and any other asset. */
interface View {
  w: Wallet;
  name: string;
  sub?: string;
  mark: ReactNode;
  unit: string;
  qty: number;
  value: number;
  /** Units whose cost is known, and that cost. */
  known: number;
  cost: number;
  gain: number;
  /** Rials for one (0 = none), and how much it moved today. */
  price: number;
  change?: number;
  /** Exchanges and wallets, or brokers, with how many are there. */
  places: { w: Wallet; qty: number }[];
  placeTitle: string;
  canSell: boolean;
  notes: string[];
  byAddress: boolean;
}

export function AssetDetail({ id: opened, onBack, onInvest, onOpenEntry, onOpenWallet }: { id: string; onBack: () => void; onInvest: (mode?: 'buy' | 'sell', assetId?: string, at?: string) => void; onOpenEntry: (e: Entry) => void; onOpenWallet: (id: string) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const d = useAssetData();
  const wallets = useWallets(true);
  // Changed into another coin: the page goes on with that one.
  const [id, setId] = useState(opened);
  useEffect(() => setId(opened), [opened]);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  /** Our server was asked for today's price: if the one shown is still an old one, it is shown with its time. */
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    (isCoinId(id) ? refreshPrices(false, keyOfId(id)) : refreshAssetPrices(false)).catch(() => undefined).finally(() => setAsked(true));
  }, [id]);

  const view = ((): View | undefined => {
    if (isCoinId(id)) {
      const c = d.coins.find((x) => x.key === keyOfId(id));
      if (!c) return undefined;
      const u = `sym:${c.sym}`;
      const unknown = c.qty - c.tracked;
      return {
        w: c.w, name: c.name, sub: c.sym === c.name ? undefined : c.sym, mark: <CoinBadge coin={c.key} sym={c.sym} size={44} />, unit: u, qty: c.qty, value: c.value,
        known: c.tracked, cost: c.trackedCost, gain: c.gain, price: c.price, change: c.change24, places: c.places, placeTitle: t('coin.keepIn'), canSell: !!c.qty || !!c.book,
        // Only what changes the numbers above: a part whose cost isn't written, coins bought that are nowhere to be seen.
        notes: [unknown > 1e-9 && c.tracked > 0 ? t('coin.partOnly').replace('{q}', qtyText(unknown, u, t, lang)) : '', c.unseen ? t('coin.unseen').replace('{q}', qtyText(c.unseen, u, t, lang)) : ''].filter(Boolean),
        byAddress: c.places.some((p) => p.mode === 'read'),
      };
    }
    const a = d.assets.find((x) => x.w.id === id);
    if (!a) return undefined;
    const at = heldAt(a.w, d.entries);
    return {
      w: a.w, name: walletName(a.w, lang), sub: a.w.asset!.fullName, mark: <WalletMark w={a.w} size={44} />, unit: a.w.asset!.unit, qty: a.qty, value: a.value,
      known: a.qty, cost: a.cost, gain: a.gain, price: a.price.rials, change: priceChange(a.price),
      places: wallets.filter((x) => at.has(x.id)).map((x) => ({ w: x, qty: at.get(x.id)! })), placeTitle: t('ven.at'), canSell: a.qty > 0, notes: [], byAddress: false,
    };
  })();
  if (!view) return <SubScreen title={t('as.title')} onBack={onBack}><p className="muted">{t('as.gone')}</p></SubScreen>;

  const { w } = view;
  const src = w.asset!.src;
  const typed = d.assets.find((a) => a.w.id === id)?.price.from === 'typed';
  const oldAt = asked && !typed ? oldPriceAt([src.kind === 'coin' ? src.key : priceKey(src)], d.prices) : 0;
  const of = w.asset!.group === 'fund' ? kindOf(w.asset!) : undefined;
  const fund = of && (of.sure || w.asset!.sub) ? of : undefined;
  const u = unitLabel(unit, lang);
  const money = (r: number) => (hideBalances ? HIDDEN : `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`);
  const qty = (q: number) => (hideBalances ? HIDDEN : qtyText(q, view.unit, t, lang));
  const u1 = unitOne(view.unit, t, lang);
  const avg = avgCost(w, d.entries, view.cost, view.known);
  const pct = view.cost > 0 && view.gain ? (view.gain / view.cost) * 100 : 0;
  const history = historyOf(w, d.entries, wallets);
  const trades = history.filter((x) => 'e' in x).length;
  const remove = async () => {
    const undo = await deleteAsset(w);
    toast({ text: t('as.deleted'), action: { label: t('undo'), run: undo } });
    onBack();
  };
  const row = (label: string, value: string, unitText = '', extra?: ReactNode) => (
    <div><dt>{label}</dt><dd>{extra}<b className={unitText ? 'num' : undefined}>{value}</b>{unitText && value !== '—' && <small>{unitText}</small>}</dd></div>
  );

  return (
    <SubScreen
      title={view.name}
      onBack={onBack}
      action={<button type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={t('as.editTitle')} title={t('as.editTitle')}><Pencil size={20} /></button>}
    >
      <section className="card balance-card hero asset-hero">
        <div className="picked-top">
          {view.mark}
          <span className="picked-name"><b>{view.sub ?? view.name}</b>{fund && <small>{kindName(fund.kind, t)}</small>}</span>
        </div>
        <p className="muted small">{t('as.value')}</p>
        {view.value || view.price ? <BigAmount value={money(view.value)} unit={u} /> : <p className="balance-value"><span className="muted">{t('as.noPrice')}</span></p>}
        {!!view.gain && (
          <p className={'asset-gain ' + (view.gain > 0 ? 'is-in' : 'is-out')}>
            {t(view.gain > 0 ? 'as.profit' : 'as.loss')} <b className="num">{hideBalances ? HIDDEN : formatMoney(Math.abs(view.gain), unit, lang)}</b> <span className="num">({formatNumber(Math.abs(pct), lang, 1)}{lang === 'fa' ? '٪' : '%'})</span>
          </p>
        )}
        <dl className="facts">
          {row(t('as.qty'), qty(view.qty))}
          {row(t('as.avgPer').replace('{u}', u1), avg ? formatUnitPrice(avg, unit, lang) : '—', u, avg || !view.qty ? undefined : <button type="button" className="link-btn" onClick={() => setEditing(true)}>{t('add')}</button>)}
          {row(t('as.totalPaid'), view.cost ? money(view.cost) : '—', u)}
          {row(t('as.todayPrice').replace('{u}', u1), view.price ? formatUnitPrice(view.price, unit, lang) : '—', u, view.change ? <small className={'num ' + (view.change > 0 ? 'is-in' : 'is-out')}>{changeText(view.change, lang)}</small> : undefined)}
        </dl>
        {oldAt > 0 && <p className="hint is-warn">{t('as.note.from').replace('{when}', whenText(oldAt, lang))}</p>}
        {view.notes.map((n) => <p key={n} className="hint is-warn">{n}</p>)}
      </section>

      <div className="range-row">
        <button type="button" className="btn-primary tone-transfer" onClick={() => onInvest('buy', id)}><Plus size={18} /> {t('as.buy')}</button>
        <button type="button" className="btn-ghost" onClick={() => onInvest('sell', id)} disabled={!view.canSell}><Minus size={18} /> {t('as.sell')}</button>
      </div>

      {view.places.length > 0 && (
        <section className="card list">
          <h2 className="list-title">{view.placeTitle}</h2>
          {view.places.map((p) => (
            <button key={p.w.id} type="button" className="list-row" onClick={() => onOpenWallet(p.w.id)}>
              <WalletMark w={p.w} size={32} />
              <span className="list-main"><b>{walletName(p.w, lang)}</b></span>
              {view.places.length > 1 && <span>{qty(p.qty)}</span>}
            </button>
          ))}
        </section>
      )}

      {/* All of it, wherever it was bought (Shahab, 0.24.0). One line that was owned before says nothing new. */}
      {(trades > 0 || history.length > 1) && (
        <section className="trade-section">
          <div className="section-head"><h2>{t('as.history')}</h2><small className="muted">{formatNumber(history.length, lang)}</small></div>
          <TradeList w={w} lines={history} unitKey={view.unit} onOpen={onOpenEntry} />
        </section>
      )}

      <DeleteButton label={t('as.deleteBtn')} onClick={() => setAsking(true)} />
      <ConfirmPopup
        open={asking}
        onClose={() => setAsking(false)}
        title={t('deleteAsk').replace('{name}', view.name)}
        text={[trades ? t('as.deleteTrades').replace('{n}', formatNumber(trades, lang)) : '', view.byAddress ? t('as.deleteAddress') : ''].filter(Boolean).join(' ') || undefined}
        yes={[{ label: t('delete'), run: remove }]}
      />
      <AssetForm open={editing} edit={id} onClose={() => setEditing(false)} onSaved={setId} onOpenEntry={onOpenEntry} />
    </SubScreen>
  );
}
