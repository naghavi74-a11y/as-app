/**
 * Encoders/decoders and checksum checks for wallet address formats.
 * Every function returns null (or false) instead of throwing, so the recogniser can try them one after another.
 */
import { base32nopad, base58, base58xrp, bech32, bech32m, createBase58check, hex } from '@scure/base';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha224, sha256, sha512_256 } from '@noble/hashes/sha2.js';
import { keccak_256 } from '@noble/hashes/sha3.js';

const b58check = createBase58check(sha256);
const utf8 = (s: string) => new TextEncoder().encode(s);
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.length));
  return out;
};
const safe = <T>(f: () => T): T | null => {
  try {
    return f();
  } catch {
    return null;
  }
};

// ---------- Base58Check (Bitcoin-style: version byte(s) + payload + 4-byte double-SHA256 checksum) ----------
export const b58checkDecode = (s: string) => safe(() => b58check.decode(s));
export const b58checkEncode = (bytes: Uint8Array) => b58check.encode(bytes);
export const b58Decode = (s: string) => safe(() => base58.decode(s));

/** A legacy Base58Check address: returns its version prefix (1 or 2 bytes, as a number) and payload length. */
export function b58Version(s: string, versionBytes = 1): { version: number; len: number } | null {
  const d = b58checkDecode(s);
  if (!d || d.length <= versionBytes) return null;
  let v = 0;
  for (let i = 0; i < versionBytes; i++) v = (v << 8) | d[i];
  return { version: v, len: d.length - versionBytes };
}

// ---------- Bech32 / Bech32m ----------
export function bech32Decode(s: string): { prefix: string; bytes: Uint8Array; words: number[]; m: boolean } | null {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return null;
  const str = s.toLowerCase();
  for (const [coder, m] of [[bech32, false], [bech32m, true]] as const) {
    const d = safe(() => coder.decode(str as `${string}1${string}`, 1023));
    if (d) {
      const bytes = safe(() => coder.fromWords(d.words)) ?? new Uint8Array();
      return { prefix: d.prefix, bytes, words: d.words, m };
    }
  }
  return null;
}
export const bech32Encode = (prefix: string, bytes: Uint8Array) => bech32.encode(prefix, bech32.toWords(bytes), 1023);

/** Segwit address (bc1…, ltc1…): witness version + program, checked as BIP-173/350 require. */
export function segwitDecode(s: string, hrp: string): { version: number; program: Uint8Array } | null {
  const d = bech32Decode(s);
  if (!d || d.prefix !== hrp || !d.words.length) return null;
  const version = d.words[0];
  if (version > 16 || (version === 0) === d.m) return null;
  const program = safe(() => bech32.fromWords(d.words.slice(1)));
  if (!program || program.length < 2 || program.length > 40) return null;
  if (version === 0 && program.length !== 20 && program.length !== 32) return null;
  return { version, program };
}

// ---------- CashAddr (Bitcoin Cash, eCash) and Kaspa (same checksum, different prefixes) ----------
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function cashPolymod(values: number[]): bigint {
  const GEN = [0x98f2bc8e61n, 0x79b76d99e2n, 0xf33e5fb3c4n, 0xae2eabe2a8n, 0x1e4f43e470n];
  let c = 1n;
  for (const d of values) {
    const c0 = c >> 35n;
    c = ((c & 0x07ffffffffn) << 5n) ^ BigInt(d);
    for (let i = 0; i < 5; i++) if ((c0 >> BigInt(i)) & 1n) c ^= GEN[i];
  }
  return c ^ 1n;
}
/** Decodes "prefix:payload" (or just payload, with `defaultPrefix`). Returns the version byte and hash. */
export function cashaddrDecode(s: string, defaultPrefix: string): { prefix: string; version: number; hash: Uint8Array } | null {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return null;
  const str = s.toLowerCase();
  const [prefix, payload] = str.includes(':') ? (str.split(':', 2) as [string, string]) : [defaultPrefix, str];
  if (!payload || payload.length < 9) return null;
  const vals: number[] = [];
  for (const ch of payload) {
    const v = CHARSET.indexOf(ch);
    if (v < 0) return null;
    vals.push(v);
  }
  const check = cashPolymod([...[...prefix].map((c) => c.charCodeAt(0) & 31), 0, ...vals]);
  if (check !== 0n) return null;
  const data = safe(() => bech32.fromWords(vals.slice(0, -8)));
  if (!data || data.length < 21) return null;
  return { prefix, version: data[0], hash: data.slice(1) };
}

// ---------- SS58 (Polkadot, Kusama, Bittensor and other Substrate chains) ----------
export function ss58Decode(s: string): { prefix: number; pubkey: Uint8Array } | null {
  const d = b58Decode(s);
  if (!d || d.length < 35) return null;
  const twoByte = d[0] & 0x40;
  const pl = twoByte ? 2 : 1;
  const prefix = twoByte ? (((d[0] & 0x3f) << 2) | (d[1] >> 6) | ((d[1] & 0x3f) << 8)) : d[0];
  const body = d.slice(0, d.length - 2);
  const pubkey = d.slice(pl, d.length - 2);
  if (pubkey.length !== 32) return null;
  const sum = blake2b(concat(utf8('SS58PRE'), body), { dkLen: 64 }).slice(0, 2);
  return eq(sum, d.slice(d.length - 2)) ? { prefix, pubkey } : null;
}

// ---------- CRC16-XModem (Stellar, TON) and CRC32 (ICP) ----------
export function crc16xmodem(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
export function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

// ---------- Stellar StrKey (G… accounts, M… muxed accounts) ----------
export function stellarDecode(s: string): { kind: 'G' | 'M'; key: Uint8Array } | null {
  if (!/^[GM][A-Z2-7]+$/.test(s)) return null;
  const d = safe(() => base32nopad.decode(s));
  if (!d) return null;
  const body = d.slice(0, -2);
  const crc = crc16xmodem(body);
  if (d[d.length - 2] !== (crc & 0xff) || d[d.length - 1] !== crc >> 8) return null;
  if (d[0] === 6 << 3 && body.length === 33) return { kind: 'G', key: body.slice(1) };
  if (d[0] === 12 << 3 && body.length === 41) return { kind: 'M', key: body.slice(1, 33) };
  return null;
}
export function stellarEncodeG(key: Uint8Array): string {
  const body = concat(new Uint8Array([6 << 3]), key);
  const crc = crc16xmodem(body);
  return base32nopad.encode(concat(body, new Uint8Array([crc & 0xff, crc >> 8])));
}

// ---------- Algorand ----------
export function algorandValid(s: string): boolean {
  if (!/^[A-Z2-7]{58}$/.test(s)) return false;
  const raw = safe(() => base32nopad.decode(s));
  if (!raw || raw.length !== 36) return false;
  const pk = raw.slice(0, 32);
  return eq(sha512_256(pk).slice(-4), raw.slice(32, 36));
}

// ---------- TON user-friendly addresses (base64url, 36 bytes with CRC16) ----------
export function tonFriendlyValid(s: string): boolean {
  if (!/^[A-Za-z0-9_+/-]{48}$/.test(s)) return false;
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = safe(() => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  if (!bin || bin.length !== 36) return false;
  const crc = crc16xmodem(bin.slice(0, 34));
  if (bin[34] !== crc >> 8 || bin[35] !== (crc & 0xff)) return false;
  const tag = bin[0] & 0x7f;
  return tag === 0x11 || tag === 0x51;
}

// ---------- Ethereum-style addresses (EIP-55 mixed-case checksum when present) ----------
export function eip55Valid(s: string): boolean {
  if (!/^0x[0-9a-fA-F]{40}$/.test(s)) return false;
  const body = s.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  const h = hex.encode(keccak_256(utf8(body.toLowerCase())));
  for (let i = 0; i < 40; i++) {
    const up = parseInt(h[i], 16) >= 8;
    const c = body[i];
    if (/[a-f]/.test(c) && up) return false;
    if (/[A-F]/.test(c) && !up) return false;
  }
  return true;
}
export const keccak = (data: Uint8Array) => keccak_256(data);

// ---------- XRP Ledger: classic r… addresses and X-addresses ----------
const sha256d = (b: Uint8Array) => sha256(sha256(b));
function xrpCheckDecode(s: string): Uint8Array | null {
  const d = safe(() => base58xrp.decode(s));
  if (!d || d.length < 5) return null;
  const body = d.slice(0, -4);
  return eq(sha256d(body).slice(0, 4), d.slice(-4)) ? body : null;
}
const xrpCheckEncode = (body: Uint8Array) => base58xrp.encode(concat(body, sha256d(body).slice(0, 4)));
export function xrpClassicValid(s: string): boolean {
  const b = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(s) ? xrpCheckDecode(s) : null;
  return !!b && b.length === 21 && b[0] === 0;
}
/** X-address (X… mainnet) → classic r… address (the tag only matters for exchange deposits). */
export function xrpFromXAddress(s: string): { classic: string; tag?: number } | null {
  if (!/^X[1-9A-HJ-NP-Za-km-z]{46}$/.test(s)) return null;
  const b = xrpCheckDecode(s);
  if (!b || b.length !== 31 || b[0] !== 0x05 || b[1] !== 0x44) return null;
  const account = b.slice(2, 22);
  const hasTag = b[22] === 1;
  let tag = 0;
  for (let i = 0; i < 4; i++) tag |= b[23 + i] << (8 * i);
  return { classic: xrpCheckEncode(concat(new Uint8Array([0]), account)), tag: hasTag ? tag >>> 0 : undefined };
}

// ---------- Tezos ----------
const TEZOS = { tz1: [6, 161, 159], tz2: [6, 161, 161], tz3: [6, 161, 164], tz4: [6, 161, 166], KT1: [2, 90, 121] } as const;
export function tezosValid(s: string): boolean {
  const p = s.slice(0, 3) as keyof typeof TEZOS;
  if (!TEZOS[p]) return false;
  const d = b58checkDecode(s);
  return !!d && d.length === 23 && TEZOS[p].every((x, i) => d[i] === x);
}

// ---------- Internet Computer ----------
/** A principal (e.g. "ryjl3-tyaaa-aaaaa-aaaba-cai") → its default ledger account id (64 hex). */
export function icpAccountFromPrincipal(principal: string): string | null {
  if (!/^[a-z2-7]{5}(-[a-z2-7]{1,5}){1,12}$/.test(principal)) return null;
  const raw = safe(() => base32nopad.decode(principal.replace(/-/g, '').toUpperCase()));
  if (!raw || raw.length < 5) return null;
  const bytes = raw.slice(4);
  const c = crc32(bytes);
  if (raw[0] !== c >>> 24 || raw[1] !== ((c >>> 16) & 0xff) || raw[2] !== ((c >>> 8) & 0xff) || raw[3] !== (c & 0xff)) return null;
  const h = sha224(concat(new Uint8Array([0x0a]), utf8('account-id'), bytes, new Uint8Array(32)));
  const cc = crc32(h);
  return hex.encode(concat(new Uint8Array([cc >>> 24, (cc >>> 16) & 0xff, (cc >>> 8) & 0xff, cc & 0xff]), h));
}
export function icpAccountIdValid(s: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(s)) return false;
  const b = hex.decode(s);
  const c = crc32(b.slice(4));
  return b[0] === c >>> 24 && b[1] === ((c >>> 16) & 0xff) && b[2] === ((c >>> 8) & 0xff) && b[3] === (c & 0xff);
}

// ---------- small helpers used by readers ----------
export const toHex = (b: Uint8Array) => hex.encode(b);
export const fromHex = (s: string) => hex.decode(s.replace(/^0x/, ''));
export { blake2b, sha256, keccak_256 };
