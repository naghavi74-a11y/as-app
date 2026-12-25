/**
 * "Merge the data?" (0.22.0, Shahab): when someone logs in to an account that has data while this device has data too, or adds a
 * phone number / Google account that has an account of its own. The joining itself: lib/join.ts, saving it: lib/sync.ts.
 *   ask      this device and the account both have data: merge, or only the account's
 *   other    the added login has its own account: its sync password (or recovery code) opens that data
 *   pick     accounts that look the same on both sides, one at a time (Shahab): which balance is right, or that they are two different ones
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, Equal, History, Plus, Smartphone, Split, UserRound, UserRoundPlus } from 'lucide-react';
import { useBackClose } from '../lib/back';
import { restoreTables } from '../lib/backup';
import { before, dropBefore, type Before } from '../lib/before-merge';
import { qtyText } from '../lib/assets';
import { isMoney, type Wallet } from '../lib/db';
import { coinSym } from '../lib/crypto/coins';
import { countOf, sameHeld, type Answer, type Held, type Question } from '../lib/join';
import { formatNumber, localDigits } from '../lib/money';
import { accountState, ApiError, call, session, sessionUser, type AccountUser } from '../lib/server';
import { dropMerge, finishMerge, joinAccount, keyFromCode, mergeQuestions, openVault, otherVault, ownKey, readOther, waitingMerge, type MergeInfo, type OtherAccount } from '../lib/sync';
import type { DataKey, Vault } from '../lib/vault';
import { walletName } from '../lib/store';
import { formatMoney, unitLabel } from '../lib/format';
import { useSettings } from '../lib/settings';
import type { Key } from '../lib/i18n';
import { whenText } from './Account';
import { WalletMark } from './Bank';
import { FieldError, need, useForm } from './Form';
import { loginErrorKey } from './Login';
import { ActRow, ConfirmPopup, Sheet, useToast } from './ui';

type Step =
  | { k: 'ask'; info: MergeInfo }
  | { k: 'other'; o: OtherAccount; vault: Vault }
  | { k: 'pick'; list: Question[]; other?: { o: OtherAccount; key: DataKey } };

const nameOf = (u: AccountUser | null | undefined) => u?.phone ?? u?.email ?? '';

export function useMerge(onDone?: () => void): { open: () => Promise<void>; account: (o: OtherAccount) => Promise<void>; busy: boolean; ui: ReactNode } {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const [step, setStep] = useState<Step | null>(null);
  const [picked, setPicked] = useState<Record<string, Answer>>({});
  /** Which account is being asked about. */
  const [at, setAt] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const q = step?.k === 'pick' ? step.list[at] : undefined;
  const last = step?.k !== 'pick' || at === step.list.length - 1;
  const [pw, setPw] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useForm([step?.k, at], () => [
    need(step?.k === 'other' && !pw.trim(), 'pw', t('mg.accNeed')),
    need(q && !picked[q.id], q?.id ?? '', t('mg.need')),
  ]);
  // Back goes to the account before, and closes the window only from the first one.
  useBackClose(at > 0, () => setAt(at - 1));
  useEffect(() => { if (q) top.current?.parentElement?.scrollTo(0, 0); }, [q]);
  const d = (s: string) => localDigits(s, lang);
  const count = (c: { entries: number; accounts: number }) => t('mg.count').replace('{e}', formatNumber(c.entries, lang)).replace('{w}', formatNumber(c.accounts, lang));

  const go = (s: Step | null) => {
    setPw('');
    setPicked({});
    setAt(0);
    setStep(s);
  };
  const end = (said: Key) => {
    go(null);
    toast({ text: t(said), tone: 'ok' });
    onDone?.();
  };
  const close = () => {
    if (busy) return;
    const o = step?.k === 'other' ? step.o : step?.k === 'pick' ? step.other?.o : undefined;
    if (o) call('POST', '/api/logout', {}, o.token).catch(() => undefined);
    else dropMerge();
    go(null);
    onDone?.();
  };
  /** Errors of the server or the net are said in words; both sides still have everything. */
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      console.error(e);
      toast({ text: t(!(e instanceof ApiError) ? 'mg.failed' : e.code === 'update' ? 'acc2.err.update' : e.status === 0 ? loginErrorKey(e) : 'mg.failed'), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    const info = await waitingMerge();
    if (!info) return onDone?.();
    if (info.known) return go({ k: 'pick', list: await mergeQuestions() });
    go({ k: 'ask', info });
  };
  const both = async () => {
    const list = await mergeQuestions();
    if (list.length) return go({ k: 'pick', list });
    await run(async () => { await finishMerge('both'); end('mg.done'); });
  };
  const only = () => run(async () => { await finishMerge('account'); end('mg.doneOnly'); });

  // ---------------- another account
  const joinNow = async (o: OtherAccount, key: DataKey | null, answers: Record<string, Answer> = {}) => {
    await joinAccount(o, key, answers);
    end(key ? 'mg.done' : 'lg.linked');
  };
  const read = async (o: OtherAccount, key: DataKey) => {
    const r = await readOther(o, key);
    if (r.questions.length) go({ k: 'pick', list: r.questions, other: { o, key } });
    else await joinNow(o, key);
  };
  const account = (o: OtherAccount) =>
    run(async () => {
      const vault = await otherVault(o);
      if (!vault) return joinNow(o, null);
      if (accountState() === 'locked') {
        call('POST', '/api/logout', {}, o.token).catch(() => undefined);
        return toast({ text: t('mg.accLocked'), tone: 'warn' });
      }
      const own = ownKey(vault);
      if (own) await read(o, own);
      else go({ k: 'other', o, vault });
    });

  const save = form.save(() => {
    if (!last) return setAt(at + 1);
    return run(async () => {
      if (step?.k === 'other') {
        const key = keyFromCode(step.vault, pw) ?? (await openVault(step.vault, pw));
        if (!key) return form.show('pw', t('mg.accWrong'));
        await read(step.o, key);
      } else if (step?.k === 'pick') {
        if (step.other) await joinNow(step.other.o, step.other.key, picked);
        else {
          await finishMerge('both', picked);
          end('mg.done');
        }
      }
    });
  });

  const heldText = (w: Wallet, h: Held) => {
    const money = `${formatMoney(h.rials, unit, lang)} ${unitLabel(unit, lang)}`;
    if (w.type === 'asset') return qtyText(h.qty, w.asset!.unit, t, lang);
    const coins = Object.entries(h.coins).map(([k, q]) => `${formatNumber(q, lang, 8)} ${coinSym(k)}`);
    return [...(isMoney(w) && (h.rials || !coins.length) ? [money] : []), ...coins].join(' · ');
  };
  const added = (a: Held, b: Held): Held => ({ rials: a.rials + b.rials, qty: a.qty + b.qty, coins: Object.fromEntries([...new Set([...Object.keys(a.coins), ...Object.keys(b.coins)])].map((k) => [k, (a.coins[k] ?? 0) + (b.coins[k] ?? 0)])) });
  const options = (q: Question, other?: OtherAccount): { v: Answer; icon: ReactNode; label: string; amount?: boolean; sub?: string }[] => {
    const here = other ? t('mg.this') : t('mg.account').replace('{a}', d(nameOf(sessionUser())));
    const there = other ? t('mg.account').replace('{a}', d(nameOf(other.user))) : t('mg.device');
    const equal = sameHeld(q.a, q.b);
    // Two names for what looks like one account: each balance says its own.
    const [n1, n2] = [walletName(q.ours, lang), walletName(q.theirs, lang)];
    const where = (s: string, name: string) => t('mg.on').replace('{s}', s) + (n1 !== n2 && name ? ` · ${name}` : '');
    return [
      { v: 'ours', icon: equal ? <Equal size={20} /> : <UserRound size={20} />, amount: true, label: heldText(q.ours, q.a), sub: equal ? t('mg.onBoth') : where(here, n1) },
      ...(equal ? [] : [{ v: 'theirs' as const, icon: other ? <UserRoundPlus size={20} /> : <Smartphone size={20} />, amount: true, label: heldText(q.theirs, q.b), sub: where(there, n2) }]),
      ...(q.apart === 'sum' ? [{ v: 'apart' as const, icon: <Plus size={20} />, amount: true, label: heldText(q.ours, added(q.a, q.b)), sub: t('mg.sum') }] : q.apart ? [{ v: 'apart' as const, icon: <Split size={20} />, label: t(q.ours.type === 'asset' ? 'mg.twoAsset' : 'mg.two') }] : []),
    ];
  };

  const mine = session()?.user;
  const lost = step?.k === 'other' && mine ? ([[step.o.user.phone, mine.phone], [step.o.user.email, mine.email]] as const).find(([x, y]) => x && y && x !== y) : undefined;
  const added2 = step?.k === 'other' ? d((mine?.phone && step.o.user.email) || (mine?.email && step.o.user.phone) || nameOf(step.o.user)) : '';

  const title = t(!q ? 'mg.accTitle' : sameHeld(q.a, q.b) ? 'mg.pickSame' : q.ours.type === 'asset' ? 'mg.pickQty' : 'mg.pickTitle');

  const ui = (
    <>
      <Sheet
        open={step?.k === 'ask'}
        onClose={close}
        title={t('mg.title')}
        footer={step?.k === 'ask' && (
          <div className="foot-col">
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={both}>{t('mg.both')}</button>
            <button type="button" className="btn-ghost is-block" disabled={busy} onClick={() => setSure(true)}>{t('mg.only').replace('{a}', d(nameOf(step.info.user)))}</button>
          </div>
        )}
      >
        {step?.k === 'ask' && (
          <>
            <p className="small">{step.info.other ? t('mg.textOther') : t('mg.text').replace('{a}', d(nameOf(step.info.user)))}</p>
            <div className="act-list">
              <ActRow icon={<Smartphone size={20} />} label={t('mg.device')} sub={count(step.info.device)} plain />
              <ActRow icon={<UserRound size={20} />} label={t('mg.account').replace('{a}', d(nameOf(step.info.user)))} sub={count(step.info.account)} plain />
            </div>
          </>
        )}
      </Sheet>
      <ConfirmPopup
        open={sure && step?.k === 'ask'}
        title={t('mg.onlyTitle')}
        text={step?.k === 'ask' ? t('mg.onlyText').replace('{n}', formatNumber(step.info.device.entries, lang)) : ''}
        yes={[{ label: t('mg.onlyOk'), run: only }]}
        onClose={() => setSure(false)}
      />

      <Sheet
        open={step?.k === 'other' || step?.k === 'pick'}
        onClose={close}
        title={title}
        form={form}
        footer={
          <div className="foot-row">
            {at > 0 && <button type="button" className="btn-ghost" disabled={busy} onClick={() => setAt(at - 1)}>{t('back')}</button>}
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={save}>{t(q && last ? 'mg.go' : 'mg.accNext')}</button>
          </div>
        }
      >
        {step?.k === 'other' && (
          <>
            <p className="small">{t('mg.accText').replace('{b}', added2)}</p>
            {lost && <p className="form-error">{t('mg.accLost').replace('{x}', d(lost[0]!)).replace('{y}', d(lost[1]!))}</p>}
            <label className="field">
              <span className="field-label">{t('mg.accPw').replace('{b}', added2)}</span>
              <input className="input" dir="auto" type="password" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" placeholder={t('mg.accHint')} value={pw}
                onChange={(e) => { setPw(e.target.value); form.clear(); }} onKeyDown={(e) => e.key === 'Enter' && save()} />
              <FieldError text={form.err('pw')} />
            </label>
          </>
        )}
        {step?.k === 'pick' && q && (
          <div className="merge-q" key={q.id} ref={top}>
            {step.list.length > 1 && (
              <span className="merge-steps" role="img" aria-label={t('sec.step').replace('{n}', formatNumber(at + 1, lang)).replace('{all}', formatNumber(step.list.length, lang))}>
                {step.list.map((x, i) => <i key={x.id} className={i <= at ? 'is-on' : ''} />)}
              </span>
            )}
            <h3 className="merge-who"><WalletMark w={q.ours} size={56} /><span>{walletName(q.ours, lang) || walletName(q.theirs, lang)}</span></h3>
            <div className="merge-opts" role="radiogroup" aria-label={title}>
              {options(q, step.other?.o).map((x) => {
                const on = picked[q.id] === x.v;
                return (
                  <button key={x.v} type="button" role="radio" aria-checked={on} className={'merge-opt' + (on ? ' is-on' : '')} onClick={() => setPicked({ ...picked, [q.id]: x.v })}>
                    <span className="act-icon" aria-hidden="true">{x.icon}</span>
                    <span className="act-text">
                      {x.amount ? <b style={{ '--n': x.label.length } as CSSProperties}>{x.label}</b> : x.label}
                      {x.sub && <small>{x.sub}</small>}
                    </span>
                    <span className="merge-tick" aria-hidden="true">{on && <Check size={16} />}</span>
                  </button>
                );
              })}
            </div>
            <FieldError text={form.err(q.id)} />
          </div>
        )}
      </Sheet>
    </>
  );
  return { open, account, busy, ui };
}

/** Security screen: for 30 days a merge can be taken back. */
export function BeforeMergeRow() {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [b, setB] = useState<Before>();
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<'ours' | 'theirs' | null>(null);
  useEffect(() => {
    const f = () => void before().then(setB, () => setB(undefined));
    f();
    window.addEventListener('as-backup-changed', f);
    return () => window.removeEventListener('as-backup-changed', f);
  }, []);
  if (!b) return null;
  const count = (k: 'ours' | 'theirs') => {
    const c = countOf(b[k]);
    return t('mg.count').replace('{e}', formatNumber(c.entries, lang)).replace('{w}', formatNumber(c.accounts, lang));
  };
  const back = async () => {
    if (!side) return;
    await restoreTables(b[side]);
    await dropBefore();
    setOpen(false);
    toast({ text: t('mg.beforeDone'), tone: 'ok' });
  };
  return (
    <>
      <ActRow icon={<History size={20} />} label={t('mg.before')} sub={t('mg.beforeSub')} onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={t('mg.beforeTitle')}>
        <p className="form-error">{t('mg.beforeText').replace('{d}', whenText(b.at, lang))}</p>
        <div className="act-list">
          <ActRow icon={<UserRound size={20} />} label={t('mg.beforeOurs').replace('{a}', localDigits(b.account, lang))} sub={count('ours')} onClick={() => setSide('ours')} />
          <ActRow icon={<Smartphone size={20} />} label={t('mg.beforeTheirs')} sub={count('theirs')} onClick={() => setSide('theirs')} />
        </div>
      </Sheet>
      <ConfirmPopup open={!!side} title={t('mg.beforeAsk')} text={side ? count(side) : ''} yes={[{ label: t('mg.beforeOk'), run: back }]} onClose={() => setSide(null)} />
    </>
  );
}
