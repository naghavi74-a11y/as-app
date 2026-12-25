/**
 * The account's data lock (0.17.0, Shahab: "the server still syncs, but the stored data is scrambled and nobody can read
 * it without the user's own password"). Everything here runs on the device.
 *
 * - Data key: 32 random bytes made on the first device. It locks every record before it is sent. It never leaves a
 *   device in the open.
 * - Vault: the data key locked twice, once with the sync password (scrypt, slow on purpose, so a stolen copy of the
 *   server can't be guessed through quickly) and once with the recovery code. The server keeps the vault and gives it to
 *   a device that logged in by SMS; the password or the code opens it there.
 * - Row: { id, at, d }. `id` is a scrambled id (table + record id), `d` the record with its table and id, padded and
 *   locked (XChaCha20-Poly1305). `at` (when it was changed) stays readable because the server keeps the newest change;
 *   it is part of the lock's check, as is `id`, so the server can't swap rows or change times unnoticed.
 * - Proof: a value made from the data key. The server takes and gives rows only to a device that has it.
 *
 * Password and code both lost = the server's copy can't be opened by anyone. Data on the user's devices is not affected.
 * The same password and code open the backup files (0.24.0, Shahab: one password): a file carries the vault and is locked with a
 * key made from the data key (`backupKey`, lib/backup.ts).
 * @noble libraries, not the browser's crypto: that one is missing on plain-http test addresses.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

/** scrypt cost: 64 MB and about a second on a phone, once per login on a device. */
const COST = { N: 2 ** 16, r: 8, p: 1 };
/** Costs a vault may ask for: never weaker than this, never enough to freeze a phone. */
const okCost = (k: Vault['kdf']) => k?.alg === 'scrypt' && k.N >= 2 ** 14 && k.N <= 2 ** 18 && k.r === 8 && k.p >= 1 && k.p <= 4;
const PAD = 256;
export const MIN_PASSWORD = 8;

export interface Vault {
  v: 1;
  /** The data key's own number: tells whether a device's key is still the account's. */
  kid: string;
  kdf: { alg: 'scrypt'; N: number; r: number; p: number; salt: string };
  /** The data key locked with the password / with the recovery code. */
  pw: string;
  rec: string;
  /** The password was chosen under the rules of passwordRules(). Missing: chosen before them; the app asks for a new one. */
  strong?: true;
  /** It is the password of the backups too (0.24.0). Missing: chosen before, a device may still have its own backup password. */
  one?: true;
}
/** A device's opened key, as kept with its login (server.ts). */
export interface DataKey {
  kid: string;
  key: string;
}
export interface Rec {
  t: string;
  id: string;
  at: number;
  v: Record<string, unknown> | null;
}
export interface LockedRow {
  id: string;
  at: number;
  d: string;
}

// ---------------- bytes and text ----------------
const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

function lock(key: Uint8Array, about: string, data: Uint8Array): string {
  const nonce = random(24);
  const out = xchacha20poly1305(key, nonce, utf8ToBytes(about)).encrypt(data);
  const all = new Uint8Array(24 + out.length);
  all.set(nonce);
  all.set(out, 24);
  return b64(all);
}
/** Throws when the key is wrong or anything was changed. */
function unlock(key: Uint8Array, about: string, text: string): Uint8Array {
  const all = unb64(text);
  return xchacha20poly1305(key, all.subarray(0, 24), utf8ToBytes(about)).decrypt(all.subarray(24));
}

// ---------------- password and recovery code ----------------
/** The same password typed on another keyboard: Persian / Arabic / Latin digits, ي / ی, ك / ک, spaces around it. */
export const samePassword = (p: string) =>
  p
    .normalize('NFKC')
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim();

/** What a new password must have (Shahab, 23 Dec); the screen ticks them off while typing. */
export const passwordRules = (p: string) => {
  const s = samePassword(p);
  return { short: [...s].length >= MIN_PASSWORD, letter: /\p{L}/u.test(s), digit: /\d/.test(s), sign: /[\p{P}\p{S}]/u.test(s) };
};
const EASY = /^(pass(word|wort)?|p?assw0?rd|qwert(y|yuiop)?|asdf(gh|ghjkl)?|abcd?e?f?|a+|admin|welcome|letmein|iloveyou|iran|tehran|test|رمز|پسورد|ایران|تهران)$/i;
/**
 * Why a new password is refused, or null. 'easy' = has everything but is among the first ones tried: a well-known word
 * with a number and a sign, few different characters, or the account's own phone number.
 */
export function weakPassword(p: string, phone?: string | null): 'short' | 'letter' | 'digit' | 'sign' | 'easy' | null {
  const r = passwordRules(p);
  for (const k of ['short', 'letter', 'digit', 'sign'] as const) if (!r[k]) return k;
  const s = samePassword(p);
  if (new Set(s.toLowerCase()).size < 5 || EASY.test(s.replace(/@/g, 'a').replace(/\P{L}/gu, '')) || EASY.test(s.replace(/\P{L}/gu, ''))) return 'easy';
  if (phone && s.replace(/\D/g, '').includes(phone.replace(/\D/g, '').slice(-10))) return 'easy';
  return null;
}

// No I, L, O, U: nothing that reads like another letter or digit.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LEN = 25;
/** 25 letters and digits (125 random bits) in five groups. */
export function newRecoveryCode(): string {
  const s = [...random(CODE_LEN)].map((b) => ABC[b & 31]).join('');
  return s.match(/.{5}/g)!.join('-');
}
/** A typed code as made, or null when it can't be one. */
export function readRecoveryCode(text: string): string | null {
  const s = samePassword(text).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  return s.length === CODE_LEN && [...s].every((c) => ABC.includes(c)) ? s : null;
}

const fromPassword = (p: string, k: Vault['kdf']) => scryptAsync(utf8ToBytes(samePassword(p)), unb64(k.salt), { N: k.N, r: k.r, p: k.p, dkLen: 32, asyncTick: 20 });
// The code is random enough by itself: no slow step needed.
const fromCode = (code: string, kid: string) => hkdf(sha256, utf8ToBytes(code), utf8ToBytes(kid), utf8ToBytes('as recovery'), 32);

// ---------------- the vault ----------------
async function lockWithPassword(key: Uint8Array, kid: string, password: string, cost = COST) {
  const kdf = { alg: 'scrypt' as const, ...cost, salt: b64(random(16)) };
  return { kdf, pw: lock(await fromPassword(password, kdf), `as key ${kid} pw`, key) };
}
const lockWithCode = (key: Uint8Array, kid: string, code: string) => lock(fromCode(readRecoveryCode(code)!, kid), `as key ${kid} rec`, key);

/** Only a device's old backup password may break the rules (sync.ts `oneForAll`): it is not `strong` then. */
const marks = (password: string) => ({ one: true as const, strong: weakPassword(password) ? undefined : (true as const) });

/** A new data key with its password and a new recovery code. */
export async function makeVault(password: string, cost = COST): Promise<{ vault: Vault; key: DataKey; code: string }> {
  const kid = b64url(random(12));
  const key = random(32);
  const code = newRecoveryCode();
  return { vault: { v: 1, ...marks(password), kid, ...(await lockWithPassword(key, kid, password, cost)), rec: lockWithCode(key, kid, code) }, key: { kid, key: b64(key) }, code };
}
/** null = wrong password. */
export async function openWithPassword(v: Vault, password: string): Promise<DataKey | null> {
  if (v.v !== 1 || !okCost(v.kdf)) throw new Error('update');
  const k = await fromPassword(password, v.kdf);
  try {
    return { kid: v.kid, key: b64(unlock(k, `as key ${v.kid} pw`, v.pw)) };
  } catch {
    return null;
  }
}
/** null = wrong code. */
export function openWithCode(v: Vault, text: string): DataKey | null {
  if (v.v !== 1) throw new Error('update');
  const code = readRecoveryCode(text);
  if (!code) return null;
  try {
    return { kid: v.kid, key: b64(unlock(fromCode(code, v.kid), `as key ${v.kid} rec`, v.rec)) };
  } catch {
    return null;
  }
}
/** The same data key with a new password: other devices and the recovery code keep working. */
export const withPassword = async (v: Vault, key: DataKey, password: string, cost = COST): Promise<Vault> => ({ ...v, ...marks(password), ...(await lockWithPassword(unb64(key.key), v.kid, password, cost)) });
/** The same data key with a new recovery code; the old code stops working. */
export function withNewCode(v: Vault, key: DataKey): { vault: Vault; code: string } {
  const code = newRecoveryCode();
  return { vault: { ...v, rec: lockWithCode(unb64(key.key), v.kid, code) }, code };
}

/** What locks a backup file of the account. */
export const backupKey = (k: DataKey) => hkdf(sha256, unb64(k.key), utf8ToBytes(k.kid), utf8ToBytes('as backup'), 32);

// ---------------- rows ----------------
export interface Locker {
  kid: string;
  proof: string;
  lock: (r: Rec) => LockedRow;
  /** Throws when the row was not made with this key or was changed. */
  open: (r: LockedRow) => Rec;
}
export function locker(k: DataKey): Locker {
  const master = unb64(k.key);
  const sub = (what: string) => hkdf(sha256, master, utf8ToBytes(k.kid), utf8ToBytes(what), 32);
  const rows = sub('as rows');
  const ids = sub('as ids');
  const rowId = (t: string, id: string) => b64url(hmac(sha256, ids, utf8ToBytes(JSON.stringify([t, id]))));
  const about = (id: string, at: number) => `as row ${k.kid} ${id} ${at}`;
  return {
    kid: k.kid,
    proof: b64url(sub('as proof')),
    lock: ({ t, id, at, v }) => {
      const rid = rowId(t, id);
      const raw = utf8ToBytes(JSON.stringify({ t, id, v }));
      // Padded with spaces to steps of 256 bytes: the length says little about what is inside.
      const text = new Uint8Array(Math.ceil(raw.length / PAD) * PAD).fill(32);
      text.set(raw);
      return { id: rid, at, d: lock(rows, about(rid, at), text) };
    },
    open: ({ id, at, d }) => {
      const r = JSON.parse(new TextDecoder().decode(unlock(rows, about(id, at), d))) as { t: string; id: string; v: Rec['v'] };
      if (rowId(r.t, r.id) !== id) throw new Error('row');
      return { t: r.t, id: r.id, at, v: r.v };
    },
  };
}
