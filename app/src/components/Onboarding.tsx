/**
 * The login page of a new user (0.8.1, Shahab; Part 6): login with a phone number or Google, why (backup and sync across
 * devices), and "Not now". It never blocks the app; logging in stays possible from the card on Home and from More.
 *
 * 0.17.0 (Shahab): the app comes first. A new visitor (also the SMS company that reviews the link) lands in the app, and
 * this page comes over it after SHOW_AFTER seconds. It waits while a window is open or something is being typed, and
 * doesn't come at all once the user has logged in with the card on Home.
 *
 * After it: the short guide (Guide.tsx), and in the Android app the question for SMS access.
 * Shown once per phone (`as.onboard.v1`).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { CloudUpload } from 'lucide-react';
import { openWindows, useBackClose } from '../lib/back';
import { accountState } from '../lib/server';
import { useSettings } from '../lib/settings';
import { isAndroidApp, turnOn } from '../lib/sms-native';
import { GoogleG } from './GoogleSignIn';
import { PhoneIcon, useLogin } from './Login';
import { useToast } from './ui';
import { LogoMark } from './Logo';

const DONE = 'as.onboard.v1';
const CHANGED = 'as-welcomed';
/** Seconds in the app, on screen, before the login page comes. */
const SHOW_AFTER = 45;
export const onboardingDone = () => !!localStorage.getItem(DONE);

/** True once the login page has been answered (or wasn't needed). */
export function useWelcomed(): boolean {
  const [done, setDone] = useState(onboardingDone);
  useEffect(() => {
    const f = () => setDone(onboardingDone());
    window.addEventListener(CHANGED, f);
    return () => window.removeEventListener(CHANGED, f);
  }, []);
  return done;
}

const typing = () => !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');

export function Onboarding({ children }: { children: ReactNode }) {
  const done = useWelcomed();
  const toast = useToast();
  const { t } = useSettings();
  const [show, setShow] = useState(false);

  const finish = (skipped: boolean) => {
    if (onboardingDone()) return;
    localStorage.setItem(DONE, String(Date.now()));
    window.dispatchEvent(new Event(CHANGED));
    if (skipped) toast(t('onb.skipped'));
    // Android: ask for SMS access right away (Android shows its own permission window).
    if (isAndroidApp()) turnOn().catch(() => undefined);
  };

  useEffect(() => {
    if (done || show) return;
    let seen = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      seen++;
      if (openWindows() || typing()) return;
      const state = accountState();
      if (state === 'on') finish(false);
      else if (state === 'out' && seen >= SHOW_AFTER) setShow(true);
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, show]);

  return (
    <>
      {children}
      {show && !done && <LoginPage onDone={finish} />}
    </>
  );
}

function LoginPage({ onDone }: { onDone: (skipped: boolean) => void }) {
  const { t } = useSettings();
  const login = useLogin(() => onDone(false));
  // Back = "Not now".
  useBackClose(true, () => onDone(true));
  return (
    <div className="onboard" role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <div className="onboard-body">
        <LogoMark size={88} className="onboard-logo" />
        <h1 id="onb-title">{t('onb.welcome')}</h1>
        <section className="card onboard-card">
          <h2><CloudUpload size={20} /> {t('onb.loginTitle')}</h2>
          <p>{t('onb.googleText')}</p>
          <button type="button" className="btn-primary is-block" onClick={login.openPhone}><PhoneIcon /> {t('lg.phone')}</button>
          <button type="button" className="btn-google is-block" disabled={login.busy} onClick={login.google}><GoogleG /> {t('acc.signIn')}</button>
          <button type="button" className="btn-ghost is-block" onClick={() => onDone(true)}>{t('onb.notNow')}</button>
        </section>
      </div>
      {login.ui}
    </div>
  );
}

/** On top of Home until the login page is answered: what this app is, for someone who sees it for the first time. */
export function AboutCard() {
  const { t } = useSettings();
  if (useWelcomed()) return null;
  return (
    <section className="card about-card">
      <LogoMark size={48} />
      <div>
        <h2>{t('onb.aboutTitle')}</h2>
        <p className="muted small">{t('onb.aboutText')}</p>
      </div>
    </section>
  );
}
