/**
 * Google sign-in (0.8.1) and Part 5 (0.8.0) backups in the user's own Google Drive, in the app's hidden folder ("appDataFolder": only TraWealth
 * can see it; it doesn't fill the user's Drive file list). Only encrypted backup files are put there (backup.ts).
 *
 * Sign-in (any user, any Google account; the user picks the account each time they sign in):
 * - In a browser: Google Identity Services (a Google pop-up with the account chooser), with the Web client ID in
 *   google-config.ts.
 * - In the Android app: Android's own account chooser, then Google's permission screen (native plugin
 *   "GoogleDrive"), matched by the app's package name and signing key in Google Cloud. (Google doesn't allow its
 *   sign-in page inside an app's web view, so the native screens are used.)
 * Only two permissions are asked: the user's email address and TraWealth's own hidden folder in their Drive.
 * Which account the phone's data belongs to: account.ts.
 * Setting up the Google Cloud side once: docs/GOOGLE-SETUP.md. Until a Web client ID is filled in, the browser
 * version hides Google Drive and offers only "save / share the file".
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { GOOGLE_WEB_CLIENT_ID } from './google-config';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata email';
const STORE = 'as.google.v1';
const KEEP = 5;

interface Saved {
  email?: string;
  token?: string;
  exp?: number;
}
const read = (): Saved => {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    return {};
  }
};
const write = (s: Saved | null) => {
  if (s) localStorage.setItem(STORE, JSON.stringify(s));
  else localStorage.removeItem(STORE);
  window.dispatchEvent(new Event('as-backup-changed'));
};

const native = () => Capacitor.getPlatform() === 'android';
const GoogleDrive = registerPlugin<{
  chooseAccount(): Promise<{ email: string }>;
  authorize(o: { interactive: boolean; email?: string }): Promise<{ accessToken: string }>;
}>('GoogleDrive');

/** Google sign-in (and Drive) can be offered here. */
export const driveAvailable = () => native() || !!GOOGLE_WEB_CLIENT_ID;
export const googleAvailable = driveAvailable;
/** The signed-in Google account (its email; '' if Google didn't say), or undefined. */
export const driveAccount = (): string | undefined => read().email;
export const driveConnected = () => typeof read().email === 'string';

// ---------------- tokens ----------------
type TokenClient = { requestAccessToken: (o?: { prompt?: string; login_hint?: string }) => void };
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initTokenClient: (c: { client_id: string; scope: string; login_hint?: string; callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void; error_callback?: (e: unknown) => void }) => TokenClient; revoke: (t: string, cb?: () => void) => void } } };
  }
}

let gis: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  if (!gis)
    gis = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => ok();
      s.onerror = () => {
        gis = null;
        fail(new Error('gis-load'));
      };
      document.head.appendChild(s);
    });
  return gis;
}

/** Loads Google's sign-in script before the button is tapped: a browser blocks Google's window if it opens late. */
export function prepareGoogle() {
  if (!native() && GOOGLE_WEB_CLIENT_ID) loadGis().catch(() => undefined);
}

let lastError = '';
/**
 * Why the last sign-in failed, for the message shown. 'setup' = Google doesn't know this app (no OAuth client for
 * its package name + signing key, or no Web client ID): the one-time Google Cloud setup in docs/GOOGLE-SETUP.md.
 */
export function googleError(): 'setup' | 'cancelled' | 'other' {
  if (!native() && !GOOGLE_WEB_CLIENT_ID) return 'setup';
  if (/\b10\b|DEVELOPER_ERROR|12500|unregistered|invalid_client/i.test(lastError)) return 'setup';
  if (/cancel/i.test(lastError)) return 'cancelled';
  return 'other';
}

/**
 * A valid access token: the saved one, or a new one. `interactive` = may show Google's window (needs a tap).
 * `choose` = show the account chooser (signing in); otherwise the signed-in account is used.
 */
async function token(interactive: boolean, choose = false): Promise<string | null> {
  const s = read();
  if (!choose && s.token && s.exp && s.exp - Date.now() > 60_000) return s.token;
  if (native()) {
    try {
      let email = s.email || undefined;
      if (choose) {
        email = (await GoogleDrive.chooseAccount()).email;
        write({ email });
      }
      const { accessToken } = await GoogleDrive.authorize({ interactive, email });
      write({ ...read(), token: accessToken, exp: Date.now() + 50 * 60_000 });
      lastError = '';
      return accessToken;
    } catch (e) {
      lastError = String((e as { message?: string })?.message ?? e);
      return null;
    }
  }
  if (!interactive || !GOOGLE_WEB_CLIENT_ID) return null;
  try {
    await loadGis();
  } catch {
    lastError = 'gis-load'; // Google's address can't be reached
    return null;
  }
  return new Promise((resolve) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        if (!r.access_token) {
          lastError = r.error ?? 'no-token';
          return resolve(null);
        }
        write({ ...read(), token: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 });
        resolve(r.access_token);
      },
      error_callback: (e) => {
        lastError = String((e as { type?: string })?.type ?? 'error');
        resolve(null);
      },
    });
    const email = read().email;
    client.requestAccessToken(choose || !email ? { prompt: 'select_account' } : { prompt: '', login_hint: email });
  });
}

/** Google's permission for the next backup; call it first in a tap, before anything slow, or a browser blocks its window. */
export const askDrive = async () => !!(await token(true));

async function api(path: string, init: RequestInit & { interactive?: boolean } = {}) {
  const t = await token(!!init.interactive);
  if (!t) throw new Error('not-signed-in');
  const r = await fetch(path.startsWith('http') ? path : `https://www.googleapis.com${path}`, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${t}` } });
  if (r.status === 401) {
    write({ email: read().email });
    throw new Error('not-signed-in');
  }
  if (!r.ok) throw new Error(`drive-${r.status}`);
  return r;
}

/** Signs in with a Google account the user picks (shows Google's windows). Returns its email, or null. */
export async function connectDrive(): Promise<string | null> {
  const before = read();
  write(null);
  const t = await token(true, true);
  if (!t) {
    if (typeof before.email === 'string') write({ email: before.email }); // cancelled: stay as before
    return null;
  }
  if (!t) return null;
  let email = '';
  try {
    const r = await api('/drive/v3/about?fields=user(emailAddress)');
    email = (await r.json()).user?.emailAddress ?? '';
  } catch {
    /* the email is only shown to the user */
  }
  write({ ...read(), email });
  return email;
}

export const signInGoogle = connectDrive;

/** Signs out of Google on this phone (the data stays). */
export function disconnectDrive() {
  const t = read().token;
  if (t && window.google?.accounts) window.google.accounts.oauth2.revoke(t);
  write(null);
}

/** Another account was picked and then refused: the one from before stays connected. */
export function backToDrive(email: string) {
  disconnectDrive();
  write({ email });
}

export interface DriveFile {
  id: string;
  name: string;
  createdTime: string;
  size?: string;
}

/** Uploads a backup file and keeps only the newest few. `interactive` when the user tapped. */
export async function uploadBackup(text: string, name: string, interactive = false) {
  const boundary = 'as' + Math.random().toString(36).slice(2);
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
  await api('/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body, interactive });
  const old = (await listBackups()).slice(KEEP);
  for (const f of old) await api(`/drive/v3/files/${f.id}`, { method: 'DELETE' }).catch(() => undefined);
}

export async function listBackups(interactive = false): Promise<DriveFile[]> {
  const r = await api('/drive/v3/files?spaces=appDataFolder&orderBy=createdTime%20desc&pageSize=50&fields=files(id,name,createdTime,size)', { interactive });
  return (await r.json()).files ?? [];
}

export async function downloadBackup(id: string): Promise<string> {
  return (await api(`/drive/v3/files/${id}?alt=media`, { interactive: true })).text();
}

/** The signed-in Google account's current access token (for logging in to our server, Part 6), or null. */
export const googleAccessToken = () => token(false);
