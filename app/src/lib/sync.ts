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
 * - Synced: wallets, categories, entries, people, budgets, tags, recurring, plans, cheques, and every setting of the user
 *   (0.33.0, `SETTINGS`: records that live in user-settings.ts, not in a table). Not synced: price cache, and what belongs to one
 *   device only (the app lock and its PIN).
 * - First login on a phone that already has data: an account that is still empty simply gets it. When the account has data
 *   too, or the phone's data was synced with ANOTHER account, the user is asked first (0.22.0, Shahab): join both (join.ts)
 *   or take only the account's (`waitingMerge()`, `finishMerge()`; screen: components/MergeData.tsx). Until the answer nothing
 *   is sent or changed. Adding a phone number / Google account that has an account of its own: `joinAccount()`.
 * - Every change also puts its time in the record (`updatedAt`), so an edit made while logged out isn't lost to an older one.
 * - Everything is locked on the device before it is sent (0.17.0, vault.ts): the server stores scrambled rows it can't
 *   read. A device that is logged in but hasn't opened the account's key (the main password) sends and gets nothing; its
 *   changes are noted and wait. Data synced before 0.17.0 is moved by the first device that opens the key (moveOld):
 *   every readable row is fetched, locked, sent back, and only then deleted on the server.
 * - Records carry the app's database version (`_v`); a record from a newer app version stops syncing here until the
 *   app is updated, so an old app never damages newer data.
 */
import type { Table, Transaction } from 'dexie';
import { cashWallet, db, newId, seedCategories, v17Wallet, type Wallet } from './db';
import { countOf, hasData, join, recTime, rowKey, type Answer, type Joined, type Question, type Row, type Tables } from './join';
import { dropBefore, keepBefore } from './before-merge';
import { dropOldPassword, hasOldPassword, isOldPassword } from './old-backup-pw';
import { unifyAssets } from './same-asset';
import { forgetPushDevices, leavePushDevices, onSettingChanged, settingRow, settingsBeforeAccount, settingsNew, settingTimes, takeSettings } from './user-settings';
import { accountState, ApiError, call, loggedIn, saveSession, session, type AccountUser } from './server';
import { locker, makeVault, openWithCode, openWithPassword, weakPassword, withNewCode, withPassword, type DataKey, type Locker, type LockedRow, type Rec, type Vault } from './vault';

export const SYNCED = ['wallets', 'categories', 'entries', 'people', 'budgets', 'tags', 'recurring', 'plans', 'cheques'] as const;
type T = (typeof SYNCED)[number];
/** Not a table of the database: the user's settings (user-settings.ts). An app from before 0.33.0 leaves these records alone. */
const SETTINGS = 'settings';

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
  onSettingChanged((id, at) => void (loggedIn() && mark(SETTINGS, id, at)));
  for (const t of SYNCED) {
    const table = db.table(t) as Table<{ id: string }, string>;
    table.hook('creating', function (pk, obj, tx) {
      if (!loggedIn() || remote(tx as Tagged)) return;
      this.onsuccess = (key) => mark(t, String(key ?? pk ?? obj.id));
    });
    table.hook('updating', function (_m: object, pk, _o, tx) {
      if (remote(tx as Tagged)) return;
      if (loggedIn()) this.onsuccess = () => mark(t, String(pk));
      // A reading of a digital wallet's addresses is not a change the user made.
      if (!Object.keys(_m).every((k) => /^crypto(\.|$)/.test(k))) return { updatedAt: Date.now() };
    });
    table.hook('deleting', function (pk, _o, tx) {
      if (!loggedIn() || remote(tx as Tagged)) return;
      this.onsuccess = () => mark(t, String(pk));
    });
  }
}

async function markAll() {
  for (const t of SYNCED) for (const r of (await db.table(t).toArray()) as Record<string, unknown>[]) dirty[t + SEP + String(r.id)] = Math.max(dirty[t + SEP + String(r.id)] ?? 0, recTime(t, r as Row));
  markSettings();
  saveDirty(true);
}
function markSettings() {
  for (const [id, at] of Object.entries(settingTimes())) dirty[SETTINGS + SEP + id] = Math.max(dirty[SETTINGS + SEP + id] ?? 0, at);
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
/** Wallets or entries came from the server: the same asset may be there twice now. */
let came = false;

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
        if (came) {
          came = false;
          if (await unifyAssets()) again = true;
        }
      } while (again && session()?.key);
      setState({ last: Date.now() });
      // A password from before the rules, or a backup password of its own: was that settled on another device meanwhile?
      if (accountState() === 'weak' || accountState() === 'two') {
        const v = await getVault().catch(() => null);
        if (v?.strong) setStrong(true);
        if (v?.one) dropOldPassword();
      }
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
      const setting = (t as string) === SETTINGS;
      if (!setting && !(SYNCED as readonly string[]).includes(t)) {
        delete dirty[k];
        continue;
      }
      sentAt[k] = dirty[k];
      const v = (setting ? settingRow(id) : await db.table(t).get(id)) as Record<string, unknown> | undefined;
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
async function moveOld(lk: Locker, token?: string) {
  for (let since = 0, more = true; more; ) {
    const r = await call<{ seq: number; more: boolean; changes: Rec[] }>('POST', '/api/old', { proof: lk.proof, since }, token);
    // `since` far ahead: these answers are not used, the next sync brings the rows.
    if (r.changes.length) await call('POST', '/api/sync', { proof: lk.proof, since: Number.MAX_SAFE_INTEGER, changes: r.changes.map(lk.lock) }, token);
    ({ seq: since, more } = r);
    if (!more) await call('POST', '/api/old/done', { proof: lk.proof, seq: since }, token);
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

/** A record from the server. Saved by an older version and not changed since: brought up to today's rules, like the database upgrade does. */
function today(c: Rec): Row {
  const { _v, ...rec } = c.v!;
  return (c.t === 'wallets' && Number(_v ?? 0) < 17 ? v17Wallet(rec as unknown as Wallet) : rec) as unknown as Row;
}
const newer = (list: Rec[]) => list.some((c) => c.v && Number(c.v._v ?? 0) > db.verno);

/** Puts the server's changes into the app (without noting them as new changes). */
async function apply(list: Rec[]) {
  if (!list.length) return;
  if (newer(list)) throw new Error('update');
  takeSettings(list.filter((c) => c.t === SETTINGS && !((dirty[c.t + SEP + c.id] ?? 0) >= c.at)));
  await db.transaction('rw', SYNCED.map((t) => db.table(t)), async (tx) => {
    (tx as Tagged).asRemote = true;
    for (const c of list) {
      if (!(SYNCED as readonly string[]).includes(c.t)) continue;
      const k = c.t + SEP + c.id;
      if (dirty[k] !== undefined && dirty[k] >= c.at) continue; // a newer change here waits to be sent
      if (c.v === null) await db.table(c.t).delete(c.id);
      else {
        await db.table(c.t).put(today(c));
        if (c.t === 'wallets' || c.t === 'entries') came = true;
      }
    }
  });
}

// ---------------- login / logout ----------------
/** This device isn't the account's any more: its address for notifications changes (push.ts). */
const accountLeft = () => window.dispatchEvent(new Event('as-account-left'));
/** What logging in as `user` means for this phone's data. 'joined' = its account became part of this one on another device. */
export function loginKind(user: AccountUser): 'same' | 'fresh' | 'other' | 'joined' {
  const owner = localStorage.getItem(OWNER);
  if (!owner) return 'fresh';
  return owner === user.id ? 'same' : user.was?.includes(owner) ? 'joined' : 'other';
}

/** Logged in by SMS or Google: keeps the login. Nothing is synced until the account's key is opened (openAccount). */
export function finishLogin(token: string, user: AccountUser) {
  merge = null;
  saveSession({ token, user, since: 0 });
}

/** The key is open on this device: joins this phone's data to the account, or waits for the user's answer (`waitingMerge`). */
async function keyOpen(key: DataKey, strong: boolean, codeOpen = false) {
  const s = session();
  if (!s) throw new ApiError(401, 'not-logged-in');
  const kind = loginKind(s.user);
  const opened = { key, strong, codeOpen: codeOpen || s.codeOpen || undefined };
  merge = null;
  settingsNew();
  forgetPushDevices(); // the account's come with the first sync
  if (kind === 'other') accountLeft();
  if (kind !== 'same') {
    settingsBeforeAccount();
    if (hasData(await tablesNow())) {
      const account = await fetchAccount(s.token, key);
      if (kind !== 'fresh' || hasData(account.tables)) {
        merge = { key, strong, user: s.user, account, src: localStorage.getItem(OWNER) ?? 'd' + newId(), other: kind === 'other' };
        // The code was made: it must still be kept when the user answers later.
        if (codeOpen) saveSession({ ...s, codeOpen });
        // An old copy of an account that was joined: nothing to ask, unless it has an account of its own meanwhile.
        if (kind === 'joined' && !(await mergeQuestions()).length) await finishMerge('both');
        else if (kind === 'joined') merge.known = true;
        return;
      }
    } else if (kind !== 'fresh') await eraseLocal();
  }
  localStorage.setItem(OWNER, s.user.id);
  await markAll();
  saveSession({ token: s.token, user: s.user, since: 0, ...opened });
  await syncNow();
}

// ---------------- two sets of data (0.22.0) ----------------
interface Account {
  tables: Tables;
  /** When each record was last changed, deleted ones too. */
  at: Map<string, number>;
  seq: number;
  settings: Rec[];
}
/** Everything an account has on the server, opened here. */
async function fetchAccount(token: string, key: DataKey): Promise<Account> {
  const lk = locker(key);
  const rows = new Map<string, Rec>();
  let since = 0;
  for (let more = true; more; ) {
    const r = await call<{ seq: number; more: boolean; changes: LockedRow[]; old: boolean }>('POST', '/api/sync', { proof: lk.proof, since, changes: [] }, token);
    // A row that can't be opened stops a merge: the other account would be deleted without it.
    for (const c of r.changes.map(lk.open)) rows.set(rowKey(c.t, c.id), c);
    since = r.seq;
    more = r.more;
    if (!more && r.old) {
      await moveOld(lk, token);
      more = true;
    }
  }
  const list = [...rows.values()].filter((c) => (SYNCED as readonly string[]).includes(c.t));
  if (newer(list)) throw new ApiError(426, 'update');
  const tables: Tables = Object.fromEntries(SYNCED.map((t) => [t, []]));
  for (const c of list) if (c.v) tables[c.t].push(today(c));
  return { tables, at: new Map(list.map((c) => [rowKey(c.t, c.id), c.at])), seq: since, settings: [...rows.values()].filter((c) => c.t === SETTINGS) };
}
async function tablesNow(): Promise<Tables> {
  const out: Tables = {};
  for (const t of SYNCED) out[t] = await db.table(t).toArray();
  return out;
}

interface Merge {
  key: DataKey;
  strong: boolean;
  user: AccountUser;
  account: Account;
  src: string;
  /** This device's data is another account's. */
  other: boolean;
  /** The user already joined these two accounts on another device: only the questions are left. */
  known?: boolean;
}
let merge: Merge | null = null;
export type MergeInfo = { user: AccountUser; other: boolean; known: boolean; device: ReturnType<typeof countOf>; account: ReturnType<typeof countOf> };
/** This device's data and the account's both exist: the user must say what happens (null = nothing to ask). */
export async function waitingMerge(): Promise<MergeInfo | null> {
  return merge && { user: merge.user, other: merge.other, known: !!merge.known, device: countOf(await tablesNow()), account: countOf(merge.account.tables) };
}
export const mergeWaits = () => !!merge;
/** Closed without an answer: the login card asks for the sync password again. */
export const dropMerge = () => void (merge = null);
/** The accounts that look the same on both sides. */
export async function mergeQuestions(): Promise<Question[]> {
  return merge ? join({ ours: merge.account.tables, at: merge.account.at, theirs: await tablesNow(), src: merge.src }).questions : [];
}

/** 'both' = this device's data goes into the account; 'account' = only the account's data, this device's copy goes. */
export async function finishMerge(how: 'both' | 'account', answers: Record<string, Answer> = {}) {
  const g = merge;
  const s = session();
  if (!g || !s) throw new ApiError(401, 'not-logged-in');
  await keepBefore(accountLabel(g.user), g.account.tables, await tablesNow(), await db.table('prices').toArray());
  if (how === 'account') await eraseLocal();
  else {
    const changed: Record<string, number> = {};
    // Read, joined and written in one step: something recorded meanwhile (a bank SMS) is in it too.
    await db.transaction('rw', [...SYNCED.map((t) => db.table(t)), db.smsInbox], async (tx) => {
      (tx as Tagged).asRemote = true;
      const r = join({ ours: g.account.tables, at: g.account.at, theirs: await tablesNow(), src: g.src, answers });
      const now = Date.now();
      for (const t of SYNCED) {
        const had = new Set(g.account.tables[t]);
        for (const row of r.tables[t]) if (!had.has(row)) changed[t + SEP + row.id] = now;
        await db.table(t).clear();
        await db.table(t).bulkPut(r.tables[t]);
      }
      await smsFollow(r);
    });
    dirty = changed;
    // The account's settings stay; only what it has never chosen comes from this device.
    const theirs = settingTimes();
    takeSettings(g.account.settings);
    for (const id of Object.keys(theirs)) if (!g.account.settings.some((c) => c.id === id && c.v)) dirty[SETTINGS + SEP + id] = theirs[id];
    saveDirty(true);
  }
  localStorage.setItem(OWNER, g.user.id);
  merge = null;
  if (how === 'account') await markAll();
  else await unifyAssets();
  saveSession({ token: s.token, user: s.user, since: how === 'both' ? g.account.seq : 0, key: g.key, strong: g.strong, codeOpen: s.codeOpen });
  await syncNow();
}
const accountLabel = (u: AccountUser) => u.phone ?? u.email ?? '';
/** SMS of this phone whose transaction became part of another one point to that one. */
async function smsFollow(r: Joined) {
  if (r.entryIds.size) await db.smsInbox.filter((x) => !!x.entryId && r.entryIds.has(x.entryId)).modify((x) => void (x.entryId = r.entryIds.get(x.entryId!)));
}

// ---------------- another account of the same user (0.22.0) ----------------
/** A phone number / Google account that was added here but has an account of its own (the server gave a login for it). */
export interface OtherAccount { token: string; user: AccountUser }
/** That account's key: null = it never had data, so there is no password to ask. */
export async function otherVault(o: OtherAccount): Promise<Vault | null> {
  const r = await call<{ vault: Vault | null; old: boolean }>('GET', '/api/vault', undefined, o.token);
  if (r.vault || !r.old) return r.vault;
  // Data from before 0.17.0 and no password yet: it gets this account's key, so that it can be locked and read.
  const { key, vault } = await mine();
  await call('PUT', '/api/vault', { vault, proof: locker(key).proof }, o.token);
  return vault;
}
/** The key of a vault made by `otherVault` for old data (it is this account's own). */
export const ownKey = (v: Vault) => (session()?.key?.kid === v.kid ? session()!.key! : null);
export const openVault = openWithPassword;

/** Reads both accounts and says what must be asked. This one must be fully synced: nothing may be missing from the join. */
export async function readOther(o: OtherAccount, key: DataKey): Promise<{ questions: Question[]; mine: ReturnType<typeof countOf>; other: ReturnType<typeof countOf>; empty: boolean }> {
  await allSent();
  const [here, there] = [await fetchHere(), await fetchAccount(o.token, key)];
  const { questions } = join({ ...here, theirs: there.tables, theirsAt: there.at, src: o.user.id });
  return { questions, mine: countOf(here.ours), other: countOf(there.tables), empty: !hasData(there.tables) };
}
async function allSent() {
  await syncNow();
  const { error } = syncState();
  if (!session()?.key) throw new ApiError(409, 'vault-changed');
  if (error || pendingCount()) throw new ApiError(0, error || 'offline');
}
async function fetchHere() {
  const s = session()!;
  return { ours: await tablesNow(), at: (await fetchAccount(s.token, s.key!)).at };
}

/**
 * The other account becomes part of this one: its data is joined here, sent, and only when everything has arrived does the
 * server move its login and delete it. Stopped anywhere before that, both accounts still exist and it can be done again.
 */
export async function joinAccount(o: OtherAccount, key: DataKey | null, answers: Record<string, Answer> = {}) {
  let seq = 0;
  for (let round = 0; ; round++) {
    if (key) {
      await allSent();
      const there = await fetchAccount(o.token, key);
      seq = there.seq;
      if (hasData(there.tables)) {
        const { at } = await fetchHere();
        if (!round) await keepBefore(accountLabel(session()!.user), await tablesNow(), there.tables, await db.table('prices').toArray());
        await db.transaction('rw', [...SYNCED.map((t) => db.table(t)), db.smsInbox], async () => {
          const ours = await tablesNow();
          const r = join({ ours, at, theirs: there.tables, theirsAt: there.at, src: o.user.id, answers });
          for (const t of SYNCED) {
            const had = new Set(ours[t]);
            const rows = r.tables[t].filter((x) => !had.has(x));
            if (rows.length) await db.table(t).bulkPut(rows); // noted as changes by the hooks
          }
        });
        await unifyAssets();
        await allSent();
      }
      const chosen = settingTimes();
      const more = there.settings.filter((c) => c.v && !c.id.startsWith('push:') && !chosen[c.id]);
      if (more.length) {
        takeSettings(more);
        markSettings();
        await allSent();
      }
    }
    const s = session()!;
    try {
      const r = await call<{ user: AccountUser }>('POST', '/api/account/join', { other: o.token, seq, ...(key ? { proof: locker(key).proof } : {}) });
      saveSession({ ...session()!, user: r.user });
      return;
    } catch (e) {
      // Another device sent something to that account meanwhile: once more, with it.
      if (!(e instanceof ApiError && e.code === 'account-changed' && key && round < 3 && session()?.token === s.token)) throw e;
    }
  }
}

/** The forms check this first; here so that no other path can set a weak one. */
function mustBeStrong(password: string) {
  if (weakPassword(password, session()?.user.phone)) throw new Error('weak password');
}
function setStrong(strong: boolean) {
  const s = session();
  if (s?.key) saveSession({ ...s, strong });
}

const VAULT = 'as.backup.vault.v1';
/** The account's vault on the server; null = no password was ever chosen. */
export const getVault = async () => {
  const { vault } = await call<{ vault: Vault | null }>('GET', '/api/vault');
  if (vault) localStorage.setItem(VAULT, JSON.stringify(vault));
  return vault;
};
const putVault = async (vault: Vault, key: DataKey) => {
  await call('PUT', '/api/vault', { vault, proof: locker(key).proof });
  localStorage.setItem(VAULT, JSON.stringify(vault));
};
/** What opens a backup file: this device's key and the vault its password and code open. Without internet, the vault as it was last seen. */
export async function backupVault(): Promise<{ key: DataKey; vault: Vault } | null> {
  const key = session()?.key;
  if (!key) return null;
  await Promise.race([getVault().catch(() => null), new Promise((r) => setTimeout(r, 4000))]);
  const vault = JSON.parse(localStorage.getItem(VAULT) || 'null') as Vault | null;
  if (vault?.kid !== key.kid) throw new ApiError(0, 'offline');
  return { key, vault };
}

/** First password of the account. Gives the recovery code. ApiError 'vault-exists': another device was faster. */
export async function createPassword(password: string): Promise<string> {
  if (!isOldPassword(password)) mustBeStrong(password);
  const { vault, key, code } = await makeVault(password);
  await putVault(vault, key);
  dropOldPassword();
  await keyOpen(key, !!vault.strong, true);
  return code;
}
/**
 * One password for sync and backups (0.24.0, Shahab: "the existing backup password becomes the primary one"): this device's
 * backup password, typed once more, now opens the account. The recovery code stays the same. false = not that password.
 */
export async function oneForAll(password: string): Promise<boolean> {
  if (!isOldPassword(password)) return false;
  const { key, vault } = await mine();
  const next = await withPassword(vault, key, password);
  await putVault(next, key);
  setStrong(!!next.strong);
  dropOldPassword();
  return true;
}
/** The backup password is forgotten: the account's password is the one for both. */
export async function keepAccountPassword() {
  if (!hasOldPassword()) return;
  const { key, vault } = await mine();
  await putVault({ ...vault, one: true }, key);
  dropOldPassword();
}
/** false = wrong password. */
export async function openAccount(vault: Vault, password: string): Promise<boolean> {
  const key = await openWithPassword(vault, password);
  if (!key) return false;
  // Settled on another device, or it was the same password all along.
  if (vault.one || isOldPassword(password)) dropOldPassword();
  await keyOpen(key, !!vault.strong);
  return true;
}
/** The key opened with the recovery code; a new password is chosen next (recoverAccount). null = wrong code. */
export const keyFromCode = (vault: Vault, code: string) => openWithCode(vault, code);
export async function recoverAccount(vault: Vault, key: DataKey, password: string) {
  mustBeStrong(password);
  await putVault(await withPassword(vault, key, password), key);
  dropOldPassword();
  await keyOpen(key, true);
}
/** Password and code both lost: a new key. The server's copy is deleted; what is on this phone becomes the account's data. */
export async function startAgain(password: string): Promise<string> {
  mustBeStrong(password);
  const { vault, key, code } = await makeVault(password);
  await call('POST', '/api/vault/reset', { vault, proof: locker(key).proof });
  dropOldPassword();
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
  dropOldPassword();
  setStrong(true);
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
  // The language and the look stay as they are here, but they are not a choice of the next account.
  settingsBeforeAccount();
  forgetPushDevices();
  localStorage.removeItem(OWNER);
}

/**
 * Logs this phone out. `erase` also removes the account's data from this phone (it stays on the server and on other
 * devices). Changes not yet sent are sent first when possible.
 */
export async function logout(erase = false) {
  const s = session();
  if (s) {
    leavePushDevices();
    await syncNow().catch(() => undefined);
    await call('POST', '/api/logout', {}, s.token).catch(() => undefined);
  }
  saveSession(null);
  localStorage.removeItem(VAULT);
  merge = null;
  setState({});
  if (erase) {
    await eraseLocal();
    await dropBefore();
  }
  accountLeft();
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

/**
 * Logged in with an app from before 0.33.0: this device's settings go to the account, and everything is read once more, because that
 * app passed over the settings that another device had already sent.
 */
export function settingsOnce() {
  const s = session();
  if (!s || !settingsNew()) return;
  markSettings();
  saveDirty(true);
  saveSession({ ...s, since: 0 });
}

let started = false;
/** Started once by the app. */
export function startSync() {
  installSyncHooks();
  if (started) return;
  started = true;
  settingsOnce();
  // The same asset in two records, from before 0.24.0: one from now on, on every device.
  unifyAssets().catch((e) => console.error('[assets]', e)).finally(syncNow);
  setInterval(() => {
    if (document.visibilityState === 'visible') syncNow();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow();
    else saveDirty(true);
  });
  window.addEventListener('online', () => syncNow());
}
