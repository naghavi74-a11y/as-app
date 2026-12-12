import { HDKey } from '@scure/bip32';
import { NETWORK, p2pkh, p2sh, p2tr, p2wpkh } from '@scure/btc-signer';

/**
 * Bitcoin "account keys" (extended public keys) that wallets like SafePal show:
 *   xpub… → Legacy addresses (1…)  — and, in SafePal, also the Taproot account (bc1p…), which uses xpub too
 *   ypub… → SegWit addresses (3…)
 *   zpub… → Native SegWit addresses (bc1q…)
 * A key like this can only produce addresses and show balances; it cannot move money.
 */
export type XpubKind = 'xpub' | 'ypub' | 'zpub';
export type AddrType = 'legacy' | 'segwit' | 'native' | 'taproot';

const VERSIONS: Record<XpubKind, number> = { xpub: 0x0488b21e, ypub: 0x049d7cb2, zpub: 0x04b24746 };
/** Which address types each key prefix can mean (xpub is used for both Legacy and Taproot). */
export const TYPES_FOR: Record<XpubKind, AddrType[]> = { xpub: ['legacy', 'taproot'], ypub: ['segwit'], zpub: ['native'] };

export const isXpub = (s: string) => /^[xyz]pub[1-9A-HJ-NP-Za-km-z]{100,112}$/.test(s);

export function parseXpub(key: string): HDKey {
  const kind = key.slice(0, 4) as XpubKind;
  return HDKey.fromExtendedKey(key, { private: 0, public: VERSIONS[kind] });
}

/** Address number `index` on chain 0 (receiving) or 1 (change). */
export function deriveAddress(hd: HDKey, type: AddrType, chain: 0 | 1, index: number): string {
  const pub = hd.deriveChild(chain).deriveChild(index).publicKey!;
  switch (type) {
    case 'legacy':
      return p2pkh(pub, NETWORK).address!;
    case 'segwit':
      return p2sh(p2wpkh(pub, NETWORK), NETWORK).address!;
    case 'native':
      return p2wpkh(pub, NETWORK).address!;
    case 'taproot':
      return p2tr(pub.slice(1), undefined, NETWORK).address!;
  }
}
