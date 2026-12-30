/**
 * Categories the app no longer has (0.37.0, Shahab: "Loss on selling assets", "Repaying a personal loan"). Nothing changes in the saved data: past
 * entries, repeating items and other devices still use them. Whoever reads categories or adds up entries sees the category that stands for them
 * (`RETIRED` in data/categories.ts), so the totals stay right and the old name is nowhere.
 */
import { RETIRED } from '../data/categories';
import type { Category, Entry } from './db';

const LOSS = 'investing.loss';

/** The categories as they are shown. One the user gave a name of their own is theirs and stays (not the loss: the app records under it by itself). */
export function foldCats(cats: Category[]): Category[] {
  if (cats.some((c) => c.into)) return cats;
  const into = new Map<string, Category>();
  for (const [id, to] of Object.entries(RETIRED)) {
    const target = cats.find((c) => c.id === to);
    const own = cats.find((c) => c.id === id);
    if (target && (own ? id === LOSS || !own.name : id === LOSS)) into.set(id, target);
  }
  if (!into.size) return cats;
  const out = cats
    .filter((c) => !into.has(c.id))
    .map((c) => (c.parentId && into.has(c.parentId) ? { ...c, parentId: into.get(c.parentId)!.id } : c));
  for (const [id, to] of into) out.push({ ...to, id, archived: true, gone: true, into: to.id });
  return out;
}

/** The entries for adding up: what is on such a category counts for the one that stands for it. For reading only, never to be saved. */
export function foldEntries(entries: Entry[], cats: Category[]): Entry[] {
  const to = new Map(cats.filter((c) => c.into).map((c) => ['c:' + c.id, 'c:' + c.into]));
  if (!to.size || !entries.some((e) => e.accts.some((a) => to.has(a)))) return entries;
  return entries.map((e) =>
    e.accts.some((a) => to.has(a))
      ? { ...e, accts: [...new Set(e.accts.map((a) => to.get(a) ?? a))], lines: e.lines.map((l) => (to.has(l.a) ? { ...l, a: to.get(l.a)! } : l)) }
      : e);
}
