/**
 * First launch (0.8.1, Shahab; Part 6): one welcome screen that offers login with a phone number or Google, explains
 * why (backup and sync across devices), and has "Not now". It never blocks the app: "Not now" opens the app at once, and sign-in stays possible later
 * from More → Security & backup. In the Android app, leaving this screen then asks Android for SMS access, so bank
 * SMS are read automatically from the start.
 * Shown once per phone (`as.onboard.v1`). The fuller new-user guide is planned for Part 7.
 */
import { useState, type ReactNode } from 'react';
import { CloudUpload } from 'lucide-react';
import { useSettings } from '../lib/settings';
import { isAndroidApp, turnOn } from '../lib/sms-native';
import { GoogleG } from './GoogleSignIn';
import { PhoneIcon, useLogin } from './Login';
import { useToast } from './ui';

const DONE = 'as.onboard.v1';
export const onboardingDone = () => !!localStorage.getItem(DONE);

export function Onboarding({ children }: { children: ReactNode }) {
  const { t } = useSettings();
  const toast = useToast();
  const [done, setDone] = useState(onboardingDone);

  const finish = (skipped: boolean) => {
    localStorage.setItem(DONE, String(Date.now()));
    setDone(true);
    if (skipped) toast(t('onb.skipped'));
    // Android: ask for SMS access right away (Android shows its own permission window).
    if (isAndroidApp()) turnOn().catch(() => undefined);
  };
  const login = useLogin(() => finish(false));

  if (done) return <>{children}</>;
  return (
    <div className="onboard" role="dialog" aria-labelledby="onb-title">
      <div className="onboard-body">
        <img className="onboard-logo" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={72} height={72} />
        <h1 id="onb-title">{t('onb.welcome')}</h1>
        <section className="card onboard-card">
          <h2><CloudUpload size={20} /> {t('onb.loginTitle')}</h2>
          <p>{t('onb.googleText')}</p>
          <button type="button" className="btn-primary is-block" onClick={login.openPhone}><PhoneIcon /> {t('lg.phone')}</button>
          <button type="button" className="btn-google is-block" disabled={login.busy} onClick={login.google}><GoogleG /> {t('acc.signIn')}</button>
          <button type="button" className="btn-ghost is-block" onClick={() => finish(true)}>{t('onb.notNow')}</button>
          <p className="muted small">{t('onb.later')}</p>
        </section>
      </div>
      {login.ui}
    </div>
  );
}
