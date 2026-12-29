/**
 * The server's data (Part 6): one SQLite file (Node's built-in node:sqlite, no extra packages).
 * On Liara the file lives on a disk mounted at DATA_DIR (default ./data), so it survives redeploys.
 *
 * Tables
 * - users     one row per account; logging in with a phone number or a Google email finds or makes the user.
 * - codes     the login code last sent to a phone (only a hash), its expiry and tries.
 * - codesms   the login SMS of the last 24 hours (the phone only scrambled), so that nobody can use up the SMS credit.
 * - sessions  one row per logged-in device (only a hash of its token).
 * - vaults    one row per account (0.17.0): the account's data key, itself locked with the user's sync password and
 *             with the recovery code (app/src/lib/vault.ts). The server can't open it. `proof` is the hash of a value only a
 *             device that has opened the key can make.
 * - locked    the synced data: one row per app record, under a scrambled id. `data` is locked on the device, so table names,
 *             ids, amounts, names and notes can't be read here. Readable: the device time of the change (`at`, newest
 *             wins) and a server counter (`seq`) that devices use to ask "what's new since…".
 * - merged    accounts that became part of another one (0.22.0): old account id → the account now.
 * - counts    how many devices opened the app each day, only sums (0.24.0, stats.ts).
 * - push_…    notifications waiting for devices of the web version (0.33.0, push.ts): locked text, no account with it.
 * - rows      data synced before 0.17.0, readable. A device moves its account's rows to `locked` and they are deleted here.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface User {
  id: string;
  phone: string | null;
  email: string | null;
  created: number;
}
export interface Row {
  t: string;
  id: string;
  data: string | null;
  at: number;
  seq: number;
}

export interface LockedRow {
  id: string;
  data: string;
  at: number;
  seq: number;
}

export class Store {
  db: DatabaseSync;
  /** Called after an account's readable data was removed (the daily copies must lose it too: backup.ts). */
  onScrub?: () => void;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, phone TEXT UNIQUE, email TEXT UNIQUE, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS codes (phone TEXT PRIMARY KEY, hash TEXT NOT NULL, exp INTEGER NOT NULL, tries INTEGER NOT NULL, sent INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS codesms (at INTEGER NOT NULL, who TEXT NOT NULL, known INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS codesms_at ON codesms (at);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user TEXT NOT NULL, created INTEGER NOT NULL, last INTEGER NOT NULL, device TEXT);
      CREATE TABLE IF NOT EXISTS rows (user TEXT NOT NULL, t TEXT NOT NULL, id TEXT NOT NULL, data TEXT, at INTEGER NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (user, t, id));
      CREATE INDEX IF NOT EXISTS rows_seq ON rows (user, seq);
      CREATE TABLE IF NOT EXISTS vaults (user TEXT PRIMARY KEY, data TEXT NOT NULL, proof TEXT NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS locked (user TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (user, id));
      CREATE INDEX IF NOT EXISTS locked_seq ON locked (user, seq);
      CREATE TABLE IF NOT EXISTS merged (old TEXT PRIMARY KEY, user TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
      INSERT OR IGNORE INTO meta (k, v) VALUES ('seq', 0);
    `);
  }

  close() {
    this.db.close();
  }

  private tx<T>(f: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = f();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  // ---------------- users ----------------
  user(id: string): User | undefined {
    return this.db.prepare('SELECT id, phone, email, created FROM users WHERE id = ?').get(id) as User | undefined;
  }
  userBy(kind: 'phone' | 'email', value: string): User | undefined {
    return this.db.prepare(`SELECT id, phone, email, created FROM users WHERE ${kind} = ?`).get(value) as User | undefined;
  }
  /** The user with this phone / email, made if new. */
  findOrMake(kind: 'phone' | 'email', value: string, newId: string): User {
    const u = this.userBy(kind, value);
    if (u) return u;
    this.db.prepare(`INSERT INTO users (id, ${kind}, created) VALUES (?, ?, ?)`).run(newId, value, Date.now());
    return this.user(newId)!;
  }
  /** Adds a phone / email to a user. false = it already belongs to another account. */
  link(userId: string, kind: 'phone' | 'email', value: string): boolean {
    const other = this.userBy(kind, value);
    if (other) return other.id === userId;
    this.db.prepare(`UPDATE users SET ${kind} = ? WHERE id = ?`).run(value, userId);
    return true;
  }

  /** Accounts that became part of this one. */
  mergedInto(user: string): string[] {
    return (this.db.prepare('SELECT old FROM merged WHERE user = ? ORDER BY rowid').all(user) as { old: string }[]).map((r) => r.old);
  }
  /** The server counter of an account's last change. */
  lastSeq(user: string): number {
    return (this.db.prepare('SELECT max(seq) s FROM locked WHERE user = ?').get(user) as { s: number | null }).s ?? 0;
  }
  /** `other` becomes part of `user`: its phone / email move over (a kind the user already has stays as it is), the rest goes. */
  join(user: string, other: string) {
    this.tx(() => {
      const o = this.user(other)!;
      this.wipe(other);
      this.db.prepare('UPDATE users SET phone = coalesce(phone, ?), email = coalesce(email, ?) WHERE id = ?').run(o.phone, o.email, user);
      this.db.prepare('UPDATE merged SET user = ? WHERE user = ?').run(user, other);
      this.db.prepare('INSERT OR REPLACE INTO merged (old, user) VALUES (?, ?)').run(other, user);
    });
  }

  // ---------------- login codes ----------------
  code(phone: string): { hash: string; exp: number; tries: number; sent: number } | undefined {
    return this.db.prepare('SELECT hash, exp, tries, sent FROM codes WHERE phone = ?').get(phone) as never;
  }
  setCode(phone: string, hash: string, exp: number) {
    this.db.prepare('INSERT OR REPLACE INTO codes (phone, hash, exp, tries, sent) VALUES (?, ?, ?, 0, ?)').run(phone, hash, exp, Date.now());
  }
  tryCode(phone: string) {
    this.db.prepare('UPDATE codes SET tries = tries + 1 WHERE phone = ?').run(phone);
  }
  dropCode(phone: string) {
    this.db.prepare('DELETE FROM codes WHERE phone = ?').run(phone);
  }

  // ---------------- login SMS of the last day: what they cost ----------------
  /** One SMS goes out. known = the phone already has an account. */
  smsOut(who: string, known: boolean): number {
    this.db.prepare('DELETE FROM codesms WHERE at < ?').run(Date.now() - 86_400_000);
    return Number(this.db.prepare('INSERT INTO codesms (at, who, known) VALUES (?, ?, ?)').run(Date.now(), who, known ? 1 : 0).lastInsertRowid);
  }
  /** It wasn't sent after all. */
  smsUndo(id: number) {
    this.db.prepare('DELETE FROM codesms WHERE rowid = ?').run(id);
  }
  /** Somebody logged in with it: a real person. */
  smsUsed(who: string) {
    this.db.prepare('UPDATE codesms SET used = 1 WHERE who = ?').run(who);
  }
  /** SMS of the last `ms`: all of them, those of one phone, or the unused ones of phones with / without an account. */
  smsCount(ms: number, of: { who?: string; unused?: 'known' | 'new' } = {}): number {
    const since = Date.now() - ms;
    if (of.who) return (this.db.prepare('SELECT count(*) n FROM codesms WHERE at > ? AND who = ?').get(since, of.who) as { n: number }).n;
    if (of.unused) return (this.db.prepare('SELECT count(*) n FROM codesms WHERE at > ? AND used = 0 AND known = ?').get(since, of.unused === 'known' ? 1 : 0) as { n: number }).n;
    return (this.db.prepare('SELECT count(*) n FROM codesms WHERE at > ?').get(since) as { n: number }).n;
  }

  // ---------------- sessions ----------------
  addSession(hash: string, user: string, device: string) {
    const now = Date.now();
    this.db.prepare('INSERT INTO sessions (hash, user, created, last, device) VALUES (?, ?, ?, ?, ?)').run(hash, user, now, now, device.slice(0, 120));
  }
  session(hash: string): string | undefined {
    const s = this.db.prepare('SELECT user, last FROM sessions WHERE hash = ?').get(hash) as { user: string; last: number } | undefined;
    if (!s) return undefined;
    // Often enough to say how many are online now (stats.ts).
    if (Date.now() - s.last > 240_000) this.db.prepare('UPDATE sessions SET last = ? WHERE hash = ?').run(Date.now(), hash);
    return s.user;
  }
  dropSession(hash: string) {
    this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash);
  }

  // ---------------- the account's locked key ----------------
  vault(user: string): { data: string; proof: string } | undefined {
    return this.db.prepare('SELECT data, proof FROM vaults WHERE user = ?').get(user) as never;
  }
  /** First key of an account. false = it already has one (another device was faster). */
  addVault(user: string, data: string, proof: string): boolean {
    return this.db.prepare('INSERT OR IGNORE INTO vaults (user, data, proof, updated) VALUES (?, ?, ?, ?)').run(user, data, proof, Date.now()).changes > 0;
  }
  /** The same key, locked with a new password or recovery code. */
  setVault(user: string, data: string) {
    this.db.prepare('UPDATE vaults SET data = ?, updated = ? WHERE user = ?').run(data, Date.now(), user);
  }
  /** Password and recovery code both lost: a new key; the data locked with the old one can never be opened and goes. */
  resetVault(user: string, data: string, proof: string) {
    this.tx(() => {
      this.db.prepare('DELETE FROM locked WHERE user = ?').run(user);
      this.db.prepare('INSERT OR REPLACE INTO vaults (user, data, proof, updated) VALUES (?, ?, ?, ?)').run(user, data, proof, Date.now());
    });
  }

  // ---------------- locked rows ----------------
  /** Saves a device's locked changes. The newer change wins; with the same time, the one already here stays. */
  putLocked(user: string, changes: { id: string; data: string; at: number }[]) {
    this.tx(() => {
      const get = this.db.prepare('SELECT at FROM locked WHERE user = ? AND id = ?');
      const up = this.db.prepare('INSERT OR REPLACE INTO locked (user, id, data, at, seq) VALUES (?, ?, ?, ?, ?)');
      let seq = (this.db.prepare("SELECT v FROM meta WHERE k = 'seq'").get() as { v: number }).v;
      for (const c of changes) {
        const old = get.get(user, c.id) as { at: number } | undefined;
        if (old && old.at >= c.at) continue;
        up.run(user, c.id, c.data, c.at, ++seq);
      }
      this.db.prepare("UPDATE meta SET v = ? WHERE k = 'seq'").run(seq);
    });
  }
  lockedSince(user: string, since: number, limit: number): LockedRow[] {
    return this.db.prepare('SELECT id, data, at, seq FROM locked WHERE user = ? AND seq > ? ORDER BY seq LIMIT ?').all(user, since, limit) as unknown as LockedRow[];
  }

  // ---------------- readable rows from before 0.17.0 ----------------
  hasReadable(user: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM rows WHERE user = ? LIMIT 1').get(user);
  }
  /** Accounts that still have readable rows (their owner hasn't opened 0.17.0 yet). */
  readableAccounts(): number {
    return (this.db.prepare('SELECT count(DISTINCT user) n FROM rows').get() as { n: number }).n;
  }
  /**
   * Deletes an account's readable rows up to `seq`, once a device has moved them. false = refused: fewer locked rows
   * than readable ones, so something was not moved. The file is then rewritten, so nothing readable stays in its unused parts.
   */
  dropReadable(user: string, seq: number): boolean {
    const n = (q: string, ...a: (string | number)[]) => (this.db.prepare(q).get(...a) as { n: number }).n;
    if (n('SELECT count(*) n FROM locked WHERE user = ?', user) < n('SELECT count(*) n FROM rows WHERE user = ? AND seq <= ?', user, seq)) return false;
    this.db.prepare('DELETE FROM rows WHERE user = ? AND seq <= ?').run(user, seq);
    this.scrub();
    this.onScrub?.();
    return true;
  }
  private scrub() {
    try {
      this.db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE);');
    } catch (e) {
      console.error('[store] rewriting the file failed:', e instanceof Error ? e.message : e);
    }
  }

  // ---------------- synced rows (before 0.17.0) ----------------
  /**
   * Saves a device's changes. A change wins when it is as new as, or newer than, what the server has (by the
   * device's time `at`); an older change is ignored (the device then gets the newer one back).
   */
  put(user: string, changes: { t: string; id: string; data: string | null; at: number }[]): number {
    return this.tx(() => {
      const get = this.db.prepare('SELECT at FROM rows WHERE user = ? AND t = ? AND id = ?');
      const up = this.db.prepare('INSERT OR REPLACE INTO rows (user, t, id, data, at, seq) VALUES (?, ?, ?, ?, ?, ?)');
      let seq = (this.db.prepare("SELECT v FROM meta WHERE k = 'seq'").get() as { v: number }).v;
      let n = 0;
      for (const c of changes) {
        const old = get.get(user, c.t, c.id) as { at: number } | undefined;
        if (old && old.at > c.at) continue;
        up.run(user, c.t, c.id, c.data, c.at, ++seq);
        n++;
      }
      this.db.prepare("UPDATE meta SET v = ? WHERE k = 'seq'").run(seq);
      return n;
    });
  }
  /** Changes after `since`, oldest first, at most `limit`. */
  since(user: string, since: number, limit: number): Row[] {
    return this.db.prepare('SELECT t, id, data, at, seq FROM rows WHERE user = ? AND seq > ? ORDER BY seq LIMIT ?').all(user, since, limit) as unknown as Row[];
  }
  /** Removes everything of an account (the user asked to delete it). */
  dropUser(user: string) {
    this.tx(() => {
      this.wipe(user);
      this.db.prepare('DELETE FROM merged WHERE user = ?').run(user);
    });
  }
  private wipe(user: string) {
    for (const t of ['rows', 'locked', 'vaults', 'sessions']) this.db.prepare(`DELETE FROM ${t} WHERE user = ?`).run(user);
    this.db.prepare('DELETE FROM users WHERE id = ?').run(user);
  }
}

export const defaultFile = (dir = process.env.DATA_DIR || './data') => `${dir.replace(/\/$/, '')}/as.sqlite`;
