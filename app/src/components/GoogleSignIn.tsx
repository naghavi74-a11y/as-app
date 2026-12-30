/**
 * Signing in with Google (0.8.1), shared by the first-launch screen and the Security screen.
 * Any user can sign in with any Google account; the account picked is linked to this phone's data (account.ts), and
 * backups go to that account's Drive. Signing in with a different account than the one the data is linked to asks
 * first.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { dataOwner, sameAccount, setDataOwner } from '../lib/account';
import { backToDrive, disconnectDrive, driveAccount, googleAvailable, googleError, prepareGoogle, signInGoogle } from '../lib/google-drive';
import { useSettings } from '../lib/settings';
import { Sheet, useToast } from './ui';

export function useGoogleSignIn(onDone?: (email: string) => void): { signIn: () => Promise<void>; busy: boolean; sheet: ReactNode } {
  const { t } = useSettings();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [other, setOther] = useState<null | { owner: string; email: string; before?: string }>(null);
  useEffect(prepareGoogle, []);

  const signIn = async () => {
    if (!googleAvailable()) return toast(t('acc.notReady'));
    setBusy(true);
    const before = driveAccount();
    const email = await signInGoogle();
    setBusy(false);
    if (email === null) {
      const why = googleError();
      if (why !== 'cancelled') toast({ text: t(why === 'setup' ? 'acc.notSetUp' : 'acc.failed'), tone: 'warn' });
      return;
    }
    const owner = dataOwner();
    if (owner && email && !sameAccount(owner, email)) return setOther({ owner, email, before });
    if (email && !owner) setDataOwner(email);
    toast(t('acc.signedIn'));
    onDone?.(email);
  };

  const link = () => {
    if (!other) return;
    setDataOwner(other.email);
    setOther(null);
    toast(t('acc.signedIn'));
    onDone?.(other.email);
  };
  const cancel = () => {
    if (other?.before) backToDrive(other.before);
    else disconnectDrive();
    setOther(null);
  };

  const sheet = (
    <Sheet
      open={!!other}
      onClose={cancel}
      title={t('acc.otherTitle')}
      footer={
        <div className="foot-row">
          <button type="button" className="btn-ghost" onClick={cancel}>{t('cancel')}</button>
          <button type="button" className="btn-primary is-block" onClick={link}>{t('acc.linkTo').replace('{e}', other?.email ?? '')}</button>
        </div>
      }
    >
      {other && <p>{t('acc.otherText').replace('{o}', other.owner).replace(/\{e\}/g, other.email)}</p>}
    </Sheet>
  );

  return { signIn, busy, sheet };
}

/** Google's "G", for the sign-in buttons. */
export const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);
