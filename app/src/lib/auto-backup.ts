/**
 * Automatic backup (Part 5, 0.8.0; Shahab: an on/off option in settings). When on, at most once a day — when the app
 * opens or comes back on screen — an encrypted backup goes to the user's Google Drive (hidden app folder, the newest 5
 * kept). It needs the backup password set and a Google account connected. If Google asks to sign in again (the
 * browser version after an hour), it waits and the Security screen says so; the next tap on "Back up now" fixes it.
 */
import { hasPassword, info, makeBackup, setInfo } from './backup';
import { driveConnected, uploadBackup } from './google-drive';

const DAY = 24 * 60 * 60 * 1000;
let running = false;

export async function runAutoBackup(version?: string) {
  const b = info();
  if (running || !b.auto || !hasPassword() || !driveConnected()) return;
  if (b.lastAuto && Date.now() - b.lastAuto < DAY) return;
  running = true;
  try {
    const { text, name } = await makeBackup(version);
    await uploadBackup(text, name, false);
    setInfo({ lastAuto: Date.now(), lastAutoError: undefined });
  } catch (e) {
    setInfo({ lastAutoError: e instanceof Error ? e.message : 'failed' });
  } finally {
    running = false;
  }
}

let started = false;
/** Started once by the app. */
export function startAutoBackup(version?: string) {
  if (started) return;
  started = true;
  setTimeout(() => runAutoBackup(version), 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') runAutoBackup(version);
  });
}
