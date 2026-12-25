import { useEffect, useState } from 'react';
import { Cloud, CloudCheck, CloudDownload, CloudUpload, Download, KeyRound, LifeBuoy, LogOut, RefreshCw, RotateCcw, ShieldCheck, UserRound } from 'lucide-react';
import { LockCard } from '../components/Lock';
import { FieldError, need, useForm } from '../components/Form';
import { ActRow, Sheet, SubScreen, Switch, useToast } from '../components/ui';
import { checkPassword, hasPassword, info, makeBackup, open as openBackup, restoreTables, setInfo, setPassword, type OpenError } from '../lib/backup';
import { GoogleG } from '../components/GoogleSignIn';
import { accountName, PhoneIcon, useLogin } from '../components/Login';
import { LoginCard, syncErrorKey, useAccount, whenText } from '../components/Account';
import { BeforeMergeRow } from '../components/MergeData';
import { useSyncKey } from '../components/SyncKey';
import { logout, pendingCount, syncNow } from '../lib/sync';
import { dataOwner, sameAccount } from '../lib/account';
import { disconnectDrive, downloadBackup, driveAccount, driveAvailable, driveConnected, listBackups, uploadBackup, type DriveFile } from '../lib/google-drive';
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
    return () => {
      window.removeEventListener('as-lock-changed', f);
      window.removeEventListener('as-backup-changed', f);
    };
  }, []);
}

export function SecurityScreen({ onBack }: { onBack: () => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  useTick();
  const [pw, setPw] = useState<null | { a: string; b: string; old: string }>(null);
  const [restore, setRestore] = useState<null | { text: string; password: string; error?: OpenError; ok?: boolean; other?: string }>(null);
  const [driveList, setDriveList] = useState<DriveFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const login = useLogin();
  const key = useSyncKey();
  const { state, user, sync } = useAccount();
  const [syncing, setSyncing] = useState(false);
  const [out, setOut] = useState(false);
  const canBackup = !!user || driveConnected();
  const doLogout = async (erase: boolean) => {
    setOut(false);
    await logout(erase);
    toast(t('acc2.loggedOut'));
  };
  const b = info();

  // ---------------- backup ----------------
  const pwForm = useForm([!!pw], () => [
    need(hasPassword() && !pw?.old, 'old', t('form.needPassword')),
    need(hasPassword() && pw?.old && !checkPassword(pw.old), 'old', t('bk.wrongOld')),
    need((pw?.a.length ?? 0) < 6, 'a', t('bk.pwShort')),
    need(pw && pw.a.length >= 6 && pw.a !== pw.b, 'b', t('bk.pwMismatch')),
  ]);
  const savePw = pwForm.save(() => {
    if (!pw) return;
    setPassword(pw.a);
    setPw(null);
    toast({ text: t('bk.pwSaved'), tone: 'ok' });
  });
  const failed = (key: Key) => toast({ text: t(key), tone: 'warn' });

  const backupFile = async () => {
    if (!hasPassword()) return setPw({ a: '', b: '', old: '' });
    setBusy(true);
    try {
      const { text, name } = await makeBackup(t('more.version'));
      await shareText(text, name, t('bk.title'));
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') failed('form.badShare'); // AbortError: the user closed the share window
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
      failed('bk.driveFailed');
    } finally {
      setBusy(false);
    }
  };

  const showDriveList = async () => {
    setBusy(true);
    try {
      setDriveList(await listBackups(true));
    } catch {
      failed('bk.driveFailed');
    } finally {
      setBusy(false);
    }
  };

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then((text) => setRestore({ text, password: '' }), () => failed('form.badFile'));
  };
  const fromDrive = async (f: DriveFile) => {
    setBusy(true);
    try {
      const text = await downloadBackup(f.id);
      setDriveList(null);
      setRestore({ text, password: '' });
    } catch {
      failed('bk.driveFailed');
    } finally {
      setBusy(false);
    }
  };
  const restoreForm = useForm([!!restore], () => [need(!restore?.password, 'pw', t('form.needPassword'))]);
  const doRestore = restoreForm.save(async () => {
    if (!restore) return;
    const r = openBackup(restore.text, restore.password);
    if ('error' in r) return restoreForm.show('pw', t(`bk.err.${r.error}` as Key));
    // A backup of another Google account: say so once, restore on the second tap.
    const owner = dataOwner();
    if (r.account && owner && !sameAccount(r.account, owner) && restore.other !== r.account) return setRestore({ ...restore, other: r.account });
    await restoreTables(r.tables);
    setRestore(null);
    toast(t('bk.restored'));
  });

  const saved = Math.max(b.last ?? 0, b.lastAuto ?? 0);
  const autoReady = hasPassword() && driveConnected();

  return (
    <SubScreen title={t('sec.title')} onBack={onBack}>
      {/* ---------- account (Part 6) ---------- */}
      <LoginCard />
      {user && (
        <section className="card account-card">
          <h2><UserRound size={18} /> {t('acc2.title')}</h2>
          <p className="small">{t('acc2.as').replace('{a}', user.phone ? localDigits(user.phone, lang) : accountName(user))}{user.phone && user.email ? ` · ${user.email}` : ''}</p>
          {state === 'locked' ? (
            <p className="small is-warn">{t('acc2.locked')}</p>
          ) : (
            <p className="account-safe small"><ShieldCheck size={16} /> {t('acc2.safe')}</p>
          )}
          <p className="muted small">
            {sync.last ? t('acc2.synced').replace('{d}', whenText(sync.last, lang)) : t('acc2.never')}
            {pendingCount() > 0 && ` · ${t('acc2.pending').replace('{n}', localDigits(String(pendingCount()), lang))}`}
          </p>
          {sync.error && <p className="form-error">{t(syncErrorKey(sync.error))}</p>}
          <div className="act-list">
            {state !== 'locked' && (
              <>
                <ActRow icon={<RefreshCw size={20} className={syncing ? 'is-turning' : ''} />} label={t('acc2.syncNow')} plain off={syncing} onClick={async () => { setSyncing(true); await syncNow(); setSyncing(false); }} />
                <ActRow icon={<KeyRound size={20} />} label={t('key.change')} off={key.busy} onClick={key.change} />
                <ActRow icon={<LifeBuoy size={20} />} label={t('key.newCode')} off={key.busy} onClick={key.code} />
              </>
            )}
            {!user.phone && <ActRow icon={<PhoneIcon />} label={t('acc2.addPhone')} onClick={login.openPhone} />}
            {!user.email && <ActRow icon={<GoogleG />} label={t('acc2.addGoogle')} off={login.busy} onClick={login.google} />}
            {state !== 'locked' && <BeforeMergeRow />}
            <ActRow icon={<LogOut size={20} />} label={t('acc2.logout')} danger onClick={() => setOut(true)} />
          </div>
        </section>
      )}

      <LockCard />

      {/* ---------- backup (Shahab, Part 6: only for a logged-in user) ---------- */}
      <section className={'card lock-card' + (canBackup && saved ? ' is-on' : '')}>
        <div className="lock-state">
          <span className="lock-badge" aria-hidden="true">{canBackup && saved ? <CloudCheck size={26} /> : <CloudUpload size={26} />}</span>
          <div>
            <h2>{t('bk.title')}</h2>
            <p className="muted small">{!canBackup ? t('bk.needLogin') : saved ? t('bk.last').replace('{d}', whenText(saved, lang)) : t('bk.never')}</p>
          </div>
        </div>
        {canBackup && (
          <>
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={backupFile}><Download size={20} aria-hidden="true" /> {t('bk.saveFile')}</button>
            <div className="act-list">
              <ActRow icon={<RotateCcw size={20} />} label={t('bk.restoreFile')} accept=".asbackup,application/json,application/octet-stream,text/plain" onFile={pickFile} />
              <ActRow icon={<KeyRound size={20} />} label={hasPassword() ? t('bk.changePw') : t('bk.setPw')} onClick={() => setPw({ a: '', b: '', old: '' })} />
            </div>
            <div className="act-group">
              <h3><GoogleG /> {t('bk.drive')}</h3>
              {!driveAvailable() ? (
                <p className="muted small">{t('bk.driveSoon')}</p>
              ) : !driveConnected() ? (
                <button type="button" className="btn-google is-block" disabled={login.busy} onClick={login.google}><GoogleG /> {t('acc.signIn')}</button>
              ) : (
                <>
                  <p className="muted small">{t('bk.driveAs').replace('{e}', driveAccount() || 'Google')}</p>
                  {b.lastAutoError && <p className="form-error">{t('bk.autoError')}</p>}
                  <div className="act-list">
                    <ActRow
                      icon={<RefreshCw size={20} />} label={t('bk.auto')} sub={!hasPassword() ? t('bk.autoNeedsPw') : undefined}
                      end={<Switch on={b.auto} label={t('bk.auto')} disabled={!autoReady && !b.auto} onChange={(auto) => setInfo({ auto })} />}
                    />
                    <ActRow icon={<CloudUpload size={20} />} label={t('bk.driveNow')} sub={b.lastAuto ? t('bk.lastDrive').replace('{d}', whenText(b.lastAuto, lang)) : undefined} plain off={busy} onClick={toDrive} />
                    <ActRow icon={<CloudDownload size={20} />} label={t('bk.driveRestore')} off={busy} onClick={showDriveList} />
                    <ActRow icon={<LogOut size={20} />} label={t('acc.signOut')} danger onClick={disconnectDrive} />
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </section>

      {login.ui}
      {key.ui}

      {/* log out */}
      <Sheet open={out} onClose={() => setOut(false)} title={t('acc2.logout')}
        footer={
          <div className="foot-col">
            <button type="button" className="btn-primary is-block" onClick={() => doLogout(false)}>{t('acc2.logoutKeep')}</button>
            {/* Before the sync password is entered this phone's data may be nowhere else: no erasing then. */}
            {state !== 'locked' && <button type="button" className="btn-ghost is-block tone-expense" onClick={() => doLogout(true)}>{t('acc2.logoutErase')}</button>}
          </div>
        }>
        <p>{t('acc2.logoutText')}</p>
        {pendingCount() > 0 && state !== 'locked' && <p className="form-error">{t('acc2.unsent').replace('{n}', localDigits(String(pendingCount()), lang))}</p>}
      </Sheet>

      {/* backup password */}
      <Sheet
        open={!!pw}
        onClose={() => setPw(null)}
        title={hasPassword() ? t('bk.changePw') : t('bk.setPw')}
        form={pwForm}
        footer={<button type="button" className="btn-primary is-block" onClick={savePw}>{t('save')}</button>}
      >
        {pw && (
          <>
            <p className="muted small">{t('bk.pwText')}</p>
            {hasPassword() && (
              <label className="field"><span className="field-label">{t('bk.oldPw')}</span>
                <input className="input" type="password" autoComplete="current-password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} />
                <FieldError text={pwForm.err('old')} /></label>
            )}
            <label className="field"><span className="field-label">{t('bk.newPw')}</span>
              <input className="input" type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
              <FieldError text={pwForm.err('a')} /></label>
            <label className="field"><span className="field-label">{t('bk.againPw')}</span>
              <input className="input" type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />
              <FieldError text={pwForm.err('b')} /></label>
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
                <span className="list-main"><b>{whenText(Date.parse(f.createdTime), lang)}</b><small dir="ltr">{f.name}</small></span>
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
        form={restoreForm}
        footer={<button type="button" className="btn-primary is-block tone-expense" onClick={doRestore}>{t('bk.restoreBtn')}</button>}
      >
        {restore && (
          <>
            <p className="form-error">{t('bk.restoreWarn')}</p>
            <label className="field"><span className="field-label">{t('bk.filePw')}</span>
              <input className="input" type="password" value={restore.password} onChange={(e) => { setRestore({ ...restore, password: e.target.value, other: undefined }); restoreForm.clear(); }} />
              <FieldError text={restoreForm.err('pw')} /></label>
            {restore.other && <p className="form-error" role="alert">{t('bk.restoreOther').replace('{a}', restore.other)}</p>}
          </>
        )}
      </Sheet>
    </SubScreen>
  );
}
