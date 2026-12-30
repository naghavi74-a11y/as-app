/**
 * The colour of a category's icon (0.34.0, Shahab: ten colours, `--cat-1`…`--cat-10` in tokens.css). It belongs to the main category and its
 * sub-categories share it. A ready-made one gets its colour by its place in the app's own list, so dragging the list never changes a colour; the
 * user's own ones by their id.
 */
import { EXPENSE_TREE, INCOME_TREE } from '../data/categories';
import type { Category } from './db';

export const CAT_COLORS = 10;
const place = new Map([EXPENSE_TREE, INCOME_TREE].flatMap((tree) => tree.map((c, i) => [c.id, i] as const)));

export function catColor(cats: Category[], id?: string): string {
  const byId = (x?: string | null) => cats.find((c) => c.id === x);
  let root = byId(id);
  if (!root) return 'var(--cat-10)';
  for (let up = byId(root.parentId); up; up = byId(up.parentId)) root = up;
  const n = place.get(root.into ?? root.id) ?? [...root.id].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return `var(--cat-${(n % CAT_COLORS) + 1})`;
}
