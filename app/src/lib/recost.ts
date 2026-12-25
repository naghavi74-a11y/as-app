/**
 * When what an asset cost changes, the sales after it change too (0.18.4, Shahab: "when the purchase price is changed,
 * recalculate the profit"). A sale keeps the cost of what was sold (its share of the average at that moment). Until 0.18.4
 * that stayed as it was after an older buy was corrected, so the cost, the average and the profit of what is left were wrong.
 *
 * `recostPlan()` walks one asset's buys and sales by date and works the cost of each sale out again; money amounts,
 * quantities, accounts and fees never change, only cost and profit, and every entry stays balanced.
 */
import { costOf, sellLegs } from './assets';
import { acctsOf, db, type Entry, type Leg, type OwnedLot, type Wallet } from './db';
import { assetMoves, isBalanced, linesFor, sortKey } from './ledger';
import { lotsOf } from './lots';

const EPS = 1e-9;
const r8 = (q: number) => Math.round(q * 1e8) / 1e8;

export interface RecostOpts {
  /** Only sales after this moment (a `sortKey`); older ones keep what they have. */
  from?: string;
  /** An entry that is right as it is: the one the user has just saved. */
  keep?: string;
  /** Coins: the whole of what was owned before is told now, so sales "of unknown cost" get their cost from it. */
  fill?: boolean;
}

const lotKey = (l: OwnedLot) => `${l.date} ${l.time ?? '99:99'}`;
interface Sold { cost: number; open: number; openQ: number }

/** The entries of `w` that must change, with their new numbers. */
export function recostPlan(w: Wallet, entries: Entry[], o: RecostOpts = {}): Entry[] {
  const coin = w.asset?.src.kind === 'coin';
  // What was owned from the start; units written down later come in on their day (0.24.0).
  const lots = lotsOf(w).filter((l) => !coin || l.cost > 0);
  const later = lots.filter((l) => l.date).sort((a, b) => lotKey(a).localeCompare(lotKey(b)));
  const start = lots.filter((l) => !l.date);
  let held = r8(start.reduce((s, l) => s + l.q, 0));
  let cost = start.reduce((s, l) => s + l.cost, 0);
  const comeIn = (until: string) => {
    while (later.length && lotKey(later[0]) <= until) {
      const l = later.shift()!;
      held = r8(held + l.q);
      cost += l.cost;
    }
  };
  // A cost written for what was left after such sales (before 0.18.4) says nothing about the units sold.
  const keepOpen = coin && (w.asset?.qty0 ?? 0) > 0 && !o.fill;
  const out: Entry[] = [];

  /** One sale of `q` units for `amount`: its cost now. `was` = what it says today. */
  const sale = (q: number, amount: number, was: Sold, fixed: boolean): Sold => {
    let now = was;
    if (!fixed && !coin) {
      // Sold more than there was at that date (written down in another order): left alone.
      if (q <= held + EPS) now = { cost: costOf(q, held, cost), open: 0, openQ: 0 };
    } else if (!fixed) {
      const mine = keepOpen && was.openQ > 0 ? Math.max(0, q - was.openQ) : q;
      if (held <= EPS || mine <= EPS) now = { cost: 0, open: amount, openQ: r8(q) };
      else if (mine >= held - EPS) {
        const openQ = Math.max(0, r8(q - held));
        now = { cost, open: Math.round((amount * openQ) / q), openQ };
      } else if (was.openQ < 0) now = { cost, open: 0, openQ: r8(q - held) }; // everything went, some of it as network fees
      else {
        const openQ = r8(q - mine);
        now = { cost: Math.round((cost * mine) / held), open: Math.round((amount * openQ) / q), openQ };
      }
    }
    held = Math.max(0, r8(held - q + (coin ? now.openQ : 0)));
    cost -= now.cost;
    return now;
  };

  const mine = entries.filter((e) => assetMoves(e).some((m) => m.w === w.id)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  for (const e of mine) {
    comeIn(sortKey(e));
    const fixed = e.id === o.keep || (!!o.from && sortKey(e) < o.from);
    const m = e.meta;
    let next: Entry | undefined;
    if (e.aq) {
      if (e.aq.q > 0) {
        held = r8(held + e.aq.q);
        cost += m.form === 'simple' ? m.amount : 0;
      } else if (m.form === 'combined') {
        const money = m.legs.find((l) => l.side === 'to' && l.type === 'wallet');
        const was: Sold = { cost: m.legs.find((l) => l.side === 'from' && l.type === 'wallet' && l.ref === w.id)?.amount ?? 0, open: money?.open ?? 0, openQ: e.aq.openQ ?? 0 };
        const now = sale(-e.aq.q, money?.amount ?? 0, was, fixed);
        if (money && differ(was, now)) {
          const { openQ: _old, ...aq } = e.aq;
          next = { ...e, meta: { ...m, legs: sellLegs(w.id, money.ref, money.amount, now.cost, now.open) }, aq: { ...aq, ...(now.openQ ? { openQ: now.openQ } : {}) } };
        }
      }
    } else if (m.form === 'combined') {
      let changed = false;
      const legs = m.legs.map((l): Leg => {
        if (l.type !== 'wallet' || l.ref !== w.id || !l.q) return l;
        if (l.side === 'to') {
          held = r8(held + l.q);
          cost += l.amount;
          return l;
        }
        const was: Sold = { cost: l.cost ?? 0, open: l.open ?? 0, openQ: l.openQ ?? 0 };
        const now = sale(l.q, l.amount, was, fixed || l.cost === undefined);
        if (!differ(was, now)) return l;
        changed = true;
        const { open: _o, openQ: _q, ...rest } = l;
        return { ...rest, cost: now.cost, ...(now.open ? { open: now.open } : {}), ...(now.openQ ? { openQ: now.openQ } : {}) };
      });
      if (changed) next = { ...e, meta: { ...m, legs } };
    }
    if (!next) continue;
    const lines = linesFor(next.kind, next.meta);
    if (isBalanced(lines)) out.push({ ...next, lines, accts: acctsOf(lines) });
  }
  return out;
}
const differ = (a: Sold, b: Sold) => a.cost !== b.cost || a.open !== b.open || Math.abs(a.openQ - b.openQ) > EPS;

/** Works the sales of these assets out again and saves them. Returns the entries as they were, for an undo. */
export async function recost(assetIds: Iterable<string>, o: RecostOpts = {}): Promise<Entry[]> {
  const old: Entry[] = [];
  for (const id of new Set(assetIds)) {
    const w = await db.wallets.get(id);
    if (!w?.asset) continue;
    const entries = await db.entries.toArray();
    const next = recostPlan(w, entries, o);
    if (!next.length) continue;
    const byId = new Map(entries.map((e) => [e.id, e]));
    old.push(...next.map((e) => byId.get(e.id)!));
    const now = Date.now();
    await db.entries.bulkPut(next.map((e) => ({ ...e, updatedAt: now })));
  }
  return old;
}

/** After an entry was saved, deleted or put back: the later sales of its assets. */
export async function recostAfter(before: Entry | undefined, after: Entry | undefined) {
  const both = [before, after].filter((e): e is Entry => !!e);
  const ids = both.flatMap((e) => assetMoves(e).map((m) => m.w));
  if (!ids.length) return;
  await recost(ids, { from: both.map(sortKey).sort()[0], keep: after?.id });
}
