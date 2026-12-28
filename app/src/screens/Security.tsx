import { useEffect, useRef, useState } from 'react';
import { Cloud, CloudCheck, CloudDownload, CloudUpload, Download, KeyRound, LifeBuoy, LogOut, RefreshCw, RotateCcw, ShieldCheck, Smartphone, Store, UserRound } from 'lucide-react';
import { LockCard } from '../components/Lock';
import { FieldError, need, useForm } from '../components/Form';
import { ActRow, Sheet, SubScreen, Switch, useToast } from '../components/ui';
import { backupToDrive } from '../lib/auto-backup';
import { canBackUp, info, makeBackup, open as openBackup, opensWith, restoreTables, setInfo } from '../lib/backup';
import { GoogleG } from '../components/GoogleSignIn';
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
  const canBackup = !!user || driveConnected();
  const doLogout = async (erase: boolean) => {
    setOut(false);
    await logout(erase);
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
    ready(() => {
      setInfo({ auto });
      toDrive();
    });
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
            <button type="button" className="btn-primary is-block" disabled={busy} onClick={() => ready(backupFile)}><Download size={20} aria-hidden="true" /> {t('bk.saveFile')}</button>
            <div className="act-list">
              <ActRow icon={<RotateCcw size={20} />} label={t('bk.restoreFile')} accept=".asbackup,application/json,application/octet-stream,text/plain" onFile={pickFile} />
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
                      icon={<RefreshCw size={20} />} label={t('bk.auto')}
                      end={<Switch on={b.auto} label={t('bk.auto')} disabled={busy} onChange={setAuto} />}
                    />
                    <ActRow icon={<CloudUpload size={20} />} label={t('bk.driveNow')} sub={b.lastAuto ? t('bk.lastDrive').replace('{d}', whenText(b.lastAuto, lang)) : undefined} plain off={busy} onClick={() => ready(toDrive)} />
                    <ActRow icon={<CloudDownload size={20} />} label={t('bk.driveRestore')} off={busy} onClick={showDriveList} />
                    <ActRow icon={<LogOut size={20} />} label={t('acc.signOut')} danger onClick={disconnectDrive} />
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </section>

      <UpdateCard />

      {login.ui}
      {key.ui}

      {/* log out */}
      <Sheet open={out} onClose={() => setOut(false)} title={t('acc2.logout')}
        footer={
          <div className="foot-col">
            <button type="button" className="btn-primary is-block" onClick={() => doLogout(false)}>{t('acc2.logoutKeep')}</button>
            {/* Before the main password is entered this phone's data may be nowhere else: no erasing then. */}
            {state !== 'locked' && <button type="button" className="btn-ghost is-block tone-expense" onClick={() => doLogout(true)}>{t('acc2.logoutErase')}</button>}
          </div>
        }>
        <p>{t('acc2.logoutText')}</p>
        {pendingCount() > 0 && state !== 'locked' && <p className="form-error">{t('acc2.unsent').replace('{n}', localDigits(String(pendingCount()), lang))}</p>}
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
    <section className="card lock-card">
      <div className="lock-state">
        <span className="lock-badge" aria-hidden="true"><Smartphone size={26} /></span>
        <div>
          <h2>{t('upd.title')}</h2>
          <p className="muted small">{t('more.version')}</p>
        </div>
      </div>
      <div className="act-list">
        <ActRow icon={<RefreshCw size={20} />} label={t('upd.open')} onClick={() => setOpen(true)} />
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
