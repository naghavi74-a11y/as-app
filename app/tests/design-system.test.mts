/**
 * 0.35.0 (Shahab): every page as if one designer made it. Sizes, corners and headings come from the parts in tokens.css.
 * Run: npx tsx tests/design-system.test.mts
 */
import { readdirSync, readFileSync } from 'node:fs';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got ?? '');
};
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
const files = (dir: string): string[] => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? files(`${dir}${x.name}/`) : [`${dir}${x.name}`]));
const css = read('../src/styles.css');
const tokens = read('../src/styles/tokens.css');
const tsx = files('../src/').filter((f) => f.endsWith('.tsx'));

// ---------------- the parts
for (const p of ['card-r', 'card-pad', 'tile-r', 'ctl-r', 'ctl-h', 'row-h', 'mark', 'mark-r', 'mark-sm', 'disc', 'icon-w']) ok(tokens.includes(`--${p}:`) && css.includes(`var(--${p})`), `--${p} exists and is used`);
// Dark is written twice (chosen by hand, chosen by the phone): what one has, the other needs too.
for (const p of ['track', 'thumb', 'on-red', 'on-mint', 'on-transfer']) ok((tokens.match(new RegExp(`--${p}:`, 'g')) ?? []).length === 3, `--${p} stands in light and in both dark sets`);

// ---------------- corners: only the thin bars of charts have a number of their own
const corners = [...css.matchAll(/border-radius: ([^;]+);/g)].map((m) => m[1]).filter((v) => /\d{1,3}px/.test(v) && [...v.matchAll(/(\d+)px/g)].some((m) => +m[1] > 4));
ok(!corners.length, 'every corner comes from tokens.css', corners);
ok(!/border-inline-start: [3-9]px/.test(css), 'no card with a coloured edge');

// ---------------- icons: one line weight, a few sizes
const own = tsx.filter((f) => !/(Lock|Logo|Mascot|Charts|Visuals)\.tsx$/.test(f) && /strokeWidth=\{/.test(read(f)));
ok(!own.length, 'no icon has a line weight of its own', own);

// ---------------- buttons and headings
ok(!/\.btn-(primary|ghost)[^{]*\{[^}]*box-shadow: (?!none)/.test(css.replace(/:focus-visible[^{]*\{[^}]*\}/g, '')), 'buttons are flat');
ok(tsx.every((f) => !/className="(op-grid is-compact )?coin-acts/.test(read(f))), 'things to start are Acts / ActBtn');
for (const s of ['Assets', 'AssetPage', 'Broker', 'Digital', 'People']) ok(read(`../src/screens/${s}.tsx`).includes('<Acts>'), `${s} starts things with Acts`);

console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
