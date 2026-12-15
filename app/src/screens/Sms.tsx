import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, ClipboardPaste, Copy, MessageSquareText, Radio, Smartphone, TriangleAlert } from 'lucide-react';
import { WalletChips } from '../components/Inputs';
import { TxRow, type Lookups } from '../components/TxRow';
import { SubScreen, useToast } from '../components/ui';
import { db, type Entry } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { formatNumber } from '../lib/money';
import { useSettings } from '../lib/settings';
import { parseSms, splitSms, type ParsedSms } from '../lib/sms';
import { recordSms, smsTodo, type SmsResult } from '../lib/sms-record';
import { autoStatus, importRecent, isAndroidApp, openAppSettings, onSmsChanged, setUnassigned, turnOn, unassigned } from '../lib/sms-native';
import { useCategories, usePeople, useWallets } from '../lib/store';

/** Entries recorded from SMS that still wait for their details (live). */
export const useSmsTodo = () => useLiveQuery(() => smsTodo(), []) ?? [];

/** Home card: how many SMS transactions wait for details. */
/** Android app: whether automatic reading is on, and the SMS that wait for an account (live). */
export function useAutoSms() {
  const [state, setState] = useState({ on: false, permission: false, restricted: false, waiting: [] as string[] });
  useEffect(() => {
    if (!isAndroidApp()) return;
    const load = () => autoStatus().then((s) => setState({ ...s, waiting: unassigned() }));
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
  if (isAndroidApp() && !auto.on)
    return (
      <button type="button" className="card sms-card" onClick={onOpen}>
        <Radio size={20} />
        <span>{t('sms.autoPrompt')}</span>
      </button>
    );
  const n = todo.length + auto.waiting.length;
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
  p: ParsedSms | null;
  res?: SmsResult;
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
    for (const s of splitSms(all)) {
      const p = parseSms(s);
      out.push({ key: out.length, text: s, p, res: p ? await recordSms(p) : undefined });
    }
    setItems(out);
    if (out.length && out.every((i) => i.res && i.res.status !== 'needWallet')) setText('');
    setBusy(false);
  };

  // An SMS handed to the app by an automation (e.g. an iPhone Shortcut): record it at once (only once).
  useEffect(() => {
    if (!incoming || handledShare.has(incoming)) return;
    handledShare.add(incoming);
    run(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  const pickWallet = async (i: Item, walletId: string) => {
    const res = await recordSms(i.p!, walletId);
    setItems((list) => list.map((x) => (x.key === i.key ? { ...x, res } : x)));
  };

  /** Makes the account's balance in A&S equal the bank's at this SMS, by changing its opening balance. */
  const fixBalance = async (i: Item) => {
    if (i.res?.status !== 'saved' || i.res.balanceDiff === undefined) return;
    const { walletId, balanceDiff } = i.res;
    const w = await db.wallets.get(walletId);
    if (!w) return;
    await db.wallets.update(walletId, { initialBalance: (w.initialBalance || 0) - balanceDiff });
    // Other results of the same account move by the same amount.
    setItems((list) => list.map((x) => (x.res?.status === 'saved' && x.res.walletId === walletId && x.res.balanceDiff !== undefined ? { ...x, res: { ...x.res, balanceDiff: x.res.balanceDiff - balanceDiff || undefined } } : x)));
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
  /** An SMS the Android app caught but couldn't place: the user picks the account. */
  const placeWaiting = async (raw: string, walletId: string) => {
    const p = parseSms(raw);
    if (p) await recordSms(p, walletId);
    setUnassigned(unassigned().filter((x) => x !== raw));
  };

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

      {auto.waiting.length > 0 && (
        <section className="card sms-results">
          <h2>{t('sms.pickWallet')}</h2>
          {auto.waiting.map((raw) => {
            const p = parseSms(raw);
            return (
              <div key={raw} className="sms-result">
                {p && <b className={p.dir === 'out' ? 'is-out' : 'is-in'}>{money(p.amount, p.dir === 'out' ? '−' : '+')}</b>}
                <small className="sms-snippet">{raw.slice(0, 80)}</small>
                <WalletChips wallets={banks} value="" onChange={(id) => placeWaiting(raw, id)} label={t('sms.pickWallet')} />
              </div>
            );
          })}
          <small className="muted">{t('sms.pickHint')}</small>
        </section>
      )}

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
          {items.map((i) => (
            <div key={i.key} className="sms-result">
              {!i.p ? (
                <p className="muted"><TriangleAlert size={16} /> {t('sms.notTx')} <small className="sms-snippet">{i.text.slice(0, 60)}</small></p>
              ) : (
                <>
                  <div className="sms-line">
                    <b className={i.p.dir === 'out' ? 'is-out' : 'is-in'}>{money(i.p.amount, i.p.dir === 'out' ? '−' : '+')}</b>
                    {i.res?.status === 'saved' && (
                      <button type="button" className="link-btn" onClick={() => openSaved((i.res as { id: string }).id)}>
                        <CheckCircle2 size={16} /> {t(`sms.saved.${i.res.kind}`)}
                      </button>
                    )}
                    {i.res?.status === 'duplicate' && <span className="muted small"><Copy size={14} /> {t('sms.duplicate')}</span>}
                  </div>
                  {i.res?.status === 'needWallet' && (
                    <div className="field">
                      <span className="field-label">{t('sms.pickWallet')}</span>
                      <WalletChips wallets={banks} value="" onChange={(id) => pickWallet(i, id)} label={t('sms.pickWallet')} />
                      <small className="muted">{t('sms.pickHint')}</small>
                    </div>
                  )}
                  {i.res?.status === 'saved' && i.res.balanceDiff !== undefined && i.p.balance !== undefined && (
                    <p className="small sms-diff">
                      <TriangleAlert size={14} /> <span>{fill(t('sms.balanceDiff'), { bank: money(i.p.balance), app: money(i.p.balance + i.res.balanceDiff) })}</span>
                      <button type="button" className="link-btn" onClick={() => fixBalance(i)}>{t('sms.fixBalance')}</button>
                    </p>
                  )}
                </>
              )}
            </div>
          ))}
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

    </SubScreen>
  );
}
