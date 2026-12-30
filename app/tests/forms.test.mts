/** 0.15.0 (Ali): every form says what is missing; the lender of a loan is a bank or a name, never a new person. */
import { readdirSync, readFileSync } from 'node:fs';
import { bankNamed, lenderName, namedByLender, planName } from '../src/lib/due-text.ts';
import { translate, type Key } from '../src/lib/i18n.ts';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got ?? '');
};

// ---------------- the lender
const people = new Map([['p1', { id: 'p1', name: 'بانک ملت', role: 'lender' as const, archived: false, createdAt: 1 }]]);
ok(lenderName({ bank: 'melli' }, { people, lang: 'en' }).includes('Melli'), 'a bank by its code');
ok(lenderName({ lender: 'صندوق خانوادگی' }, { people, lang: 'fa' }) === 'صندوق خانوادگی', 'another lender by name');
ok(lenderName({ personId: 'p1' }, { people, lang: 'fa' }) === 'بانک ملت', 'a loan saved before 0.15.0 keeps its lender name');
ok(lenderName({}, { people, lang: 'fa' }) === '', 'not said: nothing');
ok(bankNamed('بانک ملت') === 'mellat' && bankNamed('بانك ملي ايران') === 'melli' && bankNamed('Bank Mellat') === 'mellat', 'an old lender that is a bank is found', [bankNamed('بانک ملت'), bankNamed('بانك ملي ايران')]);
ok(bankNamed('صندوق ملت') === undefined && bankNamed('علی') === undefined && bankNamed('بانک') === undefined && bankNamed('') === undefined, 'other names stay names');

// ---------------- 0.18.5: a loan without a name is named after its bank
ok(planName('', { bank: 'saderat' }, 'fa') === 'بانک صادرات' && planName('  ', { bank: 'saderat' }, 'en') === lenderName({ bank: 'saderat' }, { people, lang: 'en' }), 'no name: the name of the bank', planName('', { bank: 'saderat' }, 'fa'));
ok(planName(' وام ازدواج ', { bank: 'mellat' }, 'fa') === 'وام ازدواج', 'a typed name stays');
ok(planName('', { lender: 'صندوق خانوادگی' }, 'fa') === 'صندوق خانوادگی' && planName('', {}, 'fa') === '', 'another lender by its name; nothing known: nothing');
ok(namedByLender({ name: planName('', { bank: 'saderat' }, 'en'), bank: 'saderat' }) && namedByLender({ name: 'بانک صادرات', bank: 'saderat' }), 'a filled-in name is known in both languages');
ok(!namedByLender({ name: 'وام ازدواج', bank: 'mellat' }) && !namedByLender({ name: 'بانک صادرات', bank: 'mellat' }) && !namedByLender({ name: '', bank: 'mellat' }), 'a typed name is not taken for it');

// ---------------- 0.18.5: scrolling never waits for the app
ok(!/passive:\s*false/.test(readFileSync('src/main.tsx', 'utf8').replace(/\/\/.*$/gm, '').replace(/'gesture\w+'[^\n]*/g, '')), 'no touch listener on the page that can hold a swipe back');

// ---------------- the rule in every screen: a Save button is never switched off because something is missing
const files = ['src/components', 'src/screens'].flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.tsx') && f !== 'Form.tsx').map((f) => `${d}/${f}`));
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/<button[^>]*?className=(?:"|\{')btn-primary[\s\S]*?>/g)) {
    const off = m[0].match(/disabled=\{([^}]*)\}/)?.[1];
    // '!all' = Settle on a person's page: it saves no form, and an even account has nothing to settle.
    ok(!off || /^(busy|login\.busy|bio === 'wait'|!all)$/.test(off), `${f}: Save is never off (${off ?? 'always on'})`, off);
  }
  // Lock.tsx: the PIN pad shows its own message.
  ok(!/\bsetError\(/.test(src) || f.endsWith('Lock.tsx'), `${f}: errors go through useForm`);
  // Every message a form can give has a place on the screen.
  const shown = new Set([...src.matchAll(/err\??\.?\((?:r\.id \+ )?'([^']+)'\)/g)].map((m) => m[1]));
  for (const m of src.matchAll(/\bneed\([\s\S]*?, (?:r\.id \+ )?'([\w.]+)', t?\(?/g)) {
    const at = m[1];
    // 'balance' and 'bank' (SMS without an account) speak about the whole form: only the line above Save.
    const viaAssetField = ['asset', 'at', 'qty', '.ref', '.at', '.qty'].includes(at) && /err=\{/.test(src);
    ok(shown.has(at) || viaAssetField || at === 'balance' || (at === 'bank' && f.endsWith('Sms.tsx')), `${f}: '${at}' is shown at its field`);
  }
}
// ---------------- both languages, no blame
for (const k of ['form.more', 'form.cantSave', 'form.full', 'form.balance', 'due.needInst'] as Key[]) ok(translate('fa', k) && translate('en', k) && translate('fa', k) !== translate('en', k), `${k} in both languages`);

console.log(bad ? `${bad} FAILED` : 'all form tests passed');
process.exit(bad ? 1 : 0);
