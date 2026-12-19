import { useEffect, useState } from 'react';
import { Cloud, CloudUpload, Download, Fingerprint, KeyRound, Lock, LogOut, RefreshCw, RotateCcw, Upload, UserRound } from 'lucide-react';
import { PinPad } from '../components/Lock';
import { Sheet, SubScreen, useToast } from '../components/ui';
import { checkPassword, hasPassword, info, makeBackup, open as openBackup, restoreTables, setInfo, setPassword, type OpenError } from '../lib/backup';
import { GoogleG } from '../components/GoogleSignIn';
import { accountName, PhoneIcon, useLogin } from '../components/Login';
import { sessionUser } from '../lib/server';
import { logout, pendingCount, syncNow, syncState } from '../lib/sync';
import { dataOwner, sameAccount } from '../lib/account';
import { disconnectDrive, downloadBackup, driveAccount, driveAvailable, driveConnected, listBackups, uploadBackup, type DriveFile } from '../lib/google-drive';
import { formatJalali } from '../components/Inputs';
import { bioAvailable, bioOn, checkPin, disableBio, enableBio, lockOn, removeLock, setPin } from '../lib/lock';
import { shareText } from '../lib/save-file';
import { useSettings } from '../lib/settings';
import { localDigits } from '../lib/money';
import type { Key } from '../lib/i18n';

/** Re-reads lock / backup state when it changes. */
function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((n) => n + 1);
    window.addEventListener('as-lock-changed', f);
    window.addEventListener('as-backup-changed', f);
    window.addEventListener('as-account-changed', f);
    window.addEventListener('as-sync-changed', f);
    return () => {
      window.removeEventListener('as-lock-changed', f);
      window.removeEventListener('as-backup-changed', f);
      window.removeEventListener('as-account-changed', f);
      window.removeEventListener('as-sync-changed', f);
    };
  }, []);
}

const when = (ms: number, lang: 'fa' | 'en') => {
  const d = new Date(ms);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${formatJalali(iso, lang, true, false)} ${d.toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

type PinFlow = null | { step: 'new' | 'again' | 'old' | 'off'; first?: string; then?: 'change' | 'off' };

export function SecurityScreen({ onBack }: { onBack: () => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  useTick();
  const [pin, setPinFlow] = useState<PinFlow>(null);
  const [pinErr, setPinErr] = useState('');
  const [pinTick, setPinTick] = useState(0);
  const [canBio, setCanBio] = useState(false);
  const [pw, setPw] = useState<null | { a: string; b: string; old: string }>(null);
  const [restore, setRestore] = useState<null | { text: string; password: string; error?: OpenError; ok?: boolean; other?: string }>(null);
  const [driveList, setDriveList] = useState<DriveFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const login = useLogin();
  const user = sessionUser();
  const sync = syncState();
  const [syncing, setSyncing] = useState(false);
  const [out, setOut] = useState(false);
  const canBackup = !!user || driveConnected();
  const doLogout = async (erase: boolean) => {
    setOut(false);
    await logout(erase);
    toast(t('acc2.loggedOut'));
  };
  const b = info();

  useEffect(() => {
    bioAvailable().then(setCanBio);
  }, []);

  // ---------------- lock ----------------
  const pinDone = (p: string) => {
    if (!pin) return;
    const wrong = () => {
      setPinErr(t('sec.wrongPin'));
      setPinTick((n) => n + 1);
    };
    if (pin.step === 'new') return setPinFlow({ ...pin, step: 'again', first: p }), setPinErr('');
    if (pin.step === 'again') {
      if (p !== pin.first) {
        setPinErr(t('sec.pinMismatch'));
        setPinTick((n) => n + 1);
        return setPinFlow({ step: 'new', then: pin.then });
      }
      setPin(p);
      setPinFlow(null);
      return toast({ text: t('sec.pinSaved'), tone: 'ok' });
    }
    // 'old': the current PIN first (change or turn off)
    if (!checkPin(p)) return wrong();
    setPinErr('');
    if (pin.then === 'off') {
      removeLock();
      setPinFlow(null);
      return toast(t('sec.lockOff'));
    }
    setPinFlow({ step: 'new', then: 'change' });
  };
  const pinTitle: Record<string, Key> = { new: 'sec.newPin', again: 'sec.againPin', old: 'sec.oldPin' };

  const toggleBio = async (on: boolean) => {
    if (!on) return disableBio();
    if (!(await enableBio({ title: t('sec.bioTitle'), cancel: t('cancel') }))) toast(t('sec.bioFailed'));
  };

  // ---------------- backup ----------------
  const savePw = () => {
    if (!pw) return;
    if (hasPassword() && !checkPassword(pw.old)) return toast(t('bk.wrongOld'));
    if (pw.a.length < 6) return toast(t('bk.pwShort'));
    if (pw.a !== pw.b) return toast(t('bk.pwMismatch'));
    setPassword(pw.a);
    setPw(null);
    toast({ text: t('bk.pwSaved'), tone: 'ok' });
  };

  const backupFile = async () => {
    if (!hasPassword()) return setPw({ a: '', b: '', old: '' });
    setBusy(true);
    try {
      const { text, name } = await makeBackup(t('more.version'));
      await shareText(text, name, t('bk.title'));
    } finally {
      setBusy(false);
    }
  };

  const toDrive = async () => {
    if (!hasPassword()) return setPw({ a: '', b: '', old: '' });
    setBusy(true);
    try {
      const { text, name } = await makeBackup(t('more.version'));
      await uploadBackup(text, name, true);
      setInfo({ lastAuto: Date.now(), lastAutoError: undefined });
      toast(t('bk.driveDone'));
    } catch {
      toast(t('bk.driveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const showDriveList = async () => {
    setBusy(true);
    try {
      setDriveList(await listBackups(true));
    } catch {
      toast(t('bk.driveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then((text) => setRestore({ text, password: '' }));
  };
  const fromDrive = async (f: DriveFile) => {
    setBusy(true);
    try {
      const text = await downloadBackup(f.id);
      setDriveList(null);
      setRestore({ text, password: '' });
    } catch {
      toast(t('bk.driveFailed'));
    } finally {
      setBusy(false);
    }
  };
  const doRestore = async () => {
    if (!restore) return;
    const r = openBackup(restore.text, restore.password);
    if ('error' in r) return setRestore({ ...restore, error: r.error });
    // A backup of another Google account: say so once, restore on the second tap.
    const owner = dataOwner();
    if (r.account && owner && !sameAccount(r.account, owner) && restore.other !== r.account) return setRestore({ ...restore, other: r.account });
    await restoreTables(r.tables);
    setRestore(null);
    toast(t('bk.restored'));
  };

  const autoReady = hasPassword() && driveConnected();

  return (
    <SubScreen title={t('sec.title')} onBack={onBack}>
      {/* ---------- account (Part 6) ---------- */}
      <section className="card">
        <h2><UserRound size={18} /> {t('acc2.title')}</h2>
        {user ? (
          <>
            <p className="small">{t('acc2.as').replace('{a}', user.phone ? localDigits(user.phone, lang) : accountName(user))}{user.phone && user.email ? ` · ${user.email}` : ''}</p>
            <p className="muted small">
              {sync.last ? t('acc2.synced').replace('{d}', when(sync.last, lang)) : t('acc2.never')}
              {pendingCount() > 0 && ` · ${t('acc2.pending').replace('{n}', String(pendingCount()))}`}
            </p>
            {sync.error && <p className="form-error">{t(sync.error === 'offline' ? 'acc2.err.offline' : sync.error === 'update' ? 'acc2.err.update' : 'acc2.err.other')}</p>}
            <div className="bk-actions">
              <button type="button" className="btn-ghost" disabled={syncing} onClick={async () => { setSyncing(true); await syncNow(); setSyncing(false); }}><RefreshCw size={18} /> {t('acc2.syncNow')}</button>
              {!user.phone && <button type="button" className="btn-ghost" onClick={login.openPhone}><PhoneIcon /> {t('acc2.addPhone')}</button>}
              {!user.email && <button type="button" className="btn-ghost" disabled={login.busy} onClick={login.google}><GoogleG /> {t('acc2.addGoogle')}</button>}
              <button type="button" className="link-btn" onClick={() => setOut(true)}><LogOut size={16} /> {t('acc2.logout')}</button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">{t('lg.text')}</p>
            <button type="button" className="btn-primary is-block" onClick={login.openPhone}><PhoneIcon /> {t('lg.phone')}</button>
            <button type="button" className="btn-google is-block" disabled={login.busy} onClick={login.google}><GoogleG /> {t('acc.signIn')}</button>
          </>
        )}
      </section>

      {/* ---------- lock ---------- */}
      <section className="card">
        <h2><Lock size={18} /> {t('sec.lockTitle')}</h2>
        <label className="check-row">
          <input type="checkbox" checked={lockOn()} onChange={(e) => setPinFlow(e.target.checked ? { step: 'new' } : { step: 'old', then: 'off' })} />
          <span>{t('sec.lockOn')}</span>
        </label>
        {lockOn() && (
          <>
            {canBio && (
              <label className="check-row">
                <input type="checkbox" checked={bioOn()} onChange={(e) => toggleBio(e.target.checked)} />
                <span><Fingerprint size={16} /> {t('sec.bioOn')}</span>
              </label>
            )}
            <button type="button" className="link-btn" onClick={() => setPinFlow({ step: 'old', then: 'change' })}><KeyRound size={16} /> {t('sec.changePin')}</button>
          </>
        )}
      </section>

      {/* ---------- backup (Shahab, Part 6: only for a logged-in user) ---------- */}
      <section className="card">
        <h2><CloudUpload size={18} /> {t('bk.title')}</h2>
        {!canBackup ? (
          <p className="muted small">{t('bk.needLogin')}</p>
        ) : (<>
        <p className="muted small">{t('bk.text')}</p>
        <p className="small">{b.last ? t('bk.last').replace('{d}', when(b.last, lang)) : t('bk.never')}</p>

        <div className="bk-actions">
          <button type="button" className="btn-ghost" onClick={() => setPw({ a: '', b: '', old: '' })}><KeyRound size={18} /> {hasPassword() ? t('bk.changePw') : t('bk.setPw')}</button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={backupFile}><Download size={18} /> {t('bk.saveFile')}</button>
          <label className="btn-ghost">
            <Upload size={18} /> {t('bk.restoreFile')}
            <input type="file" accept=".asbackup,application/json,application/octet-stream,text/plain" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>

        <h3 className="bk-sub"><Cloud size={16} /> {t('bk.drive')}</h3>
        {!driveAvailable() ? (
          <p className="muted small">{t('bk.driveSoon')}</p>
        ) : driveConnected() ? (
          <>
            <p className="small">{t('bk.driveAs').replace('{e}', driveAccount() || 'Google')}</p>
            <button type="button" className="link-btn" onClick={disconnectDrive}><LogOut size={16} /> {t('acc.signOut')}</button>
            <label className="check-row">
              <input type="checkbox" checked={b.auto} disabled={!autoReady && !b.auto} onChange={(e) => setInfo({ auto: e.target.checked })} />
              <span>{t('bk.auto')}<small className="muted"> — {t('bk.autoText')}</small></span>
            </label>
            {!hasPassword() && <p className="muted small">{t('bk.autoNeedsPw')}</p>}
            {b.lastAuto && <p className="muted small">{t('bk.lastDrive').replace('{d}', when(b.lastAuto, lang))}</p>}
            {b.lastAutoError && <p className="form-error">{t('bk.autoError')}</p>}
            <div className="bk-actions">
              <button type="button" className="btn-ghost" disabled={busy} onClick={toDrive}><CloudUpload size={18} /> {t('bk.driveNow')}</button>
              <button type="button" className="btn-ghost" disabled={busy} onClick={showDriveList}><RotateCcw size={18} /> {t('bk.driveRestore')}</button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">{t('bk.driveText')}</p>
            <button type="button" className="btn-google is-block" disabled={login.busy} onClick={login.google}><GoogleG /> {t('acc.signIn')}</button>
          </>
        )}
        </>)}
      </section>

      {login.ui}

      {/* log out */}
      <Sheet open={out} onClose={() => setOut(false)} title={t('acc2.logout')}
        footer={
          <div className="foot-col">
            <button type="button" className="btn-primary is-block" onClick={() => doLogout(false)}>{t('acc2.logoutKeep')}</button>
            <button type="button" className="btn-ghost is-block tone-expense" onClick={() => doLogout(true)}>{t('acc2.logoutErase')}</button>
          </div>
        }>
        <p>{t('acc2.logoutText')}</p>
      </Sheet>

      {/* PIN steps */}
      <Sheet open={!!pin} onClose={() => { setPinFlow(null); setPinErr(''); }} title={t('sec.lockTitle')}>
        {pin && <PinPad key={pin.step} title={t(pinTitle[pin.step === 'off' ? 'old' : pin.step])} error={pinErr} tick={pinTick} onDone={pinDone} />}
      </Sheet>

      {/* backup password */}
      <Sheet
        open={!!pw}
        onClose={() => setPw(null)}
        title={hasPassword() ? t('bk.changePw') : t('bk.setPw')}
        footer={<button type="button" className="btn-primary is-block" onClick={savePw}>{t('save')}</button>}
      >
        {pw && (
          <>
            <p className="muted small">{t('bk.pwText')}</p>
            {hasPassword() && (
              <label className="field"><span className="field-label">{t('bk.oldPw')}</span>
                <input className="input" type="password" autoComplete="current-password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} /></label>
            )}
            <label className="field"><span className="field-label">{t('bk.newPw')}</span>
              <input className="input" type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /></label>
            <label className="field"><span className="field-label">{t('bk.againPw')}</span>
              <input className="input" type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></label>
          </>
        )}
      </Sheet>

      {/* Drive backups list */}
      <Sheet open={!!driveList} onClose={() => setDriveList(null)} title={t('bk.driveRestore')}>
        {driveList && !driveList.length && <p className="muted">{t('bk.driveEmpty')}</p>}
        <ul className="list">
          {driveList?.map((f) => (
            <li key={f.id}>
              <button type="button" className="list-row" onClick={() => fromDrive(f)}>
                <span className="list-icon"><Cloud size={18} /></span>
                <span className="list-main"><b>{when(Date.parse(f.createdTime), lang)}</b><small dir="ltr">{f.name}</small></span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>

      {/* restore */}
      <Sheet
        open={!!restore}
        onClose={() => setRestore(null)}
        title={t('bk.restoreTitle')}
        footer={<button type="button" className="btn-primary is-block tone-expense" disabled={!restore?.password} onClick={doRestore}>{t('bk.restoreBtn')}</button>}
      >
        {restore && (
          <>
            <p className="form-error">{t('bk.restoreWarn')}</p>
            <label className="field"><span className="field-label">{t('bk.filePw')}</span>
              <input className="input" type="password" value={restore.password} onChange={(e) => setRestore({ ...restore, password: e.target.value, error: undefined, other: undefined })} /></label>
            {restore.error && <p className="form-error" role="alert">{t(`bk.err.${restore.error}` as Key)}</p>}
            {restore.other && <p className="form-error" role="alert">{t('bk.restoreOther').replace('{a}', restore.other)}</p>}
          </>
        )}
      </Sheet>
    </SubScreen>
  );
}
