/**
 * Sync (Part 6, Shahab: "any time a user logs in with the same account on any device, they should see the last
 * changes from the other device").
 *
 * How it works
 * - While logged in, every change to the app's records (add, edit, delete) is noted with the time it was made
 *   (Dexie hooks → `dirty`, kept in localStorage so nothing is lost when the app closes).
 * - A sync sends the noted changes to the server and gets back every change made since the last sync on any device
 *   of the account (`since` = the server's counter). It runs at login, when the app opens or comes back on screen,
 *   a few seconds after a change, every minute while open, and when the phone gets back online.
 * - The same record changed on two devices: the newer change wins (by the time it was made). A change still waiting
 *   to be sent here is never replaced by an older one from the server.
 * - Synced: wallets, categories, entries, people, budgets, tags, recurring, plans, cheques. Not synced: price cache,
 *   and per-device settings (language, PIN, lock).
 * - First login on a phone that already has data: its records are added to the account (each with the time it was
 *   made, so a newer edit on another device wins). If the phone's data was synced with ANOTHER account, the app asks
 *   first (switchAccount: erase this phone's copy and load the account).
 * - Records carry the app's database version (`_v`); a record from a newer app version stops syncing here until the
 *   app is updated, so an old app never damages newer data.
 */
import type { Table, Transaction } from 'dexie';
import { cashWallet, db, seedCategories } from './db';
import { ApiError, call, loggedIn, saveSession, session, type AccountUser } from './server';

export const SYNCED = ['wallets', 'categories', 'entries', 'people', 'budgets', 'tags', 'recurring', 'plans', 'cheques'] as const;
type T = (typeof SYNCED)[number];

const DIRTY = 'as.sync.dirty.v1';
const OWNER = 'as.sync.owner.v1';
const STATE = 'as.sync.state.v1';
const SEP = '\u0001';
const CHUNK = 1000;

export interface SyncState {
  /** Last successful sync (ms). */
  last?: number;
  /** Why the last sync failed: 'offline' | 'update' (newer app data) | other server code. */
  error?: string;
}

// ---------------- noted changes ----------------
let dirty: Record<string, number> = (() => {
  try {
    return JSON.parse(localStorage.getItem(DIRTY) || '{}');
  } catch {
    return {};
  }
})();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function saveDirty(now = false) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const w = () => localStorage.setItem(DIRTY, JSON.stringify(dirty));
  if (now) w();
  else saveTimer = setTimeout(w, 200);
}
function mark(t: string, id: string, at = Date.now()) {
  const k = t + SEP + id;
  dirty[k] = Math.max(at, dirty[k] ?? 0);
  saveDirty();
  soon();
}
export const pendingCount = () => Object.keys(dirty).length;

export function syncState(): SyncState {
  try {
    return JSON.parse(localStorage.getItem(STATE) || '{}');
  } catch {
    return {};
  }
}
function setState(s: SyncState) {
  localStorage.setItem(STATE, JSON.stringify(s));
  window.dispatchEvent(new Event('as-sync-changed'));
}

// ---------------- hooks ----------------
type Tagged = Transaction & { asRemote?: boolean; parent?: Tagged };
const remote = (tx?: Tagged) => !!(tx?.asRemote || tx?.parent?.asRemote);
let hooked = false;
/** Notes every change made by the app (not the ones that came from the server). Called once at start. */
export function installSyncHooks() {
  if (hooked) return;
  hooked = true;
  for (const t of SYNCED) {
    const table = db.table(t) as Table<{ id: string }, string>;
    table.hook('creating', function (pk, obj, tx) {
      if (!loggedIn() || remote(tx as Tagged)) return;
      this.onsuccess = (key) => mark(t, String(key ?? pk ?? obj.id));
    });
    table.hook('updating', function (_m, pk, _o, tx) {
      if (!loggedIn() || remote(tx as Tagged)) return;
      this.onsuccess = () => mark(t, String(pk));
    });
    table.hook('deleting', function (pk, _o, tx) {
      if (!loggedIn() || remote(tx as Tagged)) return;
      this.onsuccess = () => mark(t, String(pk));
    });
  }
}

/** Time a record was last changed, as far as the record itself says (for records made before login). */
const recTime = (r: Record<string, unknown>) => Number(r.updatedAt ?? r.createdAt ?? 0) || 0;

async function markAll() {
  for (const t of SYNCED) for (const r of (await db.table(t).toArray()) as Record<string, unknown>[]) dirty[t + SEP + String(r.id)] = Math.max(dirty[t + SEP + String(r.id)] ?? 0, recTime(r));
  saveDirty(true);
}

/** After a backup was restored (tables replaced without hooks): what disappeared is sent as deleted. */
export function afterRestore(before: Record<string, string[]>, after: Record<string, string[]>) {
  if (!loggedIn()) return;
  const now = Date.now();
  for (const t of SYNCED) {
    const still = new Set(after[t] ?? []);
    for (const id of before[t] ?? []) if (!still.has(id)) mark(t, id, now);
    for (const id of after[t] ?? []) mark(t, id, now);
  }
}

// ---------------- one sync ----------------
interface Change {
  t: T;
  id: string;
  at: number;
  v: Record<string, unknown> | null;
}
let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (!loggedIn()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again && loggedIn());
      setState({ last: Date.now() });
    } catch (e) {
      const code = e instanceof ApiError ? (e.status === 0 ? 'offline' : e.code) : e instanceof Error ? e.message : 'error';
      setState({ ...syncState(), error: code });
    } finally {
      running = null;
    }
  })();
  return running;
}

async function syncOnce() {
  for (let page = 0; page < 200; page++) {
    const s = session();
    if (!s) return;
    const keys = Object.keys(dirty).slice(0, CHUNK);
    const sentAt: Record<string, number> = {};
    const changes: Change[] = [];
    for (const k of keys) {
      const [t, id] = k.split(SEP) as [T, string];
      if (!(SYNCED as readonly string[]).includes(t)) {
        delete dirty[k];
        continue;
      }
      sentAt[k] = dirty[k];
      const v = (await db.table(t).get(id)) as Record<string, unknown> | undefined;
      changes.push({ t, id, at: dirty[k], v: v ? { ...v, _v: db.verno } : null });
    }
    const r = await call<{ seq: number; more: boolean; changes: Change[] }>('POST', '/api/sync', { since: s.since, changes });
    for (const k of Object.keys(sentAt)) if (dirty[k] === sentAt[k]) delete dirty[k];
    saveDirty(true);
    await apply(r.changes);
    const cur = session();
    if (!cur || cur.token !== s.token) return; // logged out meanwhile
    saveSession({ ...cur, since: r.seq });
    if (!r.more && !Object.keys(dirty).length) return;
  }
}

/** Puts the server's changes into the app (without noting them as new changes). */
async function apply(list: Change[]) {
  if (!list.length) return;
  if (list.some((c) => c.v && Number(c.v._v ?? 0) > db.verno)) throw new Error('update');
  await db.transaction('rw', SYNCED.map((t) => db.table(t)), async (tx) => {
    (tx as Tagged).asRemote = true;
    for (const c of list) {
      if (!(SYNCED as readonly string[]).includes(c.t)) continue;
      const k = c.t + SEP + c.id;
      if (dirty[k] !== undefined && dirty[k] >= c.at) continue; // a newer change here waits to be sent
      if (c.v === null) await db.table(c.t).delete(c.id);
      else {
        const { _v, ...rec } = c.v;
        void _v;
        await db.table(c.t).put(rec);
      }
    }
  });
}

// ---------------- login / logout ----------------
/** What logging in as `user` means for this phone's data. */
export function loginKind(user: AccountUser): 'same' | 'fresh' | 'other' {
  const owner = localStorage.getItem(OWNER);
  if (!owner) return 'fresh';
  return owner === user.id ? 'same' : 'other';
}

/**
 * Finishes a login: keeps the token, joins this phone's data to the account (or, `replace`, erases this phone's copy
 * first), then syncs.
 */
export async function finishLogin(token: string, user: AccountUser, replace = false) {
  if (replace) await eraseLocal();
  localStorage.setItem(OWNER, user.id);
  saveSession({ token, user, since: 0 });
  if (!replace) await markAll();
  await syncNow();
}

/** This phone's copy of the data back to a new phone's (cash wallet + categories); used before loading another account. */
export async function eraseLocal() {
  await db.transaction('rw', [...SYNCED.map((t) => db.table(t)), db.table('prices')], async (tx) => {
    (tx as Tagged).asRemote = true;
    for (const t of [...SYNCED, 'prices']) await db.table(t).clear();
    await db.table('wallets').add(cashWallet());
    await db.table('categories').bulkAdd(seedCategories());
  });
  dirty = {};
  saveDirty(true);
  localStorage.removeItem(OWNER);
}

/**
 * Logs this phone out. `erase` also removes the account's data from this phone (it stays on the server and on other
 * devices). Changes not yet sent are sent first when possible.
 */
export async function logout(erase = false) {
  const s = session();
  if (s) {
    await syncNow().catch(() => undefined);
    await call('POST', '/api/logout', {}, s.token).catch(() => undefined);
  }
  saveSession(null);
  setState({});
  if (erase) await eraseLocal();
}

// ---------------- when to sync ----------------
let timer: ReturnType<typeof setTimeout> | null = null;
function soon() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    syncNow();
  }, 3000);
}

let started = false;
/** Started once by the app. */
export function startSync() {
  installSyncHooks();
  if (started) return;
  started = true;
  syncNow();
  setInterval(() => {
    if (document.visibilityState === 'visible') syncNow();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow();
    else saveDirty(true);
  });
  window.addEventListener('online', () => syncNow());
}
