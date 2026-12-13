/**
 * Consistency of the crypto catalog: every network's coin and every known token's coin has a coin entry,
 * every service host is allowed by the proxy, and network ids are unique.
 * Run: npx tsx tests/catalog.test.mts
 */
import { COINS } from '../src/lib/crypto/coins.ts';
import { NETS } from '../src/lib/crypto/networks.ts';
import * as TOK from '../src/lib/crypto/tokens.ts';
import { ALLOWED_HOSTS } from '../src/lib/crypto/hosts.ts';

const problems: string[] = [];
const ids = new Set<string>();
for (const n of NETS) {
  if (ids.has(n.id)) problems.push(`duplicate network id ${n.id}`);
  ids.add(n.id);
  if (!COINS[n.coin] && n.id !== 'other') problems.push(`network ${n.id}: coin ${n.coin} missing`);
  for (const u of [n.api, n.api2]) if (u && !ALLOWED_HOSTS.has(u.replace(/^https:\/\//, '').split('/')[0].toLowerCase())) problems.push(`host of ${u} not allowed`);
  if (n.read && !n.api) problems.push(`network ${n.id} is read but has no service`);
}
const lists: [string, { coin: string }[]][] = [
  ...Object.entries(TOK.EVM_TOKENS).map(([k, v]) => [`evm:${k}`, v] as [string, { coin: string }[]]),
  ['tron', TOK.TRON_TOKENS], ['sol', TOK.SOL_TOKENS], ['xrp', TOK.XRP_TOKENS], ['xlm', TOK.XLM_TOKENS],
  ['algo', Object.values(TOK.ALGO_ASSETS)], ['aptos', TOK.APTOS_FA], ['sui', TOK.SUI_COINS], ['near', TOK.NEAR_FT],
  ['hbar', TOK.HBAR_TOKENS], ['dot', TOK.DOT_ASSETS], ['starknet', TOK.STARKNET_TOKENS],
];
for (const [name, list] of lists) for (const t of list) if (!COINS[t.coin]) problems.push(`token list ${name}: coin ${t.coin} missing`);
for (const k of Object.keys(TOK.EVM_TOKENS)) if (!ids.has(k)) problems.push(`EVM tokens for unknown network ${k}`);
for (const [k, d] of Object.entries(COINS)) if (d.peg && !COINS[d.peg]) problems.push(`coin ${k}: peg ${d.peg} missing`);
console.log(problems.length ? problems.join('\n') : `catalog ok: ${NETS.length} networks, ${Object.keys(COINS).length} coins, ${ALLOWED_HOSTS.size} hosts`);
process.exit(problems.length ? 1 : 0);
