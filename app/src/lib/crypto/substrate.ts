/**
 * Storage keys for Polkadot-family chains (balances are read straight from chain storage).
 * twox128 = two 64-bit xxHash values (seeds 0 and 1), little-endian; blake2_128concat = blake2b-128 + the data.
 */
import { blake2b } from '@noble/hashes/blake2.js';
import { hex } from '@scure/base';

const M = (1n << 64n) - 1n;
const P1 = 11400714785074694791n;
const P2 = 14029467366897019727n;
const P3 = 1609587929392839161n;
const P4 = 9650029242287828579n;
const P5 = 2870177450012600261n;
const rotl = (x: bigint, r: bigint) => ((x << r) | (x >> (64n - r))) & M;
const read64 = (b: Uint8Array, o: number) => {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[o + i]);
  return v;
};
const read32 = (b: Uint8Array, o: number) => BigInt(b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) | (BigInt(b[o + 3]) << 24n);
const round = (acc: bigint, input: bigint) => (rotl((acc + input * P2) & M, 31n) * P1) & M;
const merge = (acc: bigint, val: bigint) => (((acc ^ round(0n, val)) * P1) + P4) & M;

export function xxh64(data: Uint8Array, seed: bigint): bigint {
  const len = data.length;
  let p = 0;
  let h: bigint;
  if (len >= 32) {
    let v1 = (seed + P1 + P2) & M;
    let v2 = (seed + P2) & M;
    let v3 = seed & M;
    let v4 = (seed - P1) & M;
    while (p <= len - 32) {
      v1 = round(v1, read64(data, p));
      v2 = round(v2, read64(data, p + 8));
      v3 = round(v3, read64(data, p + 16));
      v4 = round(v4, read64(data, p + 24));
      p += 32;
    }
    h = (rotl(v1, 1n) + rotl(v2, 7n) + rotl(v3, 12n) + rotl(v4, 18n)) & M;
    h = merge(h, v1);
    h = merge(h, v2);
    h = merge(h, v3);
    h = merge(h, v4);
  } else h = (seed + P5) & M;
  h = (h + BigInt(len)) & M;
  while (p <= len - 8) {
    h ^= round(0n, read64(data, p));
    h = (rotl(h, 27n) * P1 + P4) & M;
    p += 8;
  }
  if (p <= len - 4) {
    h ^= (read32(data, p) * P1) & M;
    h = (rotl(h, 23n) * P2 + P3) & M;
    p += 4;
  }
  while (p < len) {
    h ^= (BigInt(data[p]) * P5) & M;
    h = (rotl(h, 11n) * P1) & M;
    p++;
  }
  h ^= h >> 33n;
  h = (h * P2) & M;
  h ^= h >> 29n;
  h = (h * P3) & M;
  h ^= h >> 32n;
  return h;
}

const le64 = (v: bigint) => {
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) out[i] = Number((v >> BigInt(8 * i)) & 0xffn);
  return out;
};
export const twox128 = (s: string) => {
  const d = new TextEncoder().encode(s);
  return hex.encode(new Uint8Array([...le64(xxh64(d, 0n)), ...le64(xxh64(d, 1n))]));
};
export const blake2_128concat = (d: Uint8Array) => hex.encode(blake2b(d, { dkLen: 16 })) + hex.encode(d);
const u32le = (n: number) => new Uint8Array([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff]);

export const systemAccountKey = (pubkey: Uint8Array) => '0x' + twox128('System') + twox128('Account') + blake2_128concat(pubkey);
export const assetAccountKey = (assetId: number, pubkey: Uint8Array) =>
  '0x' + twox128('Assets') + twox128('Account') + blake2_128concat(u32le(assetId)) + blake2_128concat(pubkey);

/** Little-endian u128 at a byte offset of a 0x-hex SCALE value. */
export function u128At(valueHex: string, offset: number): bigint {
  const b = hex.decode(valueHex.replace(/^0x/, ''));
  let v = 0n;
  for (let i = 15; i >= 0; i--) v = (v << 8n) | BigInt(b[offset + i] ?? 0);
  return v;
}
