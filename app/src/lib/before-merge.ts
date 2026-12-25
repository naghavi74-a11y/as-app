/**
 * What there was on both sides before two sets of data were joined (0.22.0), kept on this device for 30 days, so that a merge
 * can be taken back (Security screen). In a database of its own: it isn't synced, not in backups, and needs no new version.
 */
import Dexie, { type Table } from 'dexie';
import type { Tables } from './join';

export interface Before {
  id: 'last';
  at: number;
  /** The account's phone number or email. */
  account: string;
  /** The account's data, and what was joined to it (this device's, or the other account's). */
  ours: Tables;
  theirs: Tables;
}
const DAYS = 30;
const store = new Dexie('as-before-merge') as Dexie & { last: Table<Before, string> };
store.version(1).stores({ last: 'id' });

const changed = () => window.dispatchEvent(new Event('as-backup-changed'));
/** Throws when it can't be kept (no room): then nothing is joined. */
export async function keepBefore(account: string, ours: Tables, theirs: Tables, prices: unknown[]) {
  const p = prices as Tables[string];
  await store.last.put({ id: 'last', at: Date.now(), account, ours: { ...ours, prices: p }, theirs: { ...theirs, prices: p } });
  changed();
}
export async function before(): Promise<Before | undefined> {
  const b = await store.last.get('last');
  if (!b || Date.now() - b.at < DAYS * 86_400_000) return b;
  await store.last.clear();
}
export async function dropBefore() {
  await store.last.clear();
  changed();
}
