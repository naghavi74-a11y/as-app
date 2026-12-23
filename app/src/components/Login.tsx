/**
 * Logging in (Part 6): with a mobile number (a 5-digit code by SMS) or with Google. Shared by the first-launch screen
 * and Security & backup. Logged in already → the other kind is added to the same account.
 *
 * Google: the Google account is picked with the existing Google sign-in (GoogleSignIn.tsx, which also connects
 * Google Drive), then its token is checked by our server. If our server isn't reachable, Google sign-in still
 * connects Google Drive backups as before.
 * After the login the account's data is opened with the sync password (SyncKey.tsx); nothing is synced before that.
 * If this phone's data was synced with a different account, the user is asked before it is replaced.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Smartphone } from 'lucide-react';
import { googleAccessToken } from '../lib/google-drive';
import { ApiError, call, deviceName, saveSession, session, type AccountUser } from '../lib/server';
import { finishLogin, loginKind, syncNow } from '../lib/sync';
import { useSettings } from '../lib/settings';
import { useGoogleSignIn } from './GoogleSignIn';
import { useSyncKey } from './SyncKey';
import { FieldError } from './Form';
import { Sheet, useToast } from './ui';
import type { Key } from '../lib/i18n';

type Step = null | { kind: 'phone'; phone: string; err?: string } | { kind: 'code'; phone: string; code: string; wait: number; err?: string; test?: string };
interface Login {
  token: string;
  user: AccountUser;
  linked?: boolean;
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
  const [other, setOther] = useState<Login | null>(null);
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
    if (loginKind(r.user) === 'other') {
      setStep(null);
      return setOther(r);
    }
    setStep(null);
    finishLogin(r.token, r.user);
    await key.open();
  };

  const sendCode = async (phone: string) => {
    setBusy(true);
    try {
      const r = await call<{ wait: number; devCode?: string }>('POST', '/api/auth/code', { phone });
      setStep({ kind: 'code', phone, code: '', wait: Date.now() + r.wait * 1000, test: r.devCode });
      if (r.devCode) toast(t('lg.testCode').replace('{c}', r.devCode));
    } catch (e) {
      const wait = e instanceof ApiError && e.code === 'wait' ? Number(e.data.wait) || 60 : 0;
      if (wait && step?.kind === 'code') setStep({ ...step, wait: Date.now() + wait * 1000 });
      else setStep({ kind: 'phone', phone, err: t(loginErrorKey(e)) });
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async (code: string) => {
    if (step?.kind !== 'code') return;
    setBusy(true);
    try {
      await done(await call<Login>('POST', '/api/auth/phone', { phone: step.phone, code, device: deviceName() }));
    } catch (e) {
      setStep({ ...step, code, err: t(loginErrorKey(e)) });
    } finally {
      setBusy(false);
    }
  };

  // Google: pick the account (also connects Drive), then log in to our server with its token.
  const g = useGoogleSignIn(async () => {
    const token = await googleAccessToken();
    if (!token) return;
    setBusy(true);
    try {
      await done(await call<Login>('POST', '/api/auth/google', { accessToken: token, device: deviceName() }));
    } catch (e) {
      // No server yet: Google Drive backup still works (as in Part 5); other errors are shown.
      if (!(e instanceof ApiError && (e.status === 0 || !e.data.error))) toast({ text: t(loginErrorKey(e)), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  });

  const digits = (s: string) => s.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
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
        onClose={() => setStep(null)}
        title={t('lg.phone')}
        footer={
          step?.kind === 'phone' ? (
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={trySend}>{t('lg.sendCode')}</button>
          ) : step?.kind === 'code' ? (
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={() => (step.code.length === 5 ? checkCode(step.code) : setStep({ ...step, err: t('lg.err.bad-code') }))}>{t('lg.enter')}</button>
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
            <label className="field">
              <span className="field-label">{t('lg.codeLabel')}</span>
              <input className="input code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={5} value={fmt(step.code)}
                onChange={(e) => {
                  const code = digits(e.target.value).slice(0, 5);
                  setStep({ ...step, code, err: undefined });
                  if (code.length === 5) checkCode(code);
                }} />
              <FieldError text={step.err} />
            </label>
            {step.test && <p className="muted small">{t('lg.testCode').replace('{c}', fmt(step.test))}</p>}
            <div className="bk-actions">
              {/* No timer on screen (Ali, 18 Dec): "send again" just appears once the server allows a new code. */}
              {left <= 0 && <button type="button" className="link-btn" disabled={busy} onClick={() => sendCode(step.phone)}>{t('lg.resend')}</button>}
              <button type="button" className="link-btn" onClick={() => setStep({ kind: 'phone', phone: step.phone })}>{t('lg.changePhone')}</button>
            </div>
          </>
        )}
      </Sheet>

      <Sheet
        open={!!other}
        onClose={() => {
          if (other) call('POST', '/api/logout', {}, other.token).catch(() => undefined);
          setOther(null);
        }}
        title={t('lg.otherTitle')}
        footer={
          <button type="button" className="btn-primary is-block tone-expense" disabled={busy} onClick={async () => {
            if (!other) return;
            finishLogin(other.token, other.user, true);
            setOther(null);
            await key.open();
          }}>{t('lg.otherOk')}</button>
        }
      >
        {other && <p>{t('lg.otherText').replace(/\{a\}/g, fmt(accountName(other.user)))}</p>}
      </Sheet>
      {g.sheet}
      {key.ui}
    </>
  );

  return { openPhone: () => setStep({ kind: 'phone', phone: '' }), google: g.signIn, busy: busy || g.busy || key.busy, ui };
}

export const PhoneIcon = () => <Smartphone size={18} />;
