/**
 * Logging in (Part 6): with a mobile number (a 5-digit code by SMS) or with Google. Shared by the first-launch screen
 * and Security & backup. Logged in already → the other kind is added to the same account.
 *
 * Google: the Google account is picked with the existing Google sign-in (GoogleSignIn.tsx, which also connects
 * Google Drive), then its token is checked by our server. If our server isn't reachable, Google sign-in still
 * connects Google Drive backups as before.
 * After the login the account's data is opened with the main password (SyncKey.tsx); nothing is synced before that. Then, if
 * this device and the account both have data, the user is asked whether to merge them (MergeData.tsx, 0.22.0). Adding a phone
 * number or Google account that already has an account of its own leads there too.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Smartphone } from 'lucide-react';
import { googleAccessToken } from '../lib/google-drive';
import { ApiError, call, deviceName, saveSession, session, type AccountUser } from '../lib/server';
import { finishLogin, syncNow } from '../lib/sync';
import { useSettings } from '../lib/settings';
import { CODE_LENGTH, codeDigits as digits, listenForCode } from '../lib/otp';
import { CODE_OK_MS, CodeBoxes } from './CodeBoxes';
import { useGoogleSignIn } from './GoogleSignIn';
import { useMerge } from './MergeData';
import { useSyncKey } from './SyncKey';
import { FieldError } from './Form';
import { Sheet, useToast } from './ui';
import type { Key } from '../lib/i18n';

type Step = null | { kind: 'phone'; phone: string; err?: string } | { kind: 'code'; phone: string; code: string; wait: number; err?: string; test?: string; /** The server accepted it: the check mark is on the screen. */ ok?: boolean };
interface Login {
  token: string;
  user: AccountUser;
  linked?: boolean;
  /** It has an account of its own: `token` is a login for that one. */
  conflict?: boolean;
}

const KNOWN = ['bad-phone', 'bad-code', 'wrong-code', 'code-expired', 'wait', 'too-many', 'sms-not-set-up', 'sms-failed', 'google-not-set-up', 'google-unreachable', 'bad-token', 'linked-elsewhere', 'offline', 'no-server'];
export const loginErrorKey = (e: unknown): Key => {
  if (!(e instanceof ApiError)) return 'lg.err.other';
  if (e.status === 0) return 'lg.err.offline';
  if (!e.data.error) return 'lg.err.no-server'; // something answered, but not our server
  return (`lg.err.${KNOWN.includes(e.code) ? e.code : 'other'}`) as Key;
};

export const accountName = (u: AccountUser | null | undefined) => (u ? u.phone ?? u.email ?? '' : '');

export function useLogin(onDone?: () => void): { openPhone: () => void; google: () => Promise<void>; busy: boolean; ui: ReactNode } {
  const { t, lang } = useSettings();
  const toast = useToast();
  const key = useSyncKey(onDone);
  const [step, setStep] = useState<Step>(null);
  const [busy, setBusy] = useState(false);
  const merge = useMerge(onDone);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (step?.kind !== 'code') return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [step?.kind]);

  /** A login (or link) answered by the server. */
  const done = async (r: Login) => {
    const cur = session();
    if (r.linked && cur) {
      saveSession({ ...cur, token: r.token, user: r.user });
      setStep(null);
      toast(t('lg.linked'));
      syncNow();
      return onDone?.();
    }
    setStep(null);
    if (r.conflict) return merge.account(r);
    finishLogin(r.token, r.user);
    await key.open();
  };

  // The code can come straight from its SMS (lib/otp.ts): listening starts before the SMS is asked for.
  const stopListening = useRef<() => void>(() => undefined);
  const stop = () => {
    stopListening.current();
    stopListening.current = () => undefined;
  };
  useEffect(() => stop, []);
  const checking = useRef(false);
  const fromSms = useRef<(code: string) => void>(() => undefined);
  fromSms.current = (code) => step?.kind === 'code' && !step.ok && checkCode(code);
  const close = () => {
    stop();
    setStep(null);
  };

  const sendCode = async (phone: string) => {
    setBusy(true);
    stop();
    stopListening.current = listenForCode((code) => fromSms.current(code));
    try {
      const r = await call<{ wait: number; devCode?: string }>('POST', '/api/auth/code', { phone });
      setStep({ kind: 'code', phone, code: '', wait: Date.now() + r.wait * 1000, test: r.devCode });
      if (r.devCode) toast(t('lg.testCode').replace('{c}', r.devCode));
    } catch (e) {
      stop();
      const wait = e instanceof ApiError && e.code === 'wait' ? Number(e.data.wait) || 60 : 0;
      if (wait && step?.kind === 'code') setStep({ ...step, wait: Date.now() + wait * 1000 });
      else setStep({ kind: 'phone', phone, err: t(loginErrorKey(e)) });
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (code: string) => {
    if (step?.kind !== 'code' || checking.current) return;
    checking.current = true;
    setBusy(true);
    setStep({ ...step, code, err: undefined });
    try {
      const r = await call<Login>('POST', '/api/auth/phone', { phone: step.phone, code, device: deviceName(), merge: true });
      stop();
      setStep({ ...step, code, err: undefined, ok: true });
      await new Promise((go) => setTimeout(go, CODE_OK_MS));
      await done(r);
    } catch (e) {
      setStep({ ...step, code, err: t(loginErrorKey(e)) });
    } finally {
      checking.current = false;
      setBusy(false);
    }
  };

  // Google: pick the account (also connects Drive), then log in to our server with its token.
  const g = useGoogleSignIn(async () => {
    const token = await googleAccessToken();
    if (!token) return;
    setBusy(true);
    try {
      await done(await call<Login>('POST', '/api/auth/google', { accessToken: token, device: deviceName(), merge: true }));
    } catch (e) {
      // No server yet: Google Drive backup still works (as in Part 5); other errors are shown.
      if (!(e instanceof ApiError && (e.status === 0 || !e.data.error))) toast({ text: t(loginErrorKey(e)), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  });

  const trySend = () => {
    if (step?.kind !== 'phone') return;
    const phone = digits(step.phone);
    if (phone.length < 10) setStep({ ...step, err: t('lg.err.bad-phone') });
    else sendCode(phone);
  };
  const left = step?.kind === 'code' ? Math.max(0, Math.ceil((step.wait - now) / 1000)) : 0;
  const fmt = (n: number | string) => (lang === 'fa' ? String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]) : String(n));

  const ui = (
    <>
      <Sheet
        open={!!step}
        onClose={close}
        title={t('lg.phone')}
        footer={
          step?.kind === 'phone' ? (
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={trySend}>{t('lg.sendCode')}</button>
          ) : step?.kind === 'code' ? (
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={() => (step.code.length === CODE_LENGTH ? checkCode(step.code) : setStep({ ...step, err: t('lg.err.bad-code') }))}>{t('lg.enter')}</button>
          ) : undefined
        }
      >
        {step?.kind === 'phone' && (
          <label className="field">
            <span className="field-label">{t('lg.phoneLabel')}</span>
            <input className="input" dir="ltr" type="tel" inputMode="tel" autoComplete="tel" placeholder={fmt('09121234567')} value={step.phone}
              onChange={(e) => setStep({ kind: 'phone', phone: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && trySend()} />
            <FieldError text={step.err} />
          </label>
        )}
        {step?.kind === 'code' && (
          <>
            <p className="small">{t('lg.codeSent').replace('{p}', fmt(step.phone))}</p>
            <div className="field">
              <CodeBoxes value={step.code} state={step.ok ? 'ok' : busy ? 'checking' : step.err ? 'wrong' : 'typing'}
                onChange={(code) => setStep({ ...step, code, err: undefined })} onFull={checkCode} />
              <FieldError text={step.err} />
            </div>
            {step.test && <p className="muted small">{t('lg.testCode').replace('{c}', fmt(step.test))}</p>}
            <div className="bk-actions">
              {/* No timer on screen (Ali, 18 Dec): "send again" just appears once the server allows a new code. */}
              {left <= 0 && <button type="button" className="link-btn" disabled={busy} onClick={() => sendCode(step.phone)}>{t('lg.resend')}</button>}
              <button type="button" className="link-btn" disabled={busy} onClick={() => { stop(); setStep({ kind: 'phone', phone: step.phone }); }}>{t('lg.changePhone')}</button>
            </div>
          </>
        )}
      </Sheet>

      {g.sheet}
      {key.ui}
      {merge.ui}
    </>
  );

  return { openPhone: () => setStep({ kind: 'phone', phone: '' }), google: g.signIn, busy: busy || g.busy || key.busy || merge.busy, ui };
}

export const PhoneIcon = () => <Smartphone size={18} />;
