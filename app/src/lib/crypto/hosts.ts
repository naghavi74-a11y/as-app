import { NETS } from './networks';

/**
 * Every outside service the app may call through /x/<host>. The test server (vite.config.ts) and,
 * later, our server in Iran refuse any other host, so the proxy can't be used for anything else.
 */
const EXTRA = [
  // Prices
  'apiv2.nobitex.ir',
  'api.bitpin.ir',
  'api.coingecko.com',
  // Whole account keys (xpub…) in one request
  'btc1.trezor.io',
  'ltc1.trezor.io',
  // Token lists and names
  'api.fastnear.com',
  'sns-sdk-proxy.bonfida.workers.dev',
  'api.koios.rest',
  'tonapi.io',
  'api.trongrid.io',
  'solana-rpc.publicnode.com',
  // Asset prices (0.9.7): gold, coins, currencies (tgju.org) and the Tehran stock exchange (tsetmc.com)
  'call1.tgju.org',
  'call3.tgju.org',
  'call5.tgju.org',
  'api.tgju.org', // past prices (0.14.0)
  'cdn.tsetmc.com',
];

const hostOf = (url: string) => url.replace(/^https:\/\//, '').split('/')[0].toLowerCase();

export const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  ...EXTRA,
  ...NETS.flatMap((n) => [n.api, n.api2].filter((u): u is string => !!u).map(hostOf)),
]);

export const hostAllowed = (host: string) => ALLOWED_HOSTS.has(host.toLowerCase());
