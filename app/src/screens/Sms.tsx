import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Ban, CheckCircle2, ClipboardPaste, Copy, Link2, MessageSquareText, Radio, Smartphone, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { formatJalali, ZerosButton } from '../components/Inputs';
import { BankBadge, WalletMark } from '../components/Bank';
import { WalletField } from '../components/PickField';
import { entryText, TxRow, type Lookups } from '../components/TxRow';
import { FieldError, FormAlert, need, useForm } from '../components/Form';
import { Segmented, SubScreen, useToast } from '../components/ui';
import { db, type Entry } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { formatNumber, fromRials, localDigits, toRials, whole } from '../lib/money';
import type { Key } from '../lib/i18n';
import { useSettings } from '../lib/settings';
import { splitSms, type ParsedSms } from '../lib/sms';
import { smsTodo } from '../lib/sms-record';
import { autoStatus, isAndroidApp, onSmsChanged, turnOn } from '../lib/sms-native';
import { confirmReview, deleteStray, fixBalance, ingest, NOT_LINKED, processOne, setReview, smsId, strays } from '../lib/sms-pipeline';
import { linkedKeys } from '../lib/sms-senders';
import { lastSms } from '../lib/sms-group';
import { smsWaiting } from '../lib/sms-kind';
import { bankByCode, defaultBankName } from '../data/banks';
import type { SmsRecord } from '../lib/db';
import { useCategories, usePeople, useWallets, walletName } from '../lib/store';

/** Entries recorded from SMS that still wait for their details (live). */
export const useSmsTodo = () => useLiveQuery(() => smsTodo(), []) ?? [];

/** Saved SMS with this status, newest first (live). */
export const useSmsList = (status: SmsRecord['status'] | SmsRecord['status'][]) =>
  useLiveQuery(() => db.smsInbox.where('status').anyOf(Array.isArray(status) ? status : [status]).reverse().sortBy('at'), [String(status)]) ?? [];

/** Android app: whether automatic reading is on, and the SMS that wait for an account (live). */
export function useAutoSms() {
  const [state, setState] = useState({ on: false, permission: false });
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

/** How many bank SMS Home shows (Shahab, 0.28.0: only the last few; the rest are on the SMS screen). */
const HOME_SMS = 4;

/**
 * Home: the last bank SMS, each opening its own transaction. Numbers that only look like a bank are never mentioned here (Shahab),
 * only on the SMS screen; what must be done before anything is recorded still is: turning reading on and linking the first number.
 */
export function SmsHomeCard({ entries, look, onSeeAll, onOpen }: { entries: Entry[]; look: Lookups; onSeeAll: () => void; onOpen: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const auto = useAutoSms();
  const review = useSmsList('review');
  const linked = useLiveQuery(async () => linkedKeys(await db.wallets.toArray()).length, []);
  const last = useMemo(() => lastSms(entries, review, HOME_SMS), [entries, review]);
  const prompt = isAndroidApp() && !auto.on ? 'sms.autoPrompt' : auto.on && linked === 0 ? 'sms.homeLink' : undefined;
  return (
    <>
      {prompt && (
        <button type="button" className="card sms-card" onClick={onSeeAll}>
          {prompt === 'sms.homeLink' ? <Link2 size={20} /> : <Radio size={20} />}
          <span>{t(prompt)}</span>
        </button>
      )}
      {last.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>{t('sms.title')}</h2>
            <button type="button" className="link-btn" onClick={onSeeAll}>{t('home.seeAll')}</button>
          </div>
          <ul className="tx-list">
            {last.map((x) => {
              const w = look.wallets.get(x.walletId ?? '');
              const [date, time] = x.when.split(' ');
              const waits = !x.entry || smsWaiting(x.entry);
              return (
                <li key={x.key}>
                  <button type="button" className="tx-row" onClick={() => (x.entry ? onOpen(x.entry) : onSeeAll())}>
                    {w ? <WalletMark w={w} size={40} /> : <span className="tx-icon kind-sms"><MessageSquareText size={20} /></span>}
                    <span className="tx-main">
                      <b>{walletName(w, lang) || t('sms.title')}</b>
                      <small className="tx-brief">
                        <span>{formatJalali(date, lang, false, false)}{time !== '99:99' && ` · ${localDigits(time, lang)}`}</span>
                        <span className={waits ? 'is-warn-text' : undefined}>{x.entry ? (waits ? t('sms.grp.todo') : entryText(x.entry, look, t, lang).title) : t('sms.toCheck')}</span>
                      </small>
                    </span>
                    {!!x.amount && <span className={'tx-amount is-' + (x.dir ?? 'out')}><span className="num">{x.dir === 'in' ? '+' : '−'}{formatMoney(x.amount, unit, lang)}</span></span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

/** Shared SMS already recorded in this visit (so going back to the screen doesn't record it again). */
const handledShare = new Set<string>();

interface Item {
  key: number;
  text: string;
  rec?: SmsRecord;
}

export function SmsScreen({ onBack, onOpenEntry, onChats, onChat, incoming }: { onBack: () => void; onOpenEntry: (e: Entry) => void; onChats: () => void; onChat: (key: string) => void; incoming?: string }) {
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
    // One SMS recorded → asked at once what it was (0.13.0, Ali), then its form opens filled in from the SMS.
    const one = out.length === 1 ? out[0].rec : undefined;
    if (one?.status === 'recorded' && one.entryId && one.why !== 'already recorded') {
      const e = await db.entries.get(one.entryId);
      if (e?.src?.kind === 'sms' && e.src.act === 'todo') onOpenEntry(e);
    }
  };

  const form = useForm([], () => [need(!text.trim(), 'text', t('form.needSms')), need(!banks.length, 'bank', t('sms.noBank'))]);

  // An SMS handed to the app by an automation (e.g. an iPhone Shortcut): record it at once (only once).
  useEffect(() => {
    if (!incoming || handledShare.has(incoming)) return;
    handledShare.add(incoming);
    run(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  const [denied, setDenied] = useState(false);
  const enableAuto = async () => {
    if (await turnOn()) return onChats(); // straight to choosing the bank's number
    setDenied(true);
    toast({ text: t('sms.autoDenied'), tone: 'warn' });
  };
  const review = useSmsList('review');
  const setAside = useSmsList(['ignored', 'rejected']).filter((x) => x.why !== NOT_LINKED).slice(0, 30);
  const waitAi = useSmsList('wait');
  const catLabel = (r: SmsRecord) => t((r.status === 'rejected' ? 'sms.cat.rejected' : `sms.cat.${r.category ?? 'other'}`) as never);

  const pasteClipboard = async () => {
    try {
      const s = await navigator.clipboard.readText();
      if (s) setText((old) => (old.trim() ? old.trim() + '\n\n' : '') + s.trim());
    } catch {
      toast({ text: t('form.noPaste'), tone: 'warn' });
    }
  };

  /** What the engine read: kind · date and time · fee · shop / person. */
  const readLine = (p: ParsedSms) =>
    [
      p.kind ? t(`sms.kind.${p.kind}` as Key) : '',
      p.date ? formatJalali(p.date, lang) + (p.time ? ` · ${localDigits(p.time, lang)}` : '') : '',
      p.fee ? `${t('tx.fee')} ${formatMoney(p.fee, unit, lang)}` : '',
      p.note ?? '',
    ].filter(Boolean).join(' · ');

  const openSaved = async (id: string) => {
    const e = await db.entries.get(id);
    if (e) onOpenEntry(e);
  };

  return (
    <SubScreen title={t('sms.title')} onBack={onBack}>
      {!android && (
        <section className="card">
          <h2><Smartphone size={18} /> {t('sms.fasterTitle')}</h2>
        </section>
      )}

      {android && (
        <section className="card">
          <h2><Radio size={18} /> {t('sms.autoTitle')}</h2>
          {auto.on ? (
            <p className="small is-in">{t('sms.autoOn')}</p>
          ) : (
            <>
              <p className="muted small">{t('sms.autoText')}</p>
              <button type="button" className="btn-primary is-block" onClick={enableAuto}>{t('sms.autoTurnOn')}</button>
              {denied && <p className="small sms-restricted">{t('sms.permOff')}</p>}
            </>
          )}
        </section>
      )}

      {android && auto.permission && <NumbersCard onChats={onChats} onChat={onChat} />}
      {android && <StrayCard look={look} onOpenEntry={onOpenEntry} onChat={onChat} />}

      {review.length > 0 && (
        <section className="card sms-results">
          <h2>{t('sms.reviewTitle')}</h2>
          {review.map((r) => <ReviewItem key={r.id} r={r} banks={banks} onRecorded={openSaved} />)}
        </section>
      )}
      {waitAi.length > 0 && <p className="muted small">{t('sms.wait')}: {formatNumber(waitAi.length, lang)}</p>}

      {/* Paste box: kept for now (Shahab, 15 Dec); later only in the iPhone version. Android reads SMS by itself. */}
      <section className="card">
        <label className="field">
          <span className="field-label">{t('sms.pasteLabel')}</span>
          <textarea className="input sms-input" dir="rtl" rows={6} value={text} placeholder={t('sms.pastePh')} onChange={(e) => setText(e.target.value)} />
          <FieldError text={form.err('text')} />
        </label>
        {!banks.length && !form.err('bank') && <p className="form-error">{t('sms.noBank')}</p>}
        <FormAlert form={form} inline own={['bank']} />
        <div className="foot-row">
          <button type="button" className="btn-ghost" onClick={pasteClipboard}><ClipboardPaste size={18} /> {t('sms.fromClipboard')}</button>
          <button type="button" className="btn-primary is-block" disabled={busy} onClick={form.save(() => run(text))}>{t('sms.record')}</button>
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
                      {p && <b className={p.dir === 'out' ? 'is-out' : 'is-in'}><Amt rials={p.amount} sign={p.dir === 'out' ? '−' : '+'} /></b>}
                      {r.status === 'recorded' && r.entryId && (
                        <button type="button" className="link-btn" onClick={() => openSaved(r.entryId!)}>
                          {r.why === 'already recorded' ? <><Copy size={14} /> {t('sms.duplicate')}</> : <><CheckCircle2 size={16} /> {t(p?.dir === 'in' ? 'sms.saved.income' : 'sms.saved.expense')}</>}
                        </button>
                      )}
                      {r.status === 'review' && <span className="muted small">{t('sms.toReview')}</span>}
                      {r.status === 'wait' && <span className="muted small">{t('sms.wait')}</span>}
                    </div>
                    {p && <p className="small muted sms-read">{readLine(p)}</p>}
                    {r.status === 'recorded' && r.balanceDiff !== undefined && <BalanceLine rec={r} onFixed={() => setItems((l) => l.map((x) => (x.rec?.id === r.id ? { ...x, rec: { ...x.rec, balanceDiff: undefined } } : x)))} />}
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
            <ul className="tx-list">{todo.map((e) => <TxRow key={e.id} entry={e} look={look} onOpen={onOpenEntry} showDate />)}</ul>
          </>
        ) : (
          <p className="muted small">{t('sms.todoEmpty')}</p>
        )}
      </section>

      {setAside.length > 0 && (
        <details className="card sms-aside">
          <summary><Ban size={16} /> {t('sms.ignoredTitle')} ({formatNumber(setAside.length, lang)})</summary>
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
function ReviewItem({ r, banks, onRecorded }: { r: SmsRecord; banks: import('../lib/db').Wallet[]; onRecorded: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  // Shown and typed in the user's unit (toman by default); stored in rials.
  const [amount, setAmount] = useState(r.parsed?.amount ? String(fromRials(r.parsed.amount, unit)) : '');
  const [dir, setDir] = useState<'out' | 'in'>(r.parsed?.dir ?? 'out');
  const [busy, setBusy] = useState(false);
  const form = useForm([r.id], () => [need(!(Number(amount) > 0), 'amount', t('sms.amount'))]);
  const save = (walletId: string) => form.save(async () => {
    setBusy(true);
    const p: ParsedSms = { ...(r.parsed ?? { raw: r.body }), raw: r.body, amount: toRials(Number(amount), unit), dir } as ParsedSms;
    const id = await confirmReview(r.id, p, walletId);
    setBusy(false);
    if (id) onRecorded(id); // 0.13.0: straight to "What was this?"
  })();
  const why = r.why === 'needWallet' ? t('sms.why.needWallet') : t('sms.why.unsure');
  return (
    <div className="sms-result sms-review">
      <small className="muted">{r.by === 'ai' && <><Sparkles size={12} /> {t('sms.byAi')} · </>}{why}</small>
      <small className="sms-snippet">{r.body.slice(0, 160)}</small>
      <div className="foot-row">
        <span className="money-box">
        <input className="input num-input" dir="ltr" inputMode="numeric" aria-label={t('sms.amount')} placeholder={unitLabel(unit, lang)} value={amount ? formatNumber(whole(Number(amount)), lang) : ''} onChange={(e) => setAmount(e.target.value.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/\D/g, ''))} />
        <ZerosButton value={Number(amount)} onChange={(v) => setAmount(String(v))} />
        </span>
        <Segmented<'out' | 'in'>
          tone
          label={t('rp.type')}
          value={dir}
          onChange={setDir}
          options={[{ value: 'out', label: t('sms.out'), tone: 'expense' }, { value: 'in', label: t('sms.in'), tone: 'income' }]}
        />
      </div>
      <FieldError text={form.err('amount')} />
      <FormAlert form={form} inline />
      <span className="field-label">{t('sms.pickWallet')}</span>
      <WalletField wallets={banks} value="" onChange={(id) => !busy && save(id)} label={t('sms.pickWallet')} />
      <button type="button" className="link-btn" onClick={() => setReview(r.id, false)}><Ban size={14} /> {t('sms.reject')}</button>
    </div>
  );
}

/** An amount with its sign kept in place in right-to-left text. */
function Amt({ rials, sign }: { rials: number; sign?: '+' | '−' }) {
  const { lang, unit } = useSettings();
  return <span className="sms-amt"><bdi className="num" dir="ltr">{sign ?? (rials < 0 ? '−' : '')}{formatMoney(Math.abs(rials), unit, lang)}</bdi> <small>{unitLabel(unit, lang)}</small></span>;
}

/** "The bank says …, TraWealth says …": one tap makes them equal (by the opening balance). */
export function BalanceLine({ rec, onFixed }: { rec: SmsRecord; onFixed?: () => void }) {
  const { t } = useSettings();
  const toast = useToast();
  const bank = rec.parsed?.balance;
  if (bank === undefined || rec.balanceDiff === undefined) return null;
  const parts: Record<string, ReactNode> = { bank: <Amt rials={bank} />, app: <Amt rials={bank + rec.balanceDiff} /> };
  const fix = async () => {
    if (!(await fixBalance(rec))) return;
    onFixed?.();
    toast(t('sms.fixedBalance'));
  };
  return (
    <p className="small sms-diff">
      <TriangleAlert size={14} /> <span>{t('sms.balanceDiff').split(/(\{\w+\})/).map((x, k) => <Fragment key={k}>{/^\{\w+\}$/.test(x) ? parts[x.slice(1, -1)] : x}</Fragment>)}</span>
      <button type="button" className="link-btn" onClick={fix}>{t('sms.fixBalance')}</button>
    </p>
  );
}

/** The bank's numbers (0.16.0, Ali): the linked ones by account, the ones that look like a bank, and the way to the phone's chats. */
function NumbersCard({ onChats, onChat }: { onChats: () => void; onChat: (key: string) => void }) {
  const { t, lang } = useSettings();
  const wallets = useWallets().filter((w) => w.type === 'bank');
  const suggested = useLiveQuery(() => db.smsSenders.where('status').equals('suggest').toArray(), []) ?? [];
  const linked = wallets.filter((w) => w.smsFrom?.length);
  return (
    <section className="card">
      <h2><Link2 size={18} /> {t('sms.nums.title')}</h2>
      {linked.length ? (
        <ul className="nums">
          {linked.map((w) => (
            <li key={w.id}>
              <WalletMark w={w} size={36} />
              <span className="list-main">
                <b>{walletName(w, lang)}</b>
                <span className="nums-keys">{w.smsFrom!.map((k) => <button key={k} type="button" className="chip" onClick={() => onChat(k)}><bdi dir="ltr">{localDigits(k, lang)}</bdi></button>)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t('sms.nums.none')}</p>
      )}
      {suggested.length > 0 && (
        <>
          <h3 className="small">{t('sms.nums.suggest')}</h3>
          <ul className="nums">
            {suggested.map((s) => {
              const b = bankByCode(s.bank);
              return (
                <li key={s.id}>
                  {b ? <BankBadge code={s.bank} size={36} /> : <span className="avatar"><MessageSquareText size={18} /></span>}
                  <span className="list-main"><b><bdi dir="ltr">{localDigits(s.id, lang)}</bdi></b>{b && <small>{defaultBankName(b, lang)}</small>}</span>
                  <button type="button" className="chip" onClick={() => onChat(s.id)}>{t('sms.nums.check')}</button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <button type="button" className={(linked.length ? 'btn-ghost' : 'btn-primary') + ' is-block'} onClick={onChats}><MessageSquareText size={18} /> {t('sms.nums.pick')}</button>
    </section>
  );
}

/** What the old keyword check let in from numbers that aren't linked: link the number, or delete them all (with undo). */
function StrayCard({ look, onOpenEntry, onChat }: { look: Lookups; onOpenEntry: (e: Entry) => void; onChat: (key: string) => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const list = useLiveQuery(() => strays(), []) ?? [];
  if (!list.length) return null;
  return (
    <section className="card">
      <h2><TriangleAlert size={18} /> {t('sms.stray.title')}</h2>
      {list.map((s) => (
        <div key={s.key} className="stray">
          <div className="sms-line">
            <b><bdi dir="ltr" className="num">{localDigits(s.from, lang)}</bdi></b>
            <button type="button" className="link-btn" onClick={() => onChat(s.key)}>{t('sms.nums.check')}</button>
          </div>
          <small className="sms-snippet">{s.entries[0].rec.body.slice(0, 120)}</small>
          <ul className="tx-list">{s.entries.slice(0, 3).map((x) => <TxRow key={x.entry.id} entry={x.entry} look={look} onOpen={onOpenEntry} showDate />)}</ul>
          <button
            type="button"
            className="btn-ghost is-danger"
            onClick={async () => {
              const undo = await deleteStray(s);
              toast({ text: t('sms.stray.deleted').replace('{n}', formatNumber(s.entries.length, lang)), action: { label: t('undo'), run: undo } });
            }}
          >
            <Trash2 size={16} /> {t('sms.stray.delete').replace('{n}', formatNumber(s.entries.length, lang))}
          </button>
        </div>
      ))}
    </section>
  );
}
