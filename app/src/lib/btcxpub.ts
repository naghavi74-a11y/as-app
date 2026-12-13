import { HDKey } from '@scure/bip32';
import { NETWORK, p2pkh, p2sh, p2tr, p2wpkh } from '@scure/btc-signer';
import { createBase58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';

const b58c = createBase58check(sha256);

/**
 * Account keys (extended public keys) that wallets like SafePal show for Bitcoin and Litecoin:
 *   xpub… → Legacy addresses — and, in SafePal, also the Taproot account (bc1p…), which uses xpub too
 *   ypub… → SegWit (P2SH) addresses        zpub… → Native SegWit addresses
 *   Ltub… / Mtub… → Litecoin Legacy / SegWit
 * A key like this can only produce addresses and show balances; it cannot move money.
 */
export type XpubKind = 'xpub' | 'ypub' | 'zpub' | 'Ltub' | 'Mtub';
export type AddrType = 'legacy' | 'segwit' | 'native' | 'taproot';
export type CoinParams = typeof NETWORK;

export const BTC_PARAMS: CoinParams = NETWORK;
export const LTC_PARAMS: CoinParams = { bech32: 'ltc', pubKeyHash: 0x30, scriptHash: 0x32, wif: 0xb0 };

export const VERSIONS: Record<XpubKind, number> = { xpub: 0x0488b21e, ypub: 0x049d7cb2, zpub: 0x04b24746, Ltub: 0x019da462, Mtub: 0x01b26ef6 };
/** Which address types each key prefix can mean (xpub is used for both Legacy and Taproot). */
export const TYPES_FOR: Record<XpubKind, AddrType[]> = {
  xpub: ['legacy', 'taproot'],
  ypub: ['segwit'],
  zpub: ['native'],
  Ltub: ['legacy'],
  Mtub: ['segwit'],
};

export const isXpub = (s: string) => /^(xpub|ypub|zpub|Ltub|Mtub)[1-9A-HJ-NP-Za-km-z]{100,112}$/.test(s);

export function parseXpub(key: string): HDKey {
  const kind = key.slice(0, 4) as XpubKind;
  return HDKey.fromExtendedKey(key, { private: 0, public: VERSIONS[kind] });
}

/** Address number `index` on chain 0 (receiving) or 1 (change). */
export function deriveAddress(hd: HDKey, type: AddrType, chain: 0 | 1, index: number, params: CoinParams = BTC_PARAMS): string {
  const pub = hd.deriveChild(chain).deriveChild(index).publicKey!;
  switch (type) {
    case 'legacy':
      return p2pkh(pub, params).address!;
    case 'segwit':
      return p2sh(p2wpkh(pub, params), params).address!;
    case 'native':
      return p2wpkh(pub, params).address!;
    case 'taproot':
      return p2tr(pub.slice(1), undefined, params).address!;
  }
}

/** The same account key with other version bytes (xpub ⇄ ypub ⇄ zpub): the key itself doesn't change. */
export function withVersion(key: string, kind: XpubKind): string {
  const bytes = b58c.decode(key);
  const out = new Uint8Array(bytes);
  new DataView(out.buffer).setUint32(0, VERSIONS[kind]);
  return b58c.encode(out);
}
