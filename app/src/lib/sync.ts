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
 * - Everything is locked on the device before it is sent (0.17.0, vault.ts): the server stores scrambled rows it can't
 *   read. A device that is logged in but hasn't opened the account's key (sync password) sends and gets nothing; its
 *   changes are noted and wait. Data synced before 0.17.0 is moved by the first device that opens the key (moveOld):
 *   every readable row is fetched, locked, sent back, and only then deleted on the server.
 * - Records carry the app's database version (`_v`); a record from a newer app version stops syncing here until the
 *   app is updated, so an old app never damages newer data.
 */
import type { Table, Transaction } from 'dexie';
import { cashWallet, db, seedCategories, v17Wallet, type Wallet } from './db';
import { accountState, ApiError, call, loggedIn, saveSession, session, type AccountUser } from './server';
import { locker, makeVault, openWithCode, openWithPassword, weakPassword, withNewCode, withPassword, type DataKey, type Locker, type LockedRow, type Rec, type Vault } from './vault';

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

/**
 * Time a record was last changed, as far as the record itself says (for records made before login). The cash wallet every
 * new phone starts with counts as older than anything: a second phone must not replace the account's own cash wallet.
 */
const recTime = (r: Record<string, unknown>) => (r.id === 'cash' && !r.name && !r.initialBalance ? 0 : Number(r.updatedAt ?? r.createdAt ?? 0) || 0);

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
let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (!session()?.key) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again && session()?.key);
      setState({ last: Date.now() });
      // A password from before the rules: was it changed on another device meanwhile?
      if (accountState() === 'weak' && (await getVault().catch(() => null))?.strong) isStrong();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'vault-changed') return keyGone();
      const code = e instanceof ApiError ? (e.status === 0 ? 'offline' : e.code) : e instanceof Error ? e.message : 'error';
      setState({ ...syncState(), error: code });
    } finally {
      running = null;
    }
  })();
  return running;
}

/** The account got a new key on another device ("start again"): this one needs the new password. Its data stays. */
function keyGone() {
  const s = session();
  if (s) saveSession({ token: s.token, user: s.user, since: 0 });
  setState({ last: syncState().last });
}

async function syncOnce() {
  let lk: Locker | undefined;
  for (let page = 0; page < 200; page++) {
    const s = session();
    if (!s?.key) return;
    lk = lk?.kid === s.key.kid ? lk : locker(s.key);
    const keys = Object.keys(dirty).slice(0, CHUNK);
    const sentAt: Record<string, number> = {};
    const changes: LockedRow[] = [];
    for (const k of keys) {
      const [t, id] = k.split(SEP) as [T, string];
      if (!(SYNCED as readonly string[]).includes(t)) {
        delete dirty[k];
        continue;
      }
      sentAt[k] = dirty[k];
      const v = (await db.table(t).get(id)) as Record<string, unknown> | undefined;
      changes.push(lk.lock({ t, id, at: dirty[k], v: v ? { ...v, _v: db.verno } : null }));
    }
    const r = await call<{ seq: number; more: boolean; changes: LockedRow[]; old: boolean }>('POST', '/api/sync', { proof: lk.proof, since: s.since, changes });
    for (const k of Object.keys(sentAt)) if (dirty[k] === sentAt[k]) delete dirty[k];
    saveDirty(true);
    await apply(opened(lk, r.changes));
    const cur = session();
    if (!cur?.key || cur.token !== s.token || cur.key.kid !== lk.kid) return; // logged out meanwhile
    saveSession({ ...cur, since: r.seq });
    if (r.old) await moveOld(lk);
    else if (!r.more && !Object.keys(dirty).length) return;
  }
}

/**
 * Data synced before 0.17.0 is still readable on the server: each row is fetched, locked here with its own time, and sent
 * back; the readable ones are deleted only after all of them arrived. Stopped halfway, it simply starts again.
 */
async function moveOld(lk: Locker) {
  for (let since = 0, more = true; more; ) {
    const r = await call<{ seq: number; more: boolean; changes: Rec[] }>('POST', '/api/old', { proof: lk.proof, since });
    // `since` far ahead: these answers are not used, the next sync brings the rows.
    if (r.changes.length) await call('POST', '/api/sync', { proof: lk.proof, since: Number.MAX_SAFE_INTEGER, changes: r.changes.map(lk.lock) });
    ({ seq: since, more } = r);
    if (!more) await call('POST', '/api/old/done', { proof: lk.proof, seq: since });
  }
}

/** The server's rows, opened. One that can't be opened (damaged on the server) must not stop all the others. */
function opened(lk: Locker, rows: LockedRow[]): Rec[] {
  return rows.flatMap((r) => {
    try {
      return [lk.open(r)];
    } catch (e) {
      console.error('[sync] a row could not be opened', r.id, e);
      return [];
    }
  });
}

/** Puts the server's changes into the app (without noting them as new changes). */
async function apply(list: Rec[]) {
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
        // Saved by an older version and not changed since: brought up to today's rules, like the database upgrade does.
        await db.table(c.t).put(c.t === 'wallets' && Number(_v ?? 0) < 17 ? v17Wallet(rec as unknown as Wallet) : rec);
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
 * Logged in by SMS or Google: keeps the login. Nothing is synced until the account's key is opened (openAccount).
 * `replace`: this phone's data is another account's and the user agreed to erase it; that happens when the key is opened.
 */
export function finishLogin(token: string, user: AccountUser, replace = false) {
  saveSession({ token, user, since: 0, replace: replace || undefined });
}

/** The key is open on this device: joins this phone's data to the account (or erases it first) and syncs. */
async function keyOpen(key: DataKey, strong: boolean, codeOpen = false) {
  const s = session();
  if (!s) throw new ApiError(401, 'not-logged-in');
  if (s.replace) await eraseLocal();
  localStorage.setItem(OWNER, s.user.id);
  if (!s.replace) await markAll();
  saveSession({ token: s.token, user: s.user, since: 0, key, strong, codeOpen: codeOpen || undefined });
  await syncNow();
}

/** The forms check this first; here so that no other path can set a weak one. */
function mustBeStrong(password: string) {
  if (weakPassword(password, session()?.user.phone)) throw new Error('weak password');
}
function isStrong() {
  const s = session();
  if (s?.key) saveSession({ ...s, strong: true });
}

/** The account's vault on the server; null = no sync password was ever chosen. */
export const getVault = async () => (await call<{ vault: Vault | null }>('GET', '/api/vault')).vault;
const putVault = (vault: Vault, key: DataKey) => call('PUT', '/api/vault', { vault, proof: locker(key).proof });

/** First password of the account. Gives the recovery code. ApiError 'vault-exists': another device was faster. */
export async function createPassword(password: string): Promise<string> {
  mustBeStrong(password);
  const { vault, key, code } = await makeVault(password);
  await putVault(vault, key);
  await keyOpen(key, true, true);
  return code;
}
/** false = wrong password. */
export async function openAccount(vault: Vault, password: string): Promise<boolean> {
  const key = await openWithPassword(vault, password);
  if (key) await keyOpen(key, !!vault.strong);
  return !!key;
}
/** The key opened with the recovery code; a new password is chosen next (recoverAccount). null = wrong code. */
export const keyFromCode = (vault: Vault, code: string) => openWithCode(vault, code);
export async function recoverAccount(vault: Vault, key: DataKey, password: string) {
  mustBeStrong(password);
  await putVault(await withPassword(vault, key, password), key);
  await keyOpen(key, true);
}
/** Password and code both lost: a new key. The server's copy is deleted; what is on this phone becomes the account's data. */
export async function startAgain(password: string): Promise<string> {
  mustBeStrong(password);
  const { vault, key, code } = await makeVault(password);
  await call('POST', '/api/vault/reset', { vault, proof: locker(key).proof });
  await keyOpen(key, true, true);
  return code;
}
async function mine() {
  const key = session()?.key;
  const vault = await getVault();
  if (!key || vault?.kid !== key.kid) {
    keyGone();
    throw new ApiError(409, 'vault-changed');
  }
  return { key, vault };
}
/** New password from a device where the account is open; other devices stay open. */
export async function changePassword(password: string) {
  mustBeStrong(password);
  const { key, vault } = await mine();
  await putVault(await withPassword(vault, key, password), key);
  isStrong();
}
/** New recovery code (the old one stops working). */
export async function newCode(): Promise<string> {
  const { key, vault } = await mine();
  const r = withNewCode(vault, key);
  await putVault(r.vault, key);
  const s = session();
  if (s) saveSession({ ...s, codeOpen: true });
  return r.code;
}
/** The user said the code is kept. */
export function codeKept() {
  const s = session();
  if (s) saveSession({ ...s, codeOpen: undefined });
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
