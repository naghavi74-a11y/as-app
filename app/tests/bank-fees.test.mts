// Default bank fees (Shahab's fee file, 17 Dec). Run: npx tsx tests/bank-fees.test.mts
import assert from 'node:assert/strict';
import { defaultFeeRials, defaultFeeShown, loadFee } from '../src/lib/bank-fees.ts';

const M = 1_000_000;
// Card-to-card: the lookup table of the file.
const card: [number, number][] = [
  [0, 7_200], [10_000, 7_200], [10 * M, 7_200], [10 * M + 1, 10_000], [20 * M, 10_000], [20 * M + 1, 12_800],
  [30 * M, 12_800], [40 * M, 15_600], [50 * M, 18_400], [60 * M, 21_200], [70 * M, 24_000], [80 * M, 26_800],
  [90 * M, 29_600], [90 * M + 1, 32_400], [100 * M, 32_400],
];
for (const [a, f] of card) assert.equal(defaultFeeRials('card', a), f, `card ${a}`);

// Paya: 0.01%, 2,400 – 30,000.
assert.equal(defaultFeeRials('paya', 1 * M), 2_400);
assert.equal(defaultFeeRials('paya', 24 * M), 2_400);
assert.equal(defaultFeeRials('paya', 100 * M), 10_000);
assert.equal(defaultFeeRials('paya', 300 * M), 30_000);
assert.equal(defaultFeeRials('paya', 1_000 * M), 30_000);

// Satna: 0.02%, no floor, at most 350,000.
assert.equal(defaultFeeRials('satna', 0), 0);
assert.equal(defaultFeeRials('satna', 500 * M), 100_000);
assert.equal(defaultFeeRials('satna', 1_750 * M), 350_000);
assert.equal(defaultFeeRials('satna', 5_000 * M), 350_000);
assert.equal(defaultFeeRials('satna', 123_456_789), 24_691);

// Pol: 0.02%, 5,000 – 100,000.
assert.equal(defaultFeeRials('pol', 1 * M), 5_000);
assert.equal(defaultFeeRials('pol', 100 * M), 20_000);
assert.equal(defaultFeeRials('pol', 500 * M), 100_000);
assert.equal(defaultFeeRials('pol', 900 * M), 100_000);

// Shown in Toman: whole numbers.
assert.equal(defaultFeeShown('card', 5 * M, 'toman'), 720);
assert.equal(defaultFeeShown('card', 5 * M, 'rial'), 7_200);
assert.equal(defaultFeeShown('satna', 123_456_789, 'toman'), 2_469);

// A saved fee opens as saved (not recalculated); an old entry without a type opens as card-to-card.
assert.deepEqual(loadFee(15_000, 'paya', 'toman'), { on: true, type: 'paya', value: 1_500, auto: false });
assert.deepEqual(loadFee(7_200, undefined, 'rial'), { on: true, type: 'card', value: 7_200, auto: false });
assert.deepEqual(loadFee(undefined, undefined, 'toman'), { on: false, type: 'card', value: 0, auto: true });

console.log('bank fees: all good');
