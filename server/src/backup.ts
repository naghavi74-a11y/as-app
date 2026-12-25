/**
 * A copy of the database every day (0.23.0), next to it on the same disk: DATA_DIR/backups/as-YYYY-MM-DD.sqlite, the last 7 kept.
 * It helps when the database is damaged or something is deleted by mistake; when the whole disk is lost the copies are lost too, so
 * Liara's own disk backup is still needed. The copy is made and checked while the server keeps working. Restoring: docs/SERVER-SETUP.md.
 */
import * as sqlite from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defaultFile, type Store } from './store';

const KEEP = 7;
const NAME = /^as-(\d{4}-\d{2}-\d{2})\.sqlite$/;
type Backup = (from: sqlite.DatabaseSync, to: string, o?: { rate?: number }) => Promise<number>;

export class Backups {
  readonly dir: string;
  private busy: Promise<boolean> | null = null;
  private timer?: ReturnType<typeof setInterval>;
  constructor(private store: Store, private dataDir: string) {
    this.dir = join(dataDir, 'backups');
    mkdirSync(this.dir, { recursive: true });
  }
  /** Days that have a copy, oldest first. */
  days(): string[] {
    return readdirSync(this.dir).map((f) => NAME.exec(f)?.[1]).filter((d): d is string => !!d).sort();
  }
  private file = (day: string) => join(this.dir, `as-${day}.sqlite`);

  /** Today's copy. false = not made (the reason is in the log); the older ones stay. */
  make(day = new Date().toISOString().slice(0, 10)): Promise<boolean> {
    return (this.busy ??= this.work(day).finally(() => (this.busy = null)));
  }
  private async work(day: string): Promise<boolean> {
    const part = this.file(day) + '.part';
    const clean = () => ['', '-wal', '-shm', '-journal'].forEach((e) => rmSync(part + e, { force: true }));
    try {
      clean();
      const main = defaultFile(this.dataDir);
      const size = existsSync(main) ? statSync(main).size : 0;
      const free = () => { const f = statfsSync(this.dir); return f.bavail * f.bsize; };
      // The live database must never run out of room because of its copies.
      for (const old of this.days().slice(0, -1)) if (free() < size * 2) rmSync(this.file(old), { force: true });
      if (free() < size * 1.5) throw new Error('not enough room on the disk');
      const copy = (sqlite as unknown as { backup?: Backup }).backup;
      if (copy) {
        // Its own connection, everything in one step (done outside the main thread): the server's saves neither disturb it nor wait for it.
        const from = new sqlite.DatabaseSync(main, { readOnly: true });
        try {
          await copy(from, part, { rate: 0x7fffffff });
        } finally {
          from.close();
        }
      } else this.store.db.exec(`VACUUM INTO '${part.replace(/'/g, "''")}'`);
      const c = new sqlite.DatabaseSync(part);
      try {
        c.exec('PRAGMA journal_mode = DELETE');
        const r = c.prepare('PRAGMA quick_check').get() as Record<string, string>;
        if (Object.values(r)[0] !== 'ok') throw new Error('the copy is damaged');
      } finally {
        c.close();
      }
      renameSync(part, this.file(day));
      for (const old of this.days().slice(0, -KEEP)) rmSync(this.file(old), { force: true });
      return true;
    } catch (e) {
      console.error('[backup] not made:', e);
      clean();
      return false;
    }
  }
  /** Readable data from before 0.17.0 was just removed: copies that still hold it go too, and a new one is made. */
  async renew() {
    await this.busy;
    for (const d of this.days()) rmSync(this.file(d), { force: true });
    await this.make();
  }
  /** Now if today has none, then looked at every hour. */
  start() {
    const look = () => {
      const today = new Date().toISOString().slice(0, 10);
      if (!this.days().includes(today)) void this.make(today);
    };
    look();
    this.timer = setInterval(look, 3_600_000);
    this.timer.unref();
  }
  stop() {
    clearInterval(this.timer);
  }
}
