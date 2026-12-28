/**
 * 0.30.0 (Shahab): the Getting started guide (at least 7 slides, real button names, both languages) and "Update" from Myket.
 * Run: npx tsx tests/guide.test.mts
 */
import { readFileSync } from 'node:fs';
import { GUIDE_EN, GUIDE_FA } from '../src/lib/i18n-guide.ts';
import { translate, type Key } from '../src/lib/i18n.ts';
import { MYKET_PAGE, myketLinks } from '../src/lib/update.ts';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got ?? '');
};

// ---------------- the guide
const src = readFileSync(new URL('../src/components/Guide.tsx', import.meta.url), 'utf8');
const shown = [...src.matchAll(/\bid: '(\w+)', steps/g)].map((m) => m[1]);
const written = Object.keys(GUIDE_FA).flatMap((k) => k.match(/^guide\.(\w+)\.title$/)?.[1] ?? []);
ok(shown.length >= 7, 'at least 7 slides', shown);
ok(shown.join() === written.join(), 'every slide has its texts, every text its slide', [shown, written]);
for (const lang of ['fa', 'en'] as const) {
  const texts = Object.entries(lang === 'fa' ? GUIDE_FA : GUIDE_EN).filter(([k]) => /^guide\.\w+\.\w+$/.test(k));
  const names = texts.flatMap(([, x]) => [...x.matchAll(/\{([\w.]+)\}/g)].map((m) => m[1]));
  const lost = names.filter((k) => !translate(lang, k as Key) || translate(lang, k as Key) === k);
  ok(names.length > 10 && !lost.length, `${lang}: every button and page named in the guide exists`, lost);
}

// ---------------- Myket
ok(myketLinks('https://myket.ir/app/ir.asapp.money').join() === 'myket://details?id=ir.asapp.money,https://myket.ir/app/ir.asapp.money', 'the Myket app first, then its web page');
ok(myketLinks('https://myket.ir/app/ir.asapp.money?lang=fa')[0] === 'myket://details?id=ir.asapp.money', 'an address with more behind it');
ok(!myketLinks('').length && !myketLinks('https://myket.ir/').length && !myketLinks('https://example.com/app/ir.asapp.money').length, 'no page, or another site: nothing to open');
ok(!MYKET_PAGE || myketLinks(MYKET_PAGE).length === 2, 'the page filled in is an app page on Myket', MYKET_PAGE);

console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
