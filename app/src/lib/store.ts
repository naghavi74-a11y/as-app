import { useLiveQuery } from 'dexie-react-hooks';
import { assetByCode } from '../data/assets';
import { TRANSFER_FEE_CATEGORY } from '../data/categories';
import { db, newId, type Budget, type Category, type ChainItem, type Entry, type EntryKind, type EntryMeta, type Person, type Wallet } from './db';
import { budgetStatus, monthOf } from './reports';
import type { Lang } from './i18n';
import { acctsOf, isBalanced, linesFor } from './ledger';
import { unitPrice, type PriceMap } from './prices';

// ---------------- names ----------------
export function catName(c: Category | undefined, lang: Lang): string {
  if (!c) return '';
  return c.name || (lang === 'fa' ? c.fa : c.en) || c.fa || c.en || '';
}

export function walletName(w: Wallet | undefined, lang: Lang): string {
  if (!w) return '';
  if (w.name) return w.name;
  if (w.builtin === 'cash') return lang === 'fa' ? 'نقد' : 'Cash';
  return '';
}

// ---------------- live data hooks ----------------
export const useWallets = (includeArchived = false) =>
  useLiveQuery(async () => {
    const all = await db.wallets.orderBy('order').toArray();
    return includeArchived ? all : all.filter((w) => !w.archived);
  }, [includeArchived]) ?? [];

export const useCategories = () => useLiveQuery(() => db.categories.orderBy('order').toArray(), []) ?? [];

export const usePeople = (includeArchived = false) =>
  useLiveQuery(async () => {
    const all = await db.people.orderBy('name').toArray();
    return includeArchived ? all : all.filter((p) => !p.archived);
  }, [includeArchived]) ?? [];

export const usePrices = (): PriceMap => {
  const list = useLiveQuery(() => db.prices.toArray(), []) ?? [];
  return new Map(list.map((p) => [p.asset, p]));
};

export const useEntries = () => useLiveQuery(() => db.entries.toArray(), []) ?? [];

export const useEntriesBetween = (from: string, to: string) =>
  useLiveQuery(() => db.entries.where('date').between(from, to, true, true).toArray(), [from, to]) ?? [];

/** Everything a digital wallet holds: chain readings plus amounts typed by hand. */
export function digitalHoldings(w: Wallet): { asset: string; amount: number; source: string }[] {
  const out: { asset: string; amount: number; source: string }[] = [];
  for (const i of (w.chainCache?.items ?? []) as ChainItem[]) out.push({ asset: i.asset, amount: i.amount, source: i.network });
  for (const h of w.holdings ?? []) out.push({ asset: h.asset, amount: Number(h.amount) || 0, source: 'manual' });
  return out;
}

export function digitalValue(w: Wallet, prices: PriceMap): { rials: number; missing: string[] } {
  let rials = 0;
  const missing: string[] = [];
  for (const h of digitalHoldings(w)) {
    if (!h.amount) continue;
    const p = unitPrice(h.asset, prices);
    if (p.rials) rials += h.amount * p.rials;
    else if (!missing.includes(h.asset)) missing.push(h.asset);
  }
  return { rials: Math.round(rials), missing };
}

export const assetSymbol = (code: string) => assetByCode(code)?.symbol ?? code.toUpperCase();

// ---------------- category tree helpers ----------------
export function childrenOf(cats: Category[], parentId: string | null, kind?: Category['kind'], includeArchived = false) {
  return cats
    .filter((c) => c.parentId === parentId && (!kind || c.kind === kind) && (includeArchived || !c.archived))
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

/** Budgets that are over their limit in the entry's month; used to warn only when a save pushes one over. */
async function overBudgets(date: string): Promise<Set<string>> {
  const budgets = await db.budgets.toArray();
  if (!budgets.length) return new Set();
  const { y, m } = monthOf(date);
  const [entries, cats] = await Promise.all([db.entries.toArray(), db.categories.toArray()]);
  return new Set(budgetStatus(budgets, entries, cats, y, m).filter((s) => s.over).map((s) => s.budget.id));
}

/** Saves an entry and returns the budgets this save pushed over their limit. */
export async function saveEntry(input: { id?: string; kind: EntryKind; date: string; time?: string; note?: string; meta: EntryMeta }): Promise<{ id: string; newlyOver: string[] }> {
  const before = await overBudgets(input.date);
  const id = await writeEntry(input);
  const after = await overBudgets(input.date);
  return { id, newlyOver: [...after].filter((b) => !before.has(b)) };
}

export const setBudget = (id: string, amount: number) => db.budgets.put({ id, amount, createdAt: Date.now() } satisfies Budget);
export const removeBudget = (id: string) => db.budgets.delete(id);

async function writeEntry(input: { id?: string; kind: EntryKind; date: string; time?: string; note?: string; meta: EntryMeta }) {
  const lines = linesFor(input.kind, input.meta);
  if (!isBalanced(lines)) throw new Error('Unbalanced entry');
  const now = Date.now();
  const base = { kind: input.kind, date: input.date, time: input.time || undefined, note: input.note || undefined, meta: input.meta, lines, accts: acctsOf(lines) };
  if (input.id) {
    const old = await db.entries.get(input.id);
    await db.entries.put({ ...old!, ...base, id: input.id, updatedAt: now });
    return input.id;
  }
  const id = newId();
  await db.entries.add({ ...base, id, createdAt: now, updatedAt: now });
  return id;
}

export async function deleteEntry(id: string): Promise<Entry | undefined> {
  const old = await db.entries.get(id);
  await db.entries.delete(id);
  return old;
}

export const restoreEntry = (e: Entry) => db.entries.put(e);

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

/** Ids of categories that appear in at least one entry (live). Such categories can only be hidden. */
export function useUsedCategoryIds(): Set<string> {
  return (
    useLiveQuery(async () => {
      const used = new Set<string>();
      await db.entries.each((e) => {
        for (const a of e.accts) if (a.startsWith('c:')) used.add(a.slice(2));
      });
      return used;
    }) ?? new Set<string>()
  );
}

/**
 * Deletes a category with its sub-categories — only if none of them is used by an entry (checked again here).
 * Their budgets go too. Returns what was removed, so it can be put back (undo).
 */
export async function deleteCategory(id: string) {
  return db.transaction('rw', db.categories, db.entries, db.budgets, async () => {
    const all = await db.categories.toArray();
    const ids = subtreeIds(all, id);
    if (ids.includes(TRANSFER_FEE_CATEGORY)) throw new Error('category needed by the app');
    const inUse = await db.entries.where('accts').anyOf(ids.map((x) => 'c:' + x)).count();
    if (inUse) throw new Error('category in use');
    const cats = all.filter((c) => ids.includes(c.id));
    const budgets = await db.budgets.bulkGet(ids.map((x) => 'c:' + x));
    await db.categories.bulkDelete(ids);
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

export const archiveWallet = (id: string) => db.wallets.update(id, { archived: true });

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

export { TRANSFER_FEE_CATEGORY };
