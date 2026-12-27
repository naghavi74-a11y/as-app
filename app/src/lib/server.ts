/**
 * Our server (Part 6, server/ in the repo, hosted on Liara): login and sync. This file knows where it is, keeps this
 * device's login, and calls it.
 *
 * Where the server is:
 * - VITE_SERVER_URL, when set at build time (GitHub variable SERVER_URL)
 * - otherwise, in the Android app and the GitHub Pages version (no /api of their own): our Liara server, LIVE_SERVER.
 *   Until 0.9.4 they had no address at all (SERVER_URL was never set), so phone login said "server isn't ready".
 * - otherwise the page's own address: the web app served by the server itself, or the test server on a computer
 *   (Start-Test.bat), which has the same /api inside.
 * When no server answers, login says "the server isn't ready yet" and the app works on its own as before.
 */
import { Capacitor } from '@capacitor/core';
import { hasOldPassword } from './old-backup-pw';
import type { DataKey } from './vault';

/** Our server on Liara (app "as-app-server"), at our own domain: Liara closed the free as-app-server.liara.run on 25 Dec 2026. */
export const LIVE_SERVER = 'https://trawealth.ir';
const noOwnApi = Capacitor.getPlatform() !== 'web' || import.meta.env?.VITE_NO_PROXY === '1';
const ENV_URL = ((import.meta.env?.VITE_SERVER_URL as string | undefined) || (noOwnApi ? LIVE_SERVER : '')).replace(/\/$/, '');
const SESSION = 'as.session.v1';

export const serverUrl = () => ENV_URL;
/** Address for /x/… and /api/… calls. */
export const serverPath = (path: string) => ENV_URL + path;
/** A server may be reachable (its address is known, or the page itself may be served by it). */
export const serverPossible = () => !!ENV_URL || (Capacitor.getPlatform() === 'web' && import.meta.env?.VITE_NO_PROXY !== '1');

export interface AccountUser {
  id: string;
  phone: string | null;
  email: string | null;
  /** Accounts that became part of this one (0.22.0): a device that still holds their data joins without asking. */
  was?: string[];
}
interface Saved {
  token: string;
  user: AccountUser;
  since: number;
  /** The account's data key, opened on this device with the sync password (vault.ts). Without it nothing is synced. */
  key?: DataKey;
  /** The recovery code was made but the user hasn't said it is kept yet. */
  codeOpen?: boolean;
  /** The password follows today's rules. */
  strong?: boolean;
}

export function session(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION) || 'null') as Saved | null;
    return s?.token ? s : null;
  } catch {
    return null;
  }
}
export const loggedIn = () => !!session();
/** out = not logged in · locked = logged in, sync password still needed · code = recovery code not kept yet ·
 * two = this device still has a backup password of its own (0.24.0) · weak = works, but the password was chosen before the rules · on = all set. */
export type AccountState = 'out' | 'locked' | 'code' | 'two' | 'weak' | 'on';
export function accountState(): AccountState {
  const s = session();
  return !s ? 'out' : !s.key ? 'locked' : s.codeOpen ? 'code' : hasOldPassword() ? 'two' : !s.strong ? 'weak' : 'on';
}
export const sessionUser = () => session()?.user ?? null;

export function saveSession(s: Saved | null) {
  if (s) localStorage.setItem(SESSION, JSON.stringify(s));
  else localStorage.removeItem(SESSION);
  window.dispatchEvent(new Event('as-account-changed'));
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, public data: Record<string, unknown> = {}) {
    super(code);
  }
}

/** Calls the server. Throws ApiError (status 0 = server not reachable). */
export async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, token = session()?.token): Promise<T> {
  let r: Response;
  try {
    r = await fetch(serverPath(path), {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new ApiError(0, 'offline');
  }
  const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (!j) throw new ApiError(r.status || 0, 'no-server');
  if (!r.ok) {
    if (r.status === 401 && token && token === session()?.token && path === '/api/sync') saveSession(null); // logged out elsewhere (account deleted)
    throw new ApiError(r.status, String(j.error ?? 'error'), j);
  }
  return j as T;
}

export interface Health {
  ok: boolean;
  sms: boolean;
  google: boolean;
  /** An AI for reading unclear SMS is set up on the server. */
  ai?: boolean;
}
let health: Promise<Health | null> | null = null;
/** What the server offers (null = no server). Asked once, again after a failure. */
export function serverHealth(): Promise<Health | null> {
  if (!serverPossible()) return Promise.resolve(null);
  if (!health)
    health = call<Health>('GET', '/api/health').catch(() => {
      health = null;
      return null;
    });
  return health;
}

/** A short name for this device, shown nowhere yet but kept with the login (Part 6: "your devices" later). */
export function deviceName() {
  const p = Capacitor.getPlatform();
  const ua = navigator.userAgent;
  const what = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : 'Web';
  return `${what}${p === 'web' ? ' browser' : ' app'}`;
}
