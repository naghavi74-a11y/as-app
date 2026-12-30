import { venueByCode } from '../data/venues';
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { isAppCategory, seedName, TRANSFER_FEE_CATEGORY } from '../data/categories';
import { presetById } from '../data/assets';
import { db, newId, type Budget, type Category, type Cheque, type Entry, type EntryKind, type EntryMeta, type EntrySource, type Person, type Plan, type Tag, type Wallet } from './db';
import { budgetStatus, monthOf } from './reports';
import type { Lang } from './i18n';
import { todayISO } from './jalali';
import { accountTotals, acctsOf, isBalanced, linesFor } from './ledger';
import type { PriceMap } from './prices';
import { digitalTotal } from './crypto/portfolio';
import { coinName } from './crypto/coins';
import { recostAfter } from './recost';
import { foldCats } from './retired';

// ---------------- names ----------------
export function catName(c: Category | undefined, lang: Lang): string {
  if (!c) return '';
  return c.name || (c.builtin && seedName(c.into ?? c.id, lang)) || (lang === 'fa' ? c.fa : c.en) || c.fa || c.en || '';
}

/** An exchange's or broker's name in the app's language; '' when the code is unknown. */
export function venueName(code: string | undefined, lang: Lang): string {
  const v = venueByCode(code);
  if (!v) return '';
  if (v.kind === 'exchange') return lang === 'fa' ? v.fa : v.en;
  return lang === 'fa' ? `کارگزاری ${v.fa}` : `${v.en} Broker`;
}

export function walletName(w: Wallet | undefined, lang: Lang): string {
  if (!w) return '';
  // Coins and currencies (0.9.8) always show their official name, in the app's language.
  if (w.type === 'asset' && (w.asset?.group === 'coin' || w.asset?.group === 'currency')) {
    const p = presetById(w.asset.preset);
    if (p) return lang === 'fa' ? p.fa : p.en;
  }
  if (w.type === 'asset' && w.asset?.src.kind === 'coin') return coinName(w.asset.src.key, lang);
  if (w.name) return w.name;
  if (w.venue) return venueName(w.venue, lang);
  if (w.builtin === 'cash') return lang === 'fa' ? 'نقد' : 'Cash';
  return '';
}

// ---------------- live data hooks ----------------
export const useWallets = (includeArchived = false) =>
  useLiveQuery(async () => {
    const all = await db.wallets.orderBy('order').toArray();
    return includeArchived ? all : all.filter((w) => !w.archived);
  }, [includeArchived]) ?? [];

/** As they are shown (retired.ts); what changes one always goes by its id. */
export const useCategories = () => useLiveQuery(async () => foldCats(await db.categories.orderBy('order').toArray()), []) ?? [];

export const usePeople = (includeArchived = false) =>
  useLiveQuery(async () => {
    const all = await db.people.orderBy('name').toArray();
    return includeArchived ? all : all.filter((p) => !p.archived);
  }, [includeArchived]) ?? [];

/** The same map until a price changes, so that what is worked out from it isn't worked out again on every render. */
export const usePrices = (): PriceMap => {
  const list = useLiveQuery(() => db.prices.toArray(), []);
  return useMemo(() => new Map((list ?? []).map((p) => [p.asset, p])), [list]);
};

export const useEntries = () => useLiveQuery(() => db.entries.toArray(), []) ?? [];

export const useEntriesBetween = (from: string, to: string) =>
  useLiveQuery(() => db.entries.where('date').between(from, to, true, true).toArray(), [from, to]) ?? [];

/** Value of a digital wallet in rials (addresses read from the networks, amounts typed by hand, coins bought in the app). */
export function digitalValue(w: Wallet, prices: PriceMap, entries: Entry[]): { rials: number; missing: string[] } {
  return digitalTotal(w, prices, entries);
}

// ---------------- category tree helpers ----------------
/** The categories of one level, for lists to pick from: never a deleted one. */
export function childrenOf(cats: Category[], parentId: string | null, kind?: Category['kind'], includeArchived = false) {
  return cats
    .filter((c) => c.parentId === parentId && (!kind || c.kind === kind) && !c.gone && (includeArchived || !c.archived))
    .sort((a, b) => a.order - b.order);
}

export function categoryPath(cats: Category[], id: string | undefined, lang: Lang): string {
  if (!id) return '';
  const byId = new Map(cats.map((c) => [c.id, c]));
  const names: string[] = [];
  let cur = byId.get(id);
  while (cur) {
    names.unshift(catName(cur, lang));
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return names.join(' › ');
}

// ---------------- entries ----------------
export const useBudgets = () => useLiveQuery(() => db.budgets.toArray(), []) ?? [];

/** Budgets over their limit in the month of an entry from the past; this month's are told by components/BudgetAlert.tsx (0.20.0). */
async function overBudgets(date: string): Promise<Set<string>> {
  const budgets = await db.budgets.toArray();
  if (!budgets.length) return new Set();
  const { y, m } = monthOf(date);
  const now = monthOf(todayISO());
  if (y === now.y && m === now.m) return new Set();
  const [entries, cats] = await Promise.all([db.entries.toArray(), db.categories.toArray()]);
  return new Set(budgetStatus(budgets, entries, cats, y, m).filter((s) => s.over).map((s) => s.budget.id));
}

/** Saves an entry and returns the budgets this save pushed over their limit. */
export async function saveEntry(input: EntryInput): Promise<{ id: string; newlyOver: string[] }> {
  const before = await overBudgets(input.date);
  const id = await writeEntry(input);
  const after = await overBudgets(input.date);
  return { id, newlyOver: [...after].filter((b) => !before.has(b)) };
}

export const setBudget = (id: string, amount: number) => db.budgets.put({ id, amount, createdAt: Date.now() } satisfies Budget);
export const removeBudget = (id: string) => db.budgets.delete(id);

type EntryInput = { id?: string; kind: EntryKind; date: string; time?: string; note?: string; meta: EntryMeta; tags?: string[]; src?: EntrySource; aq?: Entry['aq'] };
async function writeEntry(input: EntryInput) {
  const lines = linesFor(input.kind, input.meta);
  if (!isBalanced(lines)) throw new Error('Unbalanced entry');
  const now = Date.now();
  const base = { kind: input.kind, date: input.date, time: input.time || undefined, note: input.note || undefined, meta: input.meta, lines, accts: acctsOf(lines), tags: input.tags?.length ? input.tags : undefined, ...(input.src ? { src: input.src } : {}), ...(input.aq ? { aq: input.aq } : {}) };
  if (input.id) {
    // The form is the whole entry: an asset trade that became something else keeps no quantity (0.13.0).
    const was = await db.entries.get(input.id);
    const { aq: _aq, ...old } = was ?? ({ createdAt: now } as Entry);
    const next: Entry = { ...old, ...base, id: input.id, updatedAt: now };
    // An entry from a bank SMS: saving any form means the user said what it was (0.13.0), so it waits no more.
    if (!input.src && next.src?.kind === 'sms' && next.src.act) {
      const { act: _done, ...src } = next.src;
      next.src = src;
    }
    await db.entries.put(next);
    await recostAfter(was, next);
    return input.id;
  }
  const id = newId();
  await db.entries.add({ ...base, id, createdAt: now, updatedAt: now });
  return id;
}

export async function deleteEntry(id: string): Promise<Entry | undefined> {
  const old = await db.entries.get(id);
  await db.entries.delete(id);
  await recostAfter(old, undefined);
  return old;
}

export async function restoreEntry(e: Entry) {
  await db.entries.put(e);
  await recostAfter(undefined, e);
}

// ---------------- categories ----------------
export async function addCategory(parentId: string | null, kind: Category['kind'], name: string, icon?: string) {
  const all = (await db.categories.toArray()).filter((c) => c.parentId === parentId && c.kind === kind);
  const parent = parentId ? await db.categories.get(parentId) : undefined;
  const id = 'u.' + newId();
  await db.categories.add({
    id,
    parentId,
    kind,
    name,
    icon: icon ?? parent?.icon ?? 'Tag',
    order: all.length ? Math.max(...all.map((c) => c.order)) + 1 : 0,
    archived: false,
    builtin: false,
  });
  return id;
}

export const renameCategory = (id: string, name: string) => db.categories.update(id, { name });
export const setCategoryIcon = (id: string, icon: string) => db.categories.update(id, { icon });

/** A category and everything under it. */
export function subtreeIds(all: Category[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const c of all) if (c.parentId === out[i]) out.push(c.id);
  return out;
}

/** How many entries stand under these categories. */
export const categoryUses = (ids: string[]) => db.entries.where('accts').anyOf(ids.map((x) => 'c:' + x)).distinct().count();

/**
 * Deletes a category with its sub-categories, always (0.37.0, Shahab; before, one with entries could only be hidden). What nothing needs is really
 * deleted. One that past entries, a repeating item, a plan, a cheque or the app itself uses only leaves every list (`gone`), like a deleted account:
 * no entry changes and its name still stands there and in the reports. Their budgets go too. Returns what puts everything back (undo).
 */
export async function deleteCategory(id: string) {
  return db.transaction('rw', [db.categories, db.entries, db.budgets, db.recurring, db.plans, db.cheques], async () => {
    const all = await db.categories.toArray();
    const ids = subtreeIds(all, id);
    const cats = all.filter((c) => ids.includes(c.id));
    const needed = new Set(ids.filter(isAppCategory));
    for (const x of ids) if (await db.entries.where('accts').equals('c:' + x).count()) needed.add(x);
    for (const r of await db.recurring.toArray()) needed.add(r.categoryId ?? '');
    for (const p of await db.plans.toArray()) needed.add(p.categoryId ?? '').add(p.interestCategory ?? '');
    for (const c of await db.cheques.toArray()) needed.add(c.categoryId ?? '').add(c.passedCategory ?? '');
    // The one above a kept one is kept too: it is part of its name.
    for (const c of [...cats].reverse()) if (subtreeIds(cats, c.id).some((x) => needed.has(x))) needed.add(c.id);
    const budgets = await db.budgets.bulkGet(ids.map((x) => 'c:' + x));
    await db.categories.bulkDelete(ids.filter((x) => !needed.has(x)));
    await db.categories.bulkPut(cats.filter((c) => needed.has(c.id)).map((c) => ({ ...c, archived: true, gone: true })));
    await db.budgets.bulkDelete(ids.map((x) => 'c:' + x));
    return { cats, budgets: budgets.filter((b): b is Budget => !!b) };
  });
}

export async function restoreCategories(removed: { cats: Category[]; budgets: Budget[] }) {
  await db.transaction('rw', db.categories, db.budgets, async () => {
    await db.categories.bulkPut(removed.cats);
    await db.budgets.bulkPut(removed.budgets);
  });
}
export const setCategoryHidden = (id: string, archived: boolean) => db.categories.update(id, { archived });

/**
 * The user's own order (Shahab, 0.14.1): `ids` = the categories of one level as they are shown now. Hidden ones that are
 * not on the screen keep their place. Every list to pick a category from uses this order (`childrenOf`).
 */
export async function orderCategories(ids: string[]) {
  await db.transaction('rw', db.categories, async () => {
    const all = foldCats(await db.categories.toArray());
    const first = all.find((c) => c.id === ids[0]);
    if (!first) return;
    const moved = new Set(ids);
    let k = 0;
    const next = childrenOf(all, first.parentId, first.kind, true).map((c) => (moved.has(c.id) ? ids[k++] : c.id));
    const was = new Map(all.map((c) => [c.id, c.order]));
    for (let i = 0; i < next.length; i++) if (was.get(next[i]) !== i) await db.categories.update(next[i], { order: i });
  });
}

// ---------------- wallets ----------------
export async function saveWallet(w: Partial<Wallet> & Pick<Wallet, 'type'>) {
  if (w.id) {
    await db.wallets.update(w.id, w);
    return w.id;
  }
  const count = await db.wallets.count();
  const id = newId();
  await db.wallets.add({ initialBalance: 0, archived: false, name: '', ...w, id, order: count, createdAt: Date.now() } as Wallet);
  return id;
}

/**
 * "There is this much cash now" at an exchange or broker (0.18.3): the difference goes into the cash it started with, so
 * every entry stays as it is. Money that came from another account is a transfer instead.
 */
export async function setCashNow(id: string, rials: number) {
  const w = await db.wallets.get(id);
  if (!w) return;
  const now = (w.initialBalance || 0) + (accountTotals(await db.entries.toArray()).get('w:' + id) ?? 0);
  if (now !== rials) await db.wallets.update(id, { initialBalance: (w.initialBalance || 0) + rials - now });
}

/** A digital wallet that is really an account at an exchange (0.18.3): its coins and addresses stay, and it has cash too. */
export const makeExchange = (w: Wallet, venue: string) => db.wallets.update(w.id, { type: 'exchange', venue });

/** Deleting an account: it is gone from every list; its past transactions (and so the reports) stay as they were. */
export const removeWallet = (id: string) => db.wallets.update(id, { archived: true });

// ---------------- people ----------------
export async function savePerson(p: Partial<Person> & Pick<Person, 'name'>) {
  if (p.id) {
    await db.people.update(p.id, p);
    return p.id;
  }
  const id = newId();
  await db.people.add({ role: 'other', archived: false, ...p, id, createdAt: Date.now() } as Person);
  return id;
}

/**
 * What there is of a person (0.20.0): `own` = the debts and payments recorded with them, which can go with them; `linked` =
 * combined transactions, cheques and old loans that also hold other things, so they always stay.
 */
export function personUse(id: string, entries: Entry[], cheques: Cheque[], plans: Plan[]): { own: Entry[]; linked: number } {
  const all = entries.filter((e) => e.accts.includes('p:' + id));
  const own = all.filter((e) => e.meta.form === 'person' && e.src?.kind !== 'cheque');
  return { own, linked: all.length - own.length + cheques.filter((c) => c.personId === id || c.passedTo === id).length + plans.filter((p) => p.personId === id).length };
}

/**
 * Deletes a person (Shahab, 0.20.0), with the records of their account or without them. When something with their name stays,
 * they only leave the lists (like a deleted account), so that it keeps its name. Returns what puts everything back.
 */
export async function deletePerson(id: string, withRecords: boolean): Promise<() => Promise<void>> {
  return db.transaction('rw', db.people, db.entries, db.cheques, db.plans, async () => {
    const person = await db.people.get(id);
    if (!person) return async () => undefined;
    const { own, linked } = personUse(id, await db.entries.where('accts').equals('p:' + id).toArray(), await db.cheques.toArray(), await db.plans.toArray());
    const gone = withRecords ? own : [];
    await db.entries.bulkDelete(gone.map((e) => e.id));
    if (linked || own.length > gone.length) await db.people.update(id, { archived: true });
    else await db.people.delete(id);
    return async () => {
      await db.transaction('rw', db.people, db.entries, async () => {
        await db.people.put(person);
        await db.entries.bulkPut(gone);
      });
    };
  });
}

export { TRANSFER_FEE_CATEGORY };

// ---------------- projects, events, household members ----------------
export const useTags = () => useLiveQuery(() => db.tags.orderBy('order').toArray(), []) ?? [];

export async function saveTag(t: Partial<Tag> & Pick<Tag, 'kind' | 'name'>): Promise<string> {
  if (t.id) {
    await db.tags.update(t.id, t);
    return t.id;
  }
  const id = newId();
  const last = await db.tags.orderBy('order').last();
  await db.tags.add({ ...t, id, order: (last?.order ?? 0) + 1, createdAt: Date.now() } as Tag);
  return id;
}

/** Removes a project/event/member and its label on entries (the entries themselves stay). Returns what to restore. */
export async function deleteTag(id: string): Promise<{ tag: Tag; entryIds: string[] } | undefined> {
  return db.transaction('rw', db.tags, db.entries, async () => {
    const tag = await db.tags.get(id);
    if (!tag) return undefined;
    const tagged = await db.entries.where('tags').equals(id).toArray();
    for (const e of tagged) {
      const left = (e.tags ?? []).filter((x) => x !== id);
      await db.entries.update(e.id, { tags: left.length ? left : undefined });
    }
    await db.tags.delete(id);
    return { tag, entryIds: tagged.map((e) => e.id) };
  });
}
export async function restoreTag(r: { tag: Tag; entryIds: string[] }) {
  await db.transaction('rw', db.tags, db.entries, async () => {
    await db.tags.put(r.tag);
    for (const id of r.entryIds) {
      const e = await db.entries.get(id);
      if (e) await db.entries.update(id, { tags: [...new Set([...(e.tags ?? []), r.tag.id])] });
    }
  });
}

// ---------------- What's due (0.6.0) ----------------
export const useRecurring = () => useLiveQuery(() => db.recurring.toArray(), []) ?? [];
export const usePlans = () => useLiveQuery(() => db.plans.toArray(), []) ?? [];
export const useCheques = () => useLiveQuery(() => db.cheques.toArray(), []) ?? [];
