/**
 * 0.34.0 (Shahab): when the app asks for notifications, the login code from its SMS, cheques not confirmed in Sayad, colours of the categories,
 * no calendar export.
 * Run: npx tsx tests/look-34.test.mts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { ASK_AGAIN_DAYS, ASK_AFTER_DAYS, timeToAsk } from '../src/lib/notify-ask';
import { codeDigits, codeInSms } from '../src/lib/otp';
import { unregistered } from '../src/lib/due';
import { catColor } from '../src/lib/cat-color';
import type { Category, Cheque } from '../src/lib/db';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got ?? '');
};
const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 29);

// ---------------- the question for notifications
ok(!timeToAsk(now, 0, null), 'not before the first steps are done');
ok(!timeToAsk(now, now - (ASK_AFTER_DAYS * DAY - 1), null) && timeToAsk(now, now - ASK_AFTER_DAYS * DAY, null), 'three days after them');
ok(!timeToAsk(now, 1, { n: 1, at: now - 10 * DAY }) && timeToAsk(now, 1, { n: 1, at: now - ASK_AGAIN_DAYS * DAY }), 'after "Later": once more, a month later');
ok(!timeToAsk(now, 1, { n: 2, at: 0 }), 'never a third time');

// ---------------- the login code in an SMS
ok(codeInSms('کد ورود به تراولث\nکد: 48213\ntrawealth.ir') === '48213', 'our SMS');
ok(codeInSms('کد ورود TraWealth: ۴۸۲۱۳\n@trawealth.ir #48213') === '48213', 'Persian digits');
ok(codeInSms('رمز ورود بانک: 48213') === null, 'the code of another service is never taken');
ok(codeInSms('trawealth 0912123456') === null, 'five digits inside a longer number are not a code');
ok(codeDigits(' ۱۲-٣4 5') === '12345', 'any digits');

// ---------------- cheques
const ch = (x: Partial<Cheque>) => ({ id: 'x', dir: 'out', amount: 1, due: '2026-12-29', status: 'waiting', createdAt: 1, ...x }) as Cheque;
ok(unregistered(ch({})) && !unregistered(ch({ registered: true })), 'waiting without the Sayad tick = yellow');
ok(!unregistered(ch({ status: 'cleared' })) && !unregistered(ch({ status: 'bounced' })), 'a cleared one is done, a returned one stays red');

// ---------------- categories
const cat = (id: string, order: number, parentId?: string) => ({ id, name: id, kind: 'expense', icon: 'Tag', order, parentId }) as Category;
const cats = [...Array.from({ length: 12 }, (_, i) => cat(`c${i}`, i)), cat('sub', 0, 'c3')];
ok(new Set(cats.slice(0, 10).map((c) => catColor(cats, c.id))).size === 10, 'ten colours', cats.map((c) => catColor(cats, c.id)));
ok(catColor(cats, 'sub') === catColor(cats, 'c3'), 'a sub-category has the colour of its category');

// ---------------- Upcoming has its add buttons only until something is entered (0.35.0)
const dueTsx = readFileSync(new URL('../src/screens/Due.tsx', import.meta.url), 'utf8');
const upcoming = dueTsx.slice(dueTsx.indexOf('function Upcoming('), dueTsx.indexOf('function RecurringList('));
ok(upcoming.split('<ActBar').length === 2 && /if \(empty\) \{\s*return \(\s*<>\s*<ActBar three>/.test(upcoming), 'the three boxes stand only on the empty Upcoming tab');

// ---------------- no calendar export anywhere
const files = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(new URL(`${f.name}/`, dir)) : /\.tsx?$/.test(f.name) ? [new URL(f.name, dir)] : []));
const left = files(new URL('../src/', import.meta.url)).filter((f) => /VCALENDAR|text\/calendar|buildIcs|addCalendar/.test(readFileSync(f, 'utf8')));
ok(!left.length, 'nothing is added to a calendar', left.map(String));

console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
