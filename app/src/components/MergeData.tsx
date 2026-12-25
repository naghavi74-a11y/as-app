/**
 * "Merge the data?" (0.22.0, Shahab): when someone logs in to an account that has data while this device has data too, or adds a
 * phone number / Google account that has an account of its own. The joining itself: lib/join.ts, saving it: lib/sync.ts.
 *   ask      this device and the account both have data: merge, or only the account's
 *   other    the added login has its own account: its sync password (or recovery code) opens that data
 *   pick     accounts that look the same on both sides: which balance is right, or that they are two different ones
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Check, History, Smartphone, UserRound } from 'lucide-react';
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
  const [pw, setPw] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useForm([step?.k], () => [
    need(step?.k === 'other' && !pw.trim(), 'pw', t('mg.accNeed')),
    ...(step?.k === 'pick' ? step.list.map((q) => need(!picked[q.id], q.id, t('mg.need'))) : []),
  ]);
  const d = (s: string) => localDigits(s, lang);
  const count = (c: { entries: number; accounts: number }) => t('mg.count').replace('{e}', formatNumber(c.entries, lang)).replace('{w}', formatNumber(c.accounts, lang));

  const go = (s: Step | null) => {
    setPw('');
    setPicked({});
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

  const save = form.save(() =>
    run(async () => {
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
    }),
  );

  const heldText = (w: Wallet, h: Held) => {
    const money = `${formatMoney(h.rials, unit, lang)} ${unitLabel(unit, lang)}`;
    if (w.type === 'asset') return qtyText(h.qty, w.asset!.unit, t, lang);
    const coins = Object.entries(h.coins).map(([k, q]) => `${formatNumber(q, lang, 8)} ${coinSym(k)}`);
    return [...(isMoney(w) && (h.rials || !coins.length) ? [money] : []), ...coins].join(' · ');
  };
  const added = (a: Held, b: Held): Held => ({ rials: a.rials + b.rials, qty: a.qty + b.qty, coins: Object.fromEntries([...new Set([...Object.keys(a.coins), ...Object.keys(b.coins)])].map((k) => [k, (a.coins[k] ?? 0) + (b.coins[k] ?? 0)])) });
  const options = (q: Question, other?: OtherAccount): { v: Answer; label: string; sub?: string }[] => {
    const here = other ? t('mg.this') : t('mg.account').replace('{a}', d(nameOf(sessionUser())));
    const there = other ? t('mg.account').replace('{a}', d(nameOf(other.user))) : t('mg.device');
    const equal = sameHeld(q.a, q.b);
    return [
      { v: 'ours', label: heldText(q.ours, q.a), sub: equal ? t('mg.onBoth') : t('mg.on').replace('{s}', here) },
      ...(equal ? [] : [{ v: 'theirs' as const, label: heldText(q.theirs, q.b), sub: t('mg.on').replace('{s}', there) }]),
      ...(q.apart === 'sum' ? [{ v: 'apart' as const, label: heldText(q.ours, added(q.a, q.b)), sub: t('mg.sum') }] : q.apart ? [{ v: 'apart' as const, label: t(q.ours.type === 'asset' ? 'mg.twoAsset' : 'mg.two') }] : []),
    ];
  };

  const mine = session()?.user;
  const lost = step?.k === 'other' && mine ? ([[step.o.user.phone, mine.phone], [step.o.user.email, mine.email]] as const).find(([x, y]) => x && y && x !== y) : undefined;
  const added2 = step?.k === 'other' ? d((mine?.phone && step.o.user.email) || (mine?.email && step.o.user.phone) || nameOf(step.o.user)) : '';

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
        title={t(step?.k === 'pick' ? 'mg.pickTitle' : 'mg.accTitle')}
        form={form}
        footer={<button type="button" className="btn-primary is-block" disabled={busy} onClick={save}>{t(step?.k === 'pick' ? 'mg.go' : 'mg.accNext')}</button>}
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
        {step?.k === 'pick' && (
          <>
            <p className="small">{t('mg.pickText')}</p>
            {step.list.map((q) => (
              <div className="field merge-q" key={q.id}>
                <h3><WalletMark w={q.ours} size={32} /> <span>{walletName(q.ours, lang) || walletName(q.theirs, lang)}</span></h3>
                <div className="act-list" role="radiogroup" aria-label={walletName(q.ours, lang)}>
                  {options(q, step.other?.o).map((x) => (
                    <button key={x.v} type="button" role="radio" aria-checked={picked[q.id] === x.v} className={'act-row' + (picked[q.id] === x.v ? ' is-on' : '')} onClick={() => setPicked({ ...picked, [q.id]: x.v })}>
                      <span className="act-text">{x.label}{x.sub && <small>{x.sub}</small>}</span>
                      <span className="merge-tick" aria-hidden="true">{picked[q.id] === x.v && <Check size={16} />}</span>
                    </button>
                  ))}
                </div>
                <FieldError text={form.err(q.id)} />
              </div>
            ))}
          </>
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
