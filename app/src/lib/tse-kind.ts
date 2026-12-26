/**
 * What a symbol of the stock exchange is (0.26.0, Shahab: never guessed): a share, a bond, or one of the official kinds of funds. The one
 * place that decides it; the Assets screen, the forms and the trading fee (trade-fees.ts) all ask here.
 *
 * 1. The lists: data/funds.ts (official kind of every traded fund) and data/shares.ts (shares and their market).
 * 2. A symbol that isn't there: the exchange's own name, which says the kind ("…-اهرمی", "…-د", "ص.س.املاک…").
 * 3. The name doesn't tell: `undefined`, and the form asks. What was saved with an asset counts only then: before 0.18.3 the form
 *    kept "fixed income" for every fund whose kind the user hadn't changed, so gold and leveraged funds were in the wrong place.
 */
import { FUNDS, LISTED } from '../data/funds';
import { SHARES } from '../data/shares';
import type { FundKind } from '../data/assets';
import type { AssetInfo } from './db';

export type TseKind = 'stock' | FundKind | 'bond';

/** Arabic yeh / kaf → Persian (tsetmc writes symbols with Arabic letters). */
export const faLetters = (s: string) => (s ?? '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();

interface Known { name: string; kind: TseKind; market?: 'tse' | 'otc' }
const KNOWN = new Map<string, Known>([
  ...Object.entries(SHARES).flatMap(([market, l]) => l.map(([s, name]): [string, Known] => [s, { name, kind: 'stock', market: market as 'tse' | 'otc' }])),
  ...Object.entries(FUNDS).flatMap(([kind, l]) => l.map(([s, name]): [string, Known] => [s, { name, kind: kind as FundKind }])),
]);
/** A symbol the app knows; a right («فولادح») is known by its share. */
const known = (symbol: string): Known | undefined => {
  const s = faLetters(symbol);
  const share = s.endsWith('ح') ? KNOWN.get(s.slice(0, -1)) : undefined;
  return KNOWN.get(s) ?? (share?.kind === 'stock' ? { ...share, name: `حق تقدم ${share.name}` } : undefined);
};
/** Every symbol the app knows, for the search when the exchange's site can't be reached. */
export const knownSymbols = (): { symbol: string; name: string }[] => [...KNOWN].map(([symbol, k]) => ({ symbol, name: k.name }));

const FUND = /^(واحد\S* )?(صندوق|ص\. ?س\.?|ص س|ص سرمایه|ص\. ?ج\.|ص\. ?خ\.|ص\. ?خصوصی|س\. ?خ\.)/;
/** The kind in a fund's official name, most particular first: a leveraged fund's name also ends in "share fund". */
const BY_NAME: [FundKind, RegExp][] = [
  ['venture', /جسورانه|^ص\. ?(س\. ?)?ج\./],
  ['private', /خصوصی|^[صس]\. ?خ\./],
  ['project', /پروژه/],
  ['fof', /صندوق در صندوق|[-ـ] ?در صندوق$/],
  ['estate', /املاک|مستغلات|زمین و ?ساختمان/],
  ['guaranteed', /تضمین/],
  ['leveraged', /اهرم/],
  ['index', /شاخص/],
  ['sector', /بخشی|[-ـ] ?ب$/],
  ['mixed', /مختلط|[-ـ] ?م$/],
  ['fixed', /ثابت|[-ـ] ?د$/],
  ['equity', /[-ـ] ?(س|سهام|در ?سهام)$/],
  ['commodity', /طلا|نقره|زعفران|کالا|سکه|شمش/],
  ['equity', /سهام/],
];

/** Told by the exchange's name alone. */
export function kindByName(symbol: string, name: string): TseKind | undefined {
  const s = faLetters(symbol);
  // A fund typed by its name instead of a symbol.
  const n = faLetters(name) || (FUND.test(s) ? s : '');
  if (/^(اخزا|اراد|گام|تسه|تملی|صکوک)[\s\d۰-۹]/.test(s + ' ') || /^(اسناد ?خزانه|اوراق|صکوک|مرابحه|مشارکت|اجاره|سلف|گواهی|امتیاز تسهیلات)/.test(n)) return 'bond';
  if (!n) return undefined;
  // The exchange starts a fund's name with "fund"; only a real-estate fund was ever written without it, like a company.
  if (!FUND.test(n)) return /املاک|مستغلات/.test(n) ? undefined : 'stock';
  return BY_NAME.find(([, says]) => says.test(n))?.[0];
}

/** What a symbol is, or `undefined` when nothing says it for sure. */
export const tseKind = (hit: { symbol: string; name: string }): TseKind | undefined => known(hit.symbol)?.kind ?? kindByName(hit.symbol, hit.name);

type Instrument = Pick<AssetInfo, 'group' | 'sub' | 'src' | 'fullName'>;
/** What an asset of the user is; `sure`: by the lists or its name, not by what was saved. `undefined` = nothing of the exchange. */
export function kindOf(a: Instrument): { kind: TseKind; sure: boolean } | undefined {
  if (a.group !== 'stock' && a.group !== 'fund' && a.group !== 'bond') return undefined;
  const told = a.src.kind === 'tse' ? tseKind({ symbol: a.src.symbol, name: a.fullName ?? '' }) : undefined;
  return { kind: told ?? (a.group === 'fund' ? a.sub ?? 'equity' : a.group), sure: !!told };
}

/** The market a share is traded on, when it is known: the fee depends on it. */
export const marketOf = (a: Pick<AssetInfo, 'src' | 'market'>): 'tse' | 'otc' | undefined => a.market ?? (a.src.kind === 'tse' ? known(a.src.symbol)?.market : undefined);

/**
 * An asset with its right place, unit and kind; the same object when they are right already. One put right by a newer list stays as it is:
 * two devices of one account with different versions would otherwise correct each other for ever.
 */
export function rightKind<T extends AssetInfo>(a: T): T {
  const k = kindOf(a);
  if (!k?.sure || (a.listed ?? '') > LISTED) return a;
  const group = k.kind === 'stock' || k.kind === 'bond' ? k.kind : 'fund';
  const sub = group === 'fund' ? (k.kind as FundKind) : undefined;
  if (a.group === group && a.sub === sub) return a;
  const { sub: _, ...rest } = a;
  // A fund that was kept as a share is counted in units, not in shares.
  return { ...rest, group, ...(sub ? { sub } : {}), listed: LISTED, unit: a.group === group ? a.unit : group === 'stock' ? 'share' : 'unit' } as T;
}
