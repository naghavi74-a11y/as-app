import { useLiveQuery } from 'dexie-react-hooks';
import { assetByCode } from '../data/assets';
import { TRANSFER_FEE_CATEGORY } from '../data/categories';
import { db, newId, type Category, type ChainItem, type Tx, type Wallet } from './db';
import type { Lang } from './i18n';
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

export const usePrices = (): PriceMap => {
  const list = useLiveQuery(() => db.prices.toArray(), []) ?? [];
  return new Map(list.map((p) => [p.asset, p]));
};

export const useAllTxs = () => useLiveQuery(() => db.txs.toArray(), []) ?? [];

export const useTxsBetween = (from: string, to: string) =>
  useLiveQuery(() => db.txs.where('date').between(from, to, true, true).toArray(), [from, to]) ?? [];

/** Rial balance of every cash and bank wallet. */
export function computeBalances(wallets: Wallet[], txs: Tx[]): Map<string, number> {
  const bal = new Map<string, number>();
  for (const w of wallets) bal.set(w.id, w.initialBalance || 0);
  const add = (id: string | undefined, v: number) => {
    if (id && bal.has(id)) bal.set(id, bal.get(id)! + v);
  };
  for (const t of txs) {
    if (t.kind === 'expense') add(t.walletId, -t.amount);
    else if (t.kind === 'income') add(t.walletId, t.amount);
    else {
      add(t.walletId, -t.amount - (t.fee || 0));
      add(t.toWalletId, t.amount);
    }
  }
  return bal;
}

/** Everything a digital wallet holds: chain readings plus amounts typed by hand. */
export function digitalHoldings(w: Wallet): { asset: string; amount: number; source: string }[] {
  const out: { asset: string; amount: number; source: string }[] = [];
  for (const i of (w.chainCache?.items ?? []) as ChainItem[]) out.push({ asset: i.asset, amount: i.amount, source: i.network });
  for (const h of w.holdings ?? []) out.push({ asset: h.asset, amount: Number(h.amount) || 0, source: 'manual' });
  return out;
}

/** Rial value of a digital wallet; `missing` lists assets that have no price yet. */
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

export function categoryIcon(cats: Category[], id: string | undefined): string | undefined {
  return cats.find((c) => c.id === id)?.icon;
}

// ---------------- actions ----------------
export async function saveTx(input: Omit<Tx, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) {
  const now = Date.now();
  if (input.id) {
    const old = await db.txs.get(input.id);
    await db.txs.put({ ...old!, ...input, id: input.id, updatedAt: now } as Tx);
    return input.id;
  }
  const id = newId();
  await db.txs.add({ ...input, id, createdAt: now, updatedAt: now } as Tx);
  return id;
}

/** Deletes and returns the transaction so it can be restored with Undo. */
export async function deleteTx(id: string): Promise<Tx | undefined> {
  const old = await db.txs.get(id);
  await db.txs.delete(id);
  return old;
}

export const restoreTx = (tx: Tx) => db.txs.put(tx);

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
export const setCategoryHidden = (id: string, archived: boolean) => db.categories.update(id, { archived });

export async function saveWallet(w: Partial<Wallet> & Pick<Wallet, 'type'>) {
  if (w.id) {
    await db.wallets.update(w.id, w);
    return w.id;
  }
  const count = await db.wallets.count();
  const id = newId();
  await db.wallets.add({
    initialBalance: 0,
    archived: false,
    name: '',
    ...w,
    id,
    order: count,
    createdAt: Date.now(),
  } as Wallet);
  return id;
}

export const archiveWallet = (id: string) => db.wallets.update(id, { archived: true });

export { TRANSFER_FEE_CATEGORY };
