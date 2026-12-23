/**
 * 0.18.0 (Shahab): what a broker or an exchange takes from a trade (lib/trade-fees.ts), by date, with the ceilings, and
 * the price / total / fee of a form (`tradePlan` in lib/trade.ts). Run: npx tsx tests/trade-fees.test.mts
 */
import 'fake-indexeddb/auto';
import type { AssetInfo, Wallet } from '../src/lib/db.ts';
(globalThis as { window?: unknown }).window = { isSecureContext: true, addEventListener() {} };
const F = await import('../src/lib/trade-fees.ts');
const { loadSum, newSum, sumForNet, tradePlan, fits, coinPercent } = await import('../src/lib/trade.ts');

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond || got === undefined ? '' : JSON.stringify(got));
};
const NOW = '2026-12-23';
const OLD = '2025-06-01';

// ---- rates ----
ok(F.tradeRate('tse', 'buy', NOW) === 0.3712 && F.tradeRate('tse', 'sell', NOW) === 0.88, 'shares: 0.3712% to buy, 0.88% to sell (tax inside)', [F.tradeRate('tse', 'buy', NOW), F.tradeRate('tse', 'sell', NOW)]);
ok(F.tradeRate('otc', 'buy', NOW) === 0.3632, 'Farabourse: 0.3632% to buy', F.tradeRate('otc', 'buy', NOW));
ok(F.tradeFee('tse', 'buy', 100_000_000, NOW) === 371_200 && F.tradeFee('tse', 'sell', 100_000_000, NOW) === 880_000, 'shares worth 100,000,000 rials');
ok(F.tradeRate('equity', 'buy', NOW) === 0.232 && F.tradeRate('equity', 'buy', OLD) === 0.116, 'share funds: the rate of the day of the trade');
ok(F.tradeFee('fixed', 'buy', 100_000_000, NOW) === 37_500 && F.tradeFee('fixed', 'buy', 100_000_000, '2025-10-22') === 18_750, 'fixed-income funds before and after 1 Aban 1404');
ok(F.tradeFee('tse', 'buy', 1e13, NOW) === 94_000_000, 'a huge buy stops at the ceilings', F.tradeFee('tse', 'buy', 1e13, NOW));
ok(F.tradeFee('fund', 'buy', 5_000_000, NOW) === 2000 && F.tradeRate('fund', 'buy', NOW) === undefined, 'issue / redeem of a fund: a fixed fee');
ok(F.tradeFee('coin', 'buy', 1_000_000, NOW, 0.25) === 2500, 'coins: the percent of the account');
ok(F.STOCK_KINDS.every((k) => F.tradeFee(k, 'buy', 0, NOW) === 0 && F.tradeFee(k, 'sell', 1e8, OLD) >= 0), 'every tariff answers for any date; no trade, no fee');
for (const side of ['buy', 'sell'] as const)
  for (const net of [1_000_000, 123_456_789, 98_765_432_101]) {
    const g = F.grossOf(net, side, (x) => F.tradeFee('tse', side, x, NOW));
    const back = side === 'buy' ? g + F.tradeFee('tse', side, g, NOW) : g - F.tradeFee('tse', side, g, NOW);
    ok(Math.abs(back - net) <= 1, `the total found from the money ${side === 'buy' ? 'paid' : 'received'} (${net})`, back - net);
  }

// ---- the form ----
const share: AssetInfo = { group: 'stock', preset: 'custom', unit: 'share', qty0: 0, src: { kind: 'tse', insCode: '1', symbol: 'x' } };
const coin: AssetInfo = { group: 'crypto', preset: 'coin', unit: 'sym:BTC', qty0: 0, src: { kind: 'coin', key: 'btc' } };
const broker = { id: 'b', type: 'broker', name: 'B' } as Wallet;
const exch = { id: 'x', type: 'exchange', name: 'X', tradeFee: 0.2 } as Wallet;
const at = { side: 'buy' as const, date: NOW, asset: share, venue: broker };
let p = tradePlan(newSum(), 100, 5000, 'toman', at);
ok(p.gross === 500_000 && p.price === 5000 && p.fee === 1856 && p.net === 501_856, 'nothing typed: 100 × the live price, the fee on top', p);
p = tradePlan({ by: 'price', price: 600, total: 0 }, 100, 5000, 'toman', at);
ok(p.gross === 600_000 && p.price === 6000, "the user's own price (toman)", p);
p = tradePlan({ by: 'total', price: 0, total: 70_000 }, 100, 5000, 'toman', at);
ok(p.gross === 700_000 && p.price === 7000, "the user's own total sets the price", p);
p = tradePlan({ by: 'live', price: 0, total: 0, fee: 0 }, 100, 5000, 'toman', at);
ok(p.fee === 0 && p.net === 500_000, 'a fee typed as 0 stays 0');
p = tradePlan(newSum(), 100, 5000, 'toman', { ...at, side: 'sell' });
ok(p.net === p.gross - p.fee && p.fee === 4400, 'a sale brings the money less the fee', p);
p = tradePlan(newSum(), 100, 5000, 'toman', { ...at, venue: { id: 'k', type: 'bank', name: 'K' } as Wallet });
ok(!p.hasFee && p.net === p.gross, 'paid from a bank: no broker fee');
p = tradePlan(newSum(), 2, 0, 'toman', at);
ok(p.gross === 0 && p.net === 0, 'no live price and nothing typed: empty, not a guess');
p = tradePlan(newSum(), 1, 1_000_000, 'rial', { ...at, asset: coin, venue: exch });
ok(p.kind === 'coin' && p.fee === 2000, "an exchange's own percent", p);
const s = sumForNet(newSum(), 501_856, 'rial', at);
ok(tradePlan(s, 100, 0, 'rial', at).net === 501_856, 'fill the rest: the fee is inside', s);
const again = tradePlan(loadSum(500_000, 'toman', 1500, 'tse'), 100, 9999, 'toman', at);
ok(again.gross === 500_000 && again.fee === 1500, 'a saved trade opens with its own total and fee, not today’s');
ok(fits(broker, 'stock') && !fits(broker, 'crypto') && fits(exch, 'crypto') && !fits(exch, 'stock') && !fits(exch, 'metal') && fits({ type: 'bank' } as Wallet, 'crypto'), 'stocks at brokers, coins on exchanges');
ok(coinPercent({ id: 'n', type: 'exchange', name: '', venue: 'nobitex' } as Wallet) > 0 && coinPercent(exch) === 0.2, 'the usual fee of the exchange, or the user’s');

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
