import { acctsOf, feeLines, OPENING_ACCOUNT, simpleLines, type Category, type CoinSide, type Entry, type EntryMeta, type Leg, type Line, type PersonOp, type TradeFee, type Wallet } from './db';

/** Lines for one combined transaction. Sources are credited, destinations debited. */
const ASSET_GAIN = 'investment.sale';
const ASSET_LOSS = 'investing.loss';

export function combinedLines(legs: Leg[]): Line[] {
  const key = (l: Leg) => (l.type === 'wallet' ? 'w:' : l.type === 'person' ? 'p:' : 'c:') + l.ref;
  const lines: Line[] = [];
  for (const l of legs) {
    // Coins sold whose cost was never known (0.13.0): that part of the price is opening capital, not profit.
    if (l.open) lines.push({ a: OPENING_ACCOUNT, dr: 0, cr: l.open });
    if (!l.amount) continue;
    if (l.side === 'from' && l.type === 'wallet' && l.q && l.cost !== undefined) {
      // A sold asset (0.10.2): the asset leaves at its cost; the rest is profit (income) or loss (expense).
      const gain = l.amount - l.cost - (l.open ?? 0);
      if (l.cost) lines.push({ a: key(l), dr: 0, cr: l.cost });
      if (gain > 0) lines.push({ a: 'c:' + ASSET_GAIN, dr: 0, cr: gain });
      if (gain < 0) lines.push({ a: 'c:' + ASSET_LOSS, dr: -gain, cr: 0 });
    } else if (l.side === 'from') lines.push({ a: key(l), dr: 0, cr: l.amount });
    else {
      lines.push({ a: key(l), dr: l.amount, cr: 0 });
      // Paying a seller for a purchase: record the bill too (expense ↑, you owe the seller), so their balance nets out.
      if (l.type === 'person' && l.forCategory) {
        lines.push({ a: 'c:' + l.forCategory, dr: l.amount, cr: 0 }, { a: key(l), dr: 0, cr: l.amount });
      }
    }
  }
  return lines;
}

/**
 * Person operations (the user writes what it was for in the note):
 *  pay     — you gave: money from a wallet (lent, paid back, paid for them) or goods/services sold on credit
 *            (an income category): Dr person / Cr counter. Their balance goes up (they owe you more / you owe less).
 *  receive — you got: money into a wallet (borrowed, they paid back) or goods/services bought on credit
 *            (an expense category): Dr counter / Cr person. Their balance goes down.
 * `counter` is an account key: "w:<id>" or "c:<id>".
 */
export function personLines(op: PersonOp, personId: string, amount: number, counter: string): Line[] {
  const p = 'p:' + personId;
  // 'theyOwe' is the pre-0.3.2 name of 'pay' (kept so old data still balances before the v4 upgrade).
  if (op === 'pay' || (op as string) === 'theyOwe') return [{ a: p, dr: amount, cr: 0 }, { a: counter, dr: 0, cr: amount }];
  return [{ a: counter, dr: amount, cr: 0 }, { a: p, dr: 0, cr: amount }];
}

export function linesFor(kind: Entry['kind'], meta: EntryMeta): Line[] {
  if (meta.form === 'simple') return simpleLines(kind as 'expense' | 'income' | 'transfer', meta);
  if (meta.form === 'combined') {
    const lines = combinedLines(meta.legs);
    // Each source account's own bank fee (0.6.2), then the single fee of older entries.
    for (const l of meta.legs) if (l.fee && l.amount && l.side === 'from' && l.type === 'wallet') lines.push(...feeLines(l.ref, l.fee));
    if (meta.fee && meta.feeWalletId) lines.push(...feeLines(meta.feeWalletId, meta.fee));
    return lines;
  }
  const lines = personLines(meta.op, meta.personId, meta.amount, meta.counter);
  if (meta.fee && meta.counter.startsWith('w:')) lines.push(...feeLines(meta.counter.slice(2), meta.fee));
  return lines;
}

export const isBalanced = (lines: Line[]) => lines.reduce((s, l) => s + l.dr - l.cr, 0) === 0;

export { acctsOf };

// ---------------- balances ----------------
/** Debit − credit for every account key, over all entries. */
export function accountTotals(entries: Entry[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of entries) for (const l of e.lines) m.set(l.a, (m.get(l.a) ?? 0) + l.dr - l.cr);
  return m;
}

export function walletBalances(wallets: Wallet[], totals: Map<string, number>): Map<string, number> {
  return new Map(wallets.map((w) => [w.id, (w.initialBalance || 0) + (totals.get('w:' + w.id) ?? 0)]));
}

/** Income and expense of a period, read from category lines (so transfer fees and purchase bills count too). */
export function periodTotals(entries: Entry[], cats: Map<string, Category>, from: string, to: string) {
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (e.date < from || e.date > to) continue;
    for (const l of e.lines) {
      if (!l.a.startsWith('c:')) continue;
      const c = cats.get(l.a.slice(2));
      if (c?.kind === 'expense') expense += l.dr - l.cr;
      else if (c?.kind === 'income') income += l.cr - l.dr;
    }
  }
  return { income, expense };
}

/** Net change of the user's money accounts in one entry: < 0 money left, > 0 money came in. */
export const walletNet = (e: Entry) => e.lines.reduce((s, l) => (l.a.startsWith('w:') ? s + l.dr - l.cr : s), 0);

/** Headline amount of an entry. */
export function entryAmount(e: Entry): number {
  const m = e.meta;
  if (m.form === 'simple' || m.form === 'person') return m.amount;
  // A sale: the money received (its sources are the cost and the profit).
  if (e.aq && e.aq.q < 0) return m.legs.filter((l) => l.side === 'to' && l.type === 'wallet').reduce((s, l) => s + l.amount, 0);
  return m.legs.filter((l) => l.side === 'from').reduce((s, l) => s + l.amount, 0);
}

/** The bank fee of an entry, if any. */
export function entryFee(e: Entry): number {
  const m = e.meta;
  if (m.form === 'combined')
    return m.legs.reduce((s, l) => s + (l.fee && l.amount && l.side === 'from' && l.type === 'wallet' ? l.fee : 0), 0) + (m.feeWalletId ? m.fee ?? 0 : 0);
  if (m.form === 'person') return m.counter.startsWith('w:') ? m.fee ?? 0 : 0;
  return m.fee ?? 0;
}

/** The bank fee taken from this wallet by this entry (0.10.1: shown under the amount, not added to it). */
export function feeFrom(e: Entry, walletId: string): number {
  const m = e.meta;
  if (m.form === 'combined')
    return m.legs.reduce((s, l) => s + (l.fee && l.amount && l.side === 'from' && l.type === 'wallet' && l.ref === walletId ? l.fee : 0), 0) + (m.feeWalletId === walletId ? m.fee ?? 0 : 0);
  if (m.form === 'person') return m.counter === 'w:' + walletId ? m.fee ?? 0 : 0;
  return m.walletId === walletId ? m.fee ?? 0 : 0;
}

/** A person's balance from before TraWealth (0.27.0, Shahab): no money moved, so it is not a "recent transaction" on Home. */
export const isOpening = (e: Entry) => e.meta.form === 'person' && e.meta.counter === OPENING_ACCOUNT;

/**
 * What a person's balance moved for (0.10.1, a tester: goods/services on credit vs money):
 * 'goods' = goods or services bought or sold on credit (the other side is a category), 'money' = money given or got
 * (the other side is an account), 'opening' = a balance from before TraWealth. dr = they owe you more / you owe them less.
 * The parts of one person always add up to that person's balance.
 */
export type PersonPartKind = 'goods' | 'money' | 'opening';
export function personParts(e: Entry, personId: string): { kind: PersonPartKind; dr: number; cr: number }[] {
  const m = e.meta;
  const out: { kind: PersonPartKind; dr: number; cr: number }[] = [];
  if (m.form === 'person') {
    if (m.personId !== personId) return out;
    const kind: PersonPartKind = m.counter.startsWith('c:') ? 'goods' : m.counter.startsWith('e:') ? 'opening' : 'money';
    out.push(m.op === 'receive' ? { kind, dr: 0, cr: m.amount } : { kind, dr: m.amount, cr: 0 });
    return out;
  }
  if (m.form !== 'combined') return out;
  for (const l of m.legs) {
    if (l.type !== 'person' || l.ref !== personId || !l.amount) continue;
    if (l.side === 'to' && l.forCategory) {
      // Paying a seller for a purchase: the bill (goods) and its payment (money) in one row.
      out.push({ kind: 'goods', dr: 0, cr: l.amount }, { kind: 'money', dr: l.amount, cr: 0 });
      continue;
    }
    const other = m.legs.filter((x) => x.side !== l.side && x.amount);
    const kind: PersonPartKind = other.some((x) => x.type === 'wallet') || !other.some((x) => x.type === 'category') ? 'money' : 'goods';
    out.push(l.side === 'to' ? { kind, dr: l.amount, cr: 0 } : { kind, dr: 0, cr: l.amount });
  }
  return out;
}

/**
 * What a person's statement may say about a combined transaction (0.15.1, Ali: the statement is sent to that person, the
 * rest of the transaction is private): only the note and the category of their own rows. The category is the one on their
 * row, or the only thing their money was spent on. Never the note of the whole transaction, other rows, accounts, other
 * people, or the income the money came from. Nothing found = nothing (its title is then only "Combined transaction", Shahab, 0.27.0). A cheque is only "a cheque": where it came from or
 * went to is private too. `undefined` = not a combined transaction.
 */
export function personShare(e: Entry, personId: string): { cats: string[]; notes: string[]; cheque: boolean } | undefined {
  const m = e.meta;
  if (m.form !== 'combined') return undefined;
  const cats = new Set<string>();
  const notes = new Set<string>();
  const cheque = e.src?.kind === 'cheque';
  const spent = m.legs.filter((l) => l.side === 'to' && l.amount);
  for (const l of m.legs) {
    if (l.type !== 'person' || l.ref !== personId || !l.amount) continue;
    const only = l.side === 'from' && !cheque && spent.length === 1 && spent[0].type === 'category' ? spent[0].ref : '';
    const cat = l.forCategory || only;
    if (cat) cats.add(cat);
    if (l.note?.trim()) notes.add(l.note.trim());
  }
  return { cats: [...cats], notes: [...notes], cheque };
}

/**
 * Asset quantities an entry moves (0.10.2): a simple buy / the old sale form (`entry.aq`) and every asset row of a
 * combined transaction. `q` > 0 bought, < 0 sold; `gain` = a sale's own profit (+) or loss (−).
 */
export interface AssetMove extends Omit<CoinSide, 'open'>, TradeFee {
  w: string;
  q: number;
  /** Per unit, without the fee. */
  price: number;
  /** What was really paid or received: a buy holds its trading fee, a sale is after it. */
  amount: number;
  gain?: number;
}
/** Price of one unit; coins worth less than 1000 rials keep decimals. */
export const pricePer = (amount: number, q: number) => (amount / q >= 1000 ? Math.round(amount / q) : Math.round((amount / q) * 1e6) / 1e6);
const coinSide = (x: CoinSide) => ({ ...(x.at ? { at: x.at } : {}), ...(x.read ? { read: true } : {}), ...(x.openQ ? { openQ: x.openQ } : {}) });
export function assetMoves(e: Entry): AssetMove[] {
  const out: AssetMove[] = [];
  const m = e.meta;
  if (e.aq) {
    let gain: number | undefined;
    if (e.aq.q < 0 && m.form === 'combined') {
      const sum = (ref: string) => m.legs.filter((l) => l.type === 'category' && l.ref === ref).reduce((s, l) => s + l.amount, 0);
      gain = sum(ASSET_GAIN) - sum(ASSET_LOSS);
    }
    const amount = m.form === 'simple' ? m.amount : m.form === 'combined' ? m.legs.filter((l) => l.side === 'to' && l.type === 'wallet').reduce((s, l) => s + l.amount, 0) : 0;
    out.push({ w: e.aq.w, q: e.aq.q, price: e.aq.price, amount, gain, ...coinSide(e.aq), ...(e.aq.fee ? { fee: e.aq.fee, feeKind: e.aq.feeKind } : {}) });
  }
  if (m.form === 'combined')
    for (const l of m.legs)
      if (l.type === 'wallet' && l.q && l.q > 0)
        out.push({ w: l.ref, q: l.side === 'to' ? l.q : -l.q, price: pricePer(l.amount + (l.side === 'to' ? -1 : 1) * (l.tfee ?? 0), l.q), amount: l.amount, gain: l.side === 'from' && l.cost !== undefined ? l.amount - l.cost - (l.open ?? 0) : undefined, ...coinSide(l), ...(l.tfee ? { fee: l.tfee, feeKind: l.tkind } : {}) });
  return out;
}
/** An expense recorded under the Investment category before 0.10.2 (no asset, no quantity): can be linked to an asset. */
export const isUnlinkedInvestment = (e: Entry) =>
  !e.aq && e.meta.form === 'simple' && e.kind === 'expense' && !!e.meta.categoryId && (e.meta.categoryId === 'investing' || (e.meta.categoryId.startsWith('investing.') && e.meta.categoryId !== 'investing.loss'));

/** Does this entry buy or sell an asset? */
export const isInvestment = (e: Entry) => assetMoves(e).length > 0;

export const sortKey = (e: Entry) => `${e.date} ${e.time ?? '99:99'} ${String(e.createdAt).padStart(15, '0')}`;

// ---------------- statements ----------------
export interface StatementRow {
  entry: Entry;
  dr: number;
  cr: number;
  balance: number;
}

/** Every entry touching one account, oldest first, with the running balance after each. */
export function statement(entries: Entry[], account: string, opening = 0): StatementRow[] {
  const rows: StatementRow[] = [];
  let bal = opening;
  for (const e of [...entries].filter((x) => x.accts.includes(account)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)))) {
    let dr = 0;
    let cr = 0;
    for (const l of e.lines) if (l.a === account) { dr += l.dr; cr += l.cr; }
    bal += dr - cr;
    rows.push({ entry: e, dr, cr, balance: bal });
  }
  return rows;
}
