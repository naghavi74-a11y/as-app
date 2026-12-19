import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Delete, Fingerprint, Lock as LockIcon } from 'lucide-react';
import { LogoHorizontal } from './Logo';
import { db } from '../lib/db';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { awayTooLong, bioOn, checkPin, clearAway, lockOn, markAway, PIN_LENGTH, verifyBio, waitSeconds } from '../lib/lock';
import { Sheet } from './ui';

/** Six dots and a number pad. Calls onDone with the full PIN. */
/** `tick` changes on every wrong try, so the dots shake and clear each time. */
export function PinPad({ title, hint, error, tick = 0, onDone, extra }: { title: string; hint?: string; error?: string; tick?: number; onDone: (pin: string) => void; extra?: ReactNode }) {
  const { lang, t } = useSettings();
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  useEffect(() => {
    if (!tick) return;
    setShake(true);
    setPin('');
    const id = setTimeout(() => setShake(false), 400);
    return () => clearTimeout(id);
  }, [tick]);
  const press = (d: string) => {
    if (pin.length >= PIN_LENGTH) return;
    const next = pin + d;
    setPin(next);
    if (next.length === PIN_LENGTH) setTimeout(() => {
      onDone(next);
      setPin('');
    }, 120);
  };
  // A computer keyboard works too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const d = '۰۱۲۳۴۵۶۷۸۹'.indexOf(e.key) >= 0 ? String('۰۱۲۳۴۵۶۷۸۹'.indexOf(e.key)) : e.key;
      if (/^\d$/.test(d)) press(d);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div className="pin">
      <p className="pin-title">{title}</p>
      {hint && <p className="muted small pin-hint">{hint}</p>}
      <div className={'pin-dots' + (shake ? ' is-shake' : '')} aria-label={title} role="status">
        {Array.from({ length: PIN_LENGTH }, (_, i) => <span key={i} className={i < pin.length ? 'is-on' : ''} />)}
      </div>
      <p className="form-error pin-error" role="alert">{error || ' '}</p>
      <div className="pin-pad" dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" onClick={() => press(d)}>{localDigits(d, lang)}</button>
        ))}
        <span>{extra}</span>
        <button type="button" onClick={() => press('0')}>{localDigits('0', lang)}</button>
        <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} aria-label={t('sec.erase1')} title={t('sec.erase1')}><Delete size={22} /></button>
      </div>
    </div>
  );
}

/** Wipes every bit of A&S data on this device (forgotten PIN). */
async function eraseAll() {
  await db.delete();
  for (const k of Object.keys(localStorage)) if (k.startsWith('as.')) localStorage.removeItem(k);
  sessionStorage.clear();
  location.replace(location.pathname);
}

/**
 * Covers the whole app until the PIN or fingerprint is given: when the app starts, and after 2 minutes in the
 * background. Nothing of the app is drawn while locked.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const { t } = useSettings();
  const [locked, setLocked] = useState(lockOn);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [wait, setWait] = useState(waitSeconds);
  const [forgot, setForgot] = useState(false);
  const [confirm, setConfirm] = useState('');
  const asking = useRef(false);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') markAway();
      else if (lockOn() && awayTooLong()) setLocked(true);
      else clearAway();
    };
    const onChange = () => !lockOn() && setLocked(false);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('as-lock-changed', onChange);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('as-lock-changed', onChange);
    };
  }, []);

  const bio = async () => {
    if (asking.current || !bioOn()) return;
    asking.current = true;
    const ok = await verifyBio({ title: t('sec.bioTitle'), cancel: t('sec.usePin') });
    asking.current = false;
    if (ok) unlock();
  };
  const unlock = () => {
    clearAway();
    setError('');
    setLocked(false);
  };

  // Ask for the fingerprint as soon as the lock shows.
  useEffect(() => {
    if (locked && bioOn()) bio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  useEffect(() => {
    if (!wait) return;
    const id = setInterval(() => setWait(waitSeconds()), 1000);
    return () => clearInterval(id);
  }, [wait]);

  if (!locked) return <>{children}</>;

  const tryPin = (pin: string) => {
    if (waitSeconds()) return setWait(waitSeconds());
    if (checkPin(pin)) return unlock();
    setWait(waitSeconds());
    setError(t('sec.wrongPin'));
    setTick((n) => n + 1);
  };

  return (
    <div className="lock-screen">
      <div className="lock-top"><LogoHorizontal height={44} tone="dark" /><LockIcon size={20} aria-hidden="true" /></div>
      {wait ? (
        <p className="pin-title">{t('sec.wait').replace('{s}', String(wait))}</p>
      ) : (
        <PinPad
          title={t('sec.enterPin')}
          error={error}
          tick={tick}
          onDone={tryPin}
          extra={bioOn() ? <button type="button" onClick={bio} aria-label={t('sec.bioTitle')} title={t('sec.bioTitle')}><Fingerprint size={26} /></button> : null}
        />
      )}
      <button type="button" className="link-btn" onClick={() => setForgot(true)}>{t('sec.forgot')}</button>
      <Sheet open={forgot} onClose={() => setForgot(false)} title={t('sec.forgot')}>
        <p>{t('sec.forgotText')}</p>
        <label className="field">
          <span className="field-label">{t('sec.forgotType')}</span>
          <input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        <button type="button" className="btn-primary is-block tone-expense" disabled={confirm.trim() !== t('sec.forgotWord')} onClick={eraseAll}>{t('sec.eraseAll')}</button>
      </Sheet>
    </div>
  );
}
