import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, Delete, Fingerprint, KeyRound, ShieldCheck, X } from 'lucide-react';
import { LogoHorizontal } from './Logo';
import { db } from '../lib/db';
import { formatNumber, localDigits } from '../lib/money';
import { useBackClose } from '../lib/back';
import { introOver } from '../lib/intro';
import { useSettings } from '../lib/settings';
import { awayTooLong, bioAvailable, bioOn, checkPin, clearAway, disableBio, enableBio, lockOn, markAway, PIN_LENGTH, removeLock, setPin as savePin, verifyBio, waitSeconds } from '../lib/lock';
import { FieldError, FormAlert, need, useForm } from './Form';
import { Sheet, Switch, useToast } from './ui';

/**
 * Title, six dots and a number pad that fills the lower part of the screen, under the thumb. Calls onDone with the full
 * PIN. `tick` changes on every wrong try, so the dots shake and clear each time. `keys` = false while a wait is on.
 */
export function PinPad({ title, error, tick = 0, onDone, extra, off = false }: { title: string; error?: string; tick?: number; onDone: (pin: string) => void; extra?: ReactNode; off?: boolean }) {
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
    if (off || pin.length >= PIN_LENGTH) return;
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
      if (document.querySelector('.sheet')) return; // typing in a dialog on top of the lock
      const d = '۰۱۲۳۴۵۶۷۸۹'.indexOf(e.key) >= 0 ? String('۰۱۲۳۴۵۶۷۸۹'.indexOf(e.key)) : e.key;
      if (/^\d$/.test(d)) press(d);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div className="pin">
      <div className="pin-head">
        <h2 className="pin-title">{title}</h2>
        <div className={'pin-dots' + (shake ? ' is-shake' : '')} aria-label={`${title}: ${localDigits(String(pin.length), lang)} / ${localDigits(String(PIN_LENGTH), lang)}`} role="status">
          {Array.from({ length: PIN_LENGTH }, (_, i) => <span key={i} className={i < pin.length ? 'is-on' : ''} />)}
        </div>
        <p className="pin-error" role="alert">{error || ' '}</p>
      </div>
      <div className="pin-pad" dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" disabled={off} onClick={() => press(d)}>{localDigits(d, lang)}</button>
        ))}
        {extra ?? <span />}
        <button type="button" disabled={off} onClick={() => press('0')}>{localDigits('0', lang)}</button>
        <button type="button" className="is-tool" disabled={!pin.length} onClick={() => setPin((p) => p.slice(0, -1))} aria-label={t('sec.erase1')} title={t('sec.erase1')}><Delete size={26} /></button>
      </div>
    </div>
  );
}

/** Checks the current PIN, with the growing wait after 5 wrong tries (lock screen, change PIN, turn off). */
function usePinCheck(onOk: () => void) {
  const { t, lang } = useSettings();
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [wait, setWait] = useState(waitSeconds);
  useEffect(() => {
    if (!wait) return;
    const id = setInterval(() => setWait(waitSeconds()), 1000);
    return () => clearInterval(id);
  }, [wait]);
  const tryPin = (pin: string) => {
    if (waitSeconds()) return setWait(waitSeconds());
    if (checkPin(pin)) {
      setError('');
      return onOk();
    }
    setWait(waitSeconds());
    setError(t('sec.wrongPin'));
    setTick((n) => n + 1);
  };
  return { tryPin, tick, off: wait > 0, error: wait ? t('sec.wait').replace('{s}', localDigits(String(wait), lang)) : error };
}

/** Wipes every bit of TraWealth data on this device (forgotten PIN). */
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
  const [locked, setLocked] = useState(lockOn);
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
  if (!locked) return <>{children}</>;
  return <LockScreen onOpen={() => { clearAway(); setLocked(false); }} />;
}

function LockScreen({ onOpen }: { onOpen: () => void }) {
  const { t } = useSettings();
  const [forgot, setForgot] = useState(false);
  const [confirm, setConfirm] = useState('');
  const erase = useForm([forgot], () => [need(confirm.trim() !== t('sec.forgotWord'), 'word', t('form.needErase').replace('{w}', t('sec.forgotWord')))]);
  const asking = useRef(false);
  const check = usePinCheck(onOpen);
  const withBio = bioOn();
  const bio = async () => {
    if (asking.current || !withBio) return;
    asking.current = true;
    const ok = await verifyBio({ title: t('sec.bioTitle'), cancel: t('sec.usePin') });
    asking.current = false;
    if (ok) onOpen();
  };
  // Ask for the fingerprint as soon as the lock shows: at the start, after the logo's motion (0.25.1).
  useEffect(() => {
    let left = false;
    introOver().then(() => { if (!left) bio(); });
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="lock-screen">
      <div className="lock-top"><LogoHorizontal height={40} tone="dark" /></div>
      <PinPad
        title={t('sec.enterPin')}
        error={check.error}
        tick={check.tick}
        off={check.off}
        onDone={check.tryPin}
        extra={withBio ? <button type="button" className="is-tool is-bio" onClick={bio} aria-label={t('sec.bioTitle')} title={t('sec.bioTitle')}><Fingerprint size={30} /></button> : undefined}
      />
      <div className="lock-foot"><button type="button" className="link-btn" onClick={() => setForgot(true)}>{t('sec.forgot')}</button></div>
      <Sheet open={forgot} onClose={() => setForgot(false)} title={t('sec.forgot')}>
        <p>{t('sec.forgotText')}</p>
        <label className="field">
          <span className="field-label">{t('sec.forgotType')}</span>
          <input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <FieldError text={erase.err('word')} />
        </label>
        <FormAlert form={erase} inline />
        <button type="button" className="btn-primary is-block tone-expense" onClick={erase.save(eraseAll)}>{t('sec.eraseAll')}</button>
      </Sheet>
    </div>
  );
}

// =====================================================================================
// Settings: turning the lock on, step by step (0.12.0, Shahab)
// =====================================================================================
type Flow = 'on' | 'change' | 'off';
type Step = 'old' | 'new' | 'again' | 'bio' | 'done';

/**
 * One full screen for everything about the PIN. Turning on: choose a PIN → type it again → fingerprint (when the phone has
 * one) → done. Changing: current PIN → new → again. Turning off: current PIN. The arrow goes one step back.
 */
function LockFlow({ flow, canBio, onClose }: { flow: Flow; canBio: boolean; onClose: () => void }) {
  const { t, lang, dir } = useSettings();
  const toast = useToast();
  const steps: Step[] = flow === 'on' ? ['new', 'again', ...(canBio ? (['bio'] as const) : []), 'done'] : flow === 'change' ? ['old', 'new', 'again'] : ['old'];
  const [step, setStep] = useState<Step>(steps[0]);
  const [first, setFirst] = useState('');
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [bio, setBio] = useState<'ask' | 'wait' | 'failed'>('ask');
  const box = useRef<HTMLDivElement>(null);
  const at = steps.indexOf(step);
  const counted = steps.filter((s) => s !== 'done');

  const check = usePinCheck(() => {
    if (flow === 'change') return setStep('new');
    removeLock();
    toast(t('sec.lockOff'));
    onClose();
  });
  const again = (pin: string) => {
    if (pin !== first) {
      setError(t('sec.pinMismatch'));
      setTick((n) => n + 1);
      return setStep('new');
    }
    savePin(pin);
    if (flow === 'change') {
      toast({ text: t('sec.pinChanged'), tone: 'ok' });
      return onClose();
    }
    setStep(canBio ? 'bio' : 'done');
  };
  const askBio = async () => {
    if (bio === 'wait') return;
    setBio('wait');
    const ok = await enableBio({ title: t('sec.bioTitle'), cancel: t('cancel') });
    if (ok) setStep('done');
    else setBio('failed');
  };
  // One step back; from the first step, and once the PIN is saved, it closes.
  const back = () => {
    if (step === 'again') return setError(''), setStep('new');
    onClose();
  };
  const backRef = useRef(back);
  backRef.current = back;
  useBackClose(true, back);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      backRef.current();
    };
    document.addEventListener('keydown', esc, true);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', esc, true);
      document.body.style.overflow = '';
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  const Back = dir === 'rtl' ? ChevronRight : ChevronLeft;
  return createPortal(
    <div className="lock-screen lock-flow" role="dialog" aria-modal="true" aria-label={t('sec.lockTitle')} ref={box} tabIndex={-1}>
      <div className="lock-top">
        <button type="button" className="icon-btn" onClick={back} aria-label={step === 'again' ? t('back') : t('close')} title={step === 'again' ? t('back') : t('close')}>
          {step === 'again' ? <Back size={22} /> : <X size={22} />}
        </button>
        {counted.length > 1 && (
          <span className="lock-steps" role="img" aria-label={t('sec.step').replace('{n}', formatNumber(Math.min(at + 1, counted.length), lang)).replace('{all}', formatNumber(counted.length, lang))}>
            {counted.map((s, i) => <i key={s} className={i <= at ? 'is-on' : ''} />)}
          </span>
        )}
      </div>

      {step === 'old' && <PinPad key="old" title={t('sec.oldPin')} error={check.error} tick={check.tick} off={check.off} onDone={check.tryPin} />}
      {step === 'new' && <PinPad key="new" title={t('sec.newPin')} error={error} tick={tick} onDone={(p) => { setFirst(p); setError(''); setStep('again'); }} />}
      {step === 'again' && <PinPad key="again" title={t('sec.againPin')} onDone={again} />}
      {step === 'bio' && (
        <div className="lock-panel" key="bio">
          <span className={'lock-disc' + (bio === 'wait' ? ' is-wait' : '')}><Fingerprint size={64} strokeWidth={1.4} aria-hidden="true" /></span>
          <h2 className="pin-title">{t('sec.bioAsk')}</h2>
          <p className="pin-hint">{t('sec.bioAskText')}</p>
          <p className="pin-error" role="alert">{bio === 'failed' ? t('sec.bioFailed') : ' '}</p>
          <div className="lock-actions">
            <button type="button" className="btn-primary is-block" disabled={bio === 'wait'} onClick={askBio}>{bio === 'wait' ? t('sec.bioWait') : bio === 'failed' ? t('sec.bioRetry') : t('sec.bioYes')}</button>
            <button type="button" className="link-btn" disabled={bio === 'wait'} onClick={() => setStep('done')}>{t('sec.notNow')}</button>
          </div>
        </div>
      )}
      {step === 'done' && (
        <div className="lock-panel" key="done">
          <span className="lock-disc is-done"><Check size={60} strokeWidth={2} aria-hidden="true" /></span>
          <h2 className="pin-title">{t('sec.doneTitle')}</h2>
          <p className="pin-hint">{t('sec.doneText')}</p>
          <div className="lock-actions">
            <button type="button" className="btn-primary is-block" onClick={onClose}>{t('sec.done')}</button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** Security screen: the state of the lock, one button to turn it on, then its few settings. */
export function LockCard() {
  const { t, dir } = useSettings();
  const toast = useToast();
  const [flow, setFlow] = useState<Flow | null>(null);
  const [canBio, setCanBio] = useState(false);
  const [busy, setBusy] = useState(false);
  // Again when the user comes back from the phone's settings, where a fingerprint may have been added.
  useEffect(() => {
    const look = () => document.visibilityState === 'visible' && bioAvailable().then(setCanBio);
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  const on = lockOn();
  const setBio = async (v: boolean) => {
    if (!v) return disableBio();
    setBusy(true);
    const ok = await enableBio({ title: t('sec.bioTitle'), cancel: t('cancel') });
    setBusy(false);
    if (!ok) toast({ text: t('sec.bioFailed'), tone: 'warn' });
  };
  const Go = dir === 'rtl' ? ChevronLeft : ChevronRight;
  return (
    <section className={'card lock-card' + (on ? ' is-on' : '')}>
      <div className="lock-state">
        <span className="lock-badge"><ShieldCheck size={26} aria-hidden="true" /></span>
        <div>
          <h2>{on ? t('sec.lockIs') : t('sec.lockTitle')}</h2>
        </div>
      </div>
      {!on ? (
        <button type="button" className="btn-primary is-block" onClick={() => setFlow('on')}>{t('sec.lockTurnOn')}</button>
      ) : (
        <div className="lock-rows">
          <div className="lock-row">
            <Fingerprint size={20} aria-hidden="true" />
            <span className="lock-row-text">{t('sec.bioRow')}{!canBio && <small>{t('sec.bioNone')}</small>}</span>
            <Switch on={bioOn()} label={t('sec.bioRow')} disabled={busy || (!canBio && !bioOn())} onChange={setBio} />
          </div>
          <button type="button" className="lock-row" onClick={() => setFlow('change')}><KeyRound size={20} aria-hidden="true" /><span className="lock-row-text">{t('sec.changePin')}</span><Go size={18} className="muted" aria-hidden="true" /></button>
          <button type="button" className="lock-row is-danger" onClick={() => setFlow('off')}><X size={20} aria-hidden="true" /><span className="lock-row-text">{t('sec.lockTurnOff')}</span></button>
        </div>
      )}
      {flow && <LockFlow flow={flow} canBio={canBio} onClose={() => setFlow(null)} />}
    </section>
  );
}
