// Default bank fees: the Central Bank's tariffs by date (0.11.3). Run: npx tsx tests/bank-fees.test.mts
import assert from 'node:assert/strict';
import { defaultFeeRials, defaultFeeShown, feeRule, loadFee, splitFee, tariffOn, trailingZeros } from '../src/lib/bank-fees.ts';

const M = 1_000_000;
const NOW = '2026-12-22'; // 1405 tariff
const OLD = '2026-01-10'; // 1404 tariff (from 1404/02/14 = 2025-05-04)

assert.equal(tariffOn(NOW).name, '1405');
assert.equal(tariffOn('2026-08-16').name, '1405');
assert.equal(tariffOn('2026-08-15').name, '1404');
assert.equal(tariffOn(OLD).name, '1404');
assert.equal(tariffOn('2020-01-01').name, '1404'); // older dates use the oldest tariff we know

// Ali's real transfers (22 Dec): Pol 2,000,000,000 rials → 400,000; Paya 520,000,000 → 52,000.
assert.equal(defaultFeeRials('pol', 2_000 * M, NOW), 400_000);
assert.equal(defaultFeeRials('paya', 520 * M, NOW), 52_000);

// Card-to-card (1405): 11,000 up to 10M rials, 3,500 more per started 10M.
// Published examples: 2M Toman → 1,450 Toman, 5M Toman → 2,500 Toman, 10M Toman → 4,250 Toman.
const card: [number, number][] = [
  [0, 11_000], [10_000, 11_000], [10 * M, 11_000], [10 * M + 1, 14_500], [20 * M, 14_500], [20 * M + 1, 18_000],
  [50 * M, 25_000], [90 * M + 1, 42_500], [100 * M, 42_500],
];
for (const [a, f] of card) assert.equal(defaultFeeRials('card', a, NOW), f, `card ${a}`);
assert.equal(defaultFeeShown('card', 20 * M, 'toman', NOW), 1_450);
assert.equal(defaultFeeShown('card', 50 * M, 'toman', NOW), 2_500);
assert.equal(defaultFeeShown('card', 100 * M, 'toman', NOW), 4_250);
assert.equal(defaultFeeShown('card', 5 * M, 'rial', NOW), 11_000);
// 1404: 9,000 up to 10M + 3,200 per started 10M.
assert.equal(defaultFeeRials('card', 5 * M, OLD), 9_000);
assert.equal(defaultFeeRials('card', 50 * M, OLD), 9_000 + 4 * 3_200);

// Paya (1405): 0.01%, 4,000 – 120,000.
assert.equal(defaultFeeRials('paya', 1 * M, NOW), 4_000);
assert.equal(defaultFeeRials('paya', 40 * M, NOW), 4_000);
assert.equal(defaultFeeRials('paya', 100 * M, NOW), 10_000);
assert.equal(defaultFeeRials('paya', 1_200 * M, NOW), 120_000);
assert.equal(defaultFeeRials('paya', 5_000 * M, NOW), 120_000);
// 1404: 3,000 – 75,000.
assert.equal(defaultFeeRials('paya', 1 * M, OLD), 3_000);
assert.equal(defaultFeeRials('paya', 520 * M, OLD), 52_000);
assert.equal(defaultFeeRials('paya', 1_000 * M, OLD), 75_000);

// Satna (1405): 0.02%, at most 500,000.
assert.equal(defaultFeeRials('satna', 2_000 * M, NOW), 400_000);
assert.equal(defaultFeeRials('satna', 2_500 * M, NOW), 500_000);
assert.equal(defaultFeeRials('satna', 9_000 * M, NOW), 500_000);
assert.equal(defaultFeeRials('satna', 123_456_789, NOW), 24_691);
assert.equal(defaultFeeRials('satna', 9_000 * M, OLD), 350_000);

// Pol (1405): 0.02%, at least 8,000, no upper limit.
assert.equal(defaultFeeRials('pol', 1 * M, NOW), 8_000);
assert.equal(defaultFeeRials('pol', 100 * M, NOW), 20_000);
assert.equal(defaultFeeRials('pol', 5_000 * M, NOW), 1_000_000);
// 1404: 4,000 – 40,000.
assert.equal(defaultFeeRials('pol', 1 * M, OLD), 4_000);
assert.equal(defaultFeeRials('pol', 2_000 * M, OLD), 40_000);

// Shown in Toman: whole numbers.
assert.equal(defaultFeeShown('satna', 123_456_789, 'toman', NOW), 2_469);

// The rule line under the fee.
assert.deepEqual(feeRule('pol', NOW), { name: '1405', pct: 0.02, min: 8_000, max: undefined });
assert.deepEqual(feeRule('paya', NOW), { name: '1405', pct: 0.01, min: 4_000, max: 120_000 });
assert.equal(feeRule('card', NOW).baseFee, 11_000);

// A total with the fee inside: the amount and fee found again.
assert.deepEqual(splitFee('paya', 520_052_000, NOW), { amount: 520 * M, fee: 52_000 });
assert.deepEqual(splitFee('pol', 2_000_400_000, NOW), { amount: 2_000 * M, fee: 400_000 });
assert.deepEqual(splitFee('satna', 3_000_500_000, NOW), { amount: 3_000 * M, fee: 500_000 });
assert.deepEqual(splitFee('card', 50_025_000, NOW), { amount: 50 * M, fee: 25_000 });
assert.deepEqual(splitFee('card', 5_011_000, NOW), { amount: 5 * M, fee: 11_000 });
assert.deepEqual(splitFee('paya', 30_004_000, NOW), { amount: 30 * M, fee: 4_000 });
assert.deepEqual(splitFee('paya', 2_000_120_000, NOW), { amount: 2_000 * M, fee: 120_000 });
assert.equal(splitFee('card', 10_000, NOW), undefined); // smaller than the fee itself
assert.equal(trailingZeros(1_500_000), 5);
assert.equal(trailingZeros(1_511_000), 3);
assert.equal(trailingZeros(0), 0);

// A saved fee opens as saved (not recalculated); an old entry without a type opens as card-to-card.
assert.deepEqual(loadFee(15_000, 'paya', 'toman'), { on: true, type: 'paya', value: 1_500, auto: false });
assert.deepEqual(loadFee(7_200, undefined, 'rial'), { on: true, type: 'card', value: 7_200, auto: false }); // old fee kept as saved
assert.deepEqual(loadFee(undefined, undefined, 'toman'), { on: false, type: 'card', value: 0, auto: true });

console.log('bank fees: all good');
