import { useEffect, useMemo, useState } from 'react';
import { MessageSquareText, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Entry, Leg } from '../lib/db';
import { isCash, isVenue, newId } from '../lib/db';
import { formatNumber, fromRials, localDigits, parseDecimal, toRials } from '../lib/money';
import { costOf, qtyText, roundQty } from '../lib/assets';
import { accountTotals, walletBalances } from '../lib/ledger';
import { fits, lastKind, loadSum, newSum, sumForNet, tradePlan, type TradeAt, type TradePlan, type TradeSum } from '../lib/trade';
import { CashLeft, PriceFields, TradeFeeField } from './TradeMoney';
import { coinSale, coinSideOf, isCoinId } from '../lib/crypto/holdings';
import { formatMoney } from '../lib/format';
import { AssetField, readyAsset, useInvestables } from './AssetField';
import { useSettings } from '../lib/settings';
import { walletName, categoryPath, deleteEntry, restoreEntry, saveEntry, useCategories, useEntries, usePeople, useWallets } from '../lib/store';
import { FieldError, need, useForm } from './Form';
import { AmountInput, CategoryField, formatJalali, PersonField } from './Inputs';
import { WalletMark } from './Bank';
import { WalletField } from './PickField';
import { FeeField, useWhen, WhenField } from './When';
import { feePlan, loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { TagFields } from './TagFields';
import { KindPicker, type AddKind } from './KindPicker';
import { SmsKindRow, SmsSource } from './SmsKindSheet';
import { SmsPicker } from './SmsPicker';
import { legsOf, partsOf, saveGroup, smsPicks, splitGroup, whenOf, type SmsPick } from '../lib/sms-group';
import { ActRow, ConfirmPopup, Segmented, Sheet, useSavedToast, useToast } from './ui';

/** A leg as edited on screen: amount (and a source account's bank fee) in the display unit (Toman or Rial). */
/** 'asset' (0.10.2, Ali): an asset bought (destination) or sold (source); saved as a wallet leg with a quantity. */
type RowType = Leg['type'] | 'asset';
type Row = Omit<Leg, 'amount' | 'fee' | 'feeType' | 'type' | 'q' | 'cost' | 'open' | 'openQ' | 'read' | 'tfee' | 'tkind'> & {
  type: RowType;
  /** The amount of the row; an asset row has `sum` instead (price, total and trading fee, 0.18.0). */
  value: number;
  fee: FeeState;
  qty?: string;
  sum?: TradeSum;
  /** The row that takes what the chosen SMS leave open: its amount follows them until the user types one (0.21.0). */
  auto?: boolean;
  /** A row from an SMS is shown short; opened with its pencil. */
  opened?: boolean;
};

const blank = (side: Leg['side'], type: RowType = 'wallet', ref = ''): Row => ({ id: newId(), side, type, ref, value: 0, fee: newFee(), ...(type === 'asset' ? { qty: '', sum: newSum() } : {}) });
/** Rows that are income or expense can carry their own project / event / member. */
const canTag = (l: { type: RowType; side: Leg['side']; forCategory?: string }) => l.type === 'category' || (l.type === 'person' && l.side === 'to' && !!l.forCategory);

/**
 * One operation with many sources and many destinations, e.g. a 100M purchase paid from three accounts to two sellers.
 * Saved only when the sources and destinations add up to exactly the same total.
 */
/** Opened from the Investment form: start with money → asset (buy) or asset → money (sell). */
export interface CombinedStart { mode: 'buy' | 'sell'; assetId?: string }

export function CombinedSheet({ open, edit, start, onClose, onKind, onSmsKind }: { open: boolean; edit?: Entry; start?: CombinedStart; onClose: () => void; onKind: (k: AddKind) => void; onSmsKind: (id: string, k: AddKind) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const wallets = useWallets();
  const everyWallet = useWallets(true);
  const cats = useCategories();
  const everyone = usePeople(true);
  const entries = useEntries();
  /** Each source bank account can carry its own bank fee (0.6.2); cash has none (Shahab, 22 Dec), unless it was saved with one. */
  const canFee = (l: { id: string; type: RowType; side: Leg['side']; ref: string }) =>
    l.type === 'wallet' && l.side === 'from' && (!isCash(wallets, l.ref) || (edit?.meta.form === 'combined' && edit.meta.legs.some((x) => x.id === l.id && !!x.fee && x.ref === l.ref)));
  const [rows, setRows] = useState<Row[]>([]);
  const people = everyone.filter((p) => !p.archived || rows.some((r) => r.type === 'person' && r.ref === p.id)); // a deleted person still names old rows
  /** A fee from before 0.6.2 that was paid from an account that is not one of the sources: kept as it was. */
  const [legacyFee, setLegacyFee] = useState<{ fee: number; walletId: string } | undefined>();
  const when = useWhen();
  const [note, setNote] = useState('');
  /** The bank SMS this entry is made from (0.21.0, Shahab); the user picks them in `SmsPicker`. */
  const [picks, setPicks] = useState<SmsPick[]>([]);
  const [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPicking(false);
    setAsking(false);
    const held = partsOf(edit);
    setPicks(held.map((part) => ({ part })));
    if (edit && edit.meta.form === 'combined') {
      // Entries from 0.5.0 had labels for the whole entry: give them to each row that can carry one.
      const old = !edit.meta.legs.some((l) => l.tags?.length) ? edit.tags : undefined;
      const loaded: Row[] = edit.meta.legs.map(({ amount, fee: lf, feeType, q, cost: _c, open: _o, openQ: _oq, read: _r, tfee, tkind, ...l }) => ({
        ...l,
        // The total without the trading fee, and the fee as it was saved.
        ...(q && !isCoinId(l.ref) ? { at: undefined } : {}), // a stock's broker is worked out again from the money row
        ...(q ? { type: 'asset' as const, qty: String(q), sum: loadSum(amount + (l.side === 'to' ? -1 : 1) * (tfee ?? 0), unit, tfee ?? 0, tkind) } : {}),
        tags: l.tags ?? (old && canTag(l) ? old : undefined),
        value: fromRials(amount, unit),
        fee: loadFee(lf, feeType, unit),
      }));
      // Before 0.6.2 one fee was paid by one account: move it under that source account (or the first one).
      let legacy: { fee: number; walletId: string } | undefined;
      const { fee: oldFee, feeWalletId } = edit.meta;
      if (oldFee && feeWalletId) {
        const target = loaded.find((r) => canFee(r) && r.ref === feeWalletId) ?? loaded.find((r) => canFee(r) && r.ref);
        if (target) {
          target.fee = { ...target.fee, on: true, auto: false, value: target.fee.value + fromRials(oldFee, unit) };
        } else legacy = { fee: oldFee, walletId: feeWalletId };
      }
      // The rows of its SMS; the only other row takes the rest, so it grows with one more SMS.
      for (const p of held) {
        if (loaded.some((r) => r.sms === p.id)) continue;
        const mine = loaded.find((r) => !r.sms && r.type === 'wallet' && r.side === (p.dir === 'out' ? 'from' : 'to') && r.ref === p.walletId && toRials(r.value, unit) === p.amount);
        if (mine) mine.sms = p.id;
      }
      const free = loaded.filter((r) => !r.sms);
      if (held.length && free.length === 1 && free[0].type !== 'asset') free[0].auto = true;
      setRows(loaded);
      setLegacyFee(legacy);
      when.reset(edit);
      setNote(edit.note ?? '');
    } else {
      setRows(
        start?.mode === 'buy'
          ? [blank('from'), blank('to', 'asset', start.assetId)]
          : start?.mode === 'sell'
            ? [blank('from', 'asset', start.assetId), blank('to')]
            : [blank('from'), blank('from'), blank('to', 'person')],
      );
      setLegacyFee(undefined);
      when.reset();
      setNote('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, edit, unit, start]);

  // Assets (0.10.2): what is held and its cost, leaving out the entry being edited.
  const others = useMemo(() => (edit ? entries.filter((e) => e.id !== edit.id) : entries), [entries, edit]);
  const inv = useInvestables(others);
  /** What an edited entry already says about a coin row's place (0.13.0). */
  const wasOf = (r: Row) => {
    const l = edit?.meta.form === 'combined' ? edit.meta.legs.find((x) => x.id === r.id && x.q) : undefined;
    return l ? { w: l.ref, at: l.at, read: l.read } : undefined;
  };
  const placeOf = (r: Row) => (isCoinId(r.ref) ? inv.modeAt(r.ref, r.at ?? '', wasOf(r)) : 'hand');

  /**
   * The trading fee of an asset row (0.18.0): taken when the money of the other side is at an exchange (coins) or a broker
   * (stocks); the first such account counts.
   */
  const tradeOf = (r: Row): TradeAt => {
    const asset = r.ref ? inv.get(r.ref)?.w.asset : undefined;
    const venue = rows.filter((x) => x.side !== r.side && x.type === 'wallet').map((x) => wallets.find((w) => w.id === x.ref)).find((w) => !!w && isVenue(w) && !!asset && fits(w, asset.group));
    return { side: r.side === 'to' ? 'buy' : 'sell', date: when.date, asset, venue, last: r.ref ? lastKind(r.ref, others) : undefined };
  };
  const dealOf = (r: Row): TradePlan => tradePlan(r.sum ?? newSum(), parseDecimal(r.qty ?? ''), r.ref ? inv.get(r.ref)?.price ?? 0 : 0, unit, tradeOf(r));
  /** What a row says (an asset row: price × quantity), and what it adds to its side's total. */
  const valueOf = (r: Row) => (r.type === 'asset' ? fromRials(dealOf(r).gross, unit) : r.value);
  const cash = useMemo(() => walletBalances(wallets, accountTotals(others)), [wallets, others]);

  // A source account's amount may already hold its bank fee (0.11.4): the two sides add up by the money sent.
  const planOf = (r: Row) => {
    if (r.type === 'asset') {
      const net = fromRials(dealOf(r).net, unit);
      return { inside: false, fee: 0, sent: net, total: net };
    }
    return feePlan(canFee(r) ? r.fee : newFee(), r.value || 0, unit, when.date);
  };
  // One decimal of a toman is a rial: added up without the computer's own rounding (0.1 + 0.2).
  const tidy = (v: number) => Math.round(v * 10) / 10;
  const sum = (side: Leg['side'], list = rows) => tidy(list.filter((r) => r.side === side).reduce((s, r) => s + planOf(r).sent, 0));
  const totalFrom = sum('from');
  const totalTo = sum('to');
  const gap = tidy(totalFrom - totalTo);
  /**
   * Amounts are shown and typed in whole Tomans (0.19.0), but an asset's price × quantity can end in a few rials: when the two
   * sides differ by less than one Toman, the last row with a typed amount takes those rials, so the entry still balances exactly.
   */
  const taker = unit === 'toman' && gap !== 0 && Math.abs(gap) < 1 ? [...rows].reverse().find((r) => r.type !== 'asset' && r.value >= 1) : undefined;
  const diff = taker ? 0 : gap;

  /** One destination, and it is an account in the same bank as this source. */
  const sameBank = (r: Row) => {
    const to = rows.filter((x) => x.side === 'to');
    const bank = (id: string) => wallets.find((w) => w.id === id)?.bankCode;
    return to.length === 1 && to[0].type === 'wallet' && !!bank(r.ref) && bank(r.ref) === bank(to[0].ref);
  };

  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const updateFee = (id: string, patch: Partial<FeeState>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, fee: { ...r.fee, ...patch } } : r)));
  const remove = (id: string) => {
    const sms = rows.find((r) => r.id === id)?.sms;
    // A row from an SMS leaves with its SMS: that money is a transaction of its own again.
    if (sms) return takePicks(picks.filter((x) => x.part.id !== sms));
    setRows((rs) => rs.filter((r) => r.id !== id));
  };

  /** Takes the chosen SMS into the rows: one row each (two when it was already said what it was), and one row for what is left open. */
  const takePicks = (next: SmsPick[]) => {
    const now = new Set(next.map((x) => x.part.id));
    const had = new Set(picks.map((x) => x.part.id));
    const fresh = next.filter((x) => !had.has(x.part.id));
    const added = [...fresh].sort((a, b) => whenOf(a.part).localeCompare(whenOf(b.part))).flatMap(legsOf).map(({ amount, fee, feeType, ...l }): Row => ({ ...l, value: fromRials(amount, unit), fee: loadFee(fee, feeType, unit) }));
    const kept = rows.filter((r) => (r.sms ? now.has(r.sms) : touched(r)));
    const list = [...kept.filter((r) => r.sms), ...added, ...kept.filter((r) => !r.sms)];
    const old = list.find((r) => r.auto);
    const base = list.filter((r) => r !== old);
    const open = tidy(sum('from', base) - sum('to', base));
    const side = open > 0 ? 'to' : 'from';
    if (open) base.push({ ...(old && old.side === side ? old : blank(side, 'category')), value: Math.abs(open), auto: true });
    for (const s of ['from', 'to'] as const) if (!base.some((r) => r.side === s)) base.push(blank(s));
    setRows(base);
    setPicks(next);
    form.reset();
    // The moment of the newest SMS; an entry being edited keeps its own.
    const last = [...next].sort((a, b) => whenOf(b.part).localeCompare(whenOf(a.part)))[0]?.part;
    if (!edit && last) when.change(last.date, last.time);
  };
  const all = useMemo(() => (open ? smsPicks(entries, edit) : []), [open, entries, edit]);
  const fillRest = (r: Row) => {
    const other = tidy(r.side === 'from' ? totalTo - (totalFrom - planOf(r).sent) : totalFrom - (totalTo - planOf(r).sent));
    if (other > 0 && r.type === 'asset') return update(r.id, { sum: sumForNet(r.sum ?? newSum(), toRials(other, unit), unit, tradeOf(r)) });
    // The rest is the money itself: a fee goes on top of it.
    if (other > 0) update(r.id, { value: other, ...(r.fee.on ? { fee: { ...r.fee, inside: false } } : {}) });
  };

  const n = (v: number) => formatNumber(v, lang);
  const unitName = t(unit === 'toman' ? 'unit.toman' : 'unit.rial');

  // Rows that count (0.15.0, Ali): every row with something in it, so a half-filled row is asked for and never dropped
  // in silence. A side with nothing yet is asked for in its first row; other empty rows are left out.
  const touched = (r: Row) => valueOf(r) > 0 || !!r.ref || !!r.qty || !!r.forCategory || !!r.note?.trim() || !!r.tags?.length;
  const used = (['from', 'to'] as const).flatMap((side) => {
    const mine = rows.filter((r) => r.side === side);
    const some = mine.filter(touched);
    return some.length ? some : mine.slice(0, 1);
  });
  const spotOf = (r: Row) => `${r.ref} ${r.at ?? ''}`;
  /** Selling: how many are left for this row after the rows above it (undefined: an address, no limit). */
  const restFor = (r: Row) => {
    const have = inv.have(r.ref, r.at ?? '', placeOf(r));
    const above = used.slice(0, used.indexOf(r)).filter((x) => x.type === 'asset' && x.side === 'from' && spotOf(x) === spotOf(r));
    return have === undefined ? undefined : Math.max(0, have - above.reduce((n, x) => n + (parseDecimal(x.qty ?? '') || 0), 0));
  };
  /** An exchange pays only for coins, a broker only for stocks (Shahab, 0.18.3): the one that doesn't fit, when nothing else on the other side can pay for this asset. */
  const wrongVenue = (r: Row) => {
    const group = r.type === 'asset' && r.ref ? inv.get(r.ref)?.w.asset?.group : undefined;
    const other = used.filter((o) => o.side !== r.side && o.ref);
    if (edit || !group || !other.length) return undefined;
    const venues = other.map((o) => (o.type === 'wallet' ? wallets.find((w) => w.id === o.ref) : undefined));
    return venues.every((w) => w && !fits(w, group)) ? venues[0] : undefined;
  };
  const problemsOf = (r: Row) => {
    const bad = wrongVenue(r);
    const x = r.type === 'asset' && r.ref ? inv.get(r.ref) : undefined;
    const q = parseDecimal(r.qty ?? '');
    const rest = x && r.side === 'from' ? restFor(r) : undefined;
    const pick: Record<RowType, string> = {
      wallet: t(r.side === 'from' ? 'tx.needWallet' : 'tx.needToWalletIn'),
      person: t('op.needPerson'),
      category: t('tx.needCategory'),
      asset: t(r.side === 'to' ? 'as.needAsset' : inv.options('sell', '').length ? 'inv.needSold' : 'inv.nothingToSell'),
    };
    return [
      need(!r.ref, r.id + '.ref', pick[r.type]),
      need(bad, r.id + '.ref', bad ? t(bad.type === 'exchange' ? 'ven.onlyCoins' : 'ven.onlyStocks').replace('{name}', walletName(bad, lang)) : ''),
      need(x && isCoinId(r.ref) && !r.at, r.id + '.at', t(r.side === 'to' ? 'coin.needKeep' : 'coin.needFrom')),
      need(x && !(q > 0), r.id + '.qty', t('as.needQty')),
      need(x && rest !== undefined && q > rest + 1e-9, r.id + '.qty', x ? t('as.tooMuch').replace('{q}', qtyText(rest ?? 0, x.unit, t, lang)) : ''),
      need(!valueOf(r), r.id + '.value', t(rows.filter((o) => o.side === r.side).length > 1 ? 'form.needRow' : 'form.needSide')),
      need(r.value && canFee(r) && r.fee.on && !planOf(r).fee, r.id + '.fee', t('fee.need')),
      need(r.type !== 'asset' && r.value && planOf(r).sent <= 0, r.id + '.fee', t('fee.tooBig')),
      need(r.type === 'asset' && dealOf(r).gross && dealOf(r).net <= 0, r.id + '.fee', t('tr.feeTooBig')),
    ];
  };
  const form = useForm([open, edit, start], () => [
    ...used.flatMap(problemsOf),
    need(diff !== 0 && used.every((r) => valueOf(r) > 0), 'balance', t('form.balance').replace('{v}', `${n(Math.max(1, Math.abs(diff)))} ${unitName}`)),
  ]);

  const submit = form.save(async () => {
    const grouped = picks.length > 0 || partsOf(edit).length > 0;
    // Asset rows: a sale at the average cost (several sales of one asset in turn).
    const left = new Map<string, { qty: number; book: number; cost: number }>();
    const sold = new Map<string, { cost: number; open: number; openQ: number }>();
    for (const r of used.filter((x) => x.type === 'asset' && x.side === 'from')) {
      const q = parseDecimal(r.qty ?? '');
      const x = inv.get(r.ref)!;
      const h = left.get(r.ref) ?? { qty: x.qty, book: x.coin?.book ?? 0, cost: x.cost };
      const s = isCoinId(r.ref) ? coinSale({ book: h.book, cost: h.cost, held: h.qty }, q, dealOf(r).net, placeOf(r)) : { cost: costOf(q, h.qty, h.cost), open: 0, openQ: 0 };
      sold.set(r.id, s);
      left.set(r.ref, { qty: h.qty - q, book: Math.max(0, h.book - q + s.openQ), cost: h.cost - s.cost });
    }
    const legs: Leg[] = used.map((row) => {
      const { value: _v, fee: rf, qty, type, sum: _s, auto: _a, opened: _op, ...r } = row;
      const deal = type === 'asset' ? dealOf(row) : undefined;
      const venue = deal?.hasFee ? tradeOf(row).venue : undefined;
      const plan = planOf(row);
      const forCategory = type === 'person' ? r.forCategory : undefined;
      const fee = canFee(row) && rf.on ? toRials(plan.fee, unit) : undefined;
      const s = sold.get(r.id);
      const asset = type === 'asset' ? { q: roundQty(parseDecimal(qty ?? '')), ...(s ? { cost: s.cost, ...(s.open ? { open: s.open } : {}) } : {}), at: undefined, ...(isCoinId(r.ref) ? coinSideOf(r.at!, placeOf(row), s?.openQ) : venue ? { at: venue.id } : {}), ...(deal?.fee ? { tfee: deal.fee, tkind: deal.kind } : {}) } : { at: undefined };
      const leg: Leg = { ...r, type: type === 'asset' ? 'wallet' : type, ...asset, amount: deal ? deal.net : toRials(plan.sent + (row === taker ? (row.side === 'to' ? gap : -gap) : 0), unit), forCategory, fee, feeType: fee ? rf.type : undefined };
      leg.tags = canTag({ type, side: r.side, forCategory }) && r.tags?.length ? r.tags : undefined;
      leg.note = r.note?.trim() || undefined;
      return leg;
    });
    const tags = [...new Set(legs.flatMap((l) => l.tags ?? []))];
    const { date, time } = when.commit();
    for (const r of used) if (r.type === 'asset') await readyAsset(r.ref);
    const input: Parameters<typeof saveEntry>[0] = {
      id: edit?.id,
      kind: 'combined',
      date,
      time,
      note: note.trim(),
      tags,
      meta: { form: 'combined', legs, fee: legacyFee?.fee, feeWalletId: legacyFee?.walletId },
    };
    const res = grouped ? await saveGroup(input, picks, edit) : await saveEntry(input);
    savedToast(res, edit ? t('tx.updated') : t('tx.saved'));
    onClose();
  });

  const del = async () => {
    if (!edit) return;
    const old = await deleteEntry(edit.id);
    onClose();
    if (old) toast({ text: t('tx.deleted'), action: { label: t('undo'), run: () => restoreEntry(old) } });
  };

  /** A group asks first: its SMS can stay, each on its own again. */
  const group = partsOf(edit).length;
  const split = async () => {
    const undo = await splitGroup(edit!);
    onClose();
    toast({ text: t('sms.grp.splitDone'), action: { label: t('undo'), run: undo } });
  };

  /** A row made from an SMS, short: whose account, when, how much. The pencil opens its fields. */
  const smsRow = (r: Row) => {
    const w = everyWallet.find((x) => x.id === r.ref);
    const p = picks.find((x) => x.part.id === r.sms)?.part;
    const plan = planOf(r);
    return (
      <div key={r.id} className={'cmb-row cmb-sms is-' + (r.side === 'from' ? 'out' : 'in')}>
        {w && <WalletMark w={w} size={36} />}
        <div className="cmb-sms-main">
          <p><b>{walletName(w, lang)}</b><b className="cmb-sms-sum"><span className="num">{formatMoney(toRials(plan.sent, unit), unit, lang)}</span></b></p>
          <small><MessageSquareText size={13} aria-hidden="true" /> {p ? `${formatJalali(p.date, lang, false, false)}${p.time ? ` · ${localDigits(p.time, lang)}` : ''}` : t('sms.grp.row')}{plan.fee ? ` · ${t('tx.fee')} ${formatMoney(toRials(plan.fee, unit), unit, lang)}` : ''}{r.note ? ` · ${r.note}` : ''}</small>
        </div>
        <div className="cmb-sms-acts">
          <button type="button" className="icon-btn is-quiet" onClick={() => update(r.id, { opened: true })} aria-label={t('sms.grp.edit')} title={t('sms.grp.edit')}><Pencil size={16} /></button>
          <button type="button" className="icon-btn is-quiet" onClick={() => remove(r.id)} aria-label={t('cmb.remove')} title={t('cmb.remove')}><X size={18} /></button>
        </div>
      </div>
    );
  };
  /** The account an SMS spoke of (not the other side of an SMS the user had already sorted): it stays an account, its money moved there. */
  const isSmsAccount = (r: Row) => r.type === 'wallet' && picks.some((x) => x.part.id === r.sms && r.side === (x.part.dir === 'out' ? 'from' : 'to'));
  const isShort = (r: Row) => isSmsAccount(r) && !r.opened && !['ref', 'value', 'fee'].some((k) => form.err(`${r.id}.${k}`));

  const section = (side: Leg['side']) => {
    const list = rows.filter((r) => r.side === side);
    const typeOptions =
      side === 'from'
        ? [
            { value: 'wallet' as const, label: t('cmb.typeWallet') },
            { value: 'person' as const, label: t('cmb.typePerson') },
            { value: 'category' as const, label: t('cmb.typeIncome') },
            { value: 'asset' as const, label: t('cmb.typeAsset') },
          ]
        : [
            { value: 'wallet' as const, label: t('cmb.typeWallet') },
            { value: 'person' as const, label: t('cmb.typePerson') },
            { value: 'category' as const, label: t('cmb.typeExpense') },
            { value: 'asset' as const, label: t('cmb.typeAsset') },
          ];
    return (
      <section className={'cmb-side is-' + side}>
        <div className="cmb-head">
          <h3>{side === 'from' ? t('cmb.from') : t('cmb.to')}</h3>
          <b className="num">{n(side === 'from' ? totalFrom : totalTo)}</b>
        </div>
        {list.map((r) => isShort(r) ? smsRow(r) : (
          <div key={r.id} className="cmb-row">
            <div className="cmb-row-top">
              {isSmsAccount(r) ? <span className="cmb-sms-tag"><MessageSquareText size={15} aria-hidden="true" /> {t('sms.fromSms')}</span> : <Segmented<RowType> label={t('cmb.typeWallet')} value={r.type} onChange={(v) => update(r.id, { type: v, auto: v === 'asset' ? undefined : r.auto, ref: '', at: undefined, forCategory: undefined, tags: undefined, fee: newFee(), qty: v === 'asset' ? '' : undefined, sum: v === 'asset' ? newSum() : undefined })} options={typeOptions} />}
              {(list.length > 1 || r.sms) && (
                <button type="button" className="icon-btn is-quiet" onClick={() => remove(r.id)} aria-label={t('cmb.remove')} title={t('cmb.remove')}>
                  <X size={18} />
                </button>
              )}
            </div>
            {r.type === 'wallet' && <WalletField wallets={wallets} value={r.ref} onChange={(v) => update(r.id, { ref: v })} label={t('cmb.typeWallet')} cash={cash} />}
            {r.type === 'person' && <PersonField people={people} value={r.ref} onChange={(v) => update(r.id, { ref: v })} />}
            {r.type === 'category' && (
              <CategoryField cats={cats} kind={side === 'from' ? 'income' : 'expense'} value={r.ref || undefined} onChange={(v) => update(r.id, { ref: v })} path={categoryPath(cats, r.ref, lang)} />
            )}
            {r.type !== 'asset' && <FieldError text={form.err(r.id + '.ref')} />}
            {r.type === 'asset' && (() => {
              const x = r.ref ? inv.get(r.ref) : undefined;
              const q = parseDecimal(r.qty ?? '');
              const have = x ? inv.have(r.ref, r.at ?? '', placeOf(r)) : 0;
              const deal = dealOf(r);
              const at = tradeOf(r);
              const live = x?.price ?? 0;
              const setSum = (v: TradeSum) => update(r.id, { sum: v });
              const s = side === 'from' && x && q > 0 && deal.net > 0 && (have === undefined || q <= have + 1e-9) ? inv.sale(x, q, deal.net, placeOf(r)) : undefined;
              const g = s ? deal.net - s.cost - s.open : 0;
              return (
                <>
                  <AssetField
                    inv={inv}
                    entries={others}
                    side={side === 'to' ? 'buy' : 'sell'}
                    value={r.ref}
                    onChange={(id) => update(r.id, { ref: id, at: undefined, ...(id !== r.ref ? { sum: newSum() } : {}) })}
                    at={r.at ?? ''}
                    onAt={(id) => update(r.id, { at: id })}
                    qty={r.qty ?? ''}
                    onQty={(v) => update(r.id, { qty: v })}
                    was={wasOf(r)}
                    size={22}
                    err={(k) => form.err(`${r.id}.${k === 'asset' ? 'ref' : k}`)}
                  />
                  <PriceFields sum={r.sum ?? newSum()} setSum={setSum} plan={deal} q={q} live={live} unitKey={x?.unit ?? 'unit'} side={at.side} error={form.err(r.id + '.value')} />
                  <TradeFeeField sum={r.sum ?? newSum()} setSum={setSum} plan={deal} at={at} q={q} live={live} error={form.err(r.id + '.fee')} />
                  {s && (
                    <p className={'hint ' + (g > 0 ? 'is-in' : g < 0 ? 'is-out' : '')}>
                      {t('as.costOfSold').replace('{v}', formatMoney(s.cost, unit, lang))} · {g >= 0 ? t('as.profit') : t('as.loss')}: {formatMoney(Math.abs(g), unit, lang)}
                    </p>
                  )}
                  {s && s.open > 0 && <p className="hint">{t('coin.costUnknown').replace('{q}', qtyText(s.openQ, x!.unit, t, lang))}</p>}
                </>
              );
            })()}
            {r.type !== 'asset' && <AmountInput value={r.value} onChange={(v) => update(r.id, { value: v, auto: undefined })} tone={side === 'from' ? 'expense' : undefined} label={t('tx.amount')} big={false} error={form.err(r.id + '.value')} />}
            {r.type === 'wallet' && side === 'from' && <CashLeft wallet={wallets.find((w) => w.id === r.ref && isVenue(w))} cash={cash.get(r.ref) ?? 0} needs={toRials(planOf(r).total, unit)} />}
            {diff !== 0 && (
              <button type="button" className="link-btn is-tiny" onClick={() => fillRest(r)}>{t('cmb.fill')}</button>
            )}
            {canFee(r) && <FeeField fee={r.fee} setFee={(p) => updateFee(r.id, p)} amount={r.value} date={when.date} sameBank={sameBank(r)} error={form.err(r.id + '.fee')} />}
            {side === 'to' && r.type === 'person' && (
              <div className="field">
                <span className="field-label">{t('cmb.forCategory')}</span>
                <div className="select-row">
                  <CategoryField cats={cats} kind="expense" value={r.forCategory} onChange={(v) => update(r.id, { forCategory: v })} path={categoryPath(cats, r.forCategory, lang)} />
                  {r.forCategory && (
                    <button type="button" className="icon-btn is-quiet" onClick={() => update(r.id, { forCategory: undefined })} aria-label={t('delete')}><X size={16} /></button>
                  )}
                </div>
              </div>
            )}
            {canTag(r) && <TagFields value={r.tags ?? []} onChange={(v) => update(r.id, { tags: v })} date={when.date} label={t('tag.rowLabel')} />}
            {/* This row's own note (a tester, 20 Dec): hidden until asked for. */}
            {r.note === undefined ? (
              <button type="button" className="link-btn is-tiny" onClick={() => update(r.id, { note: '' })}><Plus size={14} /> {t('cmb.addNote')}</button>
            ) : (
              <label className="field">
                <span className="field-label">{t('cmb.rowNote')}</span>
                <span className="select-row">
                  <input className="input" value={r.note} onChange={(e) => update(r.id, { note: e.target.value })} />
                  <button type="button" className="icon-btn is-quiet" onClick={() => update(r.id, { note: undefined })} aria-label={t('delete')} title={t('delete')}><X size={16} /></button>
                </span>
              </label>
            )}
          </div>
        ))}
        <button type="button" className="chip" onClick={() => setRows((rs) => [...rs, blank(side)])}><Plus size={16} /> {t('cmb.add')}</button>
      </section>
    );
  };

  const balanceState = useMemo(() => (diff === 0 && totalFrom > 0 ? 'ok' : 'off'), [diff, totalFrom]);

  return (
    <>
    <Sheet
      open={open}
      onClose={onClose}
      title={t('cmb.title')}
      full
      form={form}
      footer={
        <div className="cmb-foot">
          <div className={'cmb-balance is-' + balanceState}>
            <span>{t('cmb.totalFrom')} <b className="num">{n(totalFrom)}</b></span>
            <span>{t('cmb.totalTo')} <b className="num">{n(totalTo)}</b></span>
            <span>{balanceState === 'ok' ? t('cmb.balanced') : <>{t('cmb.diff')} <b className="num">{n(diff ? Math.max(1, Math.abs(diff)) : 0)}</b> <small>{unitName}</small></>}</span>
          </div>
          <div className="foot-row">
            {edit && (
              <button type="button" className="btn-ghost is-danger" onClick={() => (group > 1 ? setAsking(true) : del())} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
            )}
            <button type="button" className="btn-primary is-block" onClick={submit}>{t('save')}</button>
          </div>
        </div>
      }
    >
      {!edit && <KindPicker value="combined" onPick={onKind} />}
      <SmsKindRow entry={edit} onKind={onSmsKind} />
      {(!edit?.src || partsOf(edit).length > 0) && (
        <div className="act-list sms-grp">
          <ActRow
            icon={<MessageSquareText size={20} />}
            label={picks.length ? t('sms.grp.picked').replace('{n}', formatNumber(picks.length, lang)) : t('sms.grp.pick')}
            sub={picks.length ? undefined : all.length ? t('sms.grp.ready').replace('{n}', formatNumber(all.length, lang)) : t('sms.grp.none')}
            off={!all.length}
            end={picks.length ? <span className="sms-grp-end">{t('sms.grp.change')}</span> : undefined}
            onClick={() => setPicking(true)}
          />
        </div>
      )}
      <SmsSource entry={edit} parts={picks.map((x) => x.part)} />
      <WhenField when={when} />
      {section('from')}
      {section('to')}

      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={t('tx.notePh')} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Sheet>
    <SmsPicker open={open && picking} list={all} value={picks} onClose={() => setPicking(false)} onPick={(next) => { takePicks(next); setPicking(false); }} />
    <ConfirmPopup
      open={open && asking}
      onClose={() => setAsking(false)}
      title={t('sms.grp.delTitle').replace('{n}', formatNumber(group, lang))}
      text={t('sms.grp.delText')}
      yes={[{ label: t('sms.grp.split'), run: split, safe: true }, { label: t('sms.grp.delAll'), run: del }]}
    />
    </>
  );
}
