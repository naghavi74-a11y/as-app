/**
 * The backup password from before 0.24.0 (Shahab: "the backup password and the sync password must be one"). A device that has
 * one keeps its derived key here (never the password itself), so its automatic backups go on working, until the user has typed
 * that password once more and it became the account's password (sync.ts `oneForAll`). No new ones are made.
 */
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

const STORE = 'as.backup.key.v1';
export const ITER = 120_000;
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const deriveKey = (password: string, salt: Uint8Array, iter = ITER) => pbkdf2(sha256, utf8ToBytes(password.normalize('NFC')), salt, { c: iter, dkLen: 32 });

export function oldKey(): { salt: Uint8Array; key: Uint8Array; iter: number } | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    return s ? { salt: unb64(s.salt), key: unb64(s.key), iter: s.iter } : null;
  } catch {
    return null;
  }
}
export const hasOldPassword = () => !!oldKey();

export function isOldPassword(password: string): boolean {
  const k = oldKey();
  if (!k) return false;
  const key = deriveKey(password, k.salt, k.iter);
  return key.length === k.key.length && key.every((b, i) => b === k.key[i]);
}

/** The account's password took its place. Files made with it still open with it. */
export function dropOldPassword() {
  if (!hasOldPassword()) return;
  localStorage.removeItem(STORE);
  window.dispatchEvent(new Event('as-backup-changed'));
  window.dispatchEvent(new Event('as-account-changed'));
}
