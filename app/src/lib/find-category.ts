/** Finding a category by typing (0.37.0, Shahab): any spelling of the letters, with or without spaces, by its Persian or its English name. */
import { seedName } from '../data/categories';
import type { Category } from './db';
import type { Lang } from './i18n';
import { catName, childrenOf } from './store';
import { faLetters } from './tse-kind';

export const plain = (s?: string) => faLetters(s ?? '').toLowerCase().replace(/[آأإ]/g, 'ا').replace(/ة/g, 'ه').replace(/[\u064b-\u0652ـ]/g, '');
const joined = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');

/** How well a name answers what was typed: 0 = starts with it, 1 = a word in it does, 2 = somewhere inside; undefined = not at all. */
export function nameRank(name: string | undefined, typed: string): number | undefined {
  const q = joined(plain(typed));
  if (!q) return undefined;
  const words = plain(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const all = words.join('');
  if (all.startsWith(q)) return 0;
  if (words.some((_, i) => i > 0 && words.slice(i).join('').startsWith(q))) return 1;
  return all.includes(q) ? 2 : undefined;
}

export interface FoundCategory { cat: Category; /** The categories above it, for the small line. */ above: Category[] }

/** The best answers first; a main category that is found brings its sub-categories after everything that has the word itself. */
export function findCategories(cats: Category[], kind: Category['kind'], typed: string, lang: Lang): FoundCategory[] {
  const hits: (FoundCategory & { rank: number })[] = [];
  const walk = (above: Category[], under: boolean) => {
    for (const c of childrenOf(cats, above[above.length - 1]?.id ?? null, kind)) {
      const other = c.name ? undefined : seedName(c.id, lang === 'fa' ? 'en' : 'fa');
      const own = nameRank(catName(c, lang), typed);
      const byOther = nameRank(other, typed);
      const rank = own ?? (byOther !== undefined && byOther < 2 ? 3 : under ? 4 : undefined);
      if (rank !== undefined) hits.push({ cat: c, above, rank });
      walk([...above, c], under || (own !== undefined && own < 2));
    }
  };
  walk([], false);
  return hits.sort((a, b) => a.rank - b.rank).map(({ cat, above }) => ({ cat, above }));
}
