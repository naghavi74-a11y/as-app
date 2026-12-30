/**
 * 0.38.0 (Shahab): the Security and backup page has one "Log out", and every logo comes from Shahab's set (docs/brand/logo).
 * Run: npx tsx tests/security-logos.test.mts
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got ?? '');
};
const at = (f: string) => new URL(f, import.meta.url);
const read = (f: string) => readFileSync(at(f), 'utf8');
const page = read('../src/screens/Security.tsx');

// ---------------- one way out
ok((page.match(/setOut\(true\)/g) ?? []).length === 1 && !/onClick=\{disconnectDrive\}/.test(page), 'one "Log out" on the page');
ok(/await logout\(erase\);\s+disconnectDrive\(\)/.test(page), 'it leaves the account and Google Drive');
ok(!/className="card/.test(page) && !/lock-card/.test(page), 'groups of rows, no lists inside cards');

// ---------------- every logo is one of the set
const same = (a: string, b: string) => readFileSync(at(a)).equals(readFileSync(at(b)));
const KIT = '../../docs/brand/logo/';
for (const [f, from] of Object.entries({
  'brand/tile.svg': '3-app-icon/app-icon.svg', 'icon.svg': '3-app-icon/app-icon.svg', 'brand/tab-icon.svg': '4-web/favicon.svg', 'favicon.ico': '4-web/favicon.ico',
  'brand/name-on-dark.svg': '1-logo/horizontal-on-dark.svg',
  'apple-touch-icon.png': '4-web/apple-touch-icon-180.png', 'icon-192.png': '4-web/web-app-192.png', 'icon-512.png': '4-web/web-app-512.png',
})) ok(same(`../public/${f}`, KIT + from), `${f} is ${from}`);
ok(!/Logo/.test(read('../src/screens/More.tsx')), 'More, About shows the name as text, no logo (Shahab)');
const html = read('../index.html');
const shapes = [...read(`${KIT}1-logo/logo-on-dark.svg`).matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
ok(shapes.length === 5 && shapes.every((d) => html.includes(d)), 'the start-up motion draws the same shapes');

// ---------------- the start-up ground is one colour everywhere, or the logo jumps
const NIGHT = '071A2B';
const RES = '../android/app/src/main/res/';
for (const f of ['../index.html', '../public/manifest.webmanifest', `${RES}values/styles.xml`, '../android/app/src/main/java/ir/asapp/money/MainActivity.java', '../../docs/brand/make_brand.py']) ok(read(f).toUpperCase().includes(NIGHT), `${f.split('/').pop()} has the start-up ground`);

// ---------------- nothing of the old logo is left, nothing points to a file that isn't there
const files = (dir: string): string[] => readdirSync(at(dir), { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? files(`${dir}${x.name}/`) : [`${dir}${x.name}`]));
const texts = ['../index.html', ...files('../public/').filter((f) => /\.(html|webmanifest|svg)$/.test(f)), ...files('../src/').filter((f) => /\.(tsx?|css)$/.test(f)), ...files(RES).filter((f) => f.endsWith('.xml'))];
const old = texts.filter((f) => /00f2ec|00020b/i.test(read(f)));
ok(!old.length, 'no colour of the old logo is left', old);
const missing = [...(html + read('../public/manifest.webmanifest')).matchAll(/(?:%BASE_URL%|"src": "|trawealth\.ir\/)([\w/.-]+\.(?:svg|png|ico|jpg))/g)].map((m) => m[1]).filter((f) => !existsSync(at(`../public/${f}`)));
ok(!missing.length, 'every icon that is named exists', missing);
for (const m of files(`${RES}mipmap-anydpi-v26/`).flatMap((f) => [...read(f).matchAll(/@drawable\/(\w+)/g)].map((x) => x[1]))) ok(existsSync(at(`${RES}drawable/${m}.xml`)) || existsSync(at(`${RES}drawable-v24/${m}.xml`)), `Android's ${m} exists`);

console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
