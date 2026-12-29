/**
 * 0.29.0 (Shahab): Home says the same amounts as Assets, transactions in two lines, the heat map in more colours than red.
 * Run: npx tsx tests/look-29.test.mts
 */
import { readFileSync } from 'node:fs';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got ?? '');
};
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

// ---------------- one place works out what the user owns
const home = read('../src/screens/Home.tsx');
ok(/useAssetData\(\)/.test(home) && !/assetValue|digitalValue|assetRow/.test(home), 'Home takes its values from the Assets page and works out none itself');
ok(/t\('as\.total'\)/.test(home) && /money\(Math\.abs\(owned\.total\)\)/.test(home), 'the box on Home: the name and the amount on top of the Assets page');
ok(/<HomeAssets rows=\{owned\.assets\}/.test(home), 'so do the boxes of the assets');

// ---------------- the spending colours
const tokens = read('../src/styles/tokens.css');
const hex = (name: string) => [...tokens.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6})`, 'g'))].map((m) => m[1]);
const lum = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const steps = [1, 2, 3, 4, 5].map((i) => hex(`hot-${i}`));
const inks = [1, 2, 3, 4, 5].map((i) => hex(`hot-ink-${i}`));
ok([...steps, ...inks].every((s) => s.length === 1), 'one set of colours for both themes, so a phone and a computer never differ (0.32.0)');
const c = steps.map((s) => s[0]);
ok(c.slice(1).every((x, i) => lum(x) < lum(c[i]) && contrast(x, c[i]) >= 1.4), 'each step is clearly darker than the one before, so it reads without colours');
ok(c.every((x, i) => contrast(x, inks[i][0]) >= 4.3), "the day's number can be read on every colour", c.map((x, i) => contrast(x, inks[i][0]).toFixed(1)));
const reports = read('../src/screens/Reports.tsx');
ok(!/dayList|onPick=\{setDay\}/.test(reports), 'no list of transactions under the heat map');

ok(/CalendarHeat/.test(reports) && !/CalendarHeat|heat-/.test(read('../src/lib/report/screen.ts') + read('../src/screens/ReportCenter.tsx')) && !/kind: '(calendar|week|matrix)'/.test(read('../src/lib/report/screen.ts')), 'the heat map stands only in the Summary (0.32.0)');
ok(!/'analysis'/.test(reports), 'no Analysis tab');

// ---------------- a transaction
const row = read('../src/components/TxRow.tsx');
ok((row.match(/className="tx-line/g) ?? []).length === 2, 'two lines, never a third');

if (bad) process.exit(1);
console.log('\nAll good.');
