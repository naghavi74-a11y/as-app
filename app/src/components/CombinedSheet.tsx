import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { Entry, Leg } from '../lib/db';
import { newId } from '../lib/db';
import { formatNumber, fromRials, parseDecimal, toRials } from '../lib/money';
import { assetCost, assetQty, costOf, roundQty } from '../lib/assets';
import { formatMoney } from '../lib/format';
import { accountTotals } from '../lib/ledger';
import { AddAssetSheet, QtyInput, qtyText } from '../screens/Assets';
import { WalletMark } from './Bank';
import { useSettings } from '../lib/settings';
import { categoryPath, deleteEntry, restoreEntry, saveEntry, useCategories, useEntries, usePeople, useWallets, walletName } from '../lib/store';
import { AmountInput, CategoryField, PersonField, WalletSelect } from './Inputs';
import { FeeField, useWhen, WhenField } from './When';
import { feePlan, loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { TagFields } from './TagFields';
import { KindPicker, type AddKind } from './KindPicker';
import { Segmented, Sheet, useSavedToast, useToast } from './ui';

/** A leg as edited on screen: amount (and a source account's bank fee) in the display unit (Toman or Rial). */
/** 'asset' (0.10.2, Ali): an asset bought (destination) or sold (source); saved as a wallet leg with a quantity. */
type RowType = Leg['type'] | 'asset';
type Row = Omit<Leg, 'amount' | 'fee' | 'feeType' | 'type' | 'q' | 'cost'> & { type: RowType; value: number; fee: FeeState; qty?: string };

const blank = (side: Leg['side'], type: RowType = 'wallet', ref = ''): Row => ({ id: newId(), side, type, ref, value: 0, fee: newFee(), ...(type === 'asset' ? { qty: '' } : {}) });
/** Rows that are income or expense can carry their own project / event / member. */
const canTag = (l: { type: RowType; side: Leg['side']; forCategory?: string }) => l.type === 'category' || (l.type === 'person' && l.side === 'to' && !!l.forCategory);
/** Each source account can carry its own bank fee (0.6.2). */
const canFee = (l: { type: RowType; side: Leg['side'] }) => l.type === 'wallet' && l.side === 'from';

/**
 * One operation with many sources and many destinations, e.g. a 100M purchase paid from three accounts to two sellers.
 * Saved only when the sources and destinations add up to exactly the same total.
 */
/** Opened from the Investment form: start with money → asset (buy) or asset → money (sell). */
export interface CombinedStart { mode: 'buy' | 'sell'; assetId?: string }

export function CombinedSheet({ open, edit, start, onClose, onKind }: { open: boolean; edit?: Entry; start?: CombinedStart; onClose: () => void; onKind: (k: AddKind) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople();
  const entries = useEntries();
  const [rows, setRows] = useState<Row[]>([]);
  const [addingFor, setAddingFor] = useState<string | null>(null);
  /** A fee from before 0.6.2 that was paid from an account that is not one of the sources: kept as it was. */
  const [legacyFee, setLegacyFee] = useState<{ fee: number; walletId: string } | undefined>();
  const when = useWhen();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (edit && edit.meta.form === 'combined') {
      // Entries from 0.5.0 had labels for the whole entry: give them to each row that can carry one.
      const old = !edit.meta.legs.some((l) => l.tags?.length) ? edit.tags : undefined;
      const loaded: Row[] = edit.meta.legs.map(({ amount, fee: lf, feeType, q, cost: _c, ...l }) => ({
        ...l,
        ...(q ? { type: 'asset' as const, qty: String(q) } : {}),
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
  const totals = useMemo(() => accountTotals(others), [others]);
  const assets = wallets.filter((w) => w.type === 'asset' && w.asset);
  const holding = (id: string) => {
    const w = assets.find((x) => x.id === id);
    return w ? { qty: assetQty(w, others), cost: assetCost(w, totals), unit: w.asset!.unit } : { qty: 0, cost: 0, unit: 'unit' };
  };

  // A source account's amount may already hold its bank fee (0.11.4): the two sides add up by the money sent.
  const planOf = (r: Row) => feePlan(canFee(r) ? r.fee : newFee(), r.value || 0, unit, when.date);
  const sum = (side: Leg['side']) => rows.filter((r) => r.side === side).reduce((s, r) => s + planOf(r).sent, 0);
  const totalFrom = sum('from');
  const totalTo = sum('to');
  const diff = totalFrom - totalTo;

  /** One destination, and it is an account in the same bank as this source. */
  const sameBank = (r: Row) => {
    const to = rows.filter((x) => x.side === 'to');
    const bank = (id: string) => wallets.find((w) => w.id === id)?.bankCode;
    return to.length === 1 && to[0].type === 'wallet' && !!bank(r.ref) && bank(r.ref) === bank(to[0].ref);
  };

  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const updateFee = (id: string, patch: Partial<FeeState>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, fee: { ...r.fee, ...patch } } : r)));
  const remove = (id: string) => setRows((rs) => rs.filter((r) => r.id !== id));
  const fillRest = (r: Row) => {
    const other = r.side === 'from' ? totalTo - (totalFrom - planOf(r).sent) : totalFrom - (totalTo - r.value);
    // The rest is the money itself: a fee goes on top of it.
    if (other > 0) update(r.id, { value: other, ...(r.fee.on ? { fee: { ...r.fee, inside: false } } : {}) });
  };

  const submit = async () => {
    const used = rows.filter((r) => r.value > 0);
    if (!used.some((r) => r.side === 'from') || !used.some((r) => r.side === 'to')) return setError(t('cmb.needLegs'));
    if (used.some((r) => !r.ref)) return setError(t('cmb.needRef'));
    if (diff !== 0) return setError(t('cmb.needBalance'));
    if (used.some((r) => canFee(r) && r.fee.on && !planOf(r).fee)) return setError(t('fee.need'));
    if (used.some((r) => planOf(r).sent <= 0)) return setError(t('fee.tooBig'));
    // Asset rows: a quantity; a sale no more than is held, at the average cost (several sales of one asset in turn).
    const left = new Map<string, { qty: number; cost: number }>();
    const sold = new Map<string, number>();
    for (const r of used.filter((x) => x.type === 'asset')) {
      const q = parseDecimal(r.qty ?? '');
      if (!(q > 0)) return setError(t('as.needQty'));
      if (r.side === 'from') {
        const h = left.get(r.ref) ?? holding(r.ref);
        if (q > h.qty + 1e-9) return setError(t('as.tooMuch').replace('{q}', qtyText(h.qty, holding(r.ref).unit, t, lang)));
        const c = costOf(q, h.qty, h.cost);
        sold.set(r.id, c);
        left.set(r.ref, { qty: h.qty - q, cost: h.cost - c });
      }
    }
    const legs: Leg[] = used.map((row) => {
      const { value: _v, fee: rf, qty, type, ...r } = row;
      const plan = planOf(row);
      const forCategory = type === 'person' ? r.forCategory : undefined;
      const fee = canFee({ type, side: r.side }) && rf.on ? toRials(plan.fee, unit) : undefined;
      const asset = type === 'asset' ? { q: roundQty(parseDecimal(qty ?? '')), ...(r.side === 'from' ? { cost: sold.get(r.id) ?? 0 } : {}) } : {};
      const leg: Leg = { ...r, type: type === 'asset' ? 'wallet' : type, ...asset, amount: toRials(plan.sent, unit), forCategory, fee, feeType: fee ? rf.type : undefined };
      leg.tags = canTag({ type, side: r.side, forCategory }) && r.tags?.length ? r.tags : undefined;
      leg.note = r.note?.trim() || undefined;
      return leg;
    });
    const tags = [...new Set(legs.flatMap((l) => l.tags ?? []))];
    const { date, time } = when.commit();
    const res = await saveEntry({
      id: edit?.id,
      kind: 'combined',
      date,
      time,
      note: note.trim(),
      tags,
      meta: { form: 'combined', legs, fee: legacyFee?.fee, feeWalletId: legacyFee?.walletId },
    });
    savedToast(res, edit ? t('tx.updated') : t('tx.saved'));
    onClose();
  };

  const del = async () => {
    if (!edit) return;
    const old = await deleteEntry(edit.id);
    onClose();
    if (old) toast({ text: t('tx.deleted'), action: { label: t('undo'), run: () => restoreEntry(old) } });
  };

  const n = (v: number) => formatNumber(v, lang);
  const unitName = t(unit === 'toman' ? 'unit.toman' : 'unit.rial');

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
        {list.map((r) => (
          <div key={r.id} className="cmb-row">
            <div className="cmb-row-top">
              <Segmented<RowType> label={t('cmb.typeWallet')} value={r.type} onChange={(v) => update(r.id, { type: v, ref: '', forCategory: undefined, tags: undefined, fee: newFee(), qty: v === 'asset' ? '' : undefined })} options={typeOptions} />
              {list.length > 1 && (
                <button type="button" className="icon-btn is-quiet" onClick={() => remove(r.id)} aria-label={t('cmb.remove')} title={t('cmb.remove')}>
                  <X size={18} />
                </button>
              )}
            </div>
            {r.type === 'wallet' && <WalletSelect wallets={wallets} value={r.ref} onChange={(v) => update(r.id, { ref: v })} />}
            {r.type === 'person' && <PersonField people={people} value={r.ref} onChange={(v) => update(r.id, { ref: v })} />}
            {r.type === 'category' && (
              <CategoryField cats={cats} kind={side === 'from' ? 'income' : 'expense'} value={r.ref || undefined} onChange={(v) => update(r.id, { ref: v })} path={categoryPath(cats, r.ref, lang)} />
            )}
            {r.type === 'asset' && (() => {
              const h = holding(r.ref);
              const pick = side === 'from' ? assets.filter((w) => holding(w.id).qty > 0 || w.id === r.ref) : assets;
              const q = parseDecimal(r.qty ?? '');
              const c = side === 'from' && r.ref && q > 0 && q <= h.qty + 1e-9 ? costOf(q, h.qty, h.cost) : 0;
              const g = c && r.value ? toRials(r.value, unit) - c : 0;
              return (
                <>
                  <div className="chips" role="radiogroup" aria-label={t('as.whichAsset')}>
                    {pick.map((w) => (
                      <button key={w.id} type="button" role="radio" aria-checked={r.ref === w.id} className={'chip is-select has-mark' + (r.ref === w.id ? ' is-on' : '')} onClick={() => update(r.id, { ref: w.id })}>
                        <WalletMark w={w} size={22} />
                        {walletName(w, lang)}
                      </button>
                    ))}
                    {side === 'to' && <button type="button" className="chip" onClick={() => setAddingFor(r.id)}><Plus size={16} /> {t('as.newAsset')}</button>}
                  </div>
                  {!pick.length && <p className="hint">{t(side === 'from' ? 'inv.nothingToSell' : 'inv.noAssets')}</p>}
                  {r.ref && <QtyInput value={r.qty ?? ''} onChange={(v) => update(r.id, { qty: v })} label={t('as.qty')} unit={h.unit} max={side === 'from' ? h.qty : undefined} />}
                  {c > 0 && r.value > 0 && (
                    <p className={'hint ' + (g > 0 ? 'is-in' : g < 0 ? 'is-out' : '')}>
                      {t('as.costOfSold').replace('{v}', formatMoney(c, unit, lang))} · {g >= 0 ? t('as.profit') : t('as.loss')}: {formatMoney(Math.abs(g), unit, lang)}
                    </p>
                  )}
                </>
              );
            })()}
            <AmountInput value={r.value} onChange={(v) => update(r.id, { value: v })} tone={side === 'from' && r.type !== 'asset' ? 'expense' : undefined} label={r.type === 'asset' ? t(side === 'to' ? 'as.paid' : 'as.received') : t('tx.amount')} big={false} />
            {diff !== 0 && (
              <button type="button" className="link-btn is-tiny" onClick={() => fillRest(r)}>{t('cmb.fill')}</button>
            )}
            {canFee(r) && <FeeField fee={r.fee} setFee={(p) => updateFee(r.id, p)} amount={r.value} date={when.date} sameBank={sameBank(r)} />}
            {side === 'to' && r.type === 'person' && (
              <div className="field">
                <span className="field-label">{t('cmb.forCategory')}</span>
                <div className="select-row">
                  <CategoryField cats={cats} kind="expense" value={r.forCategory} onChange={(v) => update(r.id, { forCategory: v })} path={categoryPath(cats, r.forCategory, lang)} />
                  {r.forCategory && (
                    <button type="button" className="icon-btn is-quiet" onClick={() => update(r.id, { forCategory: undefined })} aria-label={t('delete')}><X size={16} /></button>
                  )}
                </div>
                <p className="hint">{t('cmb.forHint')}</p>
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
    <Sheet
      open={open}
      onClose={onClose}
      title={t('cmb.title')}
      full
      footer={
        <div className="cmb-foot">
          <div className={'cmb-balance is-' + balanceState}>
            <span>{t('cmb.totalFrom')} <b className="num">{n(totalFrom)}</b></span>
            <span>{t('cmb.totalTo')} <b className="num">{n(totalTo)}</b></span>
            <span>{balanceState === 'ok' ? t('cmb.balanced') : <>{t('cmb.diff')} <b className="num">{n(Math.abs(diff))}</b> <small>{unitName}</small></>}</span>
          </div>
          <div className="foot-row">
            {edit && (
              <button type="button" className="btn-ghost is-danger" onClick={del} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
            )}
            <button type="button" className="btn-primary is-block" onClick={submit} disabled={balanceState !== 'ok'}>{t('save')}</button>
          </div>
        </div>
      }
    >
      {!edit && <KindPicker value="combined" onPick={onKind} />}
      <WhenField when={when} />
      {section('from')}
      {section('to')}

      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={t('tx.notePh')} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <AddAssetSheet open={addingFor !== null} onClose={() => setAddingFor(null)} onAdded={(id) => { if (addingFor) update(addingFor, { ref: id }); setError(''); }} pickOnly />
    </Sheet>
  );
}
