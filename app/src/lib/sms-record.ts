/**
 * Part 4 "Bank SMS": turns a read SMS (sms.ts) into an entry.
 *
 * Shahab's rule (2026-12-15): the transaction is recorded straight away; the user adds the details afterwards.
 * - Money out → an expense, money in → an income, both under the hidden category "Not sorted yet" and marked
 *   `src.act = 'todo'` until the user opens it and picks a real category (TxSheet clears the mark).
 * - Money sent to a card of another of the user's own accounts → a transfer between the two (no details needed).
 *   If that account's "money in" SMS was recorded first, it is folded into the transfer; if it comes later, it
 *   is skipped as already recorded.
 * - The same SMS twice is skipped (fingerprint in `src.id`).
 * - Account: by account number, card digits, or the only account of that bank; otherwise the user picks one,
 *   and the account number / card digits are remembered on that account (`Wallet.smsKeys`).
 */
import { db, type Category, type Entry, type Plan, type Wallet } from './db';
import { addDaysISO, todayISO } from './jalali';
import { sortKey } from './ledger';
import { daysBetween, instalmentFee, openPlan, paidBills, payInstalment, planStatus, rowAmount, SMS_WEEK } from './due';
import { saveEntry } from './store';
import { fitsMask, shebaHasAccount, smsKey, type ParsedSms } from './sms';
import { bankByCode } from '../data/banks';

export const UNSORTED = { expense: 'unsorted.expense', income: 'unsorted.income' } as const;

/** The two hidden "Not sorted yet" categories (made the first time an SMS is recorded). */
export async function ensureUnsorted() {
  const add: Category[] = [];
  if (!(await db.categories.get(UNSORTED.expense)))
    add.push({ id: UNSORTED.expense, parentId: null, kind: 'expense', fa: 'دسته‌بندی‌نشده', en: 'Not sorted yet', icon: 'Inbox', order: 9999, archived: true, builtin: true });
  if (!(await db.categories.get(UNSORTED.income)))
    add.push({ id: UNSORTED.income, parentId: null, kind: 'income', fa: 'دسته‌بندی‌نشده', en: 'Not sorted yet', icon: 'Inbox', order: 9999, archived: true, builtin: true });
  if (add.length) await db.categories.bulkPut(add);
}

const digits = (s?: string) => (s ?? '').replace(/\D/g, '');

/**
 * The user's account an SMS belongs to, or undefined when it can't be told (the user picks). 0.11.0: by points —
 * the account number (full, or with hidden digits), the Sheba, the card (full, masked or its last 4 digits), what
 * earlier SMS taught the account (`smsKeys`), and the bank; the best account wins only when it is clearly the best.
 */
export function matchWallet(p: ParsedSms, wallets: Wallet[]): Wallet | undefined {
  const banks = wallets.filter((w) => w.type === 'bank' && !w.archived);
  const fam = (code?: string) => (code ? bankByCode(code)?.parent ?? bankByCode(code)?.code ?? code : undefined);
  const scored = banks.map((w) => {
    let pts = 0;
    const acc = digits(w.accountNumber);
    const keys = w.smsKeys ?? [];
    const sh = (w.sheba ?? '').replace(/\s/g, '').toUpperCase();
    if (p.account) {
      // The account number in the SMS: the saved account number, or the one inside the saved Sheba (0.11.2).
      if (acc === p.account || keys.includes('a:' + p.account) || (!acc && shebaHasAccount(sh, p.account))) pts += 100;
      else if (acc && acc !== p.account) pts -= 100; // a different account number: not this one
      else if (sh) pts -= 60;
    }
    if (p.accountMask) {
      if (keys.includes('m:' + p.accountMask)) pts += 90;
      else if ((acc && fitsMask(p.accountMask, acc)) || (!acc && shebaHasAccount(sh, p.accountMask))) pts += 70;
      else if (acc || sh) pts -= 60;
    }
    if (p.sheba) {
      // The Sheba in the SMS (full or with hidden digits): the saved Sheba, or the account number inside it.
      if (sh === p.sheba || keys.includes('s:' + p.sheba) || (sh && fitsMask(p.sheba.slice(2), sh.slice(2)))) pts += 100;
      else if (!sh && acc && shebaHasAccount(p.sheba, acc)) pts += 90;
      else if (sh || acc) pts -= 60;
    }
    const card = digits(w.cardNumber);
    if (p.cardMask && card && fitsMask(p.cardMask, card)) pts += /^\d{16}$/.test(p.cardMask) ? 100 : 60;
    else if (p.cardTail && (card.endsWith(p.cardTail) || w.cardLast4 === p.cardTail || keys.includes('c:' + p.cardTail))) pts += 50;
    else if (p.cardTail && (card || w.cardLast4)) pts -= 40;
    if (p.bank && w.bankCode) {
      if (w.bankCode === p.bank) pts += 30;
      else if (fam(w.bankCode) === fam(p.bank)) pts += 15;
      else pts -= 80;
    }
    return { w, pts };
  });
  scored.sort((a, b) => b.pts - a.pts);
  const [best, next] = scored;
  if (!best || best.pts < 30) return undefined;
  if (next && next.pts === best.pts) return undefined;
  if (best.pts >= 45) return best.w;
  // Bank name alone (no number in the SMS): only the user's only account of that bank (or of its family).
  const exact = scored.filter((x) => x.pts >= 30 && x.w.bankCode === p.bank);
  if (exact.length === 1) return exact[0].w;
  const family = scored.filter((x) => x.pts >= 15);
  return !exact.length && family.length === 1 ? family[0].w : undefined;
}

/**
 * The account of an SMS from a number the user linked (0.16.0): one of the linked accounts only. The number says the bank,
 * so the bank's name in the text (often the other side's) does not count. One linked account: that one, unless the SMS
 * names another account number than the one known for it; several: the one its numbers fit, else the user picks.
 */
export function accountFor(p: ParsedSms, linked: Wallet[]): Wallet | undefined {
  const hit = matchWallet({ ...p, bank: undefined }, linked);
  if (hit) return hit;
  if (linked.length !== 1) return undefined;
  const [w] = linked;
  const clash = (mine: string | undefined, theirs: string | undefined) => !!mine && !!theirs && mine.length === theirs.length && mine !== theirs;
  const keys = w.smsKeys ?? [];
  const learned = (k: string) => keys.filter((x) => x.startsWith(k + ':')).map((x) => x.slice(2));
  // Its own number is known and the SMS has a different one: another account of the same bank.
  if (p.account && (clash(digits(w.accountNumber), p.account) || (learned('a').length > 0 && !learned('a').includes(p.account) && learned('a').some((x) => clash(x, p.account))))) return undefined;
  if (p.sheba && !p.sheba.includes('*') && clash((w.sheba ?? '').replace(/\s/g, '').toUpperCase(), p.sheba)) return undefined;
  if (p.cardTail && !p.account && digits(w.cardNumber) && !digits(w.cardNumber).endsWith(p.cardTail) && !learned('c').includes(p.cardTail)) return undefined;
  return w;
}

/** Another of the user's own accounts on the other side of the SMS (money between their own accounts). */
export function otherOwnWallet(p: ParsedSms, wallets: Wallet[], self: Wallet): Wallet | undefined {
  const others = wallets.filter((w) => w.id !== self.id && !w.archived && w.type === 'bank');
  return others.find((w) => {
    const card = digits(w.cardNumber);
    const acc = digits(w.accountNumber);
    const sh = (w.sheba ?? '').replace(/\s/g, '').toUpperCase();
    return (
      (p.destCard && card === p.destCard) ||
      (p.destCardMask && card && fitsMask(p.destCardMask, card)) ||
      (p.destAccount && acc && fitsMask(p.destAccount, acc)) ||
      (p.destAccount && sh && shebaHasAccount(sh, p.destAccount)) ||
      (p.destSheba && sh && fitsMask(p.destSheba.slice(2), sh.slice(2))) ||
      (p.destSheba && acc && shebaHasAccount(p.destSheba, acc))
    );
  });
}

export type SmsResult =
  | { status: 'saved'; id: string; kind: 'expense' | 'income' | 'transfer'; walletId: string; toWalletId?: string; balanceDiff?: number }
  | { status: 'duplicate'; id?: string }
  | { status: 'needWallet' };

const nowHM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const near = (a: string, b: string) => a >= addDaysISO(b, -1) && a <= addDaysISO(b, 1);

/** Records one read SMS. `walletId` = the account the user picked (when it couldn't be told), or the one linked to its number (0.16.0). */
export async function recordSms(p: ParsedSms, walletId?: string): Promise<SmsResult> {
  await ensureUnsorted();
  const key = smsKey(p.raw);
  const entries = await db.entries.toArray();
  const dup = entries.find((e) => (e.src?.kind === 'sms' && e.src.id === key) || e.src?.sms === key || !!e.src?.parts?.some((x) => x.id === key));
  if (dup) return { status: 'duplicate', id: dup.id };

  const wallets = await db.wallets.toArray();
  let wallet = walletId ? wallets.find((w) => w.id === walletId) : matchWallet(p, wallets);
  if (!wallet) return { status: 'needWallet' };
  if (walletId) {
    // Remember what pointed to this account, so the next SMS goes there by itself.
    const keys = new Set(wallet.smsKeys ?? []);
    if (p.account) keys.add('a:' + p.account);
    else if (p.accountMask) keys.add('m:' + p.accountMask);
    else if (p.sheba) keys.add('s:' + p.sheba);
    else if (p.cardTail) keys.add('c:' + p.cardTail);
    if (keys.size !== (wallet.smsKeys ?? []).length) {
      await db.wallets.update(wallet.id, { smsKeys: [...keys] });
      wallet = { ...wallet, smsKeys: [...keys] };
    }
  }

  const date = p.date ?? todayISO();
  const time = p.time ?? nowHM();
  const src = { kind: 'sms' as const, id: key, text: p.raw };
  const other = otherOwnWallet(p, wallets, wallet);
  // What the SMS says: the shop / person / label as the note, and the bank fee (0.11.0).
  const note = p.note?.slice(0, 80);
  const fee = p.dir === 'out' && p.fee ? { fee: p.fee, feeType: p.transferType ?? 'card' } : {};

  let res: { id: string };
  let kind: 'expense' | 'income' | 'transfer';
  if (other && p.dir === 'in') {
    // Money from another of the user's own accounts (this SMS is the "money in" one). Its "money out" SMS may
    // already be here as an expense waiting for details: fold it in; or as the transfer itself: skip.
    const sameTransfer = entries.find((e) => e.kind === 'transfer' && e.meta.form === 'simple' && e.meta.walletId === other.id && e.meta.toWalletId === wallet!.id && e.meta.amount === p.amount && e.src?.kind === 'sms' && near(e.date, date));
    if (sameTransfer) return { status: 'duplicate', id: sameTransfer.id };
    const outgoing = entries.find((e) => e.kind === 'expense' && e.src?.kind === 'sms' && e.src.act === 'todo' && e.meta.form === 'simple' && e.meta.walletId === other.id && e.meta.amount === p.amount && near(e.date, date));
    if (outgoing) await db.entries.delete(outgoing.id);
    kind = 'transfer';
    const of = outgoing?.meta.form === 'simple' && outgoing.meta.fee ? { fee: outgoing.meta.fee, feeType: outgoing.meta.feeType } : {};
    res = await saveEntry({ kind, date, time, note, meta: { form: 'simple', amount: p.amount, walletId: other.id, toWalletId: wallet.id, ...of }, src });
  } else if (other) {
    // Money to another of the user's own accounts. Its "money in" SMS may already be here as an income: fold it in.
    const sameTransfer = entries.find((e) => e.kind === 'transfer' && e.meta.form === 'simple' && e.meta.walletId === wallet!.id && e.meta.toWalletId === other.id && e.meta.amount === p.amount && e.src?.kind === 'sms' && near(e.date, date));
    if (sameTransfer) return { status: 'duplicate', id: sameTransfer.id };
    const incoming = entries.find((e) => e.kind === 'income' && e.src?.kind === 'sms' && e.src.act === 'todo' && e.meta.form === 'simple' && e.meta.walletId === other.id && e.meta.amount === p.amount && near(e.date, date));
    if (incoming) await db.entries.delete(incoming.id);
    kind = 'transfer';
    res = await saveEntry({ kind, date, time, note, meta: { form: 'simple', amount: p.amount, walletId: wallet.id, toWalletId: other.id, ...fee }, src });
  } else {
    if (p.dir === 'in') {
      // Already recorded as a transfer from another of the user's accounts (that account's SMS came first).
      const transfer = entries.find((e) => e.kind === 'transfer' && e.meta.form === 'simple' && e.meta.toWalletId === wallet!.id && e.meta.amount === p.amount && e.src?.kind === 'sms' && near(e.date, date));
      if (transfer) return { status: 'duplicate', id: transfer.id };
    }
    // A loan's money arriving, or one of its instalments / fees leaving: the plan's own entry, never a second one.
    const linked = await linkToPlan(p, wallet, date, time, key, entries);
    if (linked) return linked;
    kind = p.dir === 'out' ? 'expense' : 'income';
    res = await saveEntry({ kind, date, time, note, meta: { form: 'simple', amount: p.amount, walletId: wallet.id, categoryId: UNSORTED[kind], ...(kind === 'expense' ? fee : {}) }, src: { ...src, act: 'todo' } });
  }

  let balanceDiff: number | undefined;
  if (p.balance !== undefined) {
    // The account's balance in TraWealth right after this SMS's moment, against what the bank says.
    const upTo = `${date} ${time} ~`;
    const after = await db.entries.where('accts').equals('w:' + wallet.id).toArray();
    const sum = after.filter((e) => sortKey(e) <= upTo).reduce((s, e) => s + e.lines.reduce((t, l) => (l.a === 'w:' + wallet!.id ? t + l.dr - l.cr : t), 0), 0);
    const diff = (wallet.initialBalance || 0) + sum - p.balance;
    if (diff) balanceDiff = diff;
  }
  return { status: 'saved', id: res.id, kind, walletId: wallet.id, toWalletId: other?.id, balanceDiff };
}

const within = (a: string, b: string, days: number) => a >= addDaysISO(b, -days) && a <= addDaysISO(b, days);

/**
 * 0.8.3 (Shahab: "the same transaction must not be counted twice"): a bank SMS for a loan plan's money.
 * - Money out = an instalment due within a week with the same amount → recorded as that instalment's payment (once);
 *   if the instalment (or a fee / down payment) is already recorded, the SMS is only linked to it.
 *   0.19.0 (Shahab): a plan has no account for its instalments, so this happens by itself only for the account the plan
 *   knows (where a loan came in; an older plan's own account). Any other account: `smsMatches()` offers the instalment and the
 *   user says yes with one tap. One recorded by itself on its due date (until 0.18.5): the SMS corrects its account and date.
 * - Money in = the loan's amount near its receipt date → the loan's receipt (recorded now if it was waiting).
 * Returns null when the SMS is not about a plan.
 */
async function linkToPlan(p: ParsedSms, wallet: Wallet, date: string, time: string, key: string, entries: Entry[]): Promise<SmsResult | null> {
  const plans = await db.plans.toArray();
  if (!plans.length) return null;
  const link = async (e: Entry): Promise<SmsResult> => {
    await db.entries.update(e.id, { src: { ...e.src!, sms: key } });
    return { status: 'duplicate', id: e.id };
  };
  const mine = entries.filter((e) => e.src?.kind === 'plan' && !e.src.sms && e.meta.form === 'simple' && e.meta.walletId === wallet.id && within(e.date, date, SMS_WEEK));
  const planEntries = mine.filter((e) => e.meta.form === 'simple' && Math.abs(e.meta.amount - p.amount) < 10);
  if (p.dir === 'out') {
    // Every instalment this could be: the exact amount, the plan's own account and the nearest due date first.
    const found: { far: number; plan: Plan; n: number; due: string; fee: number; done?: Entry }[] = [];
    for (const plan of plans) {
      const st = planStatus(plan, entries);
      for (const r of plan.rows) {
        const done = st.paid.get(r.n);
        if (r.pre || done?.src?.sms || !(within(r.due, date, SMS_WEEK) || (done && within(done.date, date, SMS_WEEK)))) continue;
        const own = (done?.meta.form === 'simple' ? done.meta.walletId : plan.walletId) === wallet.id;
        const amount = done?.meta.form === 'simple' ? done.meta.amount : rowAmount(r);
        const guessed = !!done?.src?.auto;
        const fee = guessed ? instalmentFee(p.amount, amount) : Math.abs(p.amount - amount) < 10 ? 0 : undefined;
        // Paid by hand from another account: another payment. Recorded by itself: only a guess, the SMS knows better.
        if (fee === undefined || (!own && !guessed)) continue;
        found.push({ far: Math.abs(daysBetween(r.due, date)) + (own ? 0 : 10) + (fee ? 100 : 0), plan, n: r.n, due: r.due, fee, done });
      }
    }
    const hit = found.sort((a, b) => a.far - b.far)[0];
    if (hit?.done) {
      const e = hit.done;
      if (!e.src?.auto || e.meta.form !== 'simple') return link(e);
      const { auto: _auto, ...src } = e.src;
      const fee = hit.fee || p.fee || e.meta.fee;
      await saveEntry({ id: e.id, kind: e.kind, date, time, note: e.note, tags: e.tags, meta: { ...e.meta, amount: p.amount - hit.fee, walletId: wallet.id, ...(fee ? { fee, feeType: p.transferType ?? e.meta.feeType ?? 'card' } : {}) }, src: { ...src, sms: key } });
      return { status: 'saved', id: e.id, kind: 'expense', walletId: wallet.id };
    }
    if (hit) {
      const row = hit.plan.rows.find((r) => r.n === hit.n)!;
      const id = await payInstalment(hit.plan, row, { amount: p.amount - hit.fee, date, time, walletId: wallet.id, fee: hit.fee || p.fee, noteLabel: `${row.n}/${hit.plan.rows.length}`, sms: key });
      if (id) return { status: 'saved', id, kind: 'expense', walletId: wallet.id };
    }
    // Several purchases of Snapp Pay or DigiPay paid as one by hand (0.36.0): the bank writes one SMS for all of them.
    const bill = paidBills(mine).find((l) => Math.abs(l.reduce((s, e) => s + (e.meta.form === 'simple' ? e.meta.amount : 0), 0) - p.amount) < 10);
    if (bill) {
      for (const e of bill) await link(e);
      return { status: 'duplicate', id: bill[0].id };
    }
    // A loan's fee or a down payment already recorded.
    const down = planEntries.find((e) => e.kind === 'expense' && !e.src?.n);
    return down ? link(down) : null;
  }
  const got = planEntries.find((e) => e.kind === 'income');
  if (got) return link(got);
  for (const plan of plans) {
    const ps = plan.pendingStart;
    if (plan.kind !== 'loan' || !ps || (plan.walletId && plan.walletId !== wallet.id) || plan.principal !== p.amount || !within(ps.date, date, 5)) continue;
    await db.plans.update(plan.id, { pendingStart: undefined });
    await openPlan({ ...plan, pendingStart: undefined }, { start: 'new', date, downWalletId: ps.downWalletId, label: ps.label, feeLabel: ps.feeLabel }, date);
    const start = await db.entries.filter((e) => e.src?.kind === 'plan' && e.src.id === plan.id && e.src.act === 'start').first();
    if (start) {
      await db.entries.update(start.id, { time, src: { ...start.src!, sms: key } });
      return { status: 'saved', id: start.id, kind: 'income', walletId: wallet.id };
    }
  }
  return null;
}

/** SMS entries still waiting for their details, newest first. */
export async function smsTodo(): Promise<Entry[]> {
  const list = await db.entries.filter((e) => e.src?.kind === 'sms' && e.src.act === 'todo').toArray();
  return list.sort((a, b) => (sortKey(a) < sortKey(b) ? 1 : -1));
}
