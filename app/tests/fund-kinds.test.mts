/**
 * 0.26.0 (Shahab): the official kind of every fund, what a symbol is, and the trading fee that follows from it (lib/tse-kind.ts,
 * data/funds.ts, data/shares.ts, lib/trade-fees.ts). Run: npx tsx tests/fund-kinds.test.mts
 */
import 'fake-indexeddb/auto';
import type { AssetInfo, Wallet } from '../src/lib/db.ts';

type Any = any;
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }, window: { isSecureContext: true, addEventListener() {}, dispatchEvent() {} } });
let fail = 0;
const ok = (v: unknown, name: string, info?: unknown) => { if (!v) fail++; console.log(v ? 'ok  ' : 'FAIL', name, v || info === undefined ? '' : JSON.stringify(info)); };

const { db } = await import('../src/lib/db.ts');
const K = await import('../src/lib/tse-kind.ts');
const A = await import('../src/lib/assets.ts');
const S = await import('../src/lib/same-asset.ts');
const F = await import('../src/lib/trade-fees.ts');
const { newSum, tradePlan } = await import('../src/lib/trade.ts');
const { FUNDS } = await import('../src/data/funds.ts');
const { SHARES } = await import('../src/data/shares.ts');
const { FUND_KINDS } = await import('../src/data/assets.ts');

// ---- the lists ----
const funds = Object.entries(FUNDS).flatMap(([kind, l]) => l.map(([symbol, name]) => ({ kind, symbol, name })));
const shares = Object.values(SHARES).flat();
ok(funds.length >= 388 && FUND_KINDS.every((k) => FUNDS[k].length), 'every traded fund, every official kind', funds.length);
const all = [...funds.map((f) => f.symbol), ...shares.map(([s]) => s)];
ok(new Set(all).size === all.length, 'a symbol is in one place only', all.filter((s, i) => all.indexOf(s) !== i));
ok([...funds, ...shares.map(([symbol, name]) => ({ symbol, name }))].every((x) => x.symbol && x.name && x.symbol === K.faLetters(x.symbol)), 'every line has a symbol (Persian letters) and a name');

// ---- the four Shahab named, and one of each kind ----
for (const [symbol, name, want] of [
  ['طلا', 'صندوق س. کالای پارسیان', 'commodity'], ['جهش', 'صندوق سهامی جهش فارابی-اهرمی', 'leveraged'], ['سافرون', 'صندوق س.کالای گنجینه زمین', 'commodity'], ['نهال', 'صندوق س.کالای نوویرا', 'commodity'],
  ['گنج', 'صندوق س. سیمای کاردان', 'commodity'], ['پارند', 'صندوق س. پارند پایدار سپهر', 'fixed'], ['ارمغان', 'ص سرمایه گذاری ارمغان ایرانیان', 'fixed'], ['دارا یکم', 'صندوق واسطه گری مالی یکم-سهام', 'sector'],
  ['شیلد', 'صندوق س مشترک پارس-مختلط', 'mixed'], ['ضمان', 'صندوق تضمین ا.سرمایه کاریزما-م', 'guaranteed'], ['کلید', '', 'estate'], ['صنم', '', 'fof'], ['آرام', '', 'index'], ['کمند', '', 'fixed'], ['آگاس', '', 'equity'],
  ['فولاد', '', 'stock'], ['فولادح', '', 'stock'], ['وصندوق', 'سرمایه گذاری صندوق بازنشستگی', 'stock'], ['چاپ', 'ص.چاپ وبسته بندی آسان قزوین', 'stock'],
  ['اخزا204', 'اسنادخزانه-م4بودجه02-051021', 'bond'], ['اراد130', 'مرابحه عام دولت130-ش.خ031110', 'bond'], ['تسه0310', 'امتیاز تسهیلات مسکن سال1403', 'bond'],
  ['ناشناس', '', undefined], ['xx', 'صندوق س. نامعلوم', undefined],
] as const) ok(K.tseKind({ symbol, name }) === want, `${symbol} = ${want}`, K.tseKind({ symbol, name }));

// ---- a fund that isn't in the list yet: its official name (as the exchange writes names) ----
for (const [name, want] of [
  ['صندوق س. اهرمی تازه-س', 'leveraged'], ['صندوق س صنایع تازه1-بخشی', 'sector'], ['صندوق س. شاخصی تازه-س', 'index'], ['صندوق س. تازه-د', 'fixed'], ['صندوق س تازه-ثابت', 'fixed'], ['صندوق س. تازه-م', 'mixed'],
  ['صندوق تضمین ا.س. تازه-م', 'guaranteed'], ['صندوق س.كالاي تازه', 'commodity'], ['ص.س.املاک ومستغلات تازه', 'estate'], ['ص.س.صندوق در صندوق تازه', 'fof'], ['صندوق س تازه-سهام', 'equity'], ['ص.س جسورانه تازه', 'venture'],
  ['صندوق س. خصوصی تازه', 'private'], ['صندوق س. پروژه تازه', 'project'], ['املاک و مستغلات تازه', undefined], ['شرکت سیمان تازه', 'stock'],
] as const) ok(K.kindByName('تازه', name) === want, `by name: ${name} = ${want}`, K.kindByName('تازه', name));

// ---- what older versions kept wrong ----
const asset = (symbol: string, group: AssetInfo['group'], sub?: Any, more: Partial<AssetInfo> = {}): AssetInfo => ({ group, ...(sub ? { sub } : {}), preset: 'custom', unit: group === 'stock' ? 'share' : 'unit', qty0: 10, src: { kind: 'tse', insCode: '', symbol }, ...more });
const wallet = (id: string, a: AssetInfo): Wallet => ({ id, type: 'asset', name: a.src.kind === 'tse' ? a.src.symbol : id, initialBalance: 1000, archived: false, order: 1, createdAt: 1, asset: a });
await db.open();
await db.wallets.bulkAdd([
  wallet('gold', asset('طلا', 'fund', 'fixed')), wallet('jump', asset('جهش', 'fund', 'fixed')), wallet('saffron', asset('سافرون', 'fund', 'equity')), wallet('sapling', asset('نهال', 'fund', 'equity', { fullName: 'صندوق س.كالاي نوويرا' })),
  wallet('typed', asset('عیار', 'stock')), wallet('right', asset('کمند', 'fund', 'fixed')), wallet('mine', asset('ناشناس', 'fund', 'commodity')), wallet('steel', asset('فولاد', 'stock')),
]);
ok(A.fundKind((await db.wallets.get('gold'))!) === 'commodity', 'shown right even before it is put right');
const changed = await S.unifyAssets();
const now = Object.fromEntries((await db.wallets.toArray()).map((w) => [w.id, w.asset!]));
ok(changed === 5 && now.gold.sub === 'commodity' && now.jump.sub === 'leveraged' && now.saffron.sub === 'commodity' && now.sapling.sub === 'commodity', 'saved kinds put right on start', { changed, now });
ok(now.typed.group === 'fund' && now.typed.sub === 'commodity' && now.typed.unit === 'unit' && now.typed.qty0 === 10, 'a fund kept as a share becomes a fund, its quantity stays');
ok(now.right.sub === 'fixed' && now.mine.sub === 'commodity' && now.steel.group === 'stock' && !now.steel.sub, 'right ones, and what the user said of an unknown one, stay');
ok((await S.unifyAssets()) === 0, 'nothing left to do the second time');
const newer = asset('طلا', 'fund', 'mixed', { listed: '2099-01-01' });
ok(K.rightKind(newer) === newer, 'what a newer version put right isn’t undone (two devices would go on for ever)');

// ---- the fee follows ----
const DAY = '2026-12-26';
const broker = { id: 'b', type: 'broker', name: 'B' } as Wallet;
const fee = (a: AssetInfo, side: 'buy' | 'sell' = 'buy', last?: string) => tradePlan(newSum(), 1, 100_000_000, 'rial', { side, date: DAY, asset: a, venue: broker, last });
for (const [symbol, kind, buy, sell] of [
  ['طلا', 'gold', 120_000, 120_000], ['نهال', 'gold', 120_000, 120_000], ['جهش', 'equity', 232_000, 237_500], ['دارا یکم', 'equity', 232_000, 237_500], ['آرام', 'equity', 232_000, 237_500], ['کمند', 'fixed', 37_500, 37_500],
  ['شیلد', 'mixed', 121_500, 132_250], ['ضمان', 'mixed', 121_500, 132_250], ['کلید', 'estate', 36_250, 36_250], ['صنم', 'fof', 113_500, 113_500], ['رویش', 'private', 217_000, 217_000], ['فولاد', 'tse', 371_200, 880_000], ['وپاسار', 'tse', 371_200, 880_000],
] as const) {
  // Saved as the wrong kind on purpose: the fee must not depend on it.
  const a = asset(symbol, 'fund', 'fixed');
  const [b, s] = [fee(a), fee(a, 'sell')];
  ok(b.kind === kind && b.fee === buy && s.fee === sell, `${symbol}: fee of ${kind}`, [b.kind, b.fee, s.fee]);
}
const otc = SHARES.otc[0][0];
ok(fee(asset(otc, 'stock')).kind === 'otc' && fee(asset(otc, 'stock')).fee === 363_200, `${otc}: Farabourse, without asking its site`);
ok(fee(asset('ناشناس', 'stock', undefined, { market: 'otc' })).kind === 'otc', 'the market the exchange’s search gave');
ok(fee(asset('طلا', 'fund', 'fixed'), 'buy', 'fixed').kind === 'gold', 'a wrong fee of the last trade isn’t repeated');
ok(fee(asset('ناشناس', 'stock'), 'buy', 'otc').kind === 'otc', 'an unknown symbol: the user’s last pick');
ok(tradePlan({ ...newSum(), kind: 'bond' }, 1, 1e8, 'rial', { side: 'buy', date: DAY, asset: asset('طلا', 'fund'), venue: broker }).kind === 'bond', 'what the user picks in the form wins');
ok(fee(asset('تسه0310', 'bond')).kind === 'housing' && fee(asset('ضفلا1', 'stock', undefined, { fullName: 'اختیارخ فولاد-3000-1405/10/01' })).kind === 'option' && fee(asset('شمش1', 'stock', undefined, { fullName: 'گواهی سپرده شمش طلا' })).kind === 'bullion', 'housing facility, option, gold bar certificate');
ok(F.tradeRate('fof', 'buy', '2025-06-01') === 0.05675 && F.tradeRate('private', 'buy', '2025-06-01') === 0.1085, 'the old rates for older trades');
ok(A.knownTse('جهش')[0]?.symbol === 'جهش' && A.knownTse('زعفران').some((x) => x.symbol === 'سافرون'), 'search without the exchange’s site: by symbol and by name');

console.log(fail ? `\n${fail} FAILED` : '\nall fund tests passed');
process.exit(fail ? 1 : 0);
