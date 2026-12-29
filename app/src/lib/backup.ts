/**
 * Part 5 "Safe and tidy" (0.8.0): backups.
 *
 * A backup is one text file (`TraWealth-backup-<date>.asbackup`): a small JSON envelope with every database table inside,
 * zipped and encrypted (AES-256-GCM, @noble libraries, so it works on plain-http test addresses too). It is handed to the
 * phone's share sheet (Google Drive, Telegram, e-mail, Files…) or, with automatic backup, uploaded to the user's own
 * Google Drive (hidden app folder, google-drive.ts).
 *
 * The user's settings are in it too (0.33.0, Shahab; table `settings`, user-settings.ts): language, unit, colours, the first day of
 * the financial month… Not the app lock: it belongs to one device.
 *
 * One password for sync and backups (0.24.0, Shahab; until then backups had their own and the automatic one waited for it):
 * - Format 2: locked with a key made from the account's data key (vault.ts), with the account's vault inside the file. The main
 *   password or the recovery code opens it, on any device, without our server; a device of the same account asks nothing.
 * - Format 1: files from before, and those of a device whose old backup password isn't the account's yet (old-backup-pw.ts):
 *   opened with the password they were made with, always.
 */
import { unifyAssets } from './same-asset';
import { deriveKey, hasOldPassword, ITER, oldKey } from './old-backup-pw';
import { session } from './server';
import { readSettings, saveSettings, settingsForBackup, settingsFromBackup } from './user-settings';
import { afterRestore, backupVault } from './sync';
import { backupKey, openWithCode, openWithPassword, type Vault } from './vault';
import { exactPlan, paidByPlan } from './plan-exact';
import { gcm } from '@noble/ciphers/aes.js';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { dataOwner } from './account';
import { db, LOAN_IN_CATEGORY, ASSET_LOSS_CATEGORY, planEntryV9, v13Categories, v14Categories, v17Wallet, v13Entry, v13Wallet, type Category, type Entry, type Plan, type Wallet } from './db';

export { deriveKey };
export const BACKUP_FORMAT = 2;
const INFO_STORE = 'as.backup.info.v1';

export interface Envelope {
  /** The mark of our files, not a name anyone sees: 'A&S' (the app's name until 0.24.0) stays, or old and new files wouldn't open. */
  app: 'A&S';
  format: number;
  /** Database version the data comes from (Dexie verno). */
  schema: number;
  /** App version text, for people. */
  version?: string;
  created: string;
  /** Format 1: how the key is made from the file's own password. */
  kdf?: { alg: 'pbkdf2-sha256'; iter: number; salt: string };
  /** Format 2: the account's vault. */
  vault?: Vault;
  iv: string;
  data: string;
}

export interface BackupInfo {
  /** Automatic backup to Google Drive on/off. */
  auto: boolean;
  /** Last backup made (any kind), ms. */
  last?: number;
  /** Last automatic upload, ms, and what it was. */
  lastAuto?: number;
  lastAutoError?: string;
  /** When the user was last asked to tap for it (browsers), ms. */
  asked?: number;
}

// ---------------- helpers ----------------
const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n: number) => {
  const u = new Uint8Array(n);
  crypto.getRandomValues(u);
  return u;
};

// ---------------- the data ----------------
const TABLES = ['wallets', 'categories', 'entries', 'people', 'budgets', 'prices', 'tags', 'recurring', 'plans', 'cheques'] as const;

export async function collect(): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) out[t] = await db.table(t).toArray();
  out.settings = settingsForBackup();
  return out;
}

/** Encrypts the data with a key and says in the file what opens it: a password's salt, or the account's vault. */
export function seal(tables: Record<string, unknown[]>, key: Uint8Array, by: { salt: Uint8Array; iter?: number } | { vault: Vault }, version?: string, account?: string): Envelope {
  const iv = random(12);
  // `account` (0.8.1): the Google account the data belongs to; inside the encryption, so the file doesn't show it.
  const plain = gzipSync(strToU8(JSON.stringify(account ? { tables, account } : { tables })));
  const data = gcm(key, iv).encrypt(plain);
  const how = 'vault' in by ? { format: 2, vault: by.vault } : { format: 1, kdf: { alg: 'pbkdf2-sha256' as const, iter: by.iter ?? ITER, salt: b64(by.salt) } };
  return { app: 'A&S', ...how, schema: db.verno, version, created: new Date().toISOString(), iv: b64(iv), data: b64(data) };
}

export type OpenError = 'notBackup' | 'wrongPassword' | 'newer';
const read = (text: string): Envelope | undefined => {
  try {
    const env = JSON.parse(text) as Envelope;
    return env?.app === 'A&S' && env.data && (env.kdf || env.vault || env.format > BACKUP_FORMAT) ? env : undefined;
  } catch {
    return undefined;
  }
};
/** What this file asks for: nothing (made by this account), the main password or recovery code, or the backup password it was made with. */
export function opensWith(text: string): 'nothing' | 'account' | 'own' {
  const env = read(text);
  return !env?.vault ? 'own' : session()?.key?.kid === env.vault.kid ? 'nothing' : 'account';
}

/** Reads a backup file's text. */
export async function open(text: string, password = ''): Promise<{ tables: Record<string, unknown[]>; env: Envelope; account?: string } | { error: OpenError }> {
  const env = read(text);
  if (!env) return { error: 'notBackup' };
  if (env.format > BACKUP_FORMAT || env.schema > db.verno) return { error: 'newer' };
  try {
    let key: Uint8Array;
    if (env.vault) {
      const mine = session()?.key;
      const k = mine?.kid === env.vault.kid ? mine : (openWithCode(env.vault, password) ?? (await openWithPassword(env.vault, password)));
      if (!k) return { error: 'wrongPassword' };
      key = backupKey(k);
    } else key = deriveKey(password, unb64(env.kdf!.salt), env.kdf!.iter);
    const plain = gcm(key, unb64(env.iv)).decrypt(unb64(env.data));
    const { tables, account } = JSON.parse(strFromU8(gunzipSync(plain)));
    return { tables: upgradeTables(tables, env.schema), env, account: typeof account === 'string' ? account : undefined };
  } catch {
    return { error: 'wrongPassword' };
  }
}

/** Brings a backup from an older database version up to today's rules (like the Dexie upgrades do). */
export function upgradeTables(tables: Record<string, unknown[]>, schema: number): Record<string, unknown[]> {
  if (schema < 9) {
    // v9 (0.8.2): loan received = income, instalments / fees = expenses (db.ts planEntryV9).
    const plans = new Map(((tables.plans ?? []) as Plan[]).map((p) => [p.id, p]));
    const entries: unknown[] = [];
    for (const e of (tables.entries ?? []) as Entry[]) {
      const plan = e.src?.kind === 'plan' ? plans.get(e.src.id) : undefined;
      const next = plan ? planEntryV9(e, plan) : e;
      if (next) entries.push(next);
    }
    const cats = [...((tables.categories ?? []) as Category[])];
    if (cats.length && !cats.some((c) => c.id === LOAN_IN_CATEGORY.id)) {
      const other = cats.find((c) => c.id === 'income.other');
      const order = other ? other.order : cats.filter((c) => c.kind === 'income' && !c.parentId).length;
      if (other) other.order = order + 1;
      cats.push({ ...LOAN_IN_CATEGORY, order });
    }
    tables = { ...tables, entries, categories: cats };
  }
  if (schema < 12) {
    // v12 (0.9.7): the "loss on selling assets" expense category, under Investment.
    const cats = (tables.categories ?? []) as Category[];
    if (cats.some((c) => c.id === 'investing') && !cats.some((c) => c.id === ASSET_LOSS_CATEGORY.id)) tables = { ...tables, categories: [...cats, { ...ASSET_LOSS_CATEGORY, parentId: 'investing' }] };
  }
  if (schema < 13) {
    // v13 (0.10.1): asset-buying categories; melted gold in grams.
    const wallets = ((tables.wallets ?? []) as Wallet[]).map(v13Wallet);
    const moved = new Set(wallets.filter((w, i) => w !== (tables.wallets as Wallet[])[i]).map((w) => w.id));
    tables = {
      ...tables,
      categories: v13Categories((tables.categories ?? []) as Category[]),
      wallets,
      entries: moved.size ? ((tables.entries ?? []) as Entry[]).map((e) => v13Entry(e, moved)) : tables.entries ?? [],
      prices: moved.size ? ((tables.prices ?? []) as { asset: string }[]).filter((p) => p.asset !== 'tgju:mesghal') : tables.prices ?? [],
    };
  }
  if (schema < 14) {
    // v14 (0.10.3): the Investment expense branch goes (used ones hidden), loss on selling becomes top-level.
    const used = new Set<string>();
    for (const e of (tables.entries ?? []) as Entry[]) for (const a of e.accts ?? []) if (a.startsWith('c:')) used.add(a.slice(2));
    for (const b of (tables.budgets ?? []) as { id: string }[]) if (b.id.startsWith('c:')) used.add(b.id.slice(2));
    for (const name of ['recurring', 'plans', 'cheques']) for (const x of (tables[name] ?? []) as { categoryId?: string }[]) if (x.categoryId) used.add(x.categoryId);
    const cats = (tables.categories ?? []) as Category[];
    const { put, del } = v14Categories(cats, used);
    if (put.length || del.length) {
      const byId = new Map(put.map((c) => [c.id, c]));
      tables = { ...tables, categories: cats.filter((c) => !del.includes(c.id)).map((c) => byId.get(c.id) ?? c) };
    }
  }
  if (schema < 15 && tables.plans?.length) {
    // v15 (0.14.1): instalments to the rial.
    const paid = paidByPlan((tables.entries ?? []) as Entry[]);
    tables = { ...tables, plans: (tables.plans as Plan[]).map((p) => exactPlan(p, paid.get(p.id) ?? new Set())) };
  }
  if (schema < 17) tables = { ...tables, wallets: ((tables.wallets ?? []) as Wallet[]).map(v17Wallet) }; // exchanges are accounts (0.18.0)
  return tables;
}

/** Replaces everything in the database with a backup's tables (in one transaction: all or nothing). */
export async function restoreTables(tables: Record<string, unknown[]>) {
  const keys = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await db.table(t).toCollection().primaryKeys()).map(String)] as const)));
  const before = await keys();
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      const rows = tables[t];
      if (Array.isArray(rows) && rows.length) await db.table(t).bulkAdd(rows);
    }
  });
  settingsFromBackup(tables.settings);
  await unifyAssets(); // a backup from before 0.24.0 may hold one asset twice
  afterRestore(before, await keys()); // logged in: the restored data replaces the account's too (Part 6)
}

export const fileName = (d = new Date()) => `TraWealth-backup-${d.toISOString().slice(0, 10)}.asbackup`;

// ---------------- settings and making one (this device only) ----------------
export function info(): BackupInfo {
  try {
    return { ...JSON.parse(localStorage.getItem(INFO_STORE) || '{}'), auto: readSettings().autoBackup };
  } catch {
    return { auto: readSettings().autoBackup };
  }
}
export function setInfo(patch: Partial<BackupInfo>) {
  if (patch.auto !== undefined) saveSettings({ autoBackup: patch.auto });
  localStorage.setItem(INFO_STORE, JSON.stringify({ ...info(), ...patch }));
  window.dispatchEvent(new Event('as-backup-changed'));
}

/** A backup can be made without asking anything: the account is open here, or this device has a backup password from before. */
export const canBackUp = () => !!session()?.key || hasOldPassword();

/** Makes a backup file. Until this device's old backup password is the account's too, that one opens it: the user knows no other for backups. */
export async function makeBackup(version?: string): Promise<{ text: string; name: string }> {
  const old = oldKey();
  const mine = old ? null : await backupVault();
  if (!old && !mine) throw new Error('no-password');
  const tables = await collect();
  const env = old ? seal(tables, old.key, old, version, dataOwner()) : seal(tables, backupKey(mine!.key), { vault: mine!.vault }, version, dataOwner());
  setInfo({ last: Date.now() });
  return { text: JSON.stringify(env), name: fileName() };
}
