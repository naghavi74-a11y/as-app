// Default bank fees: the Central Bank's tariffs by date (0.11.3), and the fee inside / on top of an amount (0.11.4). Run: npx tsx tests/bank-fees.test.mts
import assert from 'node:assert/strict';
import { defaultFeeRials, defaultFeeShown, FEE_TARIFFS, feePlan, feeRule, insideFee, loadFee, newFee, tariffOn, trailingZeros, typeLimit, TRANSFER_TYPES, type FeeState } from '../src/lib/bank-fees.ts';

const M = 1_000_000;
const NOW = '2026-12-22'; // 1405 tariff
const OLD = '2026-01-10'; // 1404 tariff (from 1404/02/14 = 2025-05-04)

assert.equal(tariffOn(NOW).name, '1405');
assert.equal(tariffOn('2026-08-15').name, '1405'); // 1405/05/24, the day the banks got it
assert.equal(tariffOn('2026-08-14').name, '1404');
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

// ---- 0.11.4 (Ali): 20,000,000 rials card-to-card must be 14,500, also when the amount typed is what the bank took. ----
assert.equal(defaultFeeRials('card', 20 * M, NOW), 14_500);
assert.deepEqual(insideFee('card', 20_014_500, NOW), { amount: 20 * M, fee: 14_500, sure: true });
const pick = (type: FeeState['type'], more: Partial<FeeState> = {}): FeeState => ({ ...newFee(), on: true, type, ...more });
for (const unit of ['rial', 'toman'] as const) {
  const u = unit === 'toman' ? 10 : 1;
  assert.deepEqual(feePlan(pick('card'), (20 * M) / u, unit, NOW), { inside: false, fee: 14_500 / u, sent: (20 * M) / u, total: 20_014_500 / u });
  assert.deepEqual(feePlan(pick('card'), 20_014_500 / u, unit, NOW), { inside: true, fee: 14_500 / u, sent: (20 * M) / u, total: 20_014_500 / u });
  // Unticked by the user: the amount really is 20,014,500, so the next step's fee on top.
  assert.deepEqual(feePlan(pick('card', { inside: false }), 20_014_500 / u, unit, NOW), { inside: false, fee: 18_000 / u, sent: 20_014_500 / u, total: 20_032_500 / u });
  // A fee the user typed: kept, inside or on top as it was.
  assert.deepEqual(feePlan(pick('card', { auto: false, value: 12_000 / u, inside: true }), 20_012_000 / u, unit, NOW), { inside: true, fee: 12_000 / u, sent: (20 * M) / u, total: 20_012_000 / u });
  assert.deepEqual(feePlan(pick('card', { auto: false, value: 12_000 / u }), (20 * M) / u, unit, NOW), { inside: false, fee: 12_000 / u, sent: (20 * M) / u, total: 20_012_000 / u });
  // Money coming in: never inside.
  assert.equal(feePlan(pick('card'), 20_014_500 / u, unit, NOW, false).inside, false);
  // Tick off, or no amount yet: nothing.
  assert.deepEqual(feePlan(newFee(), 20_014_500 / u, unit, NOW), { inside: false, fee: 0, sent: 20_014_500 / u, total: 20_014_500 / u });
  assert.equal(feePlan(pick('card'), 0, unit, NOW).fee, 0);
}
// Totals of the other types; a bank that takes less than the tariff; an amount that is not round.
assert.deepEqual(insideFee('paya', 520_052_000, NOW), { amount: 520 * M, fee: 52_000, sure: true });
assert.deepEqual(insideFee('pol', 2_000_400_000, NOW), { amount: 2_000 * M, fee: 400_000, sure: true });
assert.deepEqual(insideFee('satna', 3_000_500_000, NOW), { amount: 3_000 * M, fee: 500_000, sure: true });
assert.deepEqual(insideFee('card', 5_011_000, NOW), { amount: 5 * M, fee: 11_000, sure: true });
assert.deepEqual(insideFee('card', 20_012_000, NOW), { amount: 20 * M, fee: 12_000, sure: true });
assert.deepEqual(insideFee('card', 2_356_000, NOW), { amount: 2_345_000, fee: 11_000, sure: false });
assert.equal(insideFee('card', 10_000, NOW), undefined); // smaller than the fee itself
// Everyday amounts are never taken for "amount + fee" by themselves.
for (const a of [1 * M, 1_010_000, 2_500_000, 5_010_000, 12_500_000, 20 * M, 20_010_000, 20_100_000, 25 * M, 33_330_000, 45_678_900, 100 * M, 150 * M])
  for (const type of TRANSFER_TYPES) assert.equal(insideFee(type, a, NOW)?.sure ?? false, false, `${type} ${a}`);

// Every round amount, both tariffs, every type: the fee is the same whether the amount or the bank's total is typed.
let checked = 0;
for (const date of [NOW, OLD])
  for (const type of TRANSFER_TYPES)
    for (let a = M; a <= 3_000 * M; a += a < 200 * M ? M : 10 * M) {
      const fee = defaultFeeRials(type, a, date);
      if (!fee) continue;
      const plain = feePlan(pick(type), a, 'rial', date);
      assert.deepEqual([plain.inside, plain.fee, plain.sent], [false, fee, a], `${type} ${a}`);
      const t = feePlan(pick(type, { inside: true }), a + fee, 'rial', date);
      assert.deepEqual([t.fee, t.sent, t.total], [fee, a, a + fee], `${type} total ${a + fee}`);
      checked++;
    }
assert.ok(checked > 3_000);
// Card-to-card against the rule written out the long way: 11,000, and 3,500 for each million Toman begun after the first.
for (let a = 1; a <= 160 * M; a += 333_333) {
  let fee = 11_000;
  for (let left = a - 10 * M; left > 0; left -= 10 * M) fee += 3_500;
  assert.equal(defaultFeeRials('card', a, NOW), fee, `card ${a}`);
}
// Any amount at all: sent + fee = what leaves the account, whole numbers, never below zero.
let seed = 7;
const rnd = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
for (let i = 0; i < 20_000; i++) {
  const type = TRANSFER_TYPES[rnd(4)];
  const amount = 500_000 + rnd(2_000 * M);
  const unit = i % 2 ? 'toman' : 'rial';
  const p = feePlan(pick(type, { inside: i % 3 === 0 ? undefined : i % 3 === 1 }), amount, unit, i % 5 ? NOW : OLD);
  assert.ok(p.sent + p.fee === p.total && p.sent > 0 && Number.isInteger(p.fee) && Number.isInteger(p.sent), JSON.stringify({ type, amount, unit, p }));
}
assert.equal(FEE_TARIFFS[0].name, '1405');

// Limits between banks: a hint only.
assert.equal(typeLimit('card', 150 * M, NOW), undefined);
assert.deepEqual(typeLimit('card', 151 * M, NOW), { kind: 'max', rials: 150 * M });
assert.deepEqual(typeLimit('satna', 520 * M, NOW), { kind: 'min', rials: 2_000 * M });
assert.equal(typeLimit('satna', 2_000 * M, NOW), undefined);
assert.equal(typeLimit('pol', 2_000 * M, NOW), undefined);

assert.equal(trailingZeros(1_500_000), 5);
assert.equal(trailingZeros(1_511_000), 3);
assert.equal(trailingZeros(0), 0);

// A saved fee opens as saved (not recalculated); an old entry without a type opens as card-to-card.
assert.deepEqual(loadFee(15_000, 'paya', 'toman'), { on: true, type: 'paya', value: 1_500, auto: false });
assert.deepEqual(loadFee(7_200, undefined, 'rial'), { on: true, type: 'card', value: 7_200, auto: false }); // old fee kept as saved
assert.deepEqual(loadFee(undefined, undefined, 'toman'), { on: false, type: 'card', value: 0, auto: true });

console.log('bank fees: all good');
