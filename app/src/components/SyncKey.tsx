/**
 * The main password (0.17.0, Shahab; for sync and backups since 0.24.0): after logging in, the account's data is opened with a password only the user knows
 * (lib/vault.ts). One sheet, one step at a time:
 *   new     first device: choose the password        → keep (the recovery code)
 *   unlock  next devices: enter it                    → done · forgot → code
 *   code    recovery code                             → fresh (a new password) · lost too → reset
 *   reset   both lost: the server's copy is deleted, a new password → keep
 *   change  a new password, from a device that is open
 *   one     this device has a backup password from before 0.24.0: typed once, it becomes the main password (Shahab) · forgot → the
 *           account's password is for both (a new account: → new)
 * When both this device and the account have data, the merge question (MergeData.tsx) comes after the password.
 *   keep    the recovery code, shown once; closing without the tick leaves a card on Home that asks for it
 */
import { useState, type ReactNode } from 'react';
import { Check, Circle, Copy, Download, Eye, EyeOff } from 'lucide-react';
import { ApiError, accountState, session } from '../lib/server';
import { hasOldPassword, isOldPassword } from '../lib/old-backup-pw';
import { changePassword, codeKept, createPassword, dropMerge, getVault, keepAccountPassword, loginKind, mergeWaits, keyFromCode, newCode, oneForAll, openAccount, recoverAccount, startAgain } from '../lib/sync';
import { passwordRules, weakPassword, type DataKey, type Vault } from '../lib/vault';
import { shareText } from '../lib/save-file';
import { useSettings } from '../lib/settings';
import { localDigits } from '../lib/money';
import type { Key } from '../lib/i18n';
import { FieldError, need, useForm } from './Form';
import { accountName, loginErrorKey } from './Login';
import { useMerge } from './MergeData';
import { Sheet, useToast } from './ui';

type Step =
  | { k: 'new' | 'change' | 'reset' }
  | { k: 'one'; first: boolean }
  | { k: 'unlock' | 'code'; vault: Vault }
  | { k: 'fresh'; vault: Vault; key: DataKey }
  | { k: 'keep'; code: string };

const TITLE: Record<Step['k'], Key> = { new: 'key.newTitle', change: 'key.changeTitle', reset: 'key.resetTitle', unlock: 'key.unlockTitle', code: 'key.codeTitle', fresh: 'key.changeTitle', keep: 'key.keepTitle', one: 'key.oneTitle' };
const BUTTON: Record<Step['k'], Key> = { new: 'key.lock', change: 'save', reset: 'key.resetOk', unlock: 'key.unlock', code: 'key.next', fresh: 'key.lock', keep: 'key.finish', one: 'key.next' };

/** `onDone`: the sheet was finished or closed. */
export function useSyncKey(onDone?: () => void): { open: () => Promise<void>; change: () => void; code: () => Promise<void>; busy: boolean; ui: ReactNode } {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [step, setStep] = useState<Step | null>(null);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [seen, setSeen] = useState(false);
  const [kept, setKept] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const go = (s: Step | null) => {
    setA('');
    setB('');
    setSeen(false);
    setKept(false);
    setCopied(false);
    setStep(s);
  };
  const merge = useMerge(onDone);
  const close = () => {
    dropMerge(); // closed before the question: the password is asked again
    go(null);
    onDone?.();
  };
  /** Finished: if this device's data and the account's must be joined, that question comes now. `said` = what to say otherwise. */
  const end = (said: Key) => {
    go(null);
    if (mergeWaits()) return merge.open();
    toast({ text: t(said), tone: 'ok' });
    onDone?.();
  };
  const user = session()?.user;
  const name = localDigits(accountName(user), lang);
  const choosing = !!step && ['new', 'change', 'reset', 'fresh'].includes(step.k);
  const weak = weakPassword(a, user?.phone);
  const rules = passwordRules(a);
  const form = useForm([step?.k], () => [
    need(choosing && weak, 'a', t(`key.${weak ?? 'short'}` as Key)),
    need(choosing && !weak && a !== b, 'b', t('key.mismatch')),
    need((step?.k === 'unlock' || step?.k === 'one') && !a, 'pw', t('key.needPw')),
    need(step?.k === 'code' && !a.trim(), 'code', t('key.codeBad')),
    need(step?.k === 'keep' && !kept, 'kept', t('key.needKept')),
  ]);

  /** Errors of the server are said at the field; anything else goes to the form's own "couldn't save" line. */
  const work = form.save(async () => {
    if (!step) return;
    setBusy(true);
    try {
      if (step.k === 'new') go({ k: 'keep', code: await createPassword(a) });
      else if (step.k === 'one') {
        if (!isOldPassword(a)) return form.show('pw', t('key.wrong'));
        if (step.first) return go({ k: 'keep', code: await createPassword(a) });
        await oneForAll(a);
        end('key.oneDone');
      }
      else if (step.k === 'reset') go({ k: 'keep', code: await startAgain(a) });
      else if (step.k === 'change') {
        await changePassword(a);
        end('key.changed');
      } else if (step.k === 'fresh') {
        await recoverAccount(step.vault, step.key, a);
        end('key.open');
      } else if (step.k === 'unlock') {
        if (!(await openAccount(step.vault, a))) return form.show('pw', t('key.wrong'));
        if (accountState() === 'two') return go({ k: 'one', first: false });
        // Chosen before the rules: a stronger one now; closing leaves the card on Home that asks for it.
        if (accountState() === 'weak') return go({ k: 'change' });
        end('key.open');
      } else if (step.k === 'code') {
        const key = keyFromCode(step.vault, a);
        if (!key) return form.show('code', t('key.codeBad'));
        go({ k: 'fresh', vault: step.vault, key });
      } else {
        codeKept();
        end('lg.done');
      }
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      // Another device chose the password a moment ago, or started again: ask for that one.
      if (e.code === 'vault-exists' || e.code === 'vault-changed') return await open();
      form.show(step.k === 'unlock' || step.k === 'one' ? 'pw' : step.k === 'code' ? 'code' : 'a', t(loginErrorKey(e)));
    } finally {
      setBusy(false);
    }
  });

  const failed = (e: unknown) => {
    toast({ text: t(loginErrorKey(e)), tone: 'warn' });
    if (!step) onDone?.();
  };
  const code = async () => {
    setBusy(true);
    try {
      go({ k: 'keep', code: await newCode() });
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };
  /** Whatever the account still needs on this device. */
  const open = async () => {
    if (accountState() === 'code') return code();
    if (accountState() === 'two') return go({ k: 'one', first: false });
    if (accountState() === 'weak') return go({ k: 'change' });
    setBusy(true);
    try {
      const vault = await getVault();
      go(vault ? { k: 'unlock', vault } : hasOldPassword() ? { k: 'one', first: true } : { k: 'new' });
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  /** The backup password is lost: a new account chooses one, an open one keeps its own for both. */
  const oneForgot = async () => {
    if (step?.k !== 'one') return;
    if (step.first) return go({ k: 'new' });
    setBusy(true);
    try {
      await keepAccountPassword();
      end('key.oneDone');
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const field = (at: 'a' | 'b' | 'pw', label: Key, value: string, set: (v: string) => void) => (
    <label className="field">
      <span className="field-label">{t(label)}</span>
      <span className="pw-box">
        <input className="input" dir="auto" type={seen ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete={at === 'pw' ? 'current-password' : 'new-password'} value={value}
          onChange={(e) => { set(e.target.value); form.clear(); }} onKeyDown={(e) => e.key === 'Enter' && work()} />
        {at !== 'b' && <button type="button" className="icon-btn" onClick={() => setSeen(!seen)} aria-pressed={seen} aria-label={t(seen ? 'key.hide' : 'key.show')}>{seen ? <EyeOff size={18} /> : <Eye size={18} />}</button>}
      </span>
      <FieldError text={at === 'a' ? form.err('a') : at === 'b' ? form.err('b') : form.err('pw')} />
    </label>
  );

  const ui = (
    <>
    {merge.ui}
    <Sheet
      open={!!step}
      onClose={close}
      title={step ? t(TITLE[step.k]) : ''}
      form={form}
      footer={step && <button type="button" className={'btn-primary is-block' + (step.k === 'reset' ? ' tone-expense' : '')} disabled={busy} onClick={work}>{t(BUTTON[step.k])}</button>}
    >
      {step?.k === 'new' && <p className="small">{t('key.newText')}</p>}
      {step?.k === 'reset' && <p className="form-error">{t(user && loginKind(user) !== 'fresh' && loginKind(user) !== 'same' ? 'key.resetOther' : 'key.resetText').replace(/\{a\}/g, name)}</p>}
      {choosing && (
        <>
          {field('a', 'key.pw', a, setA)}
          <ul className="pw-rules">
            {(['short', 'letter', 'digit', 'sign'] as const).map((r) => (
              <li key={r} className={rules[r] ? 'is-ok' : ''}>{rules[r] ? <Check size={15} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />} {t(`key.r.${r}` as Key)}</li>
            ))}
          </ul>
          {field('b', 'key.again', b, setB)}
        </>
      )}
      {step?.k === 'unlock' && (
        <>
          <p className="small">{t('key.unlockText').replace('{a}', name)}</p>
          {field('pw', 'key.unlockPw', a, setA)}
          <button type="button" className="link-btn" disabled={busy} onClick={() => go({ k: 'code', vault: step.vault })}>{t('key.forgot')}</button>
        </>
      )}
      {step?.k === 'one' && (
        <>
          <p className="small">{t(step.first ? 'key.oneFirst' : 'key.oneText')}</p>
          {field('pw', 'key.onePw', a, setA)}
          <button type="button" className="link-btn" disabled={busy} onClick={oneForgot}>{t(step.first ? 'key.oneNew' : 'key.oneForgot')}</button>
        </>
      )}
      {step?.k === 'code' && (
        <>
          <p className="small">{t('key.codeText')}</p>
          <label className="field">
            <span className="field-label">{t('key.code')}</span>
            <input className="input key-code-input" dir="ltr" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" value={a} onChange={(e) => { setA(e.target.value); form.clear(); }} onKeyDown={(e) => e.key === 'Enter' && work()} />
            <FieldError text={form.err('code')} />
          </label>
          <button type="button" className="link-btn" onClick={() => go({ k: 'reset' })}>{t('key.noCode')}</button>
        </>
      )}
      {step?.k === 'keep' && (
        <>
          <p className="small">{t('key.keepText')}</p>
          <p className="key-code" dir="ltr">{step.code.split('-').map((g) => <span key={g}>{g}</span>)}</p>
          <div className="bk-actions">
            {!!navigator.clipboard?.writeText && <button type="button" className="btn-ghost" onClick={() => navigator.clipboard.writeText(step.code).then(() => setCopied(true), () => toast({ text: t('key.cantCopy'), tone: 'warn' }))}><Copy size={18} /> {t(copied ? 'key.copied' : 'key.copy')}</button>}
            <button type="button" className="btn-ghost" onClick={() => shareText(`${t('key.fileText').replace('{a}', accountName(user))}\n${step.code}\n`, 'TraWealth-recovery-code.txt', t('key.keepTitle')).catch(() => toast({ text: t('form.badShare'), tone: 'warn' }))}><Download size={18} /> {t('key.save')}</button>
          </div>
          <div className="field">
            <label className="check-row"><input type="checkbox" checked={kept} onChange={(e) => setKept(e.target.checked)} /><span>{t('key.kept')}</span></label>
            <FieldError text={form.err('kept')} />
          </div>
        </>
      )}
    </Sheet>
    </>
  );
  return { open, change: () => go({ k: 'change' }), code, busy: busy || merge.busy, ui };
}
