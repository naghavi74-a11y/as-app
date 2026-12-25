/**
 * Part 5 "Safe and tidy" (0.8.0): the app lock (Shahab's rules).
 * - A 6-digit PIN; fingerprint / face can be used instead once turned on.
 * - The app is locked when it starts, and again after it has been in the background for 2 minutes.
 * - The PIN is never stored: only a salted PBKDF2-SHA256 hash, on this device.
 * - Fingerprint: in the Android app through Android's own prompt (native plugin "Biometric"); in a browser through
 *   the phone's screen lock (WebAuthn platform authenticator: fingerprint, face or the phone's PIN).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

export const PIN_LENGTH = 6;
export const AWAY_MS = 2 * 60 * 1000;
const STORE = 'as.lock.v1';
const AWAY_KEY = 'as.lock.awayAt';
const ITER = 30_000;

interface LockData {
  salt: string;
  hash: string;
  iter: number;
  /** Fingerprint on: 'native' (Android app) or 'webauthn' with the credential id. */
  bio?: 'native' | 'webauthn';
  cred?: string;
  /** Failed tries in a row and when the last one was. */
  fails?: number;
  failAt?: number;
}

const hex = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const hashPin = (pin: string, salt: Uint8Array, iter: number) => hex(pbkdf2(sha256, new TextEncoder().encode(pin), salt, { c: iter, dkLen: 32 }));

function read(): LockData | null {
  try {
    return JSON.parse(localStorage.getItem(STORE) || 'null');
  } catch {
    return null;
  }
}
function write(d: LockData | null) {
  if (d) localStorage.setItem(STORE, JSON.stringify(d));
  else localStorage.removeItem(STORE);
  window.dispatchEvent(new Event('as-lock-changed'));
}

export const lockOn = () => !!read();
export const bioOn = () => !!read()?.bio;

export function setPin(pin: string) {
  const salt = random(16);
  const old = read();
  write({ salt: hex(salt), hash: hashPin(pin, salt, ITER), iter: ITER, bio: old?.bio, cred: old?.cred });
}
export const removeLock = () => write(null);

/** Seconds to wait before the next try (after 5 wrong PINs: 30 s, growing). */
export function waitSeconds(): number {
  const d = read();
  if (!d?.fails || d.fails < 5 || !d.failAt) return 0;
  const wait = 30 * 2 ** Math.min(d.fails - 5, 5) * 1000;
  return Math.max(0, Math.ceil((d.failAt + wait - Date.now()) / 1000));
}

export function checkPin(pin: string): boolean {
  const d = read();
  if (!d) return true;
  const ok = hashPin(pin, unhex(d.salt), d.iter) === d.hash;
  write({ ...d, fails: ok ? 0 : (d.fails ?? 0) + 1, failAt: ok ? undefined : Date.now() });
  return ok;
}

// ---------------- background timer ----------------
/** Remember when the app went to the background. */
export const markAway = () => sessionStorage.setItem(AWAY_KEY, String(Date.now()));
/** True when the app was away long enough to ask again. */
export function awayTooLong(): boolean {
  const at = Number(sessionStorage.getItem(AWAY_KEY) || 0);
  return !!at && Date.now() - at >= AWAY_MS;
}
export const clearAway = () => sessionStorage.removeItem(AWAY_KEY);

// ---------------- fingerprint ----------------
interface BiometricPlugin {
  available(): Promise<{ available: boolean }>;
  verify(o: { title: string; subtitle?: string; cancel: string }): Promise<{ ok: boolean }>;
}
const Biometric = registerPlugin<BiometricPlugin>('Biometric');
const native = () => Capacitor.getPlatform() === 'android';

/** Whether this device can use fingerprint / face here. */
export async function bioAvailable(): Promise<boolean> {
  if (native()) return (await Biometric.available().catch(() => ({ available: false }))).available;
  try {
    return !!window.PublicKeyCredential && window.isSecureContext && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** Turns fingerprint on (asks once to confirm it works). */
export async function enableBio(texts: { title: string; cancel: string }): Promise<boolean> {
  const d = read();
  if (!d) return false;
  if (native()) {
    const r = await Biometric.verify(texts).catch(() => ({ ok: false }));
    if (r.ok) write({ ...d, bio: 'native', cred: undefined });
    return r.ok;
  }
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { name: 'TraWealth', id: location.hostname },
        user: { id: random(16), name: 'TraWealth', displayName: 'TraWealth' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;
    if (!cred) return false;
    write({ ...d, bio: 'webauthn', cred: b64u(new Uint8Array(cred.rawId)) });
    return true;
  } catch {
    return false;
  }
}

export function disableBio() {
  const d = read();
  if (d) write({ ...d, bio: undefined, cred: undefined });
}

/** Asks for the fingerprint. True = it was the owner. */
export async function verifyBio(texts: { title: string; cancel: string }): Promise<boolean> {
  const d = read();
  if (!d?.bio) return false;
  if (d.bio === 'native') return (await Biometric.verify(texts).catch(() => ({ ok: false }))).ok;
  try {
    const r = await navigator.credentials.get({
      publicKey: { challenge: random(32), allowCredentials: [{ type: 'public-key', id: unb64u(d.cred!) }], userVerification: 'required', timeout: 60_000, rpId: location.hostname },
    });
    return !!r;
  } catch {
    return false;
  }
}
