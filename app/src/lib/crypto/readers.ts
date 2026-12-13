/**
 * Balance readers, one per kind of network. Each returns what the address holds on that network,
 * and whether the address has ever been used there (`seen`), which decides where an address that
 * fits several networks really lives.
 */
import { base58, hex } from '@scure/base';
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { b58checkDecode, ss58Decode } from './codec';
import { COINS } from './coins';
import { COSMOS_DENOM, netById, type NetDef } from './networks';
import { getJson, http, postJson, ReadError, rpc, rpcBatch } from './net';
import { assetAccountKey, systemAccountKey, u128At } from './substrate';
import {
  ALGO_ASSETS, APTOS_FA, DOT_ASSETS, EVM_TOKENS, HBAR_TOKENS, NEAR_FT, SOL_TOKENS, STARKNET_TOKENS, SUI_COINS, TRON_TOKENS,
  XLM_TOKENS, XRP_TOKENS, type TokenDef,
} from './tokens';
import { BTC_PARAMS, deriveAddress, LTC_PARAMS, parseXpub, TYPES_FOR, withVersion, type AddrType, type XpubKind } from '../btcxpub';

export interface Bal {
  net: string;
  /** Coin key (coins.ts) or `tok:<net>:<id>` for a token the app doesn't know. */
  coin: string;
  sym: string;
  amount: number;
  /** Token contract / mint / id (tokens only). */
  contract?: string;
  /** Locked in staking. */
  staked?: boolean;
  /** USD price of one unit given by the service itself (used when no exchange prices the coin). */
  usd?: number;
  /** A token the app doesn't know: shown under "other tokens". */
  unknown?: boolean;
  name?: string;
}
export interface ReadResult {
  bals: Bal[];
  /** The address exists / has history on this network. */
  seen: boolean;
}
/** A token added by the user, by its contract on a network. */
/** Options for one reading. */
export interface ReadOpts {
  /** Tokens the user added by contract. */
  custom?: CustomToken[];
  /** Extra detail from recognition (e.g. the address type of a descriptor). */
  extra?: string;
  /** Walk everything again (account keys: every address type). */
  full?: boolean;
}
export interface CustomToken {
  net: string;
  contract: string;
  sym: string;
  dec: number;
  name?: string;
  /** Solana Token-2022 mint. */
  t22?: boolean;
}

// ---------- number helpers ----------
const units = (raw: bigint | string | number | undefined | null, dec: number): number => {
  if (raw === undefined || raw === null || raw === '') return 0;
  const v = typeof raw === 'bigint' ? raw : BigInt(typeof raw === 'number' ? Math.round(raw) : String(raw).split('.')[0]);
  const d = 10n ** BigInt(dec);
  return Number(v / d) + Number(v % d) / Number(d);
};
const big = (h: unknown): bigint => {
  if (typeof h !== 'string' || !h || h === '0x') return 0n;
  try {
    return BigInt(h);
  } catch {
    return 0n;
  }
};
const known = (def: TokenDef, net: string, amount: number): Bal => ({ net, coin: def.coin, sym: def.sym, amount, contract: def.a });
const unknownTok = (net: string, id: string, sym: string, amount: number, name?: string, usd?: number): Bal => {
  return { net, coin: `tok:${net}:${id}`, sym, amount, contract: id, unknown: true, name, usd };
};

// Token names and decimals the app has looked up once are kept on this device.
const META_KEY = 'as.tokenMeta.v1';
type Meta = { sym: string; dec: number; name?: string };
const metaCache: Record<string, Meta> = (() => {
  try {
    return JSON.parse(localStorage.getItem(META_KEY) || '{}');
  } catch {
    return {};
  }
})();
const saveMeta = (k: string, m: Meta) => {
  metaCache[k] = m;
  try {
    localStorage.setItem(META_KEY, JSON.stringify(metaCache));
  } catch {
    /* storage unavailable */
  }
};

// =====================================================================================
// Bitcoin & Litecoin (esplora: mempool.space, blockstream.info, litecoinspace.org)
// =====================================================================================
interface Esplora {
  chain_stats?: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
  mempool_stats?: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
}
const esploraSats = (j: Esplora) =>
  (j?.chain_stats?.funded_txo_sum ?? 0) - (j?.chain_stats?.spent_txo_sum ?? 0) + (j?.mempool_stats?.funded_txo_sum ?? 0) - (j?.mempool_stats?.spent_txo_sum ?? 0);
const esploraUsed = (j: Esplora) => (j?.chain_stats?.tx_count ?? 0) + (j?.mempool_stats?.tx_count ?? 0) > 0;
let esploraTurn = 0;
function esplora(net: NetDef, address: string): Promise<Esplora> {
  const base = net.api2 && esploraTurn++ % 2 ? net.api2 : net.api!;
  return getJson<Esplora>(`${base}/api/address/${address}`);
}

const GAP = { 0: 20, 1: 10 } as const;
/**
 * Which address types of an account key were found in use (kept on this device), so the 3-minute
 * readings only walk those; the hourly full reading walks every type again.
 */
const SCAN_KEY = 'as.xpubScan.v1';
const scanCache: Record<string, AddrType[]> = (() => {
  try {
    return JSON.parse(localStorage.getItem(SCAN_KEY) || '{}');
  } catch {
    return {};
  }
})();
/** Address types an account key may hold. Ledger and some others show every account as "xpub". */
function typesFor(kind: XpubKind, net: string, extra?: string): AddrType[] {
  if (extra && ['legacy', 'segwit', 'native', 'taproot'].includes(extra)) return [extra as AddrType];
  if (kind === 'xpub') return net === 'ltc' ? ['legacy', 'segwit', 'native'] : ['legacy', 'segwit', 'native', 'taproot'];
  return TYPES_FOR[kind];
}
/** Blockbook (Trezor's public servers) reads a whole account key in one request. */
const BLOCKBOOK: Record<string, string> = { btc: 'https://btc1.trezor.io', ltc: 'https://ltc1.trezor.io' };
/** The key form Blockbook understands for each address type. */
function blockbookKey(net: string, key: string, type: AddrType): string | null {
  if (type === 'taproot') return net === 'btc' ? `tr(${withVersion(key, 'xpub')}/<0;1>/*)` : null;
  if (type === 'native') return withVersion(key, 'zpub');
  if (net === 'ltc') return withVersion(key, type === 'legacy' ? 'Ltub' : 'Mtub');
  return withVersion(key, type === 'legacy' ? 'xpub' : 'ypub');
}
/** Walks an account key's addresses on an Esplora server, like a wallet app does. */
async function scanEsplora(net: NetDef, hd: ReturnType<typeof parseXpub>, type: AddrType): Promise<{ sats: number; used: boolean }> {
  const params = net.id === 'ltc' ? LTC_PARAMS : BTC_PARAMS;
  let sats = 0;
  let used = false;
  for (const chain of [0, 1] as const) {
    if (chain === 1 && !used) break; // change addresses exist only after something was received
    let unused = 0;
    for (let i = 0; unused < GAP[chain] && i < 1000; i += 20) {
      const list = Array.from({ length: 20 }, (_, k) => deriveAddress(hd, type, chain, i + k, params));
      const res = await Promise.all(list.map((a) => esplora(net, a)));
      for (const r of res) {
        if (esploraUsed(r)) {
          unused = 0;
          used = true;
          sats += esploraSats(r);
        } else unused++;
      }
    }
  }
  return { sats, used };
}
async function readBtcLike(net: NetDef, address: string, opts: ReadOpts): Promise<ReadResult> {
  const kind = address.slice(0, 4) as XpubKind;
  if (!TYPES_FOR[kind]) {
    const j = await esplora(net, address);
    return { bals: [{ net: net.id, coin: net.coin, sym: COINS[net.coin].sym, amount: esploraSats(j) / 1e8 }], seen: esploraUsed(j) };
  }
  const hd = parseXpub(address);
  const cacheKey = `${net.id}:${address}`;
  const all = typesFor(kind, net.id, opts.extra);
  const types = !opts.full && scanCache[cacheKey] ? scanCache[cacheKey] : all;
  let sats = 0;
  const used: AddrType[] = [];
  await Promise.all(
    types.map(async (type) => {
      let r: { sats: number; used: boolean } | null = null;
      const bbKey = BLOCKBOOK[net.id] ? blockbookKey(net.id, address, type) : null;
      if (bbKey) {
        try {
          const j = await getJson<{ balance?: string; unconfirmedBalance?: string; txs?: number }>(
            `${BLOCKBOOK[net.id]}/api/v2/xpub/${encodeURIComponent(bbKey)}?details=basic`,
          );
          if (j && j.balance !== undefined) r = { sats: Number(j.balance) + Number(j.unconfirmedBalance ?? 0), used: (j.txs ?? 0) > 0 };
        } catch {
          r = null;
        }
      }
      r ??= await scanEsplora(net, hd, type);
      sats += r.sats;
      if (r.used) used.push(type);
    }),
  );
  if (types === all) {
    scanCache[cacheKey] = used;
    try {
      localStorage.setItem(SCAN_KEY, JSON.stringify(scanCache));
    } catch {
      /* storage unavailable */
    }
  }
  return { bals: [{ net: net.id, coin: net.coin, sym: COINS[net.coin].sym, amount: sats / 1e8 }], seen: used.length > 0 };
}

// =====================================================================================
// Dogecoin, Bitcoin Cash, Zcash, eCash, Bitcoin SV (Blockbook by Trezor, Blockchair as backup)
// =====================================================================================
async function readUtxo(net: NetDef, address: string): Promise<ReadResult> {
  const sym = COINS[net.coin]?.sym ?? net.coin.toUpperCase();
  const mk = (sats: number, used: boolean): ReadResult => ({ bals: [{ net: net.id, coin: net.coin, sym, amount: sats / 10 ** net.decimals }], seen: used || sats > 0 });
  if (net.id === 'bsv') {
    const j = await getJson<{ confirmed?: number; unconfirmed?: number }>(`${net.api}/v1/bsv/main/address/${address}/balance`);
    const sats = (j?.confirmed ?? 0) + (j?.unconfirmed ?? 0);
    return mk(sats, sats > 0);
  }
  const isKey = /^(dgub|xpub|ypub|zpub)/.test(address);
  if (net.api?.includes('trezor.io')) {
    try {
      const path = isKey ? 'xpub' : 'address';
      const j = await getJson<{ balance?: string; unconfirmedBalance?: string; txs?: number }>(`${net.api}/api/v2/${path}/${address}?details=basic`);
      const sats = Number(j?.balance ?? 0) + Number(j?.unconfirmedBalance ?? 0);
      return mk(sats, (j?.txs ?? 0) > 0);
    } catch (e) {
      if (isKey || !net.api2) throw e;
    }
  }
  const plain = address.replace(/^(bitcoincash|ecash):/, '');
  const j = await getJson<{ data?: Record<string, { address?: { balance?: number; transaction_count?: number } }> }>(
    `${net.api2 ?? net.api}/dashboards/address/${net.id === 'xec' ? address : plain}?limit=0`,
  );
  const a = Object.values(j?.data ?? {})[0]?.address;
  return mk(a?.balance ?? 0, (a?.transaction_count ?? 0) > 0);
}

// Dash, DigiByte (chainz.cryptoid.info)
async function readCryptoid(net: NetDef, address: string): Promise<ReadResult> {
  const t = await http<string>(`${net.api}/api.dws?q=getbalance&a=${address}`, { text: true });
  const amount = Number(t) || 0;
  return { bals: [{ net: net.id, coin: net.coin, sym: COINS[net.coin].sym, amount }], seen: amount > 0 };
}

async function readKaspa(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ balance?: number }>(`${net.api}/addresses/${address}/balance`);
  const amount = (j?.balance ?? 0) / 1e8;
  return { bals: [{ net: net.id, coin: 'kas', sym: 'KAS', amount }], seen: amount > 0 };
}

// =====================================================================================
// EVM networks (JSON-RPC: native coin + known tokens + the user's own tokens)
// =====================================================================================
const balanceOfData = (addr: string) => '0x70a08231' + addr.toLowerCase().replace('0x', '').padStart(64, '0');
async function readEvm(net: NetDef, address: string, custom: CustomToken[]): Promise<ReadResult> {
  const addr = address;
  const tokens: TokenDef[] = [
    ...(EVM_TOKENS[net.id] ?? []),
    ...custom.filter((c) => c.net === net.id).map((c) => ({ a: c.contract, sym: c.sym, coin: `tok:${net.id}:${c.contract.toLowerCase()}`, dec: c.dec })),
  ];
  const calls = [
    { method: 'eth_getBalance', params: [addr, 'latest'] },
    { method: 'eth_getTransactionCount', params: [addr, 'latest'] },
    ...tokens.map((tk) => ({ method: 'eth_call', params: [{ to: tk.a, data: balanceOfData(addr) }, 'latest'] })),
  ];
  let res: unknown[] = [];
  for (const url of [net.api!, net.api2].filter((u): u is string => !!u)) {
    try {
      res = await rpcBatch(url, calls);
      if (res[0] !== undefined || res[1] !== undefined) break;
    } catch (e) {
      if (url === (net.api2 ?? net.api)) throw e;
    }
  }
  if (res[0] === undefined && res[1] === undefined) throw new ReadError('other', 'no answer');
  const native = units(big(res[0]), 18);
  const nonce = Number(big(res[1]));
  const bals: Bal[] = [{ net: net.id, coin: net.coin, sym: COINS[net.coin]?.sym ?? net.coin.toUpperCase(), amount: native }];
  tokens.forEach((tk, i) => {
    const amount = units(big(res[2 + i]), tk.dec);
    if (amount > 0) bals.push(known(tk, net.id, amount));
  });
  return { bals, seen: nonce > 0 || bals.some((b) => b.amount > 0) };
}

/** Reads a token's symbol and decimals from its contract (for tokens the user adds). */
export async function evmTokenInfo(netId: string, contract: string): Promise<{ sym: string; dec: number; name?: string } | null> {
  const net = netById(netId);
  if (!net?.api) return null;
  const [sym, dec, name] = await rpcBatch(net.api, [
    { method: 'eth_call', params: [{ to: contract, data: '0x95d89b41' }, 'latest'] },
    { method: 'eth_call', params: [{ to: contract, data: '0x313ce567' }, 'latest'] },
    { method: 'eth_call', params: [{ to: contract, data: '0x06fdde03' }, 'latest'] },
  ]);
  const s = abiString(sym as string);
  if (!s || dec === undefined) return null;
  return { sym: s, dec: Number(big(dec)), name: abiString(name as string) || undefined };
}
function abiString(h: string | undefined): string {
  if (!h || h === '0x') return '';
  const b = hex.decode(h.replace(/^0x/, ''));
  if (b.length === 32) return new TextDecoder().decode(b).replace(/\0+$/, '').trim(); // bytes32 symbols (e.g. MKR)
  if (b.length < 64) return '';
  const len = Number(BigInt('0x' + hex.encode(b.slice(32, 64))));
  return new TextDecoder().decode(b.slice(64, 64 + len)).trim();
}

// VeChain (VET + VTHO)
async function readVechain(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ balance?: string; energy?: string; hasCode?: boolean }>(`${net.api}/accounts/${address}`);
  const vet = units(big(j?.balance), 18);
  const vtho = units(big(j?.energy), 18);
  const bals: Bal[] = [{ net: 'vet', coin: 'vet', sym: 'VET', amount: vet }];
  if (vtho > 0) bals.push({ net: 'vet', coin: 'vtho', sym: 'VTHO', amount: vtho });
  return { bals, seen: vet > 0 || vtho > 0 };
}

// Hyperliquid (trading account: spot balances + perps account value in USDC)
async function readHyperliquid(net: NetDef, address: string): Promise<ReadResult> {
  const spot = await postJson<{ balances?: { coin: string; total: string }[] }>(`${net.api}/info`, { type: 'spotClearinghouseState', user: address });
  const perp = await postJson<{ marginSummary?: { accountValue?: string } }>(`${net.api}/info`, { type: 'clearinghouseState', user: address });
  const bals: Bal[] = [];
  for (const b of spot?.balances ?? []) {
    const amount = Number(b.total) || 0;
    if (!amount) continue;
    const key = b.coin.toLowerCase();
    if (COINS[key]) bals.push({ net: 'hl', coin: key, sym: b.coin, amount });
    else bals.push(unknownTok('hl', b.coin, b.coin, amount));
  }
  const acct = Number(perp?.marginSummary?.accountValue) || 0;
  if (acct > 0) bals.push({ net: 'hl', coin: 'usdc', sym: 'USDC (perps)', amount: acct });
  return { bals, seen: bals.length > 0 };
}

// =====================================================================================
// TRON (TronGrid: TRX, staked TRX, TRC-20 tokens)
// =====================================================================================
interface TronAccount {
  balance?: number;
  frozenV2?: { amount?: number; type?: string }[];
  trc20?: Record<string, string>[];
  create_time?: number;
}
async function tronTokenMeta(contract: string, owner: string): Promise<Meta | null> {
  const k = `tron:${contract}`;
  if (metaCache[k]) return metaCache[k];
  const call = (sel: string) =>
    postJson<{ constant_result?: string[] }>('https://api.trongrid.io/wallet/triggerconstantcontract', {
      owner_address: owner, contract_address: contract, function_selector: sel, parameter: '', visible: true,
    });
  try {
    const [s, d] = [await call('symbol()'), await call('decimals()')];
    const sym = abiString('0x' + (s?.constant_result?.[0] ?? ''));
    const dec = Number(big('0x' + (d?.constant_result?.[0] ?? '')));
    if (!sym) return null;
    const m = { sym, dec };
    saveMeta(k, m);
    return m;
  } catch {
    return null;
  }
}
async function readTron(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ data?: TronAccount[] }>(`${net.api}/v1/accounts/${address}`);
  const acct = j?.data?.[0];
  if (!acct) return { bals: [{ net: 'tron', coin: 'trx', sym: 'TRX', amount: 0 }], seen: false };
  const bals: Bal[] = [{ net: 'tron', coin: 'trx', sym: 'TRX', amount: (acct.balance ?? 0) / 1e6 }];
  const staked = (acct.frozenV2 ?? []).reduce((s, f) => s + (f.amount ?? 0), 0) / 1e6;
  if (staked > 0) bals.push({ net: 'tron', coin: 'trx', sym: 'TRX', amount: staked, staked: true });
  // Names of unknown tokens are looked up a few per reading (spam tokens can be hundreds); the rest next time.
  let lookups = 0;
  for (const row of acct.trc20 ?? []) {
    for (const [contract, raw] of Object.entries(row)) {
      const def = TRON_TOKENS.find((tk) => tk.a === contract);
      if (def) {
        const amount = units(raw, def.dec);
        if (amount > 0) bals.push(known(def, 'tron', amount));
      } else if (raw !== '0') {
        const cached = metaCache[`tron:${contract}`];
        const m = cached ?? (lookups++ < 6 ? await tronTokenMeta(contract, address) : null);
        if (m) bals.push(unknownTok('tron', contract, m.sym, units(raw, m.dec)));
      }
    }
  }
  return { bals, seen: true };
}

// =====================================================================================
// TON (tonapi: TON + jettons with names and prices; toncenter as backup)
// =====================================================================================
interface TonJetton {
  balance: string;
  price?: { prices?: { USD?: number } };
  jetton: { address: string; name?: string; symbol: string; decimals: number; verification?: string };
}
async function readTon(net: NetDef, address: string): Promise<ReadResult> {
  let ton = 0;
  let seen = false;
  try {
    const a = await getJson<{ balance?: number; status?: string }>(`${net.api}/v2/accounts/${encodeURIComponent(address)}`);
    ton = (a?.balance ?? 0) / 1e9;
    seen = !!a && a.status !== 'nonexist';
  } catch (e) {
    const b = await getJson<{ result?: string }>(`${net.api2}/api/v2/getAddressBalance?address=${encodeURIComponent(address)}`).catch(() => {
      throw e;
    });
    ton = Number(b?.result ?? 0) / 1e9;
    seen = ton > 0;
  }
  const bals: Bal[] = [{ net: 'ton', coin: 'ton', sym: 'TON', amount: ton }];
  const j = await getJson<{ balances?: TonJetton[] }>(`${net.api}/v2/accounts/${encodeURIComponent(address)}/jettons?currencies=usd`).catch(() => null);
  for (const b of j?.balances ?? []) {
    const amount = units(b.balance, b.jetton.decimals);
    if (!amount || b.jetton.verification === 'blacklist') continue;
    const key = b.jetton.symbol.toLowerCase().replace(/₮/g, 't');
    const usd = b.price?.prices?.USD || undefined;
    if (b.jetton.verification === 'whitelist' && COINS[key]) bals.push({ net: 'ton', coin: key, sym: b.jetton.symbol, amount, contract: b.jetton.address, usd });
    else bals.push(unknownTok('ton', b.jetton.address, b.jetton.symbol, amount, b.jetton.name, b.jetton.verification === 'whitelist' ? usd : undefined));
  }
  return { bals, seen: seen || bals.some((x) => x.amount > 0) };
}
export async function resolveTonDns(name: string): Promise<string | null> {
  const j = await getJson<{ wallet?: { address?: string } }>(`https://tonapi.io/v2/dns/${encodeURIComponent(name)}/resolve`, true);
  return j?.wallet?.address ?? null;
}

// =====================================================================================
// Solana (SOL + tokens at their standard token accounts)
// =====================================================================================
const TOKEN_PROGRAM = base58.decode('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022 = base58.decode('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const ATA_PROGRAM = base58.decode('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress');
const onCurve = (b: Uint8Array) => {
  try {
    ed25519.Point.fromBytes(b);
    return true;
  } catch {
    return false;
  }
};
/** The standard token account of an owner for a mint (Associated Token Account). */
export function solanaAta(owner: string, mint: string, t22 = false): string {
  const seeds = [base58.decode(owner), t22 ? TOKEN_2022 : TOKEN_PROGRAM, base58.decode(mint)];
  for (let bump = 255; bump >= 0; bump--) {
    const h = sha256(new Uint8Array([...seeds.flatMap((s) => [...s]), bump, ...ATA_PROGRAM, ...PDA_MARKER]));
    if (!onCurve(h)) return base58.encode(h);
  }
  throw new Error('no ATA');
}
interface SolParsed {
  value?: ({ data?: { parsed?: { info?: { tokenAmount?: { amount: string; decimals: number } } } } } | null)[];
}
async function readSol(net: NetDef, address: string, custom: CustomToken[]): Promise<ReadResult> {
  const lamports = await rpc<{ value?: number }>(net.api!, 'getBalance', [address]);
  const bals: Bal[] = [{ net: 'sol', coin: 'sol', sym: 'SOL', amount: (lamports?.value ?? 0) / 1e9 }];
  const tokens: TokenDef[] = [
    ...SOL_TOKENS,
    ...custom.filter((c) => c.net === 'sol').map((c) => ({ a: c.contract, sym: c.sym, coin: `tok:sol:${c.contract}`, dec: c.dec, t22: c.t22 })),
  ];
  const atas = tokens.map((tk) => solanaAta(address, tk.a, tk.t22));
  // Public servers answer at most 10 accounts per question: ask in groups of 10, all in one request.
  const groups: string[][] = [];
  for (let i = 0; i < atas.length; i += 10) groups.push(atas.slice(i, i + 10));
  const replies = await rpcBatch(net.api!, groups.map((g) => ({ method: 'getMultipleAccounts', params: [g, { encoding: 'jsonParsed' }] })));
  replies.forEach((reply, gi) => {
    ((reply as SolParsed | undefined)?.value ?? []).forEach((acc, k) => {
      const ta = acc?.data?.parsed?.info?.tokenAmount;
      const tk = tokens[gi * 10 + k];
      if (!ta || ta.amount === '0') return;
      const amount = units(ta.amount, ta.decimals);
      bals.push(tk.coin.startsWith('tok:') ? { net: 'sol', coin: tk.coin, sym: tk.sym, amount, contract: tk.a } : known(tk, 'sol', amount));
    });
  });
  return { bals, seen: bals.some((b) => b.amount > 0) };
}
/** Reads a Solana mint's decimals (for tokens the user adds). */
export async function solMintInfo(mint: string): Promise<{ dec: number; t22: boolean } | null> {
  const j = await rpc<{ value?: { owner?: string; data?: { parsed?: { info?: { decimals?: number } } } } }>('https://solana-rpc.publicnode.com', 'getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
  const dec = j?.value?.data?.parsed?.info?.decimals;
  if (dec === undefined) return null;
  return { dec, t22: j?.value?.owner === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' };
}
export async function resolveSns(name: string): Promise<string | null> {
  const j = await getJson<{ s?: string; result?: string }>(`https://sns-sdk-proxy.bonfida.workers.dev/resolve/${encodeURIComponent(name.replace(/\.sol$/, ''))}`, true);
  return j?.s === 'ok' && j.result ? j.result : null;
}

// =====================================================================================
// XRP Ledger
// =====================================================================================
const xrpCurrency = (c: string) => (c.length === 40 ? new TextDecoder().decode(hex.decode(c)).replace(/\0+$/, '') : c);
async function xrpCall<T>(net: NetDef, method: string, params: unknown): Promise<T> {
  try {
    return await postJson<T>(net.api!, { method, params: [params] });
  } catch {
    return postJson<T>(net.api2!, { method, params: [params] });
  }
}
async function readXrp(net: NetDef, address: string): Promise<ReadResult> {
  const info = await xrpCall<{ result?: { account_data?: { Balance?: string }; error?: string } }>(net, 'account_info', { account: address, ledger_index: 'validated' });
  if (info?.result?.error === 'actNotFound') return { bals: [{ net: 'xrp', coin: 'xrp', sym: 'XRP', amount: 0 }], seen: false };
  const bals: Bal[] = [{ net: 'xrp', coin: 'xrp', sym: 'XRP', amount: Number(info?.result?.account_data?.Balance ?? 0) / 1e6 }];
  const lines = await xrpCall<{ result?: { lines?: { account: string; balance: string; currency: string }[] } }>(net, 'account_lines', { account: address, ledger_index: 'validated' }).catch(() => null);
  for (const l of lines?.result?.lines ?? []) {
    const amount = Number(l.balance);
    if (!(amount > 0)) continue;
    const def = XRP_TOKENS.find((x) => x.currency === l.currency && x.issuer === l.account);
    if (def) bals.push({ net: 'xrp', coin: def.coin, sym: def.sym, amount, contract: `${l.currency}.${l.account}` });
    else bals.push(unknownTok('xrp', `${l.currency}.${l.account}`, xrpCurrency(l.currency), amount));
  }
  return { bals, seen: true };
}

// =====================================================================================
// Cardano (Koios: whole wallet through the stake address, rewards included)
// =====================================================================================
async function readAda(net: NetDef, address: string): Promise<ReadResult> {
  let stake = address.startsWith('stake1') ? address : '';
  let lovelace = 0n;
  let seen = false;
  if (!stake) {
    const a = await postJson<{ balance?: string; stake_address?: string | null }[]>(`${net.api}/api/v1/address_info`, { _addresses: [address] });
    lovelace = BigInt(a?.[0]?.balance ?? 0);
    stake = a?.[0]?.stake_address ?? '';
    seen = !!a?.length;
  }
  if (stake) {
    const s = await postJson<{ total_balance?: string; status?: string }[]>(`${net.api}/api/v1/account_info`, { _stake_addresses: [stake] });
    if (s?.[0]?.total_balance !== undefined) {
      lovelace = BigInt(s[0].total_balance);
      seen = true;
    }
  }
  return { bals: [{ net: 'ada', coin: 'ada', sym: 'ADA', amount: units(lovelace, 6) }], seen: seen || lovelace > 0n };
}
export async function resolveAdaHandle(handle: string): Promise<string | null> {
  const name = handle.replace(/^\$/, '').toLowerCase();
  const hexName = hex.encode(new TextEncoder().encode(name));
  const policy = 'f0ff48bbb7bbe9d59a40f1ce90e9e9d0ff5002ec48f232b49ca0fb9a';
  for (const assetName of [hexName, '000de140' + hexName]) {
    const j = await getJson<{ payment_address?: string }[]>(`https://api.koios.rest/api/v1/asset_addresses?_asset_policy=${policy}&_asset_name=${assetName}`).catch(() => null);
    if (j?.[0]?.payment_address) return j[0].payment_address;
  }
  return null;
}

// =====================================================================================
// Cosmos family (bank balances + staked)
// =====================================================================================
/** Tries the network's main service, then its backup. */
async function withBackup<T>(net: NetDef, fn: (base: string) => Promise<T>): Promise<T> {
  try {
    return await fn(net.api!);
  } catch (e) {
    if (!net.api2 || (e instanceof ReadError && e.kind === 'invalid')) throw e;
    return fn(net.api2);
  }
}
async function readCosmos(net: NetDef, address: string): Promise<ReadResult> {
  return withBackup(net, (base) => readCosmosAt({ ...net, api: base }, address));
}
async function readCosmosAt(net: NetDef, address: string): Promise<ReadResult> {
  const denom = COSMOS_DENOM[net.id];
  const sym = COINS[net.coin]?.sym ?? net.coin.toUpperCase();
  const b = await getJson<{ balances?: { denom: string; amount: string }[] }>(`${net.api}/cosmos/bank/v1beta1/balances/${address}?pagination.limit=200`);
  const bals: Bal[] = [];
  let free = 0n;
  for (const x of b?.balances ?? []) {
    if (x.denom === denom) free += BigInt(x.amount);
    else if (x.denom === 'uusdc') bals.push({ net: net.id, coin: 'usdc', sym: 'USDC', amount: units(x.amount, 6) });
  }
  bals.unshift({ net: net.id, coin: net.coin, sym, amount: units(free, net.decimals) });
  if (net.id !== 'noble') {
    const d = await getJson<{ delegation_responses?: { balance?: { amount: string } }[] }>(`${net.api}/cosmos/staking/v1beta1/delegations/${address}`).catch(() => null);
    const staked = (d?.delegation_responses ?? []).reduce((s, x) => s + BigInt(x.balance?.amount ?? 0), 0n);
    if (staked > 0n) bals.push({ net: net.id, coin: net.coin, sym, amount: units(staked, net.decimals), staked: true });
  }
  return { bals, seen: bals.some((x) => x.amount > 0) };
}

// =====================================================================================
// Polkadot, Kusama, Bittensor (System.Account on the relay chain and on Asset Hub)
// =====================================================================================
async function accountTotal(url: string, pub: Uint8Array): Promise<bigint> {
  const v = await rpc<string | null>(url, 'state_getStorage', [systemAccountKey(pub)]);
  if (!v) return 0n;
  return u128At(v, 16) + u128At(v, 32); // free + reserved (after nonce/consumers/providers/sufficients)
}
async function readSubstrate(net: NetDef, address: string): Promise<ReadResult> {
  const ss = ss58Decode(address);
  if (!ss) throw new ReadError('invalid', 'ss58');
  const parts = await Promise.all([accountTotal(net.api!, ss.pubkey), net.api2 && net.id !== 'tao' ? accountTotal(net.api2, ss.pubkey).catch(() => 0n) : Promise.resolve(0n)]);
  const total = parts[0] + parts[1];
  const sym = COINS[net.coin].sym;
  const bals: Bal[] = [{ net: net.id, coin: net.coin, sym, amount: units(total, net.decimals) }];
  if (net.id === 'dot' && net.api2) {
    for (const a of DOT_ASSETS) {
      const v = await rpc<string | null>(net.api2, 'state_getStorage', [assetAccountKey(a.id, ss.pubkey)]).catch(() => null);
      const amount = v ? units(u128At(v, 0), a.dec) : 0;
      if (amount > 0) bals.push({ net: 'dot', coin: a.coin, sym: a.sym, amount, contract: String(a.id) });
    }
  }
  return { bals, seen: bals.some((x) => x.amount > 0) };
}

// =====================================================================================
// NEAR (account + fungible tokens)
// =====================================================================================
async function nearView<T>(net: NetDef, contract: string, method: string, args: object): Promise<T | null> {
  const r = await rpc<{ result?: number[] }>(net.api!, 'query', {
    request_type: 'call_function', finality: 'final', account_id: contract, method_name: method,
    args_base64: btoa(JSON.stringify(args)),
  }).catch(() => null);
  return r?.result ? (JSON.parse(new TextDecoder().decode(new Uint8Array(r.result))) as T) : null;
}
async function readNear(net: NetDef, address: string): Promise<ReadResult> {
  let acct: { amount?: string; locked?: string } | null = null;
  try {
    acct = await withBackup(net, (base) => rpc<{ amount?: string; locked?: string }>(base, 'query', { request_type: 'view_account', finality: 'final', account_id: address }));
  } catch (e) {
    if (e instanceof ReadError && /UNKNOWN_ACCOUNT|does not exist/i.test(e.message)) return { bals: [{ net: 'near', coin: 'near', sym: 'NEAR', amount: 0 }], seen: false };
    throw e;
  }
  const bals: Bal[] = [{ net: 'near', coin: 'near', sym: 'NEAR', amount: units(BigInt(acct?.amount ?? 0) + BigInt(acct?.locked ?? 0), 24) }];
  const list = await getJson<{ tokens?: { contract_id: string; balance: string }[] }>(`https://api.fastnear.com/v1/account/${address}/ft`).catch(() => null);
  for (const tok of list?.tokens ?? []) {
    if (!tok.balance || tok.balance === '0') continue;
    const def = NEAR_FT.find((x) => x.a === tok.contract_id);
    if (def) {
      const amount = units(tok.balance, def.dec);
      if (amount > 0) bals.push(known(def, 'near', amount));
      continue;
    }
    const k = `near:${tok.contract_id}`;
    let m = metaCache[k];
    if (!m) {
      const md = await nearView<{ symbol: string; decimals: number; name?: string }>(net, tok.contract_id, 'ft_metadata', {});
      if (md) saveMeta(k, (m = { sym: md.symbol, dec: md.decimals, name: md.name }));
    }
    if (m) bals.push(unknownTok('near', tok.contract_id, m.sym, units(tok.balance, m.dec), m.name));
  }
  return { bals, seen: true };
}

// =====================================================================================
// Move networks: Aptos, Sui, IOTA; and Starknet
// =====================================================================================
async function readAptos(net: NetDef, address: string): Promise<ReadResult> {
  const view = (fn: string, typeArgs: string[], args: string[]) =>
    postJson<string[]>(`${net.api}/v1/view`, { function: fn, type_arguments: typeArgs, arguments: args }).catch(() => null);
  const apt = await view('0x1::coin::balance', ['0x1::aptos_coin::AptosCoin'], [address]);
  const bals: Bal[] = [{ net: 'aptos', coin: 'apt', sym: 'APT', amount: units(apt?.[0] ?? 0, 8) }];
  for (const fa of APTOS_FA) {
    const r = await view('0x1::primary_fungible_store::balance', ['0x1::fungible_asset::Metadata'], [address, fa.a]);
    const amount = units(r?.[0] ?? 0, fa.dec);
    if (amount > 0) bals.push(known(fa, 'aptos', amount));
  }
  return { bals, seen: !!apt || bals.some((x) => x.amount > 0) };
}

async function readSui(net: NetDef, address: string): Promise<ReadResult> {
  const q = 'query($a: SuiAddress!){ address(address: $a) { balances(first: 50) { nodes { coinType { repr } totalBalance } } } }';
  const j = await postJson<{ data?: { address?: { balances?: { nodes?: { coinType: { repr: string }; totalBalance: string }[] } } | null } }>(`${net.api}/graphql`, { query: q, variables: { a: address } });
  const nodes = j?.data?.address?.balances?.nodes ?? [];
  const bals: Bal[] = [];
  let sui = 0;
  const norm = (t: string) => t.replace(/^0x0+(?=[0-9a-f]+::)/, '0x');
  const unknown: { type: string; raw: string }[] = [];
  for (const n of nodes) {
    const type = norm(n.coinType.repr);
    if (type === '0x2::sui::SUI') sui = units(n.totalBalance, 9);
    else {
      const def = SUI_COINS.find((x) => norm(x.a) === type);
      if (def) bals.push(known(def, 'sui', units(n.totalBalance, def.dec)));
      else if (n.totalBalance !== '0') unknown.push({ type: n.coinType.repr, raw: n.totalBalance });
    }
  }
  for (const u of unknown.slice(0, 20)) {
    const k = `sui:${u.type}`;
    let m = metaCache[k];
    if (!m) {
      const md = await postJson<{ data?: { coinMetadata?: { decimals: number; symbol: string; name?: string } | null } }>(`${net.api}/graphql`, {
        query: 'query($t: String!){ coinMetadata(coinType: $t) { decimals symbol name } }', variables: { t: u.type },
      }).catch(() => null);
      const c = md?.data?.coinMetadata;
      if (c) saveMeta(k, (m = { sym: c.symbol, dec: c.decimals, name: c.name }));
    }
    if (m) bals.push(unknownTok('sui', u.type, m.sym, units(u.raw, m.dec), m.name));
  }
  bals.unshift({ net: 'sui', coin: 'sui', sym: 'SUI', amount: sui });
  return { bals, seen: nodes.length > 0 };
}

async function readIota(net: NetDef, address: string): Promise<ReadResult> {
  const r = await rpc<{ coinType: string; totalBalance: string }[]>(net.api!, 'iotax_getAllBalances', [address]);
  const iota = (r ?? []).find((x) => /::iota::IOTA$/.test(x.coinType));
  const amount = units(iota?.totalBalance ?? 0, 9);
  return { bals: [{ net: 'iota', coin: 'iota', sym: 'IOTA', amount }], seen: (r ?? []).length > 0 };
}

const STARK_BALANCE_OF = (() => {
  const h = keccak_256(new TextEncoder().encode('balanceOf'));
  h[0] &= 0x03; // starknet keccak = keccak256 masked to 250 bits
  return '0x' + hex.encode(h);
})();
async function readStarknet(net: NetDef, address: string): Promise<ReadResult> {
  const bals: Bal[] = [];
  for (const tk of STARKNET_TOKENS) {
    const r = await withBackup(net, (base) => rpc<string[]>(base, 'starknet_call', [{ contract_address: tk.a, entry_point_selector: STARK_BALANCE_OF, calldata: [address] }, 'latest'])).catch(() => null);
    if (!r) continue;
    const v = big(r[0]) + (big(r[1] ?? '0x0') << 128n);
    const amount = units(v, tk.dec);
    if (amount > 0 || tk.coin === 'strk') bals.push(known(tk, 'starknet', amount));
  }
  if (!bals.length) throw new ReadError('other', 'starknet');
  return { bals, seen: bals.some((x) => x.amount > 0) };
}

// =====================================================================================
// Stellar, Algorand, Tezos, Hedera, Filecoin, MultiversX, ICP, Stacks, Arweave, Flow
// =====================================================================================
async function readStellar(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ balances?: { asset_type: string; balance: string; asset_code?: string; asset_issuer?: string }[] } | null>(`${net.api}/accounts/${address}`, true);
  if (!j) return { bals: [{ net: 'xlm', coin: 'xlm', sym: 'XLM', amount: 0 }], seen: false };
  const bals: Bal[] = [];
  for (const b of j.balances ?? []) {
    const amount = Number(b.balance);
    if (b.asset_type === 'native') bals.unshift({ net: 'xlm', coin: 'xlm', sym: 'XLM', amount });
    else if (amount > 0) {
      const def = XLM_TOKENS.find((x) => x.code === b.asset_code && x.issuer === b.asset_issuer);
      if (def) bals.push({ net: 'xlm', coin: def.coin, sym: b.asset_code!, amount, contract: `${b.asset_code}.${b.asset_issuer}` });
      else bals.push(unknownTok('xlm', `${b.asset_code}.${b.asset_issuer}`, b.asset_code ?? '?', amount));
    }
  }
  return { bals, seen: true };
}

async function readAlgo(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ amount?: number; assets?: { 'asset-id': number; amount: number }[] }>(`${net.api}/v2/accounts/${address}`);
  const bals: Bal[] = [{ net: 'algo', coin: 'algo', sym: 'ALGO', amount: (j?.amount ?? 0) / 1e6 }];
  for (const a of j?.assets ?? []) {
    if (!a.amount) continue;
    const def = ALGO_ASSETS[a['asset-id']];
    if (def) bals.push({ net: 'algo', coin: def.coin, sym: def.sym, amount: a.amount / 10 ** def.dec, contract: String(a['asset-id']) });
    else {
      const k = `algo:${a['asset-id']}`;
      let m = metaCache[k];
      if (!m) {
        const p = await getJson<{ params?: { decimals: number; 'unit-name'?: string; name?: string } }>(`${net.api}/v2/assets/${a['asset-id']}`).catch(() => null);
        if (p?.params) saveMeta(k, (m = { sym: p.params['unit-name'] || `ASA ${a['asset-id']}`, dec: p.params.decimals, name: p.params.name }));
      }
      if (m) bals.push(unknownTok('algo', String(a['asset-id']), m.sym, a.amount / 10 ** m.dec, m.name));
    }
  }
  return { bals, seen: (j?.amount ?? 0) > 0 };
}

async function readTezos(net: NetDef, address: string): Promise<ReadResult> {
  const v = await getJson<number>(`${net.api}/v1/accounts/${address}/balance`);
  const amount = (Number(v) || 0) / 1e6;
  return { bals: [{ net: 'xtz', coin: 'xtz', sym: 'XTZ', amount }], seen: amount > 0 };
}

async function readHedera(net: NetDef, address: string): Promise<ReadResult> {
  let j: { balance?: { balance?: number; tokens?: { token_id: string; balance: number }[] } } | null;
  try {
    j = await getJson(`${net.api}/api/v1/accounts/${address}?transactions=false`, true);
  } catch (e) {
    // Backup: the network's JSON-RPC relay knows HBAR balances (not tokens).
    const num = Number(address.split('.')[2]);
    if (!net.api2 || !Number.isFinite(num)) throw e;
    const wei = await rpc<string>(net.api2, 'eth_getBalance', ['0x' + num.toString(16).padStart(40, '0'), 'latest']).catch(() => {
      throw e;
    });
    const amount = units(big(wei), 18);
    return { bals: [{ net: 'hbar', coin: 'hbar', sym: 'HBAR', amount }], seen: amount > 0 };
  }
  if (!j) return { bals: [{ net: 'hbar', coin: 'hbar', sym: 'HBAR', amount: 0 }], seen: false };
  const bals: Bal[] = [{ net: 'hbar', coin: 'hbar', sym: 'HBAR', amount: (j.balance?.balance ?? 0) / 1e8 }];
  for (const tk of j.balance?.tokens ?? []) {
    if (!tk.balance) continue;
    const def = HBAR_TOKENS.find((x) => x.a === tk.token_id);
    if (def) bals.push(known(def, 'hbar', tk.balance / 10 ** def.dec));
    else {
      const k = `hbar:${tk.token_id}`;
      let m = metaCache[k];
      if (!m) {
        const info = await getJson<{ decimals?: string; symbol?: string; name?: string }>(`${net.api}/api/v1/tokens/${tk.token_id}`).catch(() => null);
        if (info?.symbol) saveMeta(k, (m = { sym: info.symbol, dec: Number(info.decimals ?? 0), name: info.name }));
      }
      if (m) bals.push(unknownTok('hbar', tk.token_id, m.sym, tk.balance / 10 ** m.dec, m.name));
    }
  }
  return { bals, seen: true };
}

async function readFil(net: NetDef, address: string): Promise<ReadResult> {
  const v = await rpc<string>(net.api!, 'Filecoin.WalletBalance', [address]);
  const amount = units(v ?? '0', 18);
  return { bals: [{ net: 'fil', coin: 'fil', sym: 'FIL', amount }], seen: amount > 0 };
}

async function readEgld(net: NetDef, address: string): Promise<ReadResult> {
  const a = await getJson<{ balance?: string; nonce?: number }>(`${net.api}/accounts/${address}`);
  const bals: Bal[] = [{ net: 'egld', coin: 'egld', sym: 'EGLD', amount: units(a?.balance ?? '0', 18) }];
  const toks = await getJson<{ identifier: string; ticker?: string; balance: string; decimals: number; price?: number; name?: string }[]>(`${net.api}/accounts/${address}/tokens?size=50`).catch(() => []);
  for (const tk of toks ?? []) {
    const amount = units(tk.balance, tk.decimals);
    if (!amount) continue;
    const key = (tk.ticker ?? '').toLowerCase();
    if (key === 'usdc' || key === 'usdt') bals.push({ net: 'egld', coin: key, sym: tk.ticker!, amount, contract: tk.identifier });
    else bals.push(unknownTok('egld', tk.identifier, tk.ticker ?? tk.identifier, amount, tk.name, tk.price));
  }
  return { bals, seen: (a?.nonce ?? 0) > 0 || bals.some((x) => x.amount > 0) };
}

async function readIcp(net: NetDef, accountId: string): Promise<ReadResult> {
  const j = await getJson<{ balance?: string | number } | null>(`${net.api}/accounts/${accountId}`, true);
  const amount = units(String(j?.balance ?? 0), 8);
  return { bals: [{ net: 'icp', coin: 'icp', sym: 'ICP', amount }], seen: !!j };
}

async function readStx(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ stx?: { balance?: string; locked?: string } }>(`${net.api}/extended/v1/address/${address}/balances`);
  const amount = units(j?.stx?.balance ?? '0', 6);
  return { bals: [{ net: 'stx', coin: 'stx', sym: 'STX', amount }], seen: amount > 0 };
}

async function readAr(net: NetDef, address: string): Promise<ReadResult> {
  const t = await http<string>(`${net.api}/wallet/${address}/balance`, { text: true });
  const amount = units(t.trim() || '0', 12);
  return { bals: [{ net: 'ar', coin: 'ar', sym: 'AR', amount }], seen: amount > 0 };
}

async function readFlow(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ balance?: string } | null>(`${net.api}/v1/accounts/${address.replace(/^0x/, '')}`, true);
  const amount = Number(j?.balance ?? 0) / 1e8;
  return { bals: [{ net: 'flow', coin: 'flow', sym: 'FLOW', amount }], seen: !!j };
}

// =====================================================================================
// Account-name networks: EOS / WAX / Telos, Hive
// =====================================================================================
async function readAntelope(net: NetDef, name: string): Promise<ReadResult> {
  const r = await fetchAccount();
  async function fetchAccount() {
    try {
      return await postJson<{ core_liquid_balance?: string; self_delegated_bandwidth?: { cpu_weight?: string; net_weight?: string } }>(`${net.api}/v1/chain/get_account`, { account_name: name });
    } catch (e) {
      if (e instanceof ReadError && (e.kind === 'other' || e.kind === 'invalid')) return null;
      throw e;
    }
  }
  if (!r) return { bals: [{ net: net.id, coin: net.coin, sym: COINS[net.coin].sym, amount: 0 }], seen: false };
  const amt = (s?: string) => Number((s ?? '0').split(' ')[0]) || 0;
  const liquid = amt(r.core_liquid_balance);
  const staked = amt(r.self_delegated_bandwidth?.cpu_weight) + amt(r.self_delegated_bandwidth?.net_weight);
  const sym = (r.core_liquid_balance ?? '').split(' ')[1] || COINS[net.coin].sym;
  const bals: Bal[] = [{ net: net.id, coin: net.coin, sym, amount: liquid }];
  if (staked > 0) bals.push({ net: net.id, coin: net.coin, sym, amount: staked, staked: true });
  return { bals, seen: true };
}

async function readHive(net: NetDef, name: string): Promise<ReadResult> {
  const j = await postJson<{ result?: { balance?: string; hbd_balance?: string; savings_balance?: string; savings_hbd_balance?: string }[] }>(net.api!, {
    jsonrpc: '2.0', id: 1, method: 'condenser_api.get_accounts', params: [[name]],
  });
  const a = j?.result?.[0];
  if (!a) return { bals: [{ net: 'hive', coin: 'hive', sym: 'HIVE', amount: 0 }], seen: false };
  const n = (s?: string) => Number((s ?? '0').split(' ')[0]) || 0;
  const bals: Bal[] = [{ net: 'hive', coin: 'hive', sym: 'HIVE', amount: n(a.balance) + n(a.savings_balance) }];
  const hbd = n(a.hbd_balance) + n(a.savings_hbd_balance);
  if (hbd > 0) bals.push({ net: 'hive', coin: 'hbd', sym: 'HBD', amount: hbd });
  return { bals, seen: true };
}

// =====================================================================================
// Smaller networks with their own address formats
// =====================================================================================
async function readMina(net: NetDef, address: string): Promise<ReadResult> {
  const j = await postJson<{ data?: { account?: { balance?: { total?: string } } | null } }>(net.api!, { query: `{ account(publicKey: "${address}") { balance { total } } }` });
  const total = j?.data?.account?.balance?.total;
  return { bals: [{ net: 'mina', coin: 'mina', sym: 'MINA', amount: units(total ?? '0', 9) }], seen: total !== undefined };
}
async function readNano(net: NetDef, address: string): Promise<ReadResult> {
  const j = await postJson<{ balance?: string; receivable?: string; pending?: string; error?: string }>(net.api!, { action: 'account_balance', account: address });
  const raw = BigInt(j?.balance ?? 0) + BigInt(j?.receivable ?? j?.pending ?? 0);
  return { bals: [{ net: 'nano', coin: 'xno', sym: 'XNO', amount: units(raw, 30) }], seen: raw > 0n };
}
async function readNeo(net: NetDef, address: string): Promise<ReadResult> {
  const r = await rpc<{ balance?: { assethash: string; amount: string }[] }>(net.api!, 'getnep17balances', [address]);
  const by = (h: string) => r?.balance?.find((b) => b.assethash === h)?.amount ?? '0';
  const neo = Number(by('0xef4073a0f2b305a38ec4050e4d3d28bc40ea63f5'));
  const gas = units(by('0xd2a4cff31913016155e38e474a2c06d08be276cf'), 8);
  const bals: Bal[] = [{ net: 'neo', coin: 'neo', sym: 'NEO', amount: neo }];
  if (gas > 0) bals.push({ net: 'neo', coin: 'gas', sym: 'GAS', amount: gas });
  return { bals, seen: neo > 0 || gas > 0 };
}
async function readZil(net: NetDef, hexAddr: string): Promise<ReadResult> {
  const r = await rpc<{ balance?: string }>(net.api!, 'GetBalance', [hexAddr.replace(/^0x/, '').toLowerCase()]).catch((e) => {
    if (e instanceof ReadError && /not created/i.test(e.message)) return null;
    throw e;
  });
  const amount = units(r?.balance ?? '0', 12);
  return { bals: [{ net: 'zil', coin: 'zil', sym: 'ZIL', amount }], seen: !!r };
}
async function readWaves(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ balance?: number }>(`${net.api}/addresses/balance/${address}`);
  const amount = (j?.balance ?? 0) / 1e8;
  return { bals: [{ net: 'waves', coin: 'waves', sym: 'WAVES', amount }], seen: amount > 0 };
}
async function readCfx(net: NetDef, address: string): Promise<ReadResult> {
  const v = await rpc<string>(net.api!, 'cfx_getBalance', [address]);
  const amount = units(big(v), 18);
  return { bals: [{ net: 'cfx', coin: 'cfx', sym: 'CFX', amount }], seen: amount > 0 };
}
async function readOasis(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ available?: string; escrow?: string; debonding?: string } | null>(`${net.api}/v1/consensus/accounts/${address}`, true);
  const free = units(j?.available ?? '0', 9);
  const staked = units(BigInt(j?.escrow ?? 0) + BigInt(j?.debonding ?? 0), 9);
  const bals: Bal[] = [{ net: 'rose', coin: 'rose', sym: 'ROSE', amount: free }];
  if (staked > 0) bals.push({ net: 'rose', coin: 'rose', sym: 'ROSE', amount: staked, staked: true });
  return { bals, seen: !!j };
}
async function readIcx(net: NetDef, address: string): Promise<ReadResult> {
  const v = await rpc<string>(`${net.api}/api/v3`, 'icx_getBalance', { address });
  const amount = units(big(v), 18);
  return { bals: [{ net: 'icx', coin: 'icx', sym: 'ICX', amount }], seen: amount > 0 };
}
async function readOnt(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ Result?: { ont?: string; ong?: string } }>(`${net.api}/api/v1/balancev2/${address}`);
  const ont = units(j?.Result?.ont ?? '0', 9);
  const ong = units(j?.Result?.ong ?? '0', 18);
  const bals: Bal[] = [{ net: 'ont', coin: 'ont', sym: 'ONT', amount: ont }];
  if (ong > 0) bals.push({ net: 'ont', coin: 'ong', sym: 'ONG', amount: ong });
  return { bals, seen: ont > 0 || ong > 0 };
}
async function readQtum(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ balance?: string }>(`${net.api}/api/address/${address}`);
  const amount = units(j?.balance ?? '0', 8);
  return { bals: [{ net: 'qtum', coin: 'qtum', sym: 'QTUM', amount }], seen: amount > 0 };
}
async function readDcr(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ dcr_unspent?: number }>(`${net.api}/api/address/${address}/totals`);
  const amount = j?.dcr_unspent ?? 0;
  return { bals: [{ net: 'dcr', coin: 'dcr', sym: 'DCR', amount }], seen: amount > 0 };
}
async function readSc(net: NetDef, address: string): Promise<ReadResult> {
  const j = await getJson<{ siacoins?: string; unconfirmedSiacoins?: string }>(`${net.api}/addresses/${address}/balance`);
  const amount = units(j?.siacoins ?? '0', 24);
  return { bals: [{ net: 'sc', coin: 'sc', sym: 'SC', amount }], seen: amount > 0 };
}

// =====================================================================================
// Names → addresses (ENS)
// =====================================================================================
function namehash(name: string): string {
  let node = new Uint8Array(32);
  for (const label of name.toLowerCase().split('.').reverse()) {
    node = keccak_256(new Uint8Array([...node, ...keccak_256(new TextEncoder().encode(label))]));
  }
  return hex.encode(node);
}
export async function resolveEns(name: string): Promise<string | null> {
  const url = netById('eth')!.api!;
  const node = namehash(name);
  const resolver = await rpc<string>(url, 'eth_call', [{ to: '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e', data: '0x0178b8bf' + node }, 'latest']);
  const r = '0x' + (resolver ?? '').slice(-40);
  if (!resolver || /^0x0+$/.test(r)) return null;
  const addr = await rpc<string>(url, 'eth_call', [{ to: r, data: '0x3b3b57de' + node }, 'latest']);
  const a = '0x' + (addr ?? '').slice(-40);
  return addr && !/^0x0+$/.test(a) ? a : null;
}

// =====================================================================================
// Entry point
// =====================================================================================
export async function readNet(netId: string, address: string, opts: ReadOpts = {}): Promise<ReadResult> {
  const net = netById(netId);
  const custom = opts.custom ?? [];
  if (!net || !net.read) throw new ReadError('other', 'manual');
  switch (net.family) {
    case 'btc': return readBtcLike(net, address, opts);
    case 'utxo': return readUtxo(net, address);
    case 'cryptoid': return readCryptoid(net, address);
    case 'kas': return readKaspa(net, address);
    case 'evm': return readEvm(net, address, custom);
    case 'vet': return readVechain(net, address);
    case 'hl': return readHyperliquid(net, address);
    case 'tron': return readTron(net, address);
    case 'ton': return readTon(net, address);
    case 'sol': return readSol(net, address, custom);
    case 'xrp': return readXrp(net, address);
    case 'ada': return readAda(net, address);
    case 'cosmos': return readCosmos(net, address);
    case 'substrate': return readSubstrate(net, address);
    case 'near': return readNear(net, address);
    case 'aptos': return readAptos(net, address);
    case 'sui': return readSui(net, address);
    case 'iota': return readIota(net, address);
    case 'starknet': return readStarknet(net, address);
    case 'xlm': return readStellar(net, address);
    case 'algo': return readAlgo(net, address);
    case 'xtz': return readTezos(net, address);
    case 'hbar': return readHedera(net, address);
    case 'fil': return readFil(net, address);
    case 'egld': return readEgld(net, address);
    case 'icp': return readIcp(net, address);
    case 'stx': return readStx(net, address);
    case 'ar': return readAr(net, address);
    case 'flow': return readFlow(net, address);
    case 'antelope': return readAntelope(net, address);
    case 'hive': return readHive(net, address);
    case 'mina': return readMina(net, address);
    case 'nano': return readNano(net, address);
    case 'neo': return readNeo(net, address);
    case 'zil': return readZil(net, address);
    case 'waves': return readWaves(net, address);
    case 'cfx': return readCfx(net, address);
    case 'oasis': return readOasis(net, address);
    case 'icx': return readIcx(net, address);
    case 'ont': return readOnt(net, address);
    case 'qtum': return readQtum(net, address);
    case 'dcr': return readDcr(net, address);
    case 'sc': return readSc(net, address);
    default: throw new ReadError('other', 'no reader');
  }
}

/** Address validity helper used for user-added tokens. */
export const isTronContract = (s: string) => {
  const d = b58checkDecode(s);
  return !!d && d.length === 21 && d[0] === 0x41;
};
