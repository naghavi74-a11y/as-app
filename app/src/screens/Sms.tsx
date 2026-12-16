import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Ban, CheckCircle2, ClipboardPaste, Copy, MessageSquareText, Radio, Smartphone, Sparkles, TriangleAlert } from 'lucide-react';
import { WalletChips } from '../components/Inputs';
import { TxRow, type Lookups } from '../components/TxRow';
import { SubScreen, useToast } from '../components/ui';
import { db, type Entry } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { formatNumber, fromRials, toRials } from '../lib/money';
import { useSettings } from '../lib/settings';
import { splitSms, type ParsedSms } from '../lib/sms';
import { smsTodo } from '../lib/sms-record';
import { autoStatus, importRecent, isAndroidApp, openAppSettings, onSmsChanged, turnOn } from '../lib/sms-native';
import { confirmReview, ingest, processOne, setReview, smsId } from '../lib/sms-pipeline';
import type { SmsRecord } from '../lib/db';
import { useCategories, usePeople, useWallets } from '../lib/store';

/** Entries recorded from SMS that still wait for their details (live). */
export const useSmsTodo = () => useLiveQuery(() => smsTodo(), []) ?? [];

/** Saved SMS with this status, newest first (live). */
export const useSmsList = (status: SmsRecord['status'] | SmsRecord['status'][]) =>
  useLiveQuery(() => db.smsInbox.where('status').anyOf(Array.isArray(status) ? status : [status]).reverse().sortBy('at'), [String(status)]) ?? [];

/** Home card: how many SMS transactions wait for details. */
/** Android app: whether automatic reading is on, and the SMS that wait for an account (live). */
export function useAutoSms() {
  const [state, setState] = useState({ on: false, permission: false, restricted: false });
  useEffect(() => {
    if (!isAndroidApp()) return;
    const load = () => autoStatus().then(setState);
    load();
    const off = onSmsChanged(load);
    document.addEventListener('visibilitychange', load);
    return () => {
      off();
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  return state;
}

export function SmsHomeCard({ onOpen }: { onOpen: () => void }) {
  const { t, lang } = useSettings();
  const todo = useSmsTodo();
  const auto = useAutoSms();
  const review = useSmsList('review');
  if (isAndroidApp() && !auto.on)
    return (
      <button type="button" className="card sms-card" onClick={onOpen}>
        <Radio size={20} />
        <span>{t('sms.autoPrompt')}</span>
      </button>
    );
  const n = todo.length + review.length;
  if (!n) return null;
  return (
    <button type="button" className="card sms-card" onClick={onOpen}>
      <MessageSquareText size={20} />
      <span>{t('sms.homeCard').replace('{n}', formatNumber(n, lang))}</span>
    </button>
  );
}

/** Shared SMS already recorded in this visit (so going back to the screen doesn't record it again). */
const handledShare = new Set<string>();

interface Item {
  key: number;
  text: string;
  rec?: SmsRecord;
}

export function SmsScreen({ onBack, onOpenEntry, incoming }: { onBack: () => void; onOpenEntry: (e: Entry) => void; incoming?: string }) {
  const { t, lang, unit } = useSettings();
  const wallets = useWallets();
  const cats = useCategories();
  const people = usePeople(true);
  const todo = useSmsTodo();
  const toast = useToast();
  const [text, setText] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const auto = useAutoSms();
  const android = isAndroidApp();
  const banks = wallets.filter((w) => w.type === 'bank');
  const look: Lookups = useMemo(
    () => ({ cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(people.map((p) => [p.id, p])) }),
    [cats, wallets, people],
  );
  /** An amount with its sign kept in place in right-to-left text. */
  const money = (r: number, sign?: '+' | '−') => (
    <span className="sms-amt"><bdi className="num" dir="ltr">{sign ?? (r < 0 ? '−' : '')}{formatMoney(Math.abs(r), unit, lang)}</bdi> <small>{unitLabel(unit, lang)}</small></span>
  );
  /** A text with {name} places filled by elements. */
  const fill = (tpl: string, parts: Record<string, ReactNode>) =>
    tpl.split(/(\{\w+\})/).map((x, k) => <Fragment key={k}>{/^\{\w+\}$/.test(x) ? parts[x.slice(1, -1)] : x}</Fragment>);

  const run = async (all: string) => {
    setBusy(true);
    const out: Item[] = [];
    for (const text of splitSms(all)) {
      // Pasted SMS go through the same steps as the ones the phone reads (codes and adverts set aside, AI if needed).
      await ingest([{ from: '', body: text, at: Date.now() }]);
      const saved = await db.smsInbox.get(smsId('', text));
      const rec = saved && (saved.status === 'new' || saved.status === 'wait' || saved.status === 'rejected' || saved.status === 'ignored') ? await processOne({ ...saved, status: 'new' }) : saved;
      out.push({ key: out.length, text, rec });
    }
    setItems(out);
    if (out.length && out.every((i) => i.rec?.status === 'recorded' || i.rec?.status === 'ignored')) setText('');
    setBusy(false);
  };

  // An SMS handed to the app by an automation (e.g. an iPhone Shortcut): record it at once (only once).
  useEffect(() => {
    if (!incoming || handledShare.has(incoming)) return;
    handledShare.add(incoming);
    run(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  /** Makes the account's balance in A&S equal the bank's at this SMS, by changing its opening balance. */
  const fixBalance = async (r: SmsRecord) => {
    if (r.balanceDiff === undefined || !r.entryId) return;
    const e = await db.entries.get(r.entryId);
    const walletId = e?.meta.form === 'simple' ? e.meta.walletId : undefined;
    const w = walletId ? await db.wallets.get(walletId) : undefined;
    if (!w) return;
    await db.wallets.update(w.id, { initialBalance: (w.initialBalance || 0) - r.balanceDiff });
    await db.smsInbox.update(r.id, { balanceDiff: undefined });
    setItems((list) => list.map((x) => (x.rec?.id === r.id ? { ...x, rec: { ...x.rec, balanceDiff: undefined } } : x)));
    toast(t('sms.fixedBalance'));
  };

  const [denied, setDenied] = useState(false);
  const enableAuto = async () => {
    if (!(await turnOn())) {
      setDenied(true);
      toast(t('sms.autoDenied'));
    }
  };
  const importOld = async () => {
    setBusy(true);
    const n = await importRecent(30);
    setBusy(false);
    toast(t('sms.imported').replace('{n}', formatNumber(n, lang)));
  };
  const review = useSmsList('review');
  const setAside = useSmsList(['ignored', 'rejected']).slice(0, 30);
  const waitAi = useSmsList('wait');
  const catLabel = (r: SmsRecord) => t((r.status === 'rejected' ? 'sms.cat.rejected' : `sms.cat.${r.category ?? 'other'}`) as never);

  const pasteClipboard = async () => {
    try {
      const s = await navigator.clipboard.readText();
      if (s) setText((old) => (old.trim() ? old.trim() + '\n\n' : '') + s.trim());
    } catch {
      /* not allowed: the user pastes by hand */
    }
  };

  const openSaved = async (id: string) => {
    const e = await db.entries.get(id);
    if (e) onOpenEntry(e);
  };

  return (
    <SubScreen title={t('sms.title')} onBack={onBack}>
      {!android && (
        <section className="card">
          <h2><Smartphone size={18} /> {t('sms.fasterTitle')}</h2>
          <p className="muted small">{t('sms.fasterText')}</p>
        </section>
      )}

      {android && (
        <section className="card">
          <h2><Radio size={18} /> {t('sms.autoTitle')}</h2>
          {auto.on ? (
            <>
              <p className="small is-in">{t('sms.autoOn')}</p>
              <button type="button" className="link-btn" disabled={busy} onClick={importOld}>{t('sms.import30')}</button>
            </>
          ) : (
            <>
              <p className="muted small">{t('sms.autoText')}</p>
              <button type="button" className="btn-primary is-block" onClick={enableAuto}>{t('sms.autoTurnOn')}</button>
              {(auto.restricted || denied) && (
                <div className="sms-restricted">
                  <p className="small"><b>{t('sms.restrictedTitle')}</b></p>
                  <ol className="small">
                    <li>{t('sms.restricted1')}</li>
                    <li>{t('sms.restricted2')}</li>
                    <li>{t('sms.restricted3')}</li>
                    <li>{t('sms.restricted4')}</li>
                  </ol>
                  <button type="button" className="btn-ghost is-block" onClick={openAppSettings}>{t('sms.openSettings')}</button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {review.length > 0 && (
        <section className="card sms-results">
          <h2>{t('sms.reviewTitle')}</h2>
          <p className="muted small">{t('sms.reviewHint')}</p>
          {review.map((r) => <ReviewItem key={r.id} r={r} banks={banks} />)}
        </section>
      )}
      {waitAi.length > 0 && <p className="muted small">{t('sms.wait')}: {formatNumber(waitAi.length, lang)}</p>}

      {/* Paste box: kept for now (Shahab, 15 Dec); later only in the iPhone version. Android reads SMS by itself. */}
      <section className="card">
        <label className="field">
          <span className="field-label">{t('sms.pasteLabel')}</span>
          <textarea className="input sms-input" dir="rtl" rows={6} value={text} placeholder={t('sms.pastePh')} onChange={(e) => setText(e.target.value)} />
        </label>
        <p className="muted small">{t('sms.pasteHint')}</p>
        {!banks.length && <p className="form-error">{t('sms.noBank')}</p>}
        <div className="foot-row">
          <button type="button" className="btn-ghost" onClick={pasteClipboard}><ClipboardPaste size={18} /> {t('sms.fromClipboard')}</button>
          <button type="button" className="btn-primary is-block" disabled={!text.trim() || busy || !banks.length} onClick={() => run(text)}>{t('sms.record')}</button>
        </div>
      </section>

      {items.length > 0 && (
        <section className="card sms-results" aria-live="polite">
          {items.map((i) => {
            const r = i.rec;
            const p = r?.parsed;
            return (
              <div key={i.key} className="sms-result">
                {!r || r.status === 'ignored' || r.status === 'rejected' ? (
                  <p className="muted"><TriangleAlert size={16} /> {r ? catLabel(r) : t('sms.notTx')} <small className="sms-snippet">{i.text.slice(0, 60)}</small></p>
                ) : (
                  <>
                    <div className="sms-line">
                      {p && <b className={p.dir === 'out' ? 'is-out' : 'is-in'}>{money(p.amount, p.dir === 'out' ? '−' : '+')}</b>}
                      {r.status === 'recorded' && r.entryId && (
                        <button type="button" className="link-btn" onClick={() => openSaved(r.entryId!)}>
                          {r.why === 'already recorded' ? <><Copy size={14} /> {t('sms.duplicate')}</> : <><CheckCircle2 size={16} /> {t(p?.dir === 'in' ? 'sms.saved.income' : 'sms.saved.expense')}</>}
                        </button>
                      )}
                      {r.status === 'review' && <span className="muted small">{t('sms.toReview')}</span>}
                      {r.status === 'wait' && <span className="muted small">{t('sms.wait')}</span>}
                    </div>
                    {r.status === 'recorded' && r.balanceDiff !== undefined && p?.balance !== undefined && (
                      <p className="small sms-diff">
                        <TriangleAlert size={14} /> <span>{fill(t('sms.balanceDiff'), { bank: money(p.balance), app: money(p.balance + r.balanceDiff) })}</span>
                        <button type="button" className="link-btn" onClick={() => fixBalance(r)}>{t('sms.fixBalance')}</button>
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <h2>{t('sms.todoTitle')}</h2>
        {todo.length ? (
          <>
            <p className="muted small">{t('sms.todoHint')}</p>
            <ul className="tx-list">{todo.map((e) => <TxRow key={e.id} entry={e} look={look} onOpen={onOpenEntry} showDate />)}</ul>
          </>
        ) : (
          <p className="muted small">{t('sms.todoEmpty')}</p>
        )}
      </section>

      {setAside.length > 0 && (
        <details className="card sms-aside">
          <summary><Ban size={16} /> {t('sms.ignoredTitle')} ({formatNumber(setAside.length, lang)})</summary>
          <p className="muted small">{t('sms.ignoredHint')}</p>
          <ul className="list">
            {setAside.map((r) => (
              <li key={r.id} className="sms-result">
                <small className="muted">{catLabel(r)}</small>
                <small className="sms-snippet">{r.body.slice(0, 90)}</small>
                <button type="button" className="link-btn" onClick={() => setReview(r.id, true)}>{t('sms.isTx')}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </SubScreen>
  );
}

/** One SMS under review: amount, in / out and account can be fixed, then recorded or rejected. */
function ReviewItem({ r, banks }: { r: SmsRecord; banks: import('../lib/db').Wallet[] }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  // Shown and typed in the user's unit (toman by default); stored in rials.
  const [amount, setAmount] = useState(r.parsed?.amount ? String(fromRials(r.parsed.amount, unit)) : '');
  const [dir, setDir] = useState<'out' | 'in'>(r.parsed?.dir ?? 'out');
  const [busy, setBusy] = useState(false);
  const ok = Number(amount) > 0;
  const save = async (walletId: string) => {
    if (!ok) return toast(t('sms.amount'));
    setBusy(true);
    const p: ParsedSms = { ...(r.parsed ?? { raw: r.body }), raw: r.body, amount: toRials(Number(amount), unit), dir } as ParsedSms;
    await confirmReview(r.id, p, walletId);
    setBusy(false);
  };
  const why = r.why === 'needWallet' ? t('sms.why.needWallet') : t('sms.why.unsure');
  return (
    <div className="sms-result sms-review">
      <small className="muted">{r.by === 'ai' && <><Sparkles size={12} /> {t('sms.byAi')} · </>}{why}</small>
      <small className="sms-snippet">{r.body.slice(0, 160)}</small>
      <div className="foot-row">
        <input className="input num-input" dir="ltr" inputMode="numeric" aria-label={t('sms.amount')} placeholder={unitLabel(unit, lang)} value={amount ? formatNumber(Number(amount), lang) : ''} onChange={(e) => setAmount(e.target.value.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/\D/g, ''))} />
        <div className="segmented is-toned" role="group">
          <button type="button" className={dir === 'out' ? 'is-on tone-expense' : ''} onClick={() => setDir('out')}>{t('sms.out')}</button>
          <button type="button" className={dir === 'in' ? 'is-on tone-income' : ''} onClick={() => setDir('in')}>{t('sms.in')}</button>
        </div>
      </div>
      <span className="field-label">{t('sms.pickWallet')}</span>
      <WalletChips wallets={banks} value="" onChange={(id) => !busy && save(id)} label={t('sms.pickWallet')} />
      <button type="button" className="link-btn" onClick={() => setReview(r.id, false)}><Ban size={14} /> {t('sms.reject')}</button>
    </div>
  );
}
