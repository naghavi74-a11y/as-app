/**
 * The server's data (Part 6): one SQLite file (Node's built-in node:sqlite, no extra packages).
 * On Liara the file lives on a disk mounted at DATA_DIR (default ./data), so it survives redeploys.
 *
 * Tables
 * - users     one row per account; logging in with a phone number or a Google email finds or makes the user.
 * - codes     the login code last sent to a phone (only a hash), its expiry and tries.
 * - sessions  one row per logged-in device (only a hash of its token).
 * - rows      the synced data: one row per app record (table + id), the record as JSON, the device time of the
 *             change (`at`, newest wins) and a server counter (`seq`) that devices use to ask "what's new since…".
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

export class Store {
  db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, phone TEXT UNIQUE, email TEXT UNIQUE, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS codes (phone TEXT PRIMARY KEY, hash TEXT NOT NULL, exp INTEGER NOT NULL, tries INTEGER NOT NULL, sent INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user TEXT NOT NULL, created INTEGER NOT NULL, last INTEGER NOT NULL, device TEXT);
      CREATE TABLE IF NOT EXISTS rows (user TEXT NOT NULL, t TEXT NOT NULL, id TEXT NOT NULL, data TEXT, at INTEGER NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (user, t, id));
      CREATE INDEX IF NOT EXISTS rows_seq ON rows (user, seq);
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

  // ---------------- sessions ----------------
  addSession(hash: string, user: string, device: string) {
    const now = Date.now();
    this.db.prepare('INSERT INTO sessions (hash, user, created, last, device) VALUES (?, ?, ?, ?, ?)').run(hash, user, now, now, device.slice(0, 120));
  }
  session(hash: string): string | undefined {
    const s = this.db.prepare('SELECT user, last FROM sessions WHERE hash = ?').get(hash) as { user: string; last: number } | undefined;
    if (!s) return undefined;
    if (Date.now() - s.last > 3_600_000) this.db.prepare('UPDATE sessions SET last = ? WHERE hash = ?').run(Date.now(), hash);
    return s.user;
  }
  dropSession(hash: string) {
    this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash);
  }

  // ---------------- synced rows ----------------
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
      this.db.prepare('DELETE FROM rows WHERE user = ?').run(user);
      this.db.prepare('DELETE FROM sessions WHERE user = ?').run(user);
      this.db.prepare('DELETE FROM users WHERE id = ?').run(user);
    });
  }
}

export const defaultFile = (dir = process.env.DATA_DIR || './data') => `${dir.replace(/\/$/, '')}/as.sqlite`;
