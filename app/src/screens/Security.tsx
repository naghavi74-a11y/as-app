import { useEffect, useRef, useState } from 'react';
import { Cloud, CloudCheck, CloudUpload, Download, FileDown, FileUp, KeyRound, LifeBuoy, LogOut, RefreshCw, RotateCcw, ShieldCheck, Smartphone, Store, UserRound } from 'lucide-react';
import { LockCard } from '../components/Lock';
import { FieldError, need, useForm } from '../components/Form';
import { ActRow, Sheet, SubScreen, Switch, useToast } from '../components/ui';
import { backupToDrive } from '../lib/auto-backup';
import { canBackUp, info, makeBackup, open as openBackup, opensWith, restoreTables, setInfo } from '../lib/backup';
import { GoogleG, useGoogleSignIn } from '../components/GoogleSignIn';
import { accountName, PhoneIcon, useLogin } from '../components/Login';
import { LoginCard, syncErrorKey, useAccount, whenText } from '../components/Account';
import { BeforeMergeRow } from '../components/MergeData';
import { useSyncKey } from '../components/SyncKey';
import { logout, pendingCount, syncNow } from '../lib/sync';
import { dataOwner, sameAccount } from '../lib/account';
import { disconnectDrive, downloadBackup, driveAccount, driveAvailable, driveConnected, listBackups, prepareGoogle, type DriveFile } from '../lib/google-drive';
import { shareText } from '../lib/save-file';
import { useSettings } from '../lib/settings';
import { localDigits } from '../lib/money';
import { ApiError } from '../lib/server';
import { MYKET_PAGE, openMyket } from '../lib/update';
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
  const [restore, setRestore] = useState<null | { text: string; needs: ReturnType<typeof opensWith>; password: string; other?: string }>(null);
  const [driveList, setDriveList] = useState<DriveFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  /** What was tapped, waiting for the login or the password that it needs. */
  const next = useRef<(() => void) | null>(null);
  const after = () => {
    const run = next.current;
    next.current = null;
    if (canBackUp()) run?.();
  };
  const login = useLogin(after);
  const key = useSyncKey(after);
  useEffect(prepareGoogle, []);
  const { state, user, sync } = useAccount();
  const [syncing, setSyncing] = useState(false);
  const [out, setOut] = useState(false);
  /** The small window that asks where to back up to, or where to restore from. */
  const [pick, setPick] = useState<null | 'backup' | 'restore'>(null);
  /** Another Google account for the backups; the login stays as it is. */
  const g = useGoogleSignIn();
  const canBackup = !!user || driveConnected();
  const doLogout = async (erase: boolean) => {
    setOut(false);
    if (user) await logout(erase);
    disconnectDrive(); // one "Log out" for everything (0.36.0, Shahab)
    toast(t('acc2.loggedOut'));
  };
  const b = info();

  // ---------------- backup ----------------
  const failed = (key: Key) => toast({ text: t(key), tone: 'warn' });
  /** Runs it now, or after the login and the main password it needs (0.24.0, Shahab: no backup password any more). */
  const ready = (run: () => void) => {
    if (canBackUp()) return run();
    next.current = run;
    if (user) key.open();
    else login.openPhone();
  };

  const backupFile = async () => {
    setBusy(true);
    try {
      const { text, name } = await makeBackup(t('more.version'));
      await shareText(text, name, t('bk.title'));
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') failed(e instanceof ApiError ? 'acc2.err.offline' : 'form.badShare'); // AbortError: the user closed the share window
    } finally {
      setBusy(false);
    }
  };

  const toDrive = async () => {
    setBusy(true);
    try {
      await backupToDrive(t('more.version'), true);
      toast({ text: t('bk.driveDone'), tone: 'ok' });
    } catch {
      failed('bk.driveFailed');
    } finally {
      setBusy(false);
    }
  };
  /** Turning it on makes the first backup at once, so the user sees that it works. */
  const setAuto = (auto: boolean) => {
    if (!auto) return setInfo({ auto, lastAutoError: undefined });
    withDrive(() => ready(() => {
      setInfo({ auto });
      toDrive();
    }));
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
    file.text().then((text) => setRestore({ text, needs: opensWith(text), password: '' }), () => failed('form.badFile'));
  };
  const fromDrive = async (f: DriveFile) => {
    setBusy(true);
    try {
      const text = await downloadBackup(f.id);
      setDriveList(null);
      setRestore({ text, needs: opensWith(text), password: '' });
    } catch {
      failed('bk.driveFailed');
    } finally {
      setBusy(false);
    }
  };
  const restoreForm = useForm([!!restore], () => [need(restore?.needs !== 'nothing' && !restore?.password, 'pw', t('form.needPassword'))]);
  const doRestore = restoreForm.save(async () => {
    if (!restore) return;
    const r = await openBackup(restore.text, restore.password);
    if ('error' in r) return restoreForm.show('pw', t(`bk.err.${r.error}` as Key));
    // A backup of another Google account: say so once, restore on the second tap.
    const owner = dataOwner();
    if (r.account && owner && !sameAccount(r.account, owner) && restore.other !== r.account) return setRestore({ ...restore, other: r.account });
    await restoreTables(r.tables);
    setRestore(null);
    toast(t('bk.restored'));
  });

  const saved = Math.max(b.last ?? 0, b.lastAuto ?? 0);
  const drive = driveConnected();
  const email = driveAccount() || 'Google';
  /** Does it now, or after signing in with Google. */
  const withDrive = (run: () => void) => {
    setPick(null);
    if (driveConnected()) return run();
    next.current = run;
    login.google();
  };
  const askRestore = () => {
    if (canBackup) return setPick('restore');
    next.current = () => setPick('restore');
    login.openPhone();
  };
  const name = user ? (user.phone ? localDigits(user.phone, lang) : accountName(user)) : '';
  const waiting = pendingCount();
  const syncText = [sync.last ? t('acc2.synced').replace('{d}', whenText(sync.last, lang)) : t('acc2.never'), waiting > 0 && t('acc2.pending').replace('{n}', localDigits(String(waiting), lang))].filter(Boolean).join(' · ');

  /* Four groups, each about one thing (0.36.0, Shahab): the account, the lock of this phone, backups, the app; then the only "Log out" of the page. */
  return (
    <SubScreen title={t('sec.title')} onBack={onBack}>
      {/* What is still to do: log in, main password, recovery code. */}
      <LoginCard />

      {user && (
        <section className="more-group">
          <h2>{t('acc2.title')}</h2>
          <div className="act-list">
            <ActRow
              icon={<UserRound size={20} />} label={name}
              sub={<>
                {user.phone && user.email && <span className="acc-mail">{user.email}</span>}
                {state === 'locked' ? <span className="is-warn">{t('acc2.locked')}</span> : <span>{syncText}</span>}
                {sync.error && <span className="is-bad">{t(syncErrorKey(sync.error))}</span>}
              </>}
              end={state !== 'locked' && (
                <button type="button" className="icon-btn" disabled={syncing} aria-label={t('acc2.syncNow')} title={t('acc2.syncNow')} onClick={async () => { setSyncing(true); await syncNow(); setSyncing(false); }}>
                  <RefreshCw size={20} className={syncing ? 'is-turning' : ''} />
                </button>
              )}
            />
            {!user.phone && <ActRow icon={<PhoneIcon />} label={t('acc2.addPhone')} onClick={login.openPhone} />}
            {!user.email && <ActRow icon={<GoogleG />} label={t('acc2.addGoogle')} off={login.busy} onClick={login.google} />}
            {state !== 'locked' && (
              <>
                <ActRow icon={<KeyRound size={20} />} label={t('key.change')} off={key.busy} onClick={key.change} />
                <ActRow icon={<LifeBuoy size={20} />} label={t('key.newCode')} off={key.busy} onClick={key.code} />
              </>
            )}
          </div>
          {state !== 'locked' && <p className="account-safe small"><ShieldCheck size={16} aria-hidden="true" /> {t('acc2.safe')}</p>}
        </section>
      )}

      <LockCard />

      {/* ---------- backup (Shahab, Part 6: only for a logged-in user; who isn't is asked to log in first) ---------- */}
      <section className="more-group">
        <h2>{t('bk.title')}</h2>
        <div className="act-list">
          {driveAvailable() && (
            <ActRow
              icon={<CloudCheck size={20} />} label={t('bk.auto')}
              sub={drive && b.auto && b.lastAutoError ? <span className="is-bad">{t('bk.autoError')}</span> : t('bk.autoSub')}
              end={<Switch on={drive && b.auto} label={t('bk.auto')} disabled={busy || login.busy} onChange={setAuto} />}
            />
          )}
          <ActRow
            icon={busy ? <RefreshCw size={20} className="is-turning" /> : <CloudUpload size={20} />} label={t('bk.now')} off={busy}
            sub={!canBackup ? t('bk.needLogin') : saved ? t('bk.last').replace('{d}', whenText(saved, lang)) : t('bk.never')}
            onClick={() => ready(() => setPick('backup'))}
          />
          <ActRow icon={<RotateCcw size={20} />} label={t('bk.restoreTitle')} off={busy} onClick={askRestore} />
          {drive && <ActRow icon={<GoogleG />} label={t('bk.googleAcc')} sub={<span className="acc-mail">{email}</span>} off={g.busy} onClick={g.signIn} />}
        </div>
      </section>

      <UpdateCard />

      {(user || drive) && (
        <button type="button" className="btn-ghost is-danger is-block page-delete" onClick={() => setOut(true)}><LogOut size={18} aria-hidden="true" /> {t('acc2.logout')}</button>
      )}

      {login.ui}
      {key.ui}
      {g.sheet}

      {/* where to: Drive or a file */}
      <Sheet open={!!pick} onClose={() => setPick(null)} title={t(pick === 'restore' ? 'bk.restoreTitle' : 'bk.now')}>
        {!driveAvailable() && <p className="muted small">{t('bk.driveSoon')}</p>}
        <div className="act-list">
          {pick === 'restore' ? (
            <>
              {driveAvailable() && <ActRow icon={<GoogleG />} label={t('bk.fromDrive')} sub={drive ? <span className="acc-mail">{email}</span> : t('acc.signIn')} onClick={() => withDrive(showDriveList)} />}
              <ActRow icon={<FileUp size={20} />} label={t('bk.fromFile')} accept=".asbackup,application/json,application/octet-stream,text/plain" onFile={(f) => { if (f) setPick(null); pickFile(f); }} />
              {user && state !== 'locked' && <BeforeMergeRow />}
            </>
          ) : (
            <>
              {driveAvailable() && <ActRow icon={<GoogleG />} label={t('bk.toDrive')} sub={drive ? <span className="acc-mail">{email}</span> : t('acc.signIn')} onClick={() => withDrive(toDrive)} />}
              <ActRow icon={<FileDown size={20} />} label={t('bk.toFile')} onClick={() => { setPick(null); backupFile(); }} />
            </>
          )}
        </div>
      </Sheet>

      {/* log out */}
      <Sheet open={out} onClose={() => setOut(false)} title={t('acc2.logout')}
        footer={
          <div className="foot-col">
            <button type="button" className="btn-primary is-block" onClick={() => doLogout(false)}>{t(user ? 'acc2.logoutKeep' : 'acc2.logout')}</button>
            {/* Before the main password is entered this phone's data may be nowhere else: no erasing then. */}
            {user && state !== 'locked' && <button type="button" className="btn-ghost is-block is-danger" onClick={() => doLogout(true)}>{t('acc2.logoutErase')}</button>}
          </div>
        }>
        {user && <p>{t('acc2.logoutText')}</p>}
        {drive && <p>{t('acc2.logoutDrive')}</p>}
        {user && pendingCount() > 0 && state !== 'locked' && <p className="form-error">{t('acc2.unsent').replace('{n}', localDigits(String(pendingCount()), lang))}</p>}
      </Sheet>

      {/* Drive backups list */}
      <Sheet open={!!driveList} onClose={() => setDriveList(null)} title={t('bk.fromDrive')}>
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
            {/* A backup of this account opens by itself. */}
            {restore.needs === 'nothing' ? <FieldError text={restoreForm.err('pw')} /> : (
              <label className="field"><span className="field-label">{t(restore.needs === 'account' ? 'bk.mainPw' : 'bk.filePw')}</span>
                <input className="input" type="password" value={restore.password} onChange={(e) => { setRestore({ ...restore, password: e.target.value, other: undefined }); restoreForm.clear(); }} />
                <FieldError text={restoreForm.err('pw')} /></label>
            )}
            {restore.other && <p className="form-error" role="alert">{t('bk.restoreOther').replace('{a}', restore.other)}</p>}
          </>
        )}
      </Sheet>
    </SubScreen>
  );
}

/** Where the newest app comes from (0.30.0, Shahab): Myket now, direct download later. What isn't connected yet is shown, and says so. */
function UpdateCard() {
  const { t } = useSettings();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const myket = async () => {
    if (await openMyket()) setOpen(false);
    else toast({ text: t('upd.failed'), tone: 'warn' });
  };
  return (
    <section className="more-group">
      <h2>{t('sec.appGroup')}</h2>
      <div className="act-list">
        <ActRow icon={<Smartphone size={20} />} label={t('upd.title')} sub={t('more.version')} onClick={() => setOpen(true)} />
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('upd.title')}>
        <div className="act-list">
          <ActRow icon={<Store size={20} />} label={t('upd.myket')} sub={MYKET_PAGE ? undefined : t('upd.soon')} off={!MYKET_PAGE} onClick={myket} />
          <ActRow icon={<Download size={20} />} label={t('upd.direct')} sub={t('upd.soon')} off onClick={() => undefined} />
        </div>
      </Sheet>
    </section>
  );
}
