import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { Entry, Leg } from '../lib/db';
import { newId } from '../lib/db';
import { formatNumber, fromRials, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { categoryPath, deleteEntry, restoreEntry, saveEntry, useCategories, usePeople, useWallets } from '../lib/store';
import { AmountInput, CategoryField, PersonField, WalletSelect } from './Inputs';
import { FeeField, useWhen, WhenField } from './When';
import { loadFee, newFee, type FeeState } from '../lib/bank-fees';
import { TagFields } from './TagFields';
import { Segmented, Sheet, useSavedToast, useToast } from './ui';

/** A leg as edited on screen: amount (and a source account's bank fee) in the display unit (Toman or Rial). */
type Row = Omit<Leg, 'amount' | 'fee' | 'feeType'> & { value: number; fee: FeeState };

const blank = (side: Leg['side'], type: Leg['type'] = 'wallet'): Row => ({ id: newId(), side, type, ref: '', value: 0, fee: newFee() });
/** Rows that are income or expense can carry their own project / event / member. */
const canTag = (l: Pick<Leg, 'type' | 'side' | 'forCategory'>) => l.type === 'category' || (l.type === 'person' && l.side === 'to' && !!l.forCategory);
/** Each source account can carry its own bank fee (0.6.2). */
const canFee = (l: Pick<Leg, 'type' | 'side'>) => l.type === 'wallet' && l.side === 'from';

/**
 * One operation with many sources and many destinations, e.g. a 100M purchase paid from three accounts to two sellers.
 * Saved only when the sources and destinations add up to exactly the same total.
 */
export function CombinedSheet({ open, edit, onClose }: { open: boolean; edit?: Entry; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const savedToast = useSavedToast();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople();
  const [rows, setRows] = useState<Row[]>([]);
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
      const loaded: Row[] = edit.meta.legs.map(({ amount, fee: lf, feeType, ...l }) => ({
        ...l,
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
      setRows([blank('from'), blank('from'), blank('to', 'person')]);
      setLegacyFee(undefined);
      when.reset();
      setNote('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, edit, unit]);

  const sum = (side: Leg['side']) => rows.filter((r) => r.side === side).reduce((s, r) => s + (r.value || 0), 0);
  const totalFrom = sum('from');
  const totalTo = sum('to');
  const diff = totalFrom - totalTo;

  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const updateFee = (id: string, patch: Partial<FeeState>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, fee: { ...r.fee, ...patch } } : r)));
  const remove = (id: string) => setRows((rs) => rs.filter((r) => r.id !== id));
  const fillRest = (r: Row) => {
    const other = r.side === 'from' ? totalTo - (totalFrom - r.value) : totalFrom - (totalTo - r.value);
    if (other > 0) update(r.id, { value: other });
  };

  const submit = async () => {
    const used = rows.filter((r) => r.value > 0);
    if (!used.some((r) => r.side === 'from') || !used.some((r) => r.side === 'to')) return setError(t('cmb.needLegs'));
    if (used.some((r) => !r.ref)) return setError(t('cmb.needRef'));
    if (diff !== 0) return setError(t('cmb.needBalance'));
    if (used.some((r) => canFee(r) && r.fee.on && !r.fee.value)) return setError(t('fee.need'));
    const legs: Leg[] = used.map(({ value, fee: rf, ...r }) => {
      const forCategory = r.type === 'person' ? r.forCategory : undefined;
      const fee = canFee(r) && rf.on && rf.value ? toRials(rf.value, unit) : undefined;
      const leg: Leg = { ...r, amount: toRials(value, unit), forCategory, fee, feeType: fee ? rf.type : undefined };
      leg.tags = canTag(leg) && r.tags?.length ? r.tags : undefined;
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
          ]
        : [
            { value: 'wallet' as const, label: t('cmb.typeWallet') },
            { value: 'person' as const, label: t('cmb.typePerson') },
            { value: 'category' as const, label: t('cmb.typeExpense') },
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
              <Segmented<Leg['type']> label={t('cmb.typeWallet')} value={r.type} onChange={(v) => update(r.id, { type: v, ref: '', forCategory: undefined, tags: undefined, fee: newFee() })} options={typeOptions} />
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
            <AmountInput value={r.value} onChange={(v) => update(r.id, { value: v })} tone={side === 'from' ? 'expense' : undefined} label={t('tx.amount')} big={false} />
            {diff !== 0 && (
              <button type="button" className="link-btn is-tiny" onClick={() => fillRest(r)}>{t('cmb.fill')}</button>
            )}
            {canFee(r) && <FeeField fee={r.fee} setFee={(p) => updateFee(r.id, p)} amount={r.value} />}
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
                  <input className="input" value={r.note} autoFocus={!r.note} onChange={(e) => update(r.id, { note: e.target.value })} />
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
      <WhenField when={when} />
      {section('from')}
      {section('to')}

      <label className="field">
        <span className="field-label">{t('tx.note')} <small>({t('optional')})</small></span>
        <input className="input" value={note} placeholder={t('tx.notePh')} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}
