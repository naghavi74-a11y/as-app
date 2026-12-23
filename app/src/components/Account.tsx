/**
 * The account on the screens (0.17.0, Shahab: "as long as the user is not logged in, show the login card").
 * - LoginCard: on top of More (never on Home: Shahab, 23 Dec) and on Security until everything is set: log in → sync password → recovery code kept (and a password that follows the rules).
 * - AccountChip: the round button at the top of Home once logged in; its dot tells how the sync is doing.
 * - AccountRow: the first row of More: the number and the last sync.
 */
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, KeyRound, LifeBuoy, MonitorSmartphone, UserRound } from 'lucide-react';
import { accountState, serverHealth, serverPossible, sessionUser } from '../lib/server';
import { syncState } from '../lib/sync';
import { useSettings } from '../lib/settings';
import { localDigits } from '../lib/money';
import type { Key } from '../lib/i18n';
import { formatJalali } from './Inputs';
import { GoogleG } from './GoogleSignIn';
import { accountName, PhoneIcon, useLogin } from './Login';
import { useSyncKey } from './SyncKey';

/** Shows again when the login or the sync changes. */
export function useAccount() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((n) => n + 1);
    window.addEventListener('as-account-changed', f);
    window.addEventListener('as-sync-changed', f);
    return () => {
      window.removeEventListener('as-account-changed', f);
      window.removeEventListener('as-sync-changed', f);
    };
  }, []);
  return { state: accountState(), user: sessionUser(), sync: syncState() };
}

export const syncErrorKey = (error: string): Key => (error === 'offline' ? 'acc2.err.offline' : error === 'update' ? 'acc2.err.update' : 'acc2.err.other');
export const whenText = (ms: number, lang: 'fa' | 'en') => {
  const d = new Date(ms);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${formatJalali(iso, lang, true, false)} ${d.toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

export function LoginCard() {
  const { t } = useSettings();
  const { state } = useAccount();
  const login = useLogin();
  const { open, busy, ui } = useSyncKey();
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    if (state === 'out') serverHealth().then((h) => setGoogle(!!h?.google));
  }, [state]);
  const [Icon, title] = state === 'locked' ? [KeyRound, 'card.locked' as Key] : state === 'code' ? [LifeBuoy, 'card.code' as Key] : state === 'weak' ? [KeyRound, 'card.weak' as Key] : [MonitorSmartphone, 'card.out' as Key];
  return (
    <>
      {state !== 'on' && serverPossible() && (
        <section className="card login-card">
          <h2><span className="list-icon"><Icon size={20} /></span> {t(title)}</h2>
          {state === 'out' ? (
            <>
              <button type="button" className="btn-primary is-block" disabled={login.busy} onClick={login.openPhone}><PhoneIcon /> {t('lg.phone')}</button>
              {google && <button type="button" className="btn-google is-block" disabled={login.busy} onClick={login.google}><GoogleG /> {t('acc.signIn')}</button>}
            </>
          ) : (
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={open}>{t(state === 'locked' ? 'card.lockedBtn' : state === 'weak' ? 'card.weakBtn' : 'card.codeBtn')}</button>
          )}
        </section>
      )}
      {/* Outside the card: the sheets stay open while the card changes or goes. */}
      {login.ui}
      {ui}
    </>
  );
}

const mood = (a: ReturnType<typeof useAccount>) => (a.state !== 'on' || a.sync.error ? 'is-warn' : 'is-ok');

export function AccountChip({ onOpen }: { onOpen: () => void }) {
  const { t, lang } = useSettings();
  const a = useAccount();
  if (!a.user) return null;
  return (
    <button type="button" className="account-chip" onClick={onOpen} aria-label={`${t('card.chip').replace('{a}', localDigits(accountName(a.user), lang))}${a.sync.error ? `: ${t(syncErrorKey(a.sync.error))}` : ''}`}>
      <UserRound size={20} />
      <span className={`account-dot ${mood(a)}`} />
    </button>
  );
}

export function AccountRow({ onOpen }: { onOpen: () => void }) {
  const { t, lang, dir } = useSettings();
  const a = useAccount();
  if (!a.user) return null;
  return (
    <button type="button" className="card account-row" onClick={onOpen}>
      <span className="list-icon"><UserRound size={20} /></span>
      <span className="list-main">
        <b><bdi>{localDigits(accountName(a.user), lang)}</bdi></b>
        <small className={a.sync.error ? 'is-warn' : 'muted'}>{a.state === 'locked' ? t('acc2.locked') : a.sync.error ? t(syncErrorKey(a.sync.error)) : a.sync.last ? t('acc2.synced').replace('{d}', whenText(a.sync.last, lang)) : t('acc2.never')}</small>
      </span>
      {dir === 'rtl' ? <ChevronLeft size={18} className="muted" /> : <ChevronRight size={18} className="muted" />}
    </button>
  );
}
