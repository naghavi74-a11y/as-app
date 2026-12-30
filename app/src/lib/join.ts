/**
 * Joining two sets of data (0.22.0, Shahab: "if the account he logs in to has data, ask whether to merge it with what is on
 * the device"). Pure: tables in, tables out, nothing is saved here (sync.ts does that).
 *
 * `ours` = the account that stays, `theirs` = what comes into it: this device's data, or another account's.
 * - A record on both sides with the same id is one record; the newer one stays.
 * - People, projects / events / members, own categories, plans, repeating items and cheques that are the same by what they say
 *   become one. So does a transaction recorded on both sides: the same bank SMS, the same instalment or cheque, or the same
 *   day, time, amount, accounts and category.
 * - Accounts that look like the same one are ASKED (`questions`): which balance is right, or that they are two different ones.
 *   Every account then ends with exactly the balance that was chosen; one that was on one side only keeps its own.
 * - What became part of another record is noted there (`was`), so a device that still holds the old copy can join again later
 *   and nothing counts twice.
 */
import { assetQty, isOwnAsset, roundQty } from './assets';
import { tradedCoins } from './crypto/portfolio';
import { coinLots, lotsOf, withLots } from './lots';
import { assetKey, moveTrades } from './same-asset';
import { acctsOf, holdsCoins, isVenue, newId, seedCategories, type AssetInfo, type Category, type Entry, type Holding, type Wallet } from './db';
import { accountTotals, assetMoves } from './ledger';
import { faLetters } from './assets';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any> & { id: string };
export type Tables = Record<string, Row[]>;
export const rowKey = (t: string, id: string) => t + '\u0001' + id;

/** What an account holds: money (an asset's cost), coins counted by hand, or an asset's quantity. */
export interface Held { rials: number; coins: Record<string, number>; qty: number }
/** 'ours' / 'theirs': the same account, with that side's balance. 'apart': cash = add both; anything else = two different accounts. */
export type Answer = 'ours' | 'theirs' | 'apart';
export interface Question {
  /** The incoming account's id. */
  id: string;
  ours: Wallet;
  theirs: Wallet;
  a: Held;
  b: Held;
  /** The third answer: 'sum' adds them up, 'two' keeps both, undefined = surely the same account (same card number). */
  apart?: 'sum' | 'two';
}
export interface JoinInput {
  ours: Tables;
  theirs: Tables;
  /** When each of our records was last changed, deleted ones too (`rowKey` → ms). */
  at?: Map<string, number>;
  /** The same for theirs; without it the time in the record itself counts. */
  theirsAt?: Map<string, number>;
  /** Which data comes in (an account's id): tells its cash from another's when it comes again. */
  src: string;
  answers?: Record<string, Answer>;
}
export interface Joined {
  tables: Tables;
  questions: Question[];
  /** Incoming transactions that became part of one of ours. */
  entryIds: Map<string, string>;
}

const EPS = 1e-9;
const norm = (s?: string) => faLetters(s ?? '').toLowerCase();
const digits = (s?: string) => (s ?? '').replace(/\W/g, '').toUpperCase();
const fixedWallet = (id: string) => id === 'cash' || id.startsWith('coin.');
const seeds = new Map(seedCategories().map((c) => [c.id, c]));
/** A built-in category nobody changed. */
export const isSeed = (c: Row) => {
  const s = seeds.get(c.id);
  return !!s && !c.name && !c.archived && (c.icon ?? '') === (s.icon ?? '') && c.order === s.order && (c.parentId ?? null) === s.parentId;
};
/** The cash wallet as a new device has it. */
export const freshCash = (w: Row) => w.id === 'cash' && !w.name && !w.initialBalance;
/** When a record was last changed, as far as it says itself. A changed built-in category from before 0.22.0 says nothing, but it is newer than an unchanged one. */
export const recTime = (t: string, r: Row) => (freshCash(r) ? 0 : Number(r.updatedAt ?? r.createdAt ?? 0) || (t === 'categories' && !isSeed(r) ? 1 : 0));

/** Did the user put anything in? A new device has an empty cash wallet and the categories. */
export const hasData = (t: Tables) =>
  ['entries', 'people', 'tags', 'recurring', 'plans', 'cheques', 'budgets'].some((k) => t[k]?.length) || (t.wallets ?? []).some((w) => !freshCash(w));
export const countOf = (t: Tables) => ({ entries: t.entries?.length ?? 0, accounts: (t.wallets ?? []).filter((w) => !w.archived && !w.id.startsWith('coin.') && !(freshCash(w) && !t.entries?.some((e) => e.accts?.includes('w:cash')))).length });

function held(w: Wallet, entries: Entry[], totals = accountTotals(entries)): Held {
  const coins: Record<string, number> = {};
  if (holdsCoins(w)) {
    for (const h of w.holdings ?? []) coins[h.asset] = (coins[h.asset] ?? 0) + (Number(h.amount) || 0);
    for (const [k, q] of tradedCoins(entries).get(w.id) ?? []) coins[k] = (coins[k] ?? 0) + q;
    for (const k of Object.keys(coins)) if (Math.abs(coins[k]) < EPS) delete coins[k];
  }
  // A coin's own wallet: the quantity whose cost is known (holdings.ts coinBook).
  const open = w.id.startsWith('coin.') ? entries.reduce((s, e) => s + assetMoves(e).reduce((x, m) => (m.w === w.id ? x + (m.openQ ?? 0) : x), 0), 0) : 0;
  return { rials: (w.initialBalance || 0) + (totals.get('w:' + w.id) ?? 0), coins, qty: w.type === 'asset' ? roundQty(assetQty(w, entries) + open) : 0 };
}
const plus = (a: Held, b: Held): Held => {
  const coins = { ...a.coins };
  for (const [k, q] of Object.entries(b.coins)) coins[k] = (coins[k] ?? 0) + q;
  return { rials: a.rials + b.rials, coins, qty: roundQty(a.qty + b.qty) };
};
export const sameHeld = (a: Held, b: Held) =>
  a.rials === b.rials && Math.abs(a.qty - b.qty) < EPS && [...new Set([...Object.keys(a.coins), ...Object.keys(b.coins)])].every((k) => Math.abs((a.coins[k] ?? 0) - (b.coins[k] ?? 0)) < EPS);

// ---------------- the same thing under another id ----------------
type Maps = Record<'wallets' | 'people' | 'categories' | 'tags' | 'recurring' | 'plans' | 'cheques', Map<string, string>>;
const WALLET_KEYS = new Set(['walletId', 'toWalletId', 'downWalletId', 'feeWalletId', 'at', 'w', 'broker']);
const PERSON_KEYS = new Set(['personId', 'passedTo']);
const CAT_KEYS = new Set(['categoryId', 'forCategory', 'interestCategory', 'passedCategory', 'parentId']);
const LEG: Record<string, keyof Maps> = { wallet: 'wallets', person: 'people', category: 'categories' };
const PREFIX: Record<string, keyof Maps> = { w: 'wallets', p: 'people', c: 'categories' };

/** The record with every id in it replaced; the same object when nothing changes. */
function point<T>(x: T, m: Maps): T {
  const to = (k: keyof Maps, id: string) => m[k].get(id) ?? id;
  const account = (s: string) => (PREFIX[s[0]] && s[1] === ':' ? s.slice(0, 2) + to(PREFIX[s[0]], s.slice(2)) : s);
  const walk = (v: unknown, key: string, box: Record<string, unknown>): unknown => {
    if (typeof v === 'string') {
      if (WALLET_KEYS.has(key)) return to('wallets', v);
      if (PERSON_KEYS.has(key)) return to('people', v);
      if (CAT_KEYS.has(key)) return to('categories', v);
      if (key === 'ref' && LEG[box.type as string]) return to(LEG[box.type as string], v);
      if (key === 'a' || key === 'counter' || key === 'accts') return account(v);
      if (key === 'tags') return to('tags', v);
      return v;
    }
    if (Array.isArray(v)) {
      const next = v.map((i) => walk(i, key, box));
      return next.some((n, i) => n !== v[i]) ? next : v;
    }
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      let next = o;
      for (const k of Object.keys(o)) {
        // What a transaction was made from: a repeating item, a plan or a cheque.
        const made = key === 'src' && k === 'id' ? ({ rec: 'recurring', plan: 'plans', cheque: 'cheques' } as const)[o.kind as 'rec'] : undefined;
        const n = made ? to(made, o[k] as string) : walk(o[k], k, o);
        if (n !== o[k]) next = { ...next, [k]: n };
      }
      return next;
    }
    return v;
  };
  return walk(x, '', {}) as T;
}

/** Fills in what `a` doesn't say; lists are put together. */
function fill(a: Row, b: Row, lists: string[] = []): Row {
  const out: Row = { ...a };
  for (const [k, v] of Object.entries(b)) if (k !== 'was' && (out[k] === undefined || out[k] === '') && v !== undefined) out[k] = v;
  for (const k of lists) if (a[k]?.length && b[k]?.length) out[k] = [...new Set([...a[k], ...b[k]])];
  return out;
}

const smsIds = (e: Entry) => (e.src?.parts?.length ? e.src.parts.map((p) => p.id) : e.src?.kind === 'sms' ? [e.src.id] : e.src?.sms ? [e.src.sms] : []);
/** What a transaction does to accounts (and, with `all`, to people and categories). */
const moves = (e: Entry, all: boolean) => {
  const sum = new Map<string, number>();
  for (const l of e.lines) if (all || l.a.startsWith('w:')) sum.set(l.a, (sum.get(l.a) ?? 0) + l.dr - l.cr);
  return [...sum].filter(([, v]) => v).map(([a, v]) => `${a}=${v}`).sort().join('|');
};

// ---------------- are these two accounts the same one? ----------------
function match(a: Wallet, b: Wallet): 'surely' | 'maybe' | undefined {
  if (a.type !== b.type || a.archived || b.archived) return;
  const both = (k: 'cardNumber' | 'accountNumber' | 'sheba') => (digits(a[k]) && digits(b[k]) ? (digits(a[k]) === digits(b[k]) ? 1 : -1) : 0);
  const name = !!norm(a.name) && norm(a.name) === norm(b.name);
  if (a.type === 'bank') {
    const n = [both('cardNumber'), both('accountNumber'), both('sheba')];
    if (n.includes(1)) return 'surely';
    return !n.includes(-1) && (name || (!!a.bankCode && a.bankCode === b.bankCode)) ? 'maybe' : undefined;
  }
  if (isVenue(a)) return a.venue || b.venue ? (a.venue === b.venue ? 'maybe' : undefined) : name ? 'maybe' : undefined;
  if (a.type === 'digital') {
    if (a.sources?.some((s) => b.sources?.some((x) => x.value === s.value))) return 'surely';
    return !a.sources?.length && !b.sources?.length && name ? 'maybe' : undefined;
  }
  // The same asset is always one record (0.24.0): only how many there are is asked.
  if (isOwnAsset(a) && isOwnAsset(b)) return !!assetKey(a.asset!, a.name) && assetKey(a.asset!, a.name) === assetKey(b.asset!, b.name) ? 'maybe' : undefined;
}

export function join(o: JoinInput): Joined {
  const now = Date.now();
  const out: Tables = {};
  for (const [t, rows] of Object.entries(o.ours)) out[t] = [...rows];
  const list = (t: string) => (out[t] ??= []);
  const theirs = (t: string) => o.theirs[t] ?? [];
  const oursAt = (t: string, r: Row) => o.at?.get(rowKey(t, r.id)) ?? recTime(t, r);
  const theirsAt = (t: string, r: Row) => o.theirsAt?.get(rowKey(t, r.id)) ?? recTime(t, r);
  const index = new Map(Object.entries(out).map(([t, rows]) => [t, new Map(rows.map((r, i) => [r.id, i]))]));
  const find = (t: string, id: string): Row | undefined => list(t)[index.get(t)?.get(id) ?? -1];
  const put = (t: string, r: Row) => {
    const row = { ...r, updatedAt: now };
    const at = index.get(t) ?? index.set(t, new Map()).get(t)!;
    const i = at.get(r.id);
    if (i === undefined) at.set(r.id, list(t).push(row) - 1);
    else list(t)[i] = row;
  };
  const m: Maps = { wallets: new Map(), people: new Map(), categories: new Map(), tags: new Map(), recurring: new Map(), plans: new Map(), cheques: new Map() };
  const oldId = (t: string, id: string) => (t === 'wallets' && fixedWallet(id) ? `${o.src}:${id}` : id);
  const was = new Map<string, string>();
  for (const [t, rows] of Object.entries(o.ours)) for (const r of rows) for (const id of (r.was as string[]) ?? []) was.set(rowKey(t, id), r.id);
  const wasId = (t: string, id: string) => was.get(rowKey(t, oldId(t, id)));
  const noteWas = (t: string, row: Row, id: string): Row => ({ ...row, was: [...new Set([...((row.was as string[]) ?? []), oldId(t, id)])] });
  /** Deleted on our side after it was last changed on theirs. */
  const gone = (t: string, r: Row) => !find(t, r.id) && (o.at?.get(rowKey(t, r.id)) ?? -1) >= theirsAt(t, r);
  const dropped: [string, Row][] = [];
  // Copies of the same data (a backup restored on another device, an account that was used here before): ids are shared.
  const kin = ['entries', 'wallets', 'people', 'plans'].some((t) => {
    const mine = new Set((o.ours[t] ?? []).map((r) => r.id));
    return theirs(t).some((r) => !(t === 'wallets' && fixedWallet(r.id)) && mine.has(r.id));
  });

  // ---- categories, parents first
  const cats = theirs('categories') as (Row & Category)[];
  const depth = (c: Category): number => (c.parentId ? 1 + depth(cats.find((x) => x.id === c.parentId) ?? ({ parentId: null } as Category)) : 0);
  for (const c of cats.map((x) => ({ x, d: depth(x) })).sort((a, b) => a.d - b.d).map(({ x }) => x)) {
    const row = point<Row>(c, m);
    const mine = find('categories', c.id);
    if (mine) {
      if (!isSeed(c) && (isSeed(mine) || theirsAt('categories', c) > oursAt('categories', mine))) put('categories', row);
      continue;
    }
    const to = wasId('categories', c.id) ?? (c.builtin ? undefined : list('categories').find((x) => !x.builtin && x.kind === c.kind && (x.parentId ?? null) === (row.parentId ?? null) && !!x.gone === !!c.gone && norm(x.name) === norm(c.name))?.id);
    if (to && find('categories', to)) {
      m.categories.set(c.id, to);
      if (!wasId('categories', c.id)) put('categories', noteWas('categories', find('categories', to)!, c.id));
    } else if (gone('categories', c)) dropped.push(['categories', c]);
    else put('categories', row);
  }

  // ---- people, projects, repeating items, plans, cheques: one when they say the same
  const alike: Record<string, (r: Row) => string> = {
    people: (r) => norm(r.name),
    tags: (r) => `${r.kind}|${norm(r.name)}`,
    recurring: (r) => JSON.stringify([r.kind, r.amount, r.walletId, r.toWalletId, r.categoryId, norm(r.note), r.repeat]),
    plans: (r) => JSON.stringify([r.kind, norm(r.name), r.bank, r.principal, r.rows?.length, r.rows?.[0]?.due]),
    cheques: (r) => (r.sayad ? `s|${r.dir}|${digits(r.sayad)}` : JSON.stringify([r.dir, r.amount, r.due, r.bank, r.serial, r.personId, r.categoryId])),
  };
  const samePhone = (a: Row, b: Row) => !digits(a.phone) || !digits(b.phone) || digits(a.phone).slice(-10) === digits(b.phone).slice(-10);
  const joinTable = (t: 'people' | 'tags' | 'recurring' | 'plans' | 'cheques') => {
    const free = new Set((o.ours[t] ?? []).map((r) => r.id));
    const sig = alike[t];
    for (const r of theirs(t)) {
      const row = point(r, m);
      const mine = find(t, r.id);
      if (mine) {
        if (theirsAt(t, r) > oursAt(t, mine)) put(t, row);
        continue;
      }
      const known = wasId(t, r.id);
      const to = known ?? list(t).find((x) => free.has(x.id) && sig(x) === sig(row) && (t !== 'people' || (samePhone(x, r) && !x.archived === !r.archived)))?.id;
      if (to && find(t, to)) {
        m[t].set(r.id, to);
        free.delete(to);
        if (!known) put(t, noteWas(t, fill(find(t, to)!, row), r.id));
      } else if (gone(t, r)) dropped.push([t, r]);
      else put(t, row);
    }
  };
  joinTable('people');
  joinTable('tags');

  // ---- accounts
  const oursW = (o.ours.wallets ?? []) as unknown as Wallet[];
  const theirsW = theirs('wallets') as unknown as Wallet[];
  const oursE = (o.ours.entries ?? []) as unknown as Entry[];
  const theirsE = theirs('entries') as unknown as Entry[];
  const [totA, totB] = [accountTotals(oursE), accountTotals(theirsE)];
  const questions: Question[] = [];
  /** What an account must hold in the end; not listed = whatever its transactions say. */
  const target = new Map<string, Held>();
  const answered = new Map<string, Answer>();
  const summed = new Set<string>();
  const taken = new Set<string>();
  const lastOrder = Math.max(0, ...oursW.map((w) => w.order || 0));
  const add = (w: Wallet) => {
    put('wallets', { ...(w as unknown as Row), order: lastOrder + 1 + (w.order || 0) });
    target.set(w.id, held(w, theirsE, totB));
  };
  /** Assets whose trades must name their broker: [asset, broker]. */
  const homes: [string, string | undefined][] = [];
  const become = (a: Wallet, b: Wallet, answer: Answer) => {
    const [x, y] = [held(a, oursE, totA), held(b, theirsE, totB)];
    const row = noteWas('wallets', fill(find('wallets', a.id)!, b as unknown as Row, ['smsKeys', 'smsFrom', 'hiddenTokens']), b.id);
    const mine = new Set((a.sources ?? []).map((s) => s.value));
    if (b.sources?.length && a.sources?.length) row.sources = [...a.sources, ...b.sources.filter((s) => !mine.has(s.value))];
    const tokens = new Set((a.customTokens ?? []).map((c) => JSON.stringify(c)));
    if (b.customTokens?.length && a.customTokens?.length) row.customTokens = [...a.customTokens, ...b.customTokens.filter((c) => !tokens.has(JSON.stringify(c)))];
    if (holdsCoins(a)) row.holdings = [...(answer === 'theirs' ? [] : a.holdings ?? []), ...(answer === 'ours' ? [] : b.holdings ?? [])];
    if (isOwnAsset(a)) {
      const [la, lb] = [lotsOf(a), lotsOf(b).map((l) => point(l, m))];
      const lots = answer === 'ours' ? la : answer === 'theirs' ? lb : [...la, ...lb.filter((l) => !la.some((o) => o.id === l.id))];
      // Kept at different brokers: everything names its own.
      const [ha, hb] = [a.asset!.broker, b.asset!.broker && (m.wallets.get(b.asset!.broker) ?? b.asset!.broker)];
      if (ha !== hb) homes.push([a.id, ha], [b.id, hb]);
      const { broker: _b, ...info } = row.asset as AssetInfo;
      row.asset = { ...info, ...(ha && ha === hb ? { broker: ha } : {}), lots };
    }
    // Our side's list of coins is read from the addresses: a new address needs a new reading.
    if (row.sources?.length !== a.sources?.length) delete row.crypto;
    put('wallets', row);
    m.wallets.set(b.id, a.id);
    answered.set(b.id, answer);
    if (answer === 'apart') summed.add(a.id);
    target.set(a.id, answer === 'ours' ? x : answer === 'theirs' ? y : plus(x, y));
  };
  for (const b of theirsW) {
    const known = wasId('wallets', b.id);
    if (known && find('wallets', known)) {
      m.wallets.set(b.id, known);
      continue;
    }
    if (b.id.startsWith('coin.') && !kin) continue; // below
    const mine = find('wallets', b.id) as unknown as Wallet | undefined;
    if (mine && (b.id !== 'cash' || kin)) {
      if (theirsAt('wallets', b as unknown as Row) > oursAt('wallets', mine as unknown as Row)) put('wallets', b as unknown as Row);
      continue;
    }
    const a = b.id === 'cash' ? mine : oursW.find((x) => !taken.has(x.id) && !theirs('wallets').some((r) => r.id === x.id && !fixedWallet(r.id)) && match(x, b) === 'surely') ?? oursW.find((x) => !taken.has(x.id) && !fixedWallet(x.id) && !theirs('wallets').some((r) => r.id === x.id) && match(x, b));
    if (!a) {
      if (gone('wallets', b as unknown as Row)) dropped.push(['wallets', b as unknown as Row]);
      else add(b);
      continue;
    }
    taken.add(a.id);
    const [x, y] = [held(a, oursE, totA), held(b, theirsE, totB)];
    const empty = (w: Wallet, e: Entry[]) => freshCash(w as unknown as Row) && !e.some((n) => n.accts.includes('w:cash'));
    const how = b.id === 'cash' || isOwnAsset(a) ? 'sum' : match(a, b) === 'surely' ? (a.type === 'digital' ? 'sum' : undefined) : ('two' as const);
    // Nothing to ask: an untouched cash wallet, the same card with the same balance, an address whose coins are read from the network.
    const clear: Answer | undefined = b.id === 'cash' && (empty(b, theirsE) || empty(a, oursE)) ? 'apart'
      : how === undefined && sameHeld(x, y) ? 'ours'
      : a.type === 'digital' && how === 'sum' && (!Object.keys(x.coins).length || !Object.keys(y.coins).length) ? 'apart' : undefined;
    if (!clear) questions.push({ id: b.id, ours: a, theirs: b, a: x, b: y, ...(how ? { apart: how } : {}) });
    const answer = clear ?? o.answers?.[b.id] ?? (how ? 'apart' : 'ours');
    if (answer === 'apart' && how === 'two') add(b);
    else become(a, b, answer);
  }
  // What a coin cost: one wallet per coin on every device. It follows the places the coin is kept at.
  if (!kin) {
    const keeps = (w: Wallet, e: Entry[], key: string) => holdsCoins(w) && !w.archived && (!!held(w, e).coins[key] || !!w.crypto?.bals.some((x) => x.coin === key && x.amount > 0));
    for (const b of theirsW.filter((w) => w.id.startsWith('coin.') && !wasId('wallets', w.id))) {
      const a = find('wallets', b.id) as unknown as Wallet | undefined;
      if (!a) {
        put('wallets', noteWas('wallets', b as unknown as Row, b.id));
        target.set(b.id, held(b, theirsE, totB));
        continue;
      }
      const key = b.id.slice(5);
      const [x, y] = [held(a, oursE, totA), held(b, theirsE, totB)];
      const at = theirsW.filter((w) => keeps(w, theirsE, key));
      const mine = oursW.filter((w) => keeps(w, oursE, key));
      const read = (w: Wallet) => w.type === 'digital' && answered.get(w.id) === 'apart' && !held(w, theirsE, totB).coins[key];
      const same = (x.qty || x.rials) && (y.qty || y.rials) && at.length;
      const all = same && at.every((w) => answered.get(w.id) === 'ours' || read(w)) ? 'ours'
        : same && at.every((w) => answered.get(w.id) === 'theirs') && mine.every((w) => at.some((v) => m.wallets.get(v.id) === w.id)) ? 'theirs' : 'apart';
      // Its history: of the side that counts, or of both.
      const [la, lb] = [coinLots(a, oursW), coinLots(b, theirsW).map((l) => point(l, m))];
      const lots = all === 'ours' ? la : all === 'theirs' ? lb : [...la, ...lb.map((l) => (la.some((n) => n.id === l.id) ? { ...l, id: `${l.id}:${o.src}` } : l))];
      put('wallets', noteWas('wallets', (all === 'ours' ? a : withLots(a, lots)) as unknown as Row, b.id));
      target.set(b.id, all === 'ours' ? x : all === 'theirs' ? y : plus(x, y));
    }
  }
  for (const t of ['recurring', 'plans', 'cheques'] as const) joinTable(t);
  // An asset kept at a broker (or some of it), whose account may have another id now.
  for (const w of [...list('wallets')]) if (w.asset && !(o.ours.wallets ?? []).includes(w) && point(w.asset, m) !== w.asset) put('wallets', { ...w, asset: point(w.asset, m) });

  // ---- transactions
  const entryIds = new Map<string, string>();
  const free = new Map(oursE.map((e) => [e.id, e]));
  const bySms = new Map<string, Entry>();
  const bySrc = new Map<string, Entry>();
  const bySame = new Map<string, Entry[]>();
  const srcKey = (e: Entry) => (e.src && e.src.kind !== 'sms' ? [e.src.kind, e.src.id, e.src.kind === 'rec' ? e.src.due : e.src.n ?? e.src.act].join('|') : '');
  const sameKey = (e: Entry) => (e.time ? [e.kind, e.date, e.time, norm(e.note), moves(e, true)].join('|') : '');
  for (const e of oursE) {
    for (const id of smsIds(e)) bySms.set(id, e);
    if (srcKey(e)) bySrc.set(srcKey(e), e);
    if (sameKey(e)) bySame.set(sameKey(e), [...(bySame.get(sameKey(e)) ?? []), e]);
  }
  const theirIds = new Set(theirsE.map((e) => e.id));
  const stamp = (e: Entry, side: Wallet[]) => homes.reduce((x, [id, home]) => (home && side.some((w) => w.id === id) && x.accts.includes('w:' + id) ? moveTrades(x, id, id, home) : x), e);
  if (homes.length) for (const e of oursE) if (stamp(e, oursW) !== e) put('entries', stamp(e, oursW) as unknown as Row);
  for (const raw of theirsE) {
    const p = point(stamp(raw, theirsW), m);
    const e: Entry = p === raw ? raw : { ...p, accts: acctsOf(p.lines) };
    const mine = find('entries', e.id);
    if (mine) {
      if (theirsAt('entries', raw as unknown as Row) > oursAt('entries', mine)) put('entries', e as unknown as Row);
      continue;
    }
    const usable = (x?: Entry) => (x && free.has(x.id) && !theirIds.has(x.id) ? x : undefined);
    const ids = smsIds(e);
    // The same SMS on the same account; a whole group counts as one only when we have all of it.
    const sms = ids.length ? usable(bySms.get(ids[0])) : undefined;
    const bySmsSame = sms && ids.every((id) => bySms.get(id) === sms) && (smsIds(sms).length > ids.length || moves(sms, false) === moves(e, false)) ? sms : undefined;
    // Two different cash wallets added together: two equal payments are two payments.
    const mixed = [...summed].some((id) => e.accts.includes('w:' + id)) && !kin;
    const twin = (usable(free.get(wasId('entries', e.id) ?? '')) ?? bySmsSame ?? usable(bySrc.get(srcKey(e)))) ?? (mixed || ids.length || !sameKey(e) ? undefined : bySame.get(sameKey(e))?.find((x) => usable(x)));
    if (twin) {
      entryIds.set(e.id, twin.id);
      if (smsIds(twin).length <= 1) free.delete(twin.id);
      // The side that says what it was for tells more than a bare bank SMS.
      const better = twin.src?.act === 'todo' && e.src?.act !== 'todo' && ids.length <= 1;
      if (!wasId('entries', e.id)) put('entries', noteWas('entries', (better ? { ...e, id: twin.id, createdAt: twin.createdAt } : find('entries', twin.id)!) as Row, e.id));
    } else if (!gone('entries', raw as unknown as Row)) put('entries', e as unknown as Row);
  }

  // ---- budgets: one limit per category; the one set last stays
  for (const b of theirs('budgets')) {
    const id = b.id.startsWith('c:') ? 'c:' + (m.categories.get(b.id.slice(2)) ?? b.id.slice(2)) : b.id;
    const mine = find('budgets', id);
    if (mine ? theirsAt('budgets', b) > oursAt('budgets', mine) : !gone('budgets', b)) put('budgets', { ...b, id });
  }

  // ---- deleted on our side, but something that came in still needs it
  for (let again = true; again; ) {
    again = false;
    const used = new Set<string>();
    for (const e of list('entries')) for (const a of e.accts ?? []) used.add(a);
    for (const c of list('categories')) if (c.parentId) used.add('c:' + c.parentId);
    for (let i = dropped.length - 1; i >= 0; i--) {
      const [t, r] = dropped[i];
      if (!used.has(({ wallets: 'w:', people: 'p:', categories: 'c:' } as Record<string, string>)[t] + r.id)) continue;
      dropped.splice(i, 1);
      put(t, point(r, m));
      again = true;
    }
  }

  // ---- every account ends with the balance it must have
  const entries = list('entries') as unknown as Entry[];
  const totals = accountTotals(entries);
  for (const [id, want] of target) {
    const row = find('wallets', id);
    if (!row) continue;
    const w = row as unknown as Wallet;
    const is = held(w, entries, totals);
    if (sameHeld(is, want)) continue;
    const next: Row = { ...row, initialBalance: (w.initialBalance || 0) + want.rials - is.rials };
    if (w.asset && Math.abs(want.qty - is.qty) >= EPS) {
      next.asset = { ...w.asset, qty0: roundQty(w.asset.qty0 + want.qty - is.qty) };
    }
    // Its list of what was owned says the same: a difference becomes a line of its own.
    if (w.asset?.lots) next.asset = withLots(next as unknown as Wallet, lotsOf(next as unknown as Wallet)).asset;
    else if (w.asset && next.asset) delete next.asset.price0;
    if (holdsCoins(w)) {
      const more: Holding[] = [];
      for (const k of new Set([...Object.keys(want.coins), ...Object.keys(is.coins)])) {
        const d = roundQty((want.coins[k] ?? 0) - (is.coins[k] ?? 0));
        if (Math.abs(d) >= EPS) more.push({ id: newId(), asset: k, amount: String(d) });
      }
      if (more.length) next.holdings = [...(w.holdings ?? []), ...more];
    }
    put('wallets', next);
  }
  return { tables: out, questions, entryIds };
}
