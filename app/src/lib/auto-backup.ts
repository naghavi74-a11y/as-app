/**
 * Automatic backup (Part 5, 0.8.0; Shahab: an on/off option in settings). When on, at most once a day — when the app
 * opens or comes back on screen — an encrypted backup goes to the user's Google Drive (hidden app folder, the newest 5
 * kept). It needs a Google account connected and the account's password entered on this device once (0.24.0, Shahab: no
 * backup password of its own any more). In a browser Google gives its permission for one hour only and opens its window only
 * after a tap: the day's backup is then offered with one button (`ask`), once a day. The Android app needs no tap.
 */
import { canBackUp, info, makeBackup, setInfo } from './backup';
import { askDrive, driveConnected, uploadBackup } from './google-drive';

const DAY = 24 * 60 * 60 * 1000;
let running = false;

/** One backup to Drive. `tapped`: Google may show its window. */
export async function backupToDrive(version?: string, tapped = false) {
  if (tapped && !(await askDrive())) throw new Error('not-signed-in');
  const { text, name } = await makeBackup(version);
  await uploadBackup(text, name, tapped);
  setInfo({ lastAuto: Date.now(), lastAutoError: undefined });
}

export async function runAutoBackup(version?: string, ask?: () => void) {
  const b = info();
  if (running || !b.auto || !canBackUp() || !driveConnected()) return;
  if (b.lastAuto && Date.now() - b.lastAuto < DAY) return;
  running = true;
  try {
    await backupToDrive(version);
  } catch (e) {
    const why = e instanceof Error ? e.message : 'failed';
    setInfo({ lastAutoError: why });
    if (ask && why === 'not-signed-in' && Date.now() - (b.asked ?? 0) > DAY) {
      setInfo({ asked: Date.now() });
      ask();
    }
  } finally {
    running = false;
  }
}

let started = false;
/** Started once by the app. */
export function startAutoBackup(version?: string, ask?: () => void) {
  if (started) return;
  started = true;
  setTimeout(() => runAutoBackup(version, ask), 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') runAutoBackup(version, ask);
  });
}
