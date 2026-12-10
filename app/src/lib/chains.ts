import type { ChainItem, Network } from './db';

/**
 * Read-only balance readers for public blockchain addresses.
 * Nothing is signed or sent: the app only asks public explorers what an address holds.
 * During testing these go through the test server (/ext/...); later through our server in Iran.
 */

export const NETWORKS: { id: Network; fa: string; en: string; hint: string }[] = [
  { id: 'tron', fa: 'ترون (TRC20)', en: 'TRON (TRC20)', hint: 'T…' },
  { id: 'ton', fa: 'تون', en: 'TON', hint: 'UQ… / EQ…' },
  { id: 'evm', fa: 'اتریوم و بایننس اسمارت چین', en: 'Ethereum + BSC', hint: '0x…' },
  { id: 'btc', fa: 'بیت‌کوین', en: 'Bitcoin', hint: 'bc1… / 1… / 3…' },
];

export function detectNetwork(address: string): Network | null {
  const a = address.trim();
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) return 'tron';
  if (/^0x[0-9a-fA-F]{40}$/.test(a)) return 'evm';
  if (/^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(a)) return 'btc';
  if (/^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(a) || /^-?\d:[0-9a-fA-F]{64}$/.test(a)) return 'ton';
  return null;
}

const getJson = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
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
async function readBtc(address: string): Promise<ChainItem[]> {
  const j = await getJson(`/ext/mempool/api/address/${address}`);
  const sats =
    (j?.chain_stats?.funded_txo_sum ?? 0) -
    (j?.chain_stats?.spent_txo_sum ?? 0) +
    (j?.mempool_stats?.funded_txo_sum ?? 0) -
    (j?.mempool_stats?.spent_txo_sum ?? 0);
  return [{ network: 'Bitcoin', asset: 'btc', amount: sats / 1e8 }];
}

const READERS: Record<Network, (a: string) => Promise<ChainItem[]>> = {
  tron: readTron,
  ton: readTon,
  evm: readEvm,
  btc: readBtc,
};

/** Reads every address; one failing address does not stop the others. */
export async function readAddresses(list: { network: Network; address: string }[]) {
  const items: ChainItem[] = [];
  const errors: string[] = [];
  await Promise.all(
    list.map(async ({ network, address }) => {
      try {
        items.push(...(await READERS[network](address.trim())));
      } catch (e) {
        errors.push(`${network}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }),
  );
  return { items: items.filter((i) => i.amount > 0 || ['trx', 'ton', 'eth', 'bnb', 'btc'].includes(i.asset)), errors };
}
