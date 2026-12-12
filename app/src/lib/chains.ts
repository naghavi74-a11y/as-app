import type { ChainItem, Network } from './db';
import { deriveAddress, isXpub, parseXpub, TYPES_FOR, type XpubKind } from './btcxpub';

/**
 * Read-only balance readers for public blockchain addresses.
 * Nothing is signed or sent: the app only asks public explorers what an address holds.
 * During testing these go through the test server (/ext/...); later through our server in Iran.
 */

export const NETWORKS: { id: Network; fa: string; en: string; hint: string }[] = [
  { id: 'tron', fa: 'ترون (TRC20)', en: 'TRON (TRC20)', hint: 'T…' },
  { id: 'ton', fa: 'تون', en: 'TON', hint: 'UQ… / EQ…' },
  { id: 'evm', fa: 'اتریوم و بایننس اسمارت چین', en: 'Ethereum + BSC', hint: '0x…' },
  { id: 'btc', fa: 'بیت‌کوین', en: 'Bitcoin', hint: 'bc1… / 1… / 3… / xpub…' },
];

/**
 * Turns whatever a wallet app copied into a bare address:
 * - removes spaces, line breaks and invisible characters;
 * - removes a payment-link wrapper ("bitcoin:ADDRESS?amount=…", "ethereum:0x…@56", "ton://transfer/ADDRESS");
 * - Bitcoin bech32 addresses (bc1…) may be written in CAPITALS (QR codes do this): they become lower case.
 */
export function cleanAddress(raw: string): string {
  let a = raw.replace(/[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  a = a.replace(/^ton:\/\/transfer\//i, '').replace(/^[a-z]+:(\/\/)?/i, '');
  a = a.split(/[?#]/)[0].split('@')[0];
  if (/^bc1/i.test(a) && (a === a.toUpperCase() || a === a.toLowerCase())) a = a.toLowerCase();
  return a;
}

export function detectNetwork(address: string): Network | null {
  const a = cleanAddress(address);
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) return 'tron';
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return 'evm';
  if (/^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(a) || isXpub(a)) return 'btc';
  if (/^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(a) || /^-?\d:[0-9a-fA-F]{64}$/.test(a)) return 'ton';
  return null;
}

/**
 * The free public services limit how fast one user may ask (Toncenter: about 1 request a second without
 * a key; TronGrid: a few a second). Asking for several addresses at once gave "HTTP 429 Too Many Requests".
 * So calls to the same service wait their turn with a gap, and a 429 / 5xx answer is retried with a pause.
 */
const GAP_MS: Record<string, number> = { toncenter: 1100, trongrid: 400, eth: 150, bsc: 150, mempool: 120, blockstream: 120 };
const lastCall = new Map<string, Promise<void>>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function inTurn(service: string): Promise<void> {
  const prev = lastCall.get(service) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  lastCall.set(service, prev.then(() => mine));
  await prev;
  setTimeout(release, GAP_MS[service] ?? 200);
}

export class ReadError extends Error {
  constructor(public kind: 'busy' | 'invalid' | 'offline' | 'other', detail: string) {
    super(detail);
  }
}

const getJson = async (url: string, init?: RequestInit) => {
  const service = url.split('/')[2] ?? 'other';
  for (let attempt = 0; ; attempt++) {
    await inTurn(service);
    let r: Response;
    try {
      r = await fetch(url, init);
    } catch (e) {
      if (attempt < 2) { await sleep(1500 * (attempt + 1)); continue; }
      throw new ReadError('offline', e instanceof Error ? e.message : String(e));
    }
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
    if (r.status === 429) throw new ReadError('busy', 'HTTP 429');
    if (r.status === 400 || r.status === 422) throw new ReadError('invalid', `HTTP ${r.status}`);
    throw new ReadError('other', `HTTP ${r.status}`);
  }
};

// ----- TRON -----
const TRC20: Record<string, { asset: string; dec: number }> = {
  TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: { asset: 'usdt', dec: 6 },
  TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8: { asset: 'usdc', dec: 6 },
};

async function readTron(address: string): Promise<ChainItem[]> {
  const j = await getJson(`/ext/trongrid/v1/accounts/${address}`);
  const acc = j?.data?.[0];
  const items: ChainItem[] = [{ network: 'TRON', asset: 'trx', amount: (acc?.balance ?? 0) / 1e6 }];
  for (const entry of (acc?.trc20 ?? []) as Record<string, string>[]) {
    for (const [contract, raw] of Object.entries(entry)) {
      const t = TRC20[contract];
      if (t) items.push({ network: 'TRON', asset: t.asset, amount: Number(raw) / 10 ** t.dec });
    }
  }
  return items;
}

// ----- TON -----
const TON_JETTONS: Record<string, { asset: string; dec: number }> = {
  '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe': { asset: 'usdt', dec: 6 },
};

async function readTon(address: string): Promise<ChainItem[]> {
  const bal = await getJson(`/ext/toncenter/api/v2/getAddressBalance?address=${encodeURIComponent(address)}`);
  const items: ChainItem[] = [{ network: 'TON', asset: 'ton', amount: Number(bal?.result ?? 0) / 1e9 }];
  try {
    const j = await getJson(`/ext/toncenter/api/v3/jetton/wallets?owner_address=${encodeURIComponent(address)}&limit=50`);
    for (const w of (j?.jetton_wallets ?? []) as { balance: string; jetton: string }[]) {
      const t = TON_JETTONS[String(w.jetton).toLowerCase()];
      if (t) items.push({ network: 'TON', asset: t.asset, amount: Number(w.balance) / 10 ** t.dec });
    }
  } catch {
    /* tokens are optional; the TON balance is still shown */
  }
  return items;
}

// ----- Ethereum and BSC (EVM) -----
const EVM: { path: string; label: string; native: string; tokens: { to: string; asset: string; dec: number }[] }[] = [
  {
    path: '/ext/eth',
    label: 'Ethereum',
    native: 'eth',
    tokens: [
      { to: '0xdAC17F958D2ee523a2206206994597C13D831ec7', asset: 'usdt', dec: 6 },
      { to: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', asset: 'usdc', dec: 6 },
    ],
  },
  {
    path: '/ext/bsc',
    label: 'BSC',
    native: 'bnb',
    tokens: [
      { to: '0x55d398326f99059fF775485246999027B3197955', asset: 'usdt', dec: 18 },
      { to: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', asset: 'usdc', dec: 18 },
    ],
  },
];

const hexToAmount = (hex: string, dec: number) => {
  if (!hex || hex === '0x') return 0;
  const big = BigInt(hex);
  const base = 10n ** BigInt(dec);
  return Number(big / base) + Number(big % base) / Number(base);
};

async function readEvm(address: string): Promise<ChainItem[]> {
  const items: ChainItem[] = [];
  const padded = address.toLowerCase().replace('0x', '').padStart(64, '0');
  for (const chain of EVM) {
    const calls = [
      { jsonrpc: '2.0', id: 0, method: 'eth_getBalance', params: [address, 'latest'] },
      ...chain.tokens.map((t, i) => ({
        jsonrpc: '2.0',
        id: i + 1,
        method: 'eth_call',
        params: [{ to: t.to, data: '0x70a08231' + padded }, 'latest'],
      })),
    ];
    const res = (await getJson(chain.path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(calls),
    })) as { id: number; result?: string }[];
    const byId = new Map(res.map((r) => [r.id, r.result ?? '0x0']));
    items.push({ network: chain.label, asset: chain.native, amount: hexToAmount(byId.get(0) ?? '0x0', 18) });
    chain.tokens.forEach((t, i) => {
      const amount = hexToAmount(byId.get(i + 1) ?? '0x0', t.dec);
      if (amount > 0) items.push({ network: chain.label, asset: t.asset, amount });
    });
  }
  return items;
}

// ----- Bitcoin -----
interface EsploraAddr {
  chain_stats?: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
  mempool_stats?: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
}
const satsOf = (j: EsploraAddr) =>
  (j?.chain_stats?.funded_txo_sum ?? 0) - (j?.chain_stats?.spent_txo_sum ?? 0) + (j?.mempool_stats?.funded_txo_sum ?? 0) - (j?.mempool_stats?.spent_txo_sum ?? 0);
const usedOf = (j: EsploraAddr) => (j?.chain_stats?.tx_count ?? 0) + (j?.mempool_stats?.tx_count ?? 0) > 0;

// mempool.space and blockstream.info answer the same questions; spreading calls over both halves the wait.
let esploraTurn = 0;
const esplora = (address: string) =>
  getJson(`/ext/${esploraTurn++ % 2 ? 'blockstream' : 'mempool'}/api/address/${address}`) as Promise<EsploraAddr>;

async function readBtc(address: string): Promise<ChainItem[]> {
  if (isXpub(address)) return readBtcAccount(address);
  return [{ network: 'Bitcoin', asset: 'btc', amount: satsOf(await esplora(address)) / 1e8 }];
}

/**
 * An account key (xpub/ypub/zpub) stands for many addresses. Like wallet apps do, the app walks the
 * receiving addresses until 20 unused ones in a row, and the change addresses until 10 in a row.
 */
const GAP = { 0: 20, 1: 10 } as const;
const BATCH = 10;
const MAX_PER_CHAIN = 400;

async function readBtcAccount(key: string): Promise<ChainItem[]> {
  const hd = parseXpub(key);
  let sats = 0;
  for (const type of TYPES_FOR[key.slice(0, 4) as XpubKind]) {
    for (const chain of [0, 1] as const) {
      let unused = 0;
      for (let i = 0; unused < GAP[chain] && i < MAX_PER_CHAIN; i += BATCH) {
        const addrs = Array.from({ length: BATCH }, (_, k) => deriveAddress(hd, type, chain, i + k));
        const results = await Promise.all(addrs.map(esplora));
        for (const r of results) {
          if (usedOf(r)) {
            unused = 0;
            sats += satsOf(r);
          } else unused++;
        }
      }
    }
  }
  return [{ network: 'Bitcoin', asset: 'btc', amount: sats / 1e8 }];
}

const READERS: Record<Network, (a: string) => Promise<ChainItem[]>> = {
  tron: readTron,
  ton: readTon,
  evm: readEvm,
  btc: readBtc,
};

export interface ReadFailure {
  network: Network;
  address: string;
  kind: ReadError['kind'];
}

/**
 * Reads every address; one failing address does not stop the others.
 * If an address fails, its balances from the last good read (`previous`) are kept, so totals don't drop.
 */
export async function readAddresses(list: { network: Network; address: string }[], previous: ChainItem[] = []) {
  const items: ChainItem[] = [];
  const failures: ReadFailure[] = [];
  await Promise.all(
    list.map(async ({ network, address }) => {
      const a = cleanAddress(address);
      try {
        const got = await READERS[network](a);
        items.push(...got.map((i) => ({ ...i, address: a })));
      } catch (e) {
        failures.push({ network, address: a, kind: e instanceof ReadError ? e.kind : 'other' });
        items.push(...previous.filter((i) => i.address === a));
      }
    }),
  );
  return { items: items.filter((i) => i.amount > 0 || ['trx', 'ton', 'eth', 'bnb', 'btc'].includes(i.asset)), failures };
}
