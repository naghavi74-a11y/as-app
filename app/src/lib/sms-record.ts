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
import { db, type Category, type Entry, type Wallet } from './db';
import { addDaysISO, todayISO } from './jalali';
import { sortKey } from './ledger';
import { openPlan, payInstalment, planStatus, rowAmount } from './due';
import { saveEntry } from './store';
import { smsKey, type ParsedSms } from './sms';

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

/** The user's account an SMS belongs to, or undefined when it can't be told (the user picks). */
export function matchWallet(p: ParsedSms, wallets: Wallet[]): Wallet | undefined {
  const banks = wallets.filter((w) => w.type === 'bank' && !w.archived);
  if (p.account) {
    const w = banks.find((x) => (digits(x.accountNumber) && digits(x.accountNumber) === p.account) || x.smsKeys?.includes('a:' + p.account));
    if (w) return w;
  }
  const sameBank = p.bank ? banks.filter((w) => w.bankCode === p.bank) : banks;
  if (p.cardTail) {
    const byCard = sameBank.filter((w) => w.cardNumber?.endsWith(p.cardTail!) || w.cardLast4 === p.cardTail || w.smsKeys?.includes('c:' + p.cardTail));
    if (byCard.length === 1) return byCard[0];
  }
  if (p.bank && sameBank.length === 1) {
    const w = sameBank[0];
    // An account number in the SMS that differs from the one saved on the account: not this account.
    if (p.account && digits(w.accountNumber) && digits(w.accountNumber) !== p.account) return undefined;
    return w;
  }
  return undefined;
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

/** Records one read SMS. `walletId` = the account the user picked (when it couldn't be told). */
export async function recordSms(p: ParsedSms, walletId?: string): Promise<SmsResult> {
  await ensureUnsorted();
  const key = smsKey(p.raw);
  const entries = await db.entries.toArray();
  const dup = entries.find((e) => (e.src?.kind === 'sms' && e.src.id === key) || e.src?.sms === key);
  if (dup) return { status: 'duplicate', id: dup.id };

  const wallets = await db.wallets.toArray();
  let wallet = walletId ? wallets.find((w) => w.id === walletId) : matchWallet(p, wallets);
  if (!wallet) return { status: 'needWallet' };
  if (walletId) {
    // Remember what pointed to this account, so the next SMS goes there by itself.
    const keys = new Set(wallet.smsKeys ?? []);
    if (p.account) keys.add('a:' + p.account);
    else if (p.cardTail) keys.add('c:' + p.cardTail);
    if (keys.size !== (wallet.smsKeys ?? []).length) {
      await db.wallets.update(wallet.id, { smsKeys: [...keys] });
      wallet = { ...wallet, smsKeys: [...keys] };
    }
  }

  const date = p.date ?? todayISO();
  const time = p.time ?? nowHM();
  const src = { kind: 'sms' as const, id: key, text: p.raw };
  const other = p.dir === 'out' && p.destCard ? wallets.find((w) => w.id !== wallet!.id && !w.archived && w.cardNumber === p.destCard) : undefined;

  let res: { id: string };
  let kind: 'expense' | 'income' | 'transfer';
  if (other) {
    // Money to another of the user's own accounts. Its "money in" SMS may already be here as an income: fold it in.
    const sameTransfer = entries.find((e) => e.kind === 'transfer' && e.meta.form === 'simple' && e.meta.walletId === wallet!.id && e.meta.toWalletId === other.id && e.meta.amount === p.amount && e.src?.kind === 'sms' && near(e.date, date));
    if (sameTransfer) return { status: 'duplicate', id: sameTransfer.id };
    const incoming = entries.find((e) => e.kind === 'income' && e.src?.kind === 'sms' && e.src.act === 'todo' && e.meta.form === 'simple' && e.meta.walletId === other.id && e.meta.amount === p.amount && near(e.date, date));
    if (incoming) await db.entries.delete(incoming.id);
    kind = 'transfer';
    res = await saveEntry({ kind, date, time, meta: { form: 'simple', amount: p.amount, walletId: wallet.id, toWalletId: other.id }, src });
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
    res = await saveEntry({ kind, date, time, meta: { form: 'simple', amount: p.amount, walletId: wallet.id, categoryId: UNSORTED[kind] }, src: { ...src, act: 'todo' } });
  }

  let balanceDiff: number | undefined;
  if (p.balance !== undefined) {
    // The account's balance in A&S right after this SMS's moment, against what the bank says.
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
 * - Money out = an instalment due within 5 days with the same amount → recorded as that instalment's payment (once);
 *   if the instalment (or a fee / down payment) is already recorded, the SMS is only linked to it.
 * - Money in = the loan's amount near its receipt date → the loan's receipt (recorded now if it was waiting).
 * Returns null when the SMS is not about a plan.
 */
async function linkToPlan(p: ParsedSms, wallet: Wallet, date: string, time: string, key: string, entries: Entry[]): Promise<SmsResult | null> {
  const plans = (await db.plans.toArray()).filter((x) => x.walletId === wallet.id || x.pendingStart?.downWalletId === wallet.id);
  if (!plans.length) return null;
  const link = async (e: Entry): Promise<SmsResult> => {
    await db.entries.update(e.id, { src: { ...e.src!, sms: key } });
    return { status: 'duplicate', id: e.id };
  };
  const planEntries = entries.filter((e) => e.src?.kind === 'plan' && !e.src.sms && e.meta.form === 'simple' && e.meta.walletId === wallet.id && e.meta.amount === p.amount && within(e.date, date, 5));
  if (p.dir === 'out') {
    const done = planEntries.find((e) => e.kind === 'expense');
    if (done) return link(done);
    for (const plan of plans) {
      const row = planStatus(plan, entries).left.find((r) => rowAmount(r) === p.amount && within(r.due, date, 5));
      if (row) {
        const id = await payInstalment(plan, row, { date, time, walletId: wallet.id, noteLabel: `${row.n}/${plan.rows.length}`, sms: key });
        if (id) return { status: 'saved', id, kind: 'expense', walletId: wallet.id };
      }
    }
    return null;
  }
  const got = planEntries.find((e) => e.kind === 'income');
  if (got) return link(got);
  for (const plan of plans) {
    const ps = plan.pendingStart;
    if (plan.kind !== 'loan' || !ps || plan.principal !== p.amount || !within(ps.date, date, 5)) continue;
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
