/**
 * Turns whatever the user pasted (an address, an account key, a payment link, a name like vitalik.eth,
 * a QR text, several addresses at once…) into something the app can check.
 * It never says "not supported": anything it can't read automatically still gets a network and is
 * added with an amount typed by the user. It also stops secrets (recovery phrases, private keys)
 * from ever being saved or sent anywhere.
 */
import {
  algorandValid, b58Decode, b58Version, bech32Decode, cashaddrDecode, eip55Valid, icpAccountFromPrincipal,
  icpAccountIdValid, segwitDecode, ss58Decode, stellarDecode, stellarEncodeG, tezosValid, tonFriendlyValid,
  xrpClassicValid, xrpFromXAddress, toHex,
} from './codec';
import { COSMOS_PREFIX, EVM_NETS, SS58_PREFIX } from './networks';

export type Kind =
  | 'address' // a normal address
  | 'xpub' // an account key: many addresses
  | 'name' // a name that points to an address (vitalik.eth, wallet.ton, …)
  | 'private' // privacy coin: the balance can't be read from the address
  | 'manual' // recognised, but read by hand
  | 'invoice' // a Lightning payment request, not a wallet
  | 'testnet' // test network: coins have no value
  | 'secret' // recovery phrase or private key: never stored or sent
  | 'typo' // looks like an address but the checksum is wrong
  | 'unknown';

export interface Recognition {
  kind: Kind;
  /** The cleaned text that is stored. */
  value: string;
  /** Networks to check, most likely first. */
  nets: string[];
  /** i18n key (recog.*) describing what it is. */
  what: string;
  /** Network-specific form of the address, when it differs from `value`. */
  forNet?: Record<string, string>;
  /** Extra info for the description (e.g. a cosmos prefix, an XRP destination tag). */
  extra?: string;
  /** A bare 64-hex string might be a private key: the user must confirm it is a NEAR account. */
  confirm?: 'nearImplicit';
}

const EVM_IDS = EVM_NETS.map((n) => n.id);
const R = (kind: Kind, value: string, nets: string[], what: string, more: Partial<Recognition> = {}): Recognition => ({ kind, value, nets, what, ...more });

/** Removes spaces, invisible characters and payment-link wrappers. Keeps prefixes that are part of an address. */
export function cleanInput(raw: string): { value: string; chainId?: number } {
  let a = raw.replace(/[\s​-‏‪-‮⁦-⁩﻿]/g, '');
  let chainId: number | undefined;
  // EIP-681: ethereum:0xTOKEN@56/transfer?address=0xRECIPIENT → the recipient
  const eip681 = /^ethereum:(?:pay-)?(0x[0-9a-fA-F]{40})(?:@(\d+))?(\/transfer)?(?:\?(.*))?$/i.exec(a);
  if (eip681) {
    chainId = eip681[2] ? Number(eip681[2]) : undefined;
    const to = eip681[3] && new URLSearchParams(eip681[4] ?? '').get('address');
    return { value: to || eip681[1], chainId };
  }
  // Solana Pay, TON, Stellar and other links
  a = a.replace(/^ton:\/\/transfer\//i, '').replace(/^web\+stellar:pay\?destination=/i, '');
  // Keep prefixes that belong to the address itself
  if (!/^(bitcoincash|ecash|kaspa|cfx|xdc):/i.test(a)) a = a.replace(/^[a-z][a-z0-9+.-]*:(\/\/)?/i, '');
  a = a.split(/[?#]/)[0];
  if (!/^0\.0\.\d/.test(a)) a = a.split('@')[0];
  return { value: a, chainId };
}

const BIP39_LIKE = /^[a-z]{3,8}$/;
/** True for a recovery phrase (12–24 dictionary-like words). */
export function looksLikeSeedPhrase(raw: string): boolean {
  const words = raw.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  return [12, 15, 18, 21, 24, 25].includes(words.length) && words.every((w) => BIP39_LIKE.test(w));
}

function secretCheck(s: string): boolean {
  if (/^[xyztuv]prv[1-9A-HJ-NP-Za-km-z]{100,}$/.test(s) || /^(Ltpv|Mtpv|dgpv)/.test(s)) return true; // extended private keys
  const v = b58Version(s);
  if (v && v.version === 0x80 && (v.len === 32 || v.len === 33)) return true; // WIF private key
  if (/^\[(\s*\d{1,3}\s*,){63}\s*\d{1,3}\s*\]$/.test(s)) return true; // Solana key file
  const d = /^[1-9A-HJ-NP-Za-km-z]{86,90}$/.test(s) ? b58Decode(s) : null;
  if (d && d.length === 64) return true; // Solana secret key
  if (/^(ed25519|secp256k1):[1-9A-HJ-NP-Za-km-z]{80,}$/.test(s)) return true; // NEAR private key
  if (/^(suiprivkey|AKey)/.test(s)) return true;
  if (/^S[A-D][A-Z2-7]{54}$/.test(s)) return true; // Stellar secret seed
  if (/^s[1-9A-HJ-NP-Za-km-z]{28,30}$/.test(s)) return true; // XRP secret
  if (v && (v.version === 0xb0 || v.version === 0x9e || v.version === 0xcc) && (v.len === 32 || v.len === 33)) return true; // LTC/DOGE/DASH WIF
  return false;
}

const XPUB: Record<string, { nets: string[]; what: string }> = {
  xpub: { nets: ['btc', 'ltc'], what: 'xpub' },
  ypub: { nets: ['btc', 'ltc'], what: 'ypub' },
  zpub: { nets: ['btc', 'ltc'], what: 'zpub' },
  Ltub: { nets: ['ltc'], what: 'ltub' },
  Mtub: { nets: ['ltc'], what: 'mtub' },
  dgub: { nets: ['doge'], what: 'dgub' },
};

/** Unstoppable Domains endings: they can only be looked up with an account at Unstoppable. */
const UD_TLDS = /\.(crypto|nft|x|wallet|bitcoin|dao|888|zil|blockchain|polygon|unstoppable|klever|hi|kresus|anime|manga|binanceus|go|pudgy|austin|raiin|tball|clay|witg|metropolis|stepn|farms|ubu)$/i;

const NEAR_SUFFIX = /\.(near|tg|sweat|kaiching|aurora|hot\.tg)$/;
const NEAR_NAME = /^(?=.{2,64}$)(([a-z\d]+[-_])*[a-z\d]+\.)*([a-z\d]+[-_])*[a-z\d]+$/;
const ANTELOPE_NAME = /^[a-z1-5.]{1,12}$/;
const HIVE_NAME = /^(?=.{3,16}$)[a-z][a-z0-9-]*[a-z0-9](\.[a-z][a-z0-9-]*[a-z0-9])*$/;

export function recognize(raw: string): Recognition {
  if (looksLikeSeedPhrase(raw)) return R('secret', '', [], 'seed');
  const { value: s, chainId } = cleanInput(raw);
  if (!s) return R('unknown', '', [], 'empty');
  if (secretCheck(s)) return R('secret', '', [], 'privateKey');

  // ---- Lightning: payment requests, not wallets ----
  if (/^(lnbc|lntb|lnbcrt|lnurl)[0-9a-z]{20,}$/i.test(s) || /^lightning:/i.test(raw.trim())) return R('invoice', s, [], 'lightning');

  // ---- Names ----
  const lower = s.toLowerCase();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i.test(s)) return R('name', lower, ['eth'], 'ens');
  if (/\.(ton|t\.me)$/i.test(s)) return R('name', lower, ['ton'], 'tondns');
  if (/^[a-z0-9-]+\.sol$/i.test(s)) return R('name', lower, ['sol'], 'sns');
  if (/^\$[a-z0-9_.-]{1,15}$/i.test(s)) return R('name', lower, ['ada'], 'adahandle');
  if (UD_TLDS.test(s) && /^[a-z0-9-]+\./i.test(s)) return R('manual', lower, ['other'], 'udName');
  if (NEAR_SUFFIX.test(lower) && NEAR_NAME.test(lower)) return R('address', lower, ['near'], 'near');

  // ---- Account keys and descriptors ----
  const desc = /^(pkh|wpkh|sh\(wpkh|tr)\((?:\[[^\]]*\])?([xyzt]pub[1-9A-HJ-NP-Za-km-z]{100,112})/.exec(s);
  if (desc) {
    const key = desc[2];
    const type = desc[1] === 'tr' ? 'taproot' : desc[1] === 'wpkh' ? 'native' : desc[1] === 'pkh' ? 'legacy' : 'segwit';
    return R('xpub', key, ['btc'], 'descriptor', { extra: type });
  }
  const pre = s.slice(0, 4);
  if (XPUB[pre] && /^[A-Za-z]{4}[1-9A-HJ-NP-Za-km-z]{100,112}$/.test(s) && b58Version(s, 4)) return R('xpub', s, XPUB[pre].nets, 'xpub.' + XPUB[pre].what);
  if (/^(tpub|upub|vpub|Upub|Vpub)/.test(s)) return R('testnet', s, [], 'testnet');
  if (/^(Ypub|Zpub)/.test(s)) return R('manual', s, ['btc'], 'multisig');

  // ---- 0x… formats ----
  if (/^0x[0-9a-fA-F]{40}$/.test(s)) {
    if (!eip55Valid(s)) return R('typo', s, [], 'evmChecksum');
    let nets = [...EVM_IDS, 'hl', 'vet'];
    if (chainId) {
      const first = EVM_NETS.find((x) => x.chainId === chainId)?.id;
      if (first) nets = [first, ...nets.filter((x) => x !== first)];
    }
    return R('address', s, nets, 'evm');
  }
  if (/^xdc[0-9a-fA-F]{40}$/i.test(s)) return R('address', s, ['xdc'], 'xdc', { forNet: { xdc: '0x' + s.slice(3) } });
  if (/^0x0?[0-9a-fA-F]{63,64}$/.test(s)) {
    const full = '0x' + s.slice(2).padStart(64, '0').toLowerCase();
    return R('address', full, ['sui', 'aptos', 'starknet', 'iota'], 'move');
  }
  if (/^0x[0-9a-fA-F]{16}$/.test(s)) return R('address', s.toLowerCase(), ['flow'], 'flow');
  if (/^[0-9a-f]{64}$/.test(s)) {
    if (icpAccountIdValid(s)) return R('address', s, ['icp'], 'icpAccount');
    return R('address', s, ['near'], 'nearImplicit', { confirm: 'nearImplicit' });
  }

  // ---- Bitcoin family: segwit ----
  for (const [hrp, net] of [['bc', 'btc'], ['ltc', 'ltc'], ['dgb', 'dgb']] as const) {
    const sw = s.toLowerCase().startsWith(hrp + '1') ? segwitDecode(s, hrp) : null;
    if (sw) {
      const what = sw.version === 1 ? 'taproot' : sw.program.length === 32 ? 'segwitScript' : 'nativeSegwit';
      return R('address', s.toLowerCase(), [net], `${net}.${what}`);
    }
  }
  if (/^(tb1|bcrt1|tltc1)/i.test(s)) return R('testnet', s, [], 'testnet');
  // ---- CashAddr / Kaspa ----
  if (/^(bitcoincash:)?[qp][02-9ac-hj-np-z]{41}$/i.test(s) && cashaddrDecode(s, 'bitcoincash')) {
    const v = s.includes(':') ? s.toLowerCase() : 'bitcoincash:' + s.toLowerCase();
    return R('address', v, ['bch'], 'bch');
  }
  if (/^ecash:/i.test(s) && cashaddrDecode(s, 'ecash')) return R('address', s.toLowerCase(), ['xec'], 'xec');
  if (/^kaspa:/i.test(s) && cashaddrDecode(s, 'kaspa')) return R('address', s.toLowerCase(), ['kas'], 'kas');
  if (/^cfx:[a-z0-9]{42}$/i.test(s)) return R('address', s.toLowerCase(), ['cfx'], 'cfx');

  // ---- Base58Check with a version byte ----
  const v1 = b58Version(s);
  if (v1 && v1.len === 20) {
    const by: Record<number, [string[], string]> = {
      0x00: [['btc', 'bch', 'bsv'], 'btc.legacy'],
      0x05: [['btc', 'ltc', 'bch', 'bsv'], 'btc.p2sh'],
      0x30: [['ltc'], 'ltc.legacy'],
      0x32: [['ltc', 'qtum'], 'ltc.p2sh'],
      0x1e: [['doge', 'dgb'], 'doge'],
      0x16: [['doge'], 'doge'],
      0x3f: [['dgb'], 'dgb'],
      0x4c: [['dash'], 'dash'],
      0x10: [['dash'], 'dash'],
      0x41: [['tron'], 'tron'],
      0x35: [['neo'], 'neo'],
      0x3a: [['qtum'], 'qtum'],
      0x3c: [['rvn', 'kmd'], 'rvn'],
      0x17: [['ont', 'btg'], 'ont'],
      0x26: [['btg'], 'btg'],
      0x6f: [[], 'testnet'],
      0xc4: [[], 'testnet'],
    };
    const hit = by[v1.version];
    if (hit) {
      if (!hit[0].length) return R('testnet', s, [], 'testnet');
      const manualOnly = hit[0].every((x) => ['rvn', 'kmd', 'btg'].includes(x));
      return R(manualOnly ? 'manual' : 'address', s, hit[0], hit[1]);
    }
  }
  const v2 = b58Version(s, 2);
  if (v2 && v2.len === 20) {
    if (v2.version === 0x1cb8 || v2.version === 0x1cbd) return R('address', s, ['zec'], 'zec');
    if (v2.version === 0x2089 || v2.version === 0x2096) return R('manual', s, ['zen'], 'zen');
  }
  if (/^Ds[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return R('address', s, ['dcr'], 'dcr');

  // ---- Privacy coins ----
  if (/^[48][1-9A-HJ-NP-Za-km-z]{94}$/.test(s) || /^4[1-9A-HJ-NP-Za-km-z]{105}$/.test(s)) return R('private', s, ['xmr'], 'xmr');
  if (/^(zs1|zc|u1)[0-9a-z]{40,}$/i.test(s)) return R('private', s, ['zecz'], 'zecShielded');

  // ---- TON ----
  if (tonFriendlyValid(s) || /^-?[01]:[0-9a-fA-F]{64}$/.test(s)) return R('address', s, ['ton'], 'ton');
  // ---- XRP ----
  if (xrpClassicValid(s)) return R('address', s, ['xrp'], 'xrp');
  const xa = xrpFromXAddress(s);
  if (xa) return R('address', xa.classic, ['xrp'], 'xrpX', { extra: xa.tag !== undefined ? String(xa.tag) : undefined });
  // ---- Stellar ----
  const st = stellarDecode(s);
  if (st) return R('address', st.kind === 'M' ? stellarEncodeG(st.key) : s, ['xlm'], st.kind === 'M' ? 'xlmMuxed' : 'xlm');
  // ---- Algorand ----
  if (algorandValid(s)) return R('address', s, ['algo'], 'algo');
  // ---- Tezos ----
  if (tezosValid(s)) return R('address', s, ['xtz'], 'xtz');
  // ---- Hedera ----
  if (/^0\.0\.\d{1,12}(-[a-z]{5})?$/.test(s)) return R('address', s.replace(/-[a-z]{5}$/, ''), ['hbar'], 'hbar');
  // ---- Filecoin ----
  if (/^f0\d{1,20}$|^f[123][a-z2-7]{20,90}$|^f4\d+f[a-z2-7]{10,}$/.test(s)) return R('address', s, ['fil'], 'fil');
  // ---- Internet Computer principal ----
  const icp = icpAccountFromPrincipal(s);
  if (icp) return R('address', s, ['icp'], 'icpPrincipal', { forNet: { icp } });
  // ---- Stacks ----
  if (/^S[PM][0-9A-HJKMNP-TV-Z]{25,40}$/.test(s)) return R('address', s, ['stx'], 'stx');
  // ---- Mina, Nano, Waves, ICON, Siacoin, Lisk, NEM ----
  if (/^B62[1-9A-HJ-NP-Za-km-z]{52}$/.test(s)) return R('address', s, ['mina'], 'mina');
  if (/^(nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/.test(s)) return R('address', s.replace(/^xrb_/, 'nano_'), ['nano'], 'nano');
  if (/^3P[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return R('address', s, ['waves'], 'waves');
  if (/^hx[0-9a-f]{40}$/.test(s)) return R('address', s, ['icx'], 'icx');
  if (/^[0-9a-f]{76}$/.test(s)) return R('address', s, ['sc'], 'sc');
  if (/^lsk[a-z2-9]{38}$/.test(s)) return R('manual', s, ['lsk'], 'lsk');
  if (/^N[A-Z2-7]{39}$/.test(s.replace(/-/g, ''))) return R('manual', s, ['xem'], 'xem');

  // ---- Cardano ----
  if (/^(addr1|stake1)/.test(s)) {
    const d = bech32Decode(s);
    if (d && (d.prefix === 'addr' || d.prefix === 'stake')) return R('address', s, ['ada'], d.prefix === 'stake' ? 'adaStake' : 'ada');
  }
  if (/^(Ae2|DdzFF)[1-9A-HJ-NP-Za-km-z]{50,}$/.test(s) && b58Decode(s)) return R('address', s, ['ada'], 'adaByron');

  // ---- Other bech32: Cosmos family, Harmony, Zilliqa, MultiversX, Oasis ----
  const b = /^[a-z]{2,20}1[02-9ac-hj-np-z]{20,}$/i.test(s) ? bech32Decode(s) : null;
  if (b) {
    const addr = s.toLowerCase();
    if (b.prefix === 'one' && b.bytes.length === 20) return R('address', addr, ['harmony'], 'harmony', { forNet: { harmony: '0x' + toHex(b.bytes) } });
    if (b.prefix === 'zil' && b.bytes.length === 20) return R('address', addr, ['zil'], 'zil', { forNet: { zil: '0x' + toHex(b.bytes) } });
    if (b.prefix === 'erd') return R('address', addr, ['egld'], 'egld');
    if (b.prefix === 'oasis') return R('address', addr, ['rose'], 'rose');
    const net = COSMOS_PREFIX[b.prefix];
    if (net) return R('address', addr, [net], 'cosmos', { extra: b.prefix });
    if (b.bytes.length === 20 || b.bytes.length === 32) return R('manual', addr, ['other'], 'cosmosOther', { extra: b.prefix });
  }

  // ---- Polkadot family (SS58) ----
  const ss = ss58Decode(s);
  if (ss) {
    const nets = SS58_PREFIX[ss.prefix];
    if (nets) return R('address', s, nets, ss.prefix === 42 ? 'ss58Generic' : 'ss58');
    return R('manual', s, ['other'], 'ss58Other', { extra: String(ss.prefix) });
  }

  // ---- Solana (32-byte base58) and Arweave (43-character base64url) ----
  const sol = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) ? b58Decode(s) : null;
  const ar = /^[A-Za-z0-9_-]{43}$/.test(s);
  if (sol && sol.length === 32) return R('address', s, ar ? ['sol', 'ar'] : ['sol'], 'sol');
  if (ar) return R('address', s, ['ar'], 'ar');

  // ---- Looks like a known address type but the checksum is wrong: a typo ----
  if (/^(bc1|ltc1|addr1|stake1|cosmos1|0x|kaspa:|bitcoincash:)/i.test(s) || /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s) || /^[EU]Q[A-Za-z0-9_-]{46}$/.test(s)) {
    return R('typo', s, [], 'checksum');
  }

  // ---- Account names: NEAR, EOS/WAX/Telos, Hive (short names, or names with a dot) ----
  if (/^[a-z0-9._-]{1,64}$/.test(s) && (s.length <= 16 || s.includes('.'))) {
    const nets: string[] = [];
    if (/\.(wam|gm)$/.test(s)) nets.push('wax');
    else {
      if (ANTELOPE_NAME.test(s) && !s.endsWith('.')) nets.push('eos', 'wax', 'tlos');
      if (HIVE_NAME.test(s)) nets.push('hive');
      if (NEAR_NAME.test(s) && s.length >= 2) nets.push('near');
    }
    if (nets.length) return R('address', s, nets, 'accountName');
  }

  return R('unknown', s, ['other'], 'unknown');
}

/** Splits a paste that holds several addresses (one per line, or separated by commas/spaces). */
export function recognizeMany(raw: string): Recognition[] {
  if (looksLikeSeedPhrase(raw)) return [recognize(raw)];
  // Several addresses pasted together (one per line, or separated by spaces/commas): read each one.
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 20 || /\.(eth|ton|sol|near|t\.me)$/i.test(p) || /^\$[a-z0-9_.-]+$/i.test(p));
  if (parts.length >= 2) {
    const found = parts.map(recognize).filter((r) => r.kind !== 'unknown');
    if (found.some((r) => r.kind === 'secret')) return [found.find((r) => r.kind === 'secret')!];
    const seen = new Set<string>();
    const uniq = found.filter((r) => (seen.has(r.value) ? false : (seen.add(r.value), true)));
    if (uniq.length >= 2) return uniq;
  }
  return [recognize(raw)];
}
