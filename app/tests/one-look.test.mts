/**
 * 0.28.0 (Shahab): one font, one layout, every category in every form, the last SMS on Home, cash only for exchanges and brokers.
 * Run: npx tsx tests/one-look.test.mts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { seedName } from '../src/data/categories.ts';
import type { Category, Entry, SmsRecord } from '../src/lib/db.ts';
import { linesFor } from '../src/lib/ledger.ts';
import { newSms } from '../src/lib/sms-group.ts';
import { catName, childrenOf } from '../src/lib/store.ts';
import { cats } from './fixture.mts';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got ?? '');
};
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
const files = (dir: string): string[] => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? files(`${dir}${x.name}/`) : [`${dir}${x.name}`]));
const src = files('../src/').filter((f) => /\.(tsx?|css)$/.test(f));

// ---------------- one font
const css = read('../src/styles.css');
ok(!/font-family:(?!\s*inherit)/.test(css), 'styles.css names no font of its own', css.match(/font-family:(?!\s*inherit)[^;]+/)?.[0]);
ok(src.every((f) => !/lalezar|monospace/i.test(read(f))), 'no second font in the code');

// ---------------- one layout
ok((css.match(/min-width: \d+px\)/g) ?? []).every((x) => x === 'min-width: 600px)'), 'no wide layout besides the column');
ok(!/[\d.]v(w|min|max)\b/.test(css.replace(/100vmax/g, '')), 'sizes come from the column, not from the window');
ok((css.match(/position: fixed;[^}]*/g) ?? []).every((x) => x.includes('var(--side)')), 'everything fixed stays inside the column');

// ---------------- the word "wallet" in Persian
const texts = src.filter((f) => /\/i18n[^/]*\.ts$/.test(f)).map(read).join('\n');
ok(!/کیف[\s\u200c]*پول/.test(texts), 'no old Persian word for wallet in the texts');

// ---------------- categories
const income = childrenOf(cats, 'investment', 'income').map((c) => c.id);
ok(income.includes('investment.sale'), 'profit of selling gold, FX or crypto is one of the investment incomes', income);
ok(!/notPickable|isAppCategory/.test(read('../src/components/Inputs.tsx')), 'the picker of the forms leaves nothing out');
const old = { id: 'refund.refund', parentId: 'refund', kind: 'income', fa: 'بازگشت وجه خرید', en: 'Purchase refunds', order: 0, archived: false, builtin: true } as Category;
ok(catName(old, 'en') === 'Purchase cancellation' && catName(old, 'fa') === 'لغو خرید', 'the new name also for data saved with the old one', catName(old, 'fa'));
ok(catName({ ...old, name: 'My refunds' }, 'fa') === 'My refunds', "the user's own name stays");
ok(cats.every((c) => seedName(c.id, 'fa') === c.fa && seedName(c.id, 'en') === c.en), 'every ready-made category has its name');

// ---------------- the new SMS on Home (0.32.0: only those without details)
const entry = (id: string, date: string, time: string, more: Partial<Entry> = {}): Entry => {
  const meta = { form: 'simple', amount: 1000, walletId: 'b1', categoryId: 'dining' } as const;
  return { id, kind: 'expense', date, time, meta, lines: linesFor('expense', meta), accts: [], createdAt: 1, updatedAt: 1, src: { kind: 'sms', id: 's' + id, act: 'todo' }, ...more } as Entry;
};
const part = (id: string, time: string) => ({ id, dir: 'out' as const, walletId: 'b1', amount: 5, date: '2026-12-20', time });
const list = [
  entry('a', '2026-12-18', '10:00'), entry('b', '2026-12-21', '09:00'), entry('typed', '2026-12-22', '10:00', { src: undefined }),
  entry('plan', '2026-12-19', '08:00', { src: { kind: 'plan', id: 'p', n: 1, sms: 'k' } }), entry('due', '2026-12-22', '08:00', { src: { kind: 'plan', id: 'p', n: 2 } }),
  entry('group', '2026-12-20', '12:00', { src: { kind: 'sms', id: 'g1', parts: [part('g1', '12:00'), part('g2', '12:05')] } }),
];
const review = { id: 'r', from: 'x', body: '', at: new Date(2026, 11, 21, 11, 30).getTime(), status: 'review', updatedAt: 1 } as SmsRecord;
const fresh = newSms(list, [review], 4);
ok(fresh.map((x) => x.key).join() === 'r,b sb,a sa', 'only SMS without details and those to check, the newest first', fresh.map((x) => x.key));
ok(fresh[0].review === review && fresh[0].when === '2026-12-21 11:30' && !fresh[0].amount, 'an SMS under review has the time it came');
ok(newSms(list, [review], 2).length === 2, 'never more than asked for');
const said = { ...list[0], src: { kind: 'sms', id: 'sa' } } as Entry;
ok(newSms([said, list[2], list[3], list[5]], [], 4).length === 0, 'its details recorded: gone from Home, and with nothing waiting there is nothing to show');
ok(/if \(!fresh\.length\) return null;/.test(read('../src/screens/Sms.tsx')), 'no card at all then');

// ---------------- Reports → Summary (0.32.0): the same card for in and out, never small boxes or a negative rate
const rep = read('../src/screens/Reports.tsx');
ok(!/className="tiles?"|balance-split|<Ring/.test(rep) && (rep.match(/<SumLines/g) ?? []).length === 2, 'the period and the debts are the lines of SumCard');
ok(!/SumCard|SumLines|periodTotals/.test(read('../src/screens/Transactions.tsx')) && /<MonthName/.test(read('../src/screens/Transactions.tsx')), 'Transactions: the month and its arrows, no sums (0.35.2)');
ok(/saved >= 0\s*\?[^\n]*rep\.savingsRate/.test(rep), 'a savings rate only when something was saved');

console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
