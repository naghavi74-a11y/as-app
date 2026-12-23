/**
 * Part 5 "Safe and tidy" (0.8.0): backups.
 *
 * A backup is one text file (`A&S-backup-<date>.asbackup`): a small JSON envelope with every database table inside,
 * zipped and encrypted with the user's backup password (PBKDF2-SHA256 → AES-256-GCM, @noble libraries, so it works
 * on plain-http test addresses too). Without the password nobody can read it, us included. It is handed to the
 * phone's share sheet (Google Drive, Telegram, e-mail, Files…) or, with automatic backup, uploaded to the user's own
 * Google Drive (hidden app folder, google-drive.ts).
 *
 * The password itself is never stored. For automatic backups the derived key and its salt are kept on this device,
 * so a backup can be made without asking; a restore always needs the password.
 */
import { afterRestore } from './sync';
import { exactPlan, paidByPlan } from './plan-exact';
import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { dataOwner } from './account';
import { db, LOAN_IN_CATEGORY, ASSET_LOSS_CATEGORY, planEntryV9, v13Categories, v14Categories, v17Wallet, v13Entry, v13Wallet, type Category, type Entry, type Plan, type Wallet } from './db';

export const BACKUP_FORMAT = 1;
const ITER = 120_000;
const KEY_STORE = 'as.backup.key.v1';
const INFO_STORE = 'as.backup.info.v1';

export interface Envelope {
  app: 'A&S';
  format: number;
  /** Database version the data comes from (Dexie verno). */
  schema: number;
  /** App version text, for people. */
  version?: string;
  created: string;
  kdf: { alg: 'pbkdf2-sha256'; iter: number; salt: string };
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
export const deriveKey = (password: string, salt: Uint8Array, iter = ITER) => pbkdf2(sha256, strToU8(password.normalize('NFC')), salt, { c: iter, dkLen: 32 });

// ---------------- the data ----------------
const TABLES = ['wallets', 'categories', 'entries', 'people', 'budgets', 'prices', 'tags', 'recurring', 'plans', 'cheques'] as const;

export async function collect(): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) out[t] = await db.table(t).toArray();
  return out;
}

/** Encrypts the data with a key (from deriveKey) and its salt. */
export function seal(tables: Record<string, unknown[]>, key: Uint8Array, salt: Uint8Array, version?: string, iter = ITER, account?: string): Envelope {
  const iv = random(12);
  // `account` (0.8.1): the Google account the data belongs to; inside the encryption, so the file doesn't show it.
  const plain = gzipSync(strToU8(JSON.stringify(account ? { tables, account } : { tables })));
  const data = gcm(key, iv).encrypt(plain);
  return { app: 'A&S', format: BACKUP_FORMAT, schema: db.verno, version, created: new Date().toISOString(), kdf: { alg: 'pbkdf2-sha256', iter, salt: b64(salt) }, iv: b64(iv), data: b64(data) };
}

export type OpenError = 'notBackup' | 'wrongPassword' | 'newer';

/** Reads a backup file's text with the password. */
export function open(text: string, password: string): { tables: Record<string, unknown[]>; env: Envelope; account?: string } | { error: OpenError } {
  let env: Envelope;
  try {
    env = JSON.parse(text);
  } catch {
    return { error: 'notBackup' };
  }
  if (env?.app !== 'A&S' || !env.data || !env.kdf) return { error: 'notBackup' };
  if (env.format > BACKUP_FORMAT || env.schema > db.verno) return { error: 'newer' };
  try {
    const key = deriveKey(password, unb64(env.kdf.salt), env.kdf.iter);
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
  afterRestore(before, await keys()); // logged in: the restored data replaces the account's too (Part 6)
}

export const fileName = (d = new Date()) => `A&S-backup-${d.toISOString().slice(0, 10)}.asbackup`;

// ---------------- the saved key and settings (this device only) ----------------
export function info(): BackupInfo {
  try {
    return { auto: false, ...JSON.parse(localStorage.getItem(INFO_STORE) || '{}') };
  } catch {
    return { auto: false };
  }
}
export function setInfo(patch: Partial<BackupInfo>) {
  localStorage.setItem(INFO_STORE, JSON.stringify({ ...info(), ...patch }));
  window.dispatchEvent(new Event('as-backup-changed'));
}

/** Whether a backup password has been chosen on this device. */
export const hasPassword = () => !!localStorage.getItem(KEY_STORE);

/** Sets (or changes) the backup password: keeps only the derived key and salt. */
export function setPassword(password: string) {
  const salt = random(16);
  const key = deriveKey(password, salt);
  localStorage.setItem(KEY_STORE, JSON.stringify({ salt: b64(salt), key: b64(key), iter: ITER }));
  window.dispatchEvent(new Event('as-backup-changed'));
}

/** Checks a password against the saved one. */
export function checkPassword(password: string): boolean {
  const k = savedKey();
  if (!k) return false;
  const key = deriveKey(password, k.salt, k.iter);
  return key.length === k.key.length && key.every((b, i) => b === k.key[i]);
}

function savedKey(): { salt: Uint8Array; key: Uint8Array; iter: number } | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY_STORE) || 'null');
    return s ? { salt: unb64(s.salt), key: unb64(s.key), iter: s.iter } : null;
  } catch {
    return null;
  }
}

/** Makes a backup file with the saved password key. */
export async function makeBackup(version?: string): Promise<{ text: string; name: string }> {
  const k = savedKey();
  if (!k) throw new Error('no-password');
  const env = seal(await collect(), k.key, k.salt, version, k.iter, dataOwner());
  setInfo({ last: Date.now() });
  return { text: JSON.stringify(env), name: fileName() };
}
