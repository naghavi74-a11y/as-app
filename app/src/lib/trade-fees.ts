/**
 * What a broker or an exchange takes from a trade (0.18.0, Shahab). Stocks, funds and bonds: the commission guide Shahab
 * sent (rates of 1405), checked against a second published table where there was one. Coins: a percent of the trade, from the
 * account (data/venues.ts gives a starting value).
 *
 * A rate is a list of parts (broker, exchange, depository…), each rounded and capped on its own, as on a broker's
 * statement. Newest first, by date: a trade of last year is worked out with last year's rate. A new tariff = a new row.
 * Only a suggestion: the form always lets the user type what the statement says.
 */
import type { FundKind } from '../data/assets';
import type { AssetInfo } from './db';
import { faLetters, kindOf, marketOf } from './tse-kind';

export type TradeKind = 'tse' | 'otc' | 'equity' | 'mixed' | 'fixed' | 'gold' | 'estate' | 'fof' | 'private' | 'fund' | 'bond' | 'housing' | 'coinCert' | 'bullion' | 'option' | 'coin';
export type TradeSide = 'buy' | 'sell';

/** Percent of price × quantity, and the most it can be (rials). */
type Part = [percent: number, cap?: number];
interface Tariff {
  /** In force from this day (Gregorian). */
  from: string;
  buy: Part[];
  sell: Part[];
  /** A fixed fee in rials instead of a percent. */
  flat?: number;
}

const M = 1_000_000;
const START = '0000-00-00';
/** 1 Aban 1404: the ceilings of traded funds were doubled. */
const ABAN_1404 = '2025-10-23';
/** Sale of shares: 0.38% to broker and market bodies + 0.5% tax. No published caps for the sale side. */
const SHARE_SALE: Part[] = [[0.304], [0.0256], [0.0144], [0.012], [0.024], [0.5]];
const one = (from: string, buy: number, sell = buy): Tariff => ({ from, buy: [[buy]], sell: [[sell]] });
const BOND: Part[] = [[0.06, 5 * M], [0.01, 2 * M], [0.0015, 0.6 * M], [0.001, 0.4 * M]];

export const TRADE_TARIFFS: Record<Exclude<TradeKind, 'coin'>, Tariff[]> = {
  tse: [{ from: START, buy: [[0.304, 30 * M], [0.0256, 30 * M], [0.0096, 16 * M], [0.008, 8 * M], [0.024, 10 * M]], sell: SHARE_SALE }],
  otc: [{ from: START, buy: [[0.304, 30 * M], [0.0256, 30 * M], [0.0096, 16 * M], [0.008, 12 * M], [0.016, 8 * M]], sell: SHARE_SALE }],
  equity: [one(ABAN_1404, 0.232, 0.2375), one(START, 0.116, 0.11875)],
  mixed: [one(ABAN_1404, 0.1215, 0.13225), one(START, 0.06075, 0.066125)],
  fixed: [one(ABAN_1404, 0.0375), one(START, 0.01875)],
  gold: [one(START, 0.12)],
  // Real estate funds: the new rate is the guide's own estimate (twice the old one).
  estate: [one(ABAN_1404, 0.03625), one(START, 0.018125)],
  // Funds of funds, and private, venture and project funds: only the old rates were found; the new ones are twice as much, like every other kind's.
  fof: [one(ABAN_1404, 0.1135), one(START, 0.05675)],
  private: [one(ABAN_1404, 0.217), one(START, 0.1085)],
  fund: [{ from: START, buy: [], sell: [], flat: 2000 }],
  bond: [{ from: START, buy: BOND, sell: BOND }],
  housing: [{ from: START, buy: [[0.4, 10 * M], [0.04, 5 * M], [0.04, 5 * M], [0.01, 5 * M]], sell: [[0.24]] }],
  coinCert: [one(START, 0.125)],
  bullion: [{ from: START, buy: [[0.24, 40 * M]], sell: [[0.24, 40 * M]] }],
  option: [one(START, 0.103)],
};
export const STOCK_KINDS = Object.keys(TRADE_TARIFFS) as Exclude<TradeKind, 'coin'>[];

const tariffOf = (kind: Exclude<TradeKind, 'coin'>, date: string) => TRADE_TARIFFS[kind].find((x) => date >= x.from)!;

/** The whole rate in percent, to show (undefined: a fixed fee). */
export function tradeRate(kind: TradeKind, side: TradeSide, date: string, coinPercent = 0): number | undefined {
  if (kind === 'coin') return coinPercent;
  const x = tariffOf(kind, date);
  return x.flat ? undefined : Math.round(x[side].reduce((s, [p]) => s + p, 0) * 1e6) / 1e6;
}

/** The fee in whole rials for a trade worth `gross` rials (price × quantity). */
export function tradeFee(kind: TradeKind, side: TradeSide, gross: number, date: string, coinPercent = 0): number {
  if (!(gross > 0)) return 0;
  if (kind === 'coin') return Math.round((gross * coinPercent) / 100);
  const x = tariffOf(kind, date);
  // The small step is for the computer's own rounding (0.0256% of 10,000,000 is 2,560, not 2,559.99…).
  return x.flat ?? x[side].reduce((s, [p, cap]) => s + Math.min(Math.round((gross * p) / 100 + 1e-7), cap ?? Infinity), 0);
}

/** Price × quantity when `net` is what leaves the account (buy) or comes in (sale), the fee included. */
export function grossOf(net: number, side: TradeSide, fee: (gross: number) => number): number {
  let g = net;
  for (let i = 0; i < 30; i++) {
    const next = side === 'buy' ? net - fee(g) : net + fee(g);
    if (next === g) break;
    g = next;
  }
  return Math.max(0, g);
}

/** The tariff of each official kind of fund (docs/FUNDS.md: the sources, and which ones are estimates). */
const FUND_FEE: Record<FundKind, Exclude<TradeKind, 'coin'>> = {
  fixed: 'fixed', equity: 'equity', sector: 'equity', index: 'equity', leveraged: 'equity', mixed: 'mixed', guaranteed: 'mixed', commodity: 'gold',
  estate: 'estate', fof: 'fof', venture: 'private', private: 'private', project: 'private',
};

/**
 * The tariff of an asset, from what it is (tse-kind.ts), never from what was saved with it (0.26.0, Shahab). `sure` = the exchange says it;
 * else it is only the likely one, and the user's last pick for the asset comes first.
 */
export function feeKindOf(a: AssetInfo): { kind: TradeKind; sure: boolean } {
  if (a.src.kind === 'coin' || a.group === 'crypto') return { kind: 'coin', sure: true };
  const symbol = a.src.kind === 'tse' ? faLetters(a.src.symbol) : '';
  const name = faLetters(a.fullName ?? '');
  if (/^(تسه|تملی)/.test(symbol)) return { kind: 'housing', sure: true };
  if (/^اختیار/.test(name)) return { kind: 'option', sure: true };
  if (/^گواهی سپرده/.test(name) && /سکه|شمش/.test(name)) return { kind: /سکه/.test(name) ? 'coinCert' : 'bullion', sure: true };
  const k = kindOf(a);
  if (!k) return { kind: 'tse', sure: false };
  if (k.kind === 'bond') return { kind: 'bond', sure: k.sure };
  if (k.kind !== 'stock') return { kind: FUND_FEE[k.kind], sure: k.sure };
  const market = marketOf(a);
  return { kind: market ?? 'tse', sure: k.sure && !!market };
}
