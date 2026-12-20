/**
 * Asset presets (0.9.7, Ali 18 Dec): what the Assets screen offers, with the unit and where the live price comes from.
 * tgju.org keys were checked on its pages / price file (call1.tgju.org/ajax.json), 18 Dec 2026. Prices there are in
 * rials. Platinum and copper are world prices in dollars, turned into rials with the free-market dollar.
 * Stocks, exchange-traded funds and bonds are found by symbol on tsetmc.com. Anything else gets a price typed by the user.
 */
import type { AssetInfo, AssetSource } from '../lib/db';

export interface AssetPreset {
  id: string;
  group: AssetInfo['group'];
  fa: string;
  en: string;
  unit: string;
  src: AssetSource;
  /** lucide icon name (components/CatIcon.tsx) or a short text badge. */
  badge?: string;
  /**
   * Back-up price when tgju can't be reached (0.9.8): worked out from Nobitex (PAXG = 1 ounce of fine gold, USDT) and
   * CoinGecko's exchange rates. Gold / silver: grams of fine metal in one unit. Currencies: the currency code.
   * Shown as "approximate" (coins have no bubble in it).
   */
  approx?: { metal: 'xau' | 'xag'; fine: number } | { fx: string };
}

/** Troy ounce in grams; pound in kilograms. */
const OUNCE_G = 31.1034768;
/** Grams in one mesghal (مثقال). */
export const MESGHAL_G = 4.6083;
const LB_KG = 0.45359237;

export const ASSET_PRESETS: AssetPreset[] = [
  // Gold and metals
  { id: 'gold18', group: 'metal', fa: 'طلای ۱۸ عیار', en: 'Gold 18k', unit: 'gram', src: { kind: 'tgju', key: 'geram18' }, approx: { metal: 'xau', fine: 0.75 } },
  { id: 'gold24', group: 'metal', fa: 'طلای ۲۴ عیار', en: 'Gold 24k', unit: 'gram', src: { kind: 'tgju', key: 'geram24' }, approx: { metal: 'xau', fine: 0.999 } },
  // Melted gold in grams (a tester, 20 Dec): the market quotes it per mesghal (4.6083 g), so ÷ 4.6083.
  { id: 'mesghal', group: 'metal', fa: 'طلای آبشده', en: 'Melted gold', unit: 'gram', src: { kind: 'tgju', key: 'mesghal', mul: 1 / MESGHAL_G }, approx: { metal: 'xau', fine: 0.705 } },
  { id: 'silver999', group: 'metal', fa: 'نقره ۹۹۹', en: 'Silver 999', unit: 'gram', src: { kind: 'tgju', key: 'silver_999' }, approx: { metal: 'xag', fine: 0.999 } },
  { id: 'silver925', group: 'metal', fa: 'نقره ۹۲۵', en: 'Silver 925', unit: 'gram', src: { kind: 'tgju', key: 'silver_925' }, approx: { metal: 'xag', fine: 0.925 } },
  { id: 'platinum', group: 'metal', fa: 'پلاتین', en: 'Platinum', unit: 'gram', src: { kind: 'tgjuUsd', key: 'platinum', mul: 1 / OUNCE_G } },
  { id: 'copper', group: 'metal', fa: 'مس', en: 'Copper', unit: 'kg', src: { kind: 'tgjuUsd', key: 'basemetal-copper', mul: 1 / LB_KG } },
  // Gold coins
  { id: 'emami', group: 'coin', fa: 'سکه امامی', en: 'Emami coin', unit: 'piece', src: { kind: 'tgju', key: 'sekee' }, approx: { metal: 'xau', fine: 8.133 * 0.9 } },
  { id: 'bahar', group: 'coin', fa: 'سکه بهار آزادی', en: 'Bahar Azadi coin', unit: 'piece', src: { kind: 'tgju', key: 'sekeb' }, approx: { metal: 'xau', fine: 8.133 * 0.9 } },
  { id: 'nim', group: 'coin', fa: 'نیم سکه', en: 'Half coin', unit: 'piece', src: { kind: 'tgju', key: 'nim' }, approx: { metal: 'xau', fine: 4.0665 * 0.9 } },
  { id: 'rob', group: 'coin', fa: 'ربع سکه', en: 'Quarter coin', unit: 'piece', src: { kind: 'tgju', key: 'rob' }, approx: { metal: 'xau', fine: 2.0332 * 0.9 } },
  { id: 'gerami', group: 'coin', fa: 'سکه گرمی', en: 'Gram coin', unit: 'piece', src: { kind: 'tgju', key: 'gerami' }, approx: { metal: 'xau', fine: 1.01 * 0.9 } },
  // Currencies (free market)
  { id: 'usd', group: 'currency', fa: 'دلار آمریکا', en: 'US dollar', unit: 'unit', src: { kind: 'tgju', key: 'price_dollar_rl' }, badge: '$', approx: { fx: 'usd' } },
  { id: 'eur', group: 'currency', fa: 'یورو', en: 'Euro', unit: 'unit', src: { kind: 'tgju', key: 'price_eur' }, badge: '€', approx: { fx: 'eur' } },
  { id: 'gbp', group: 'currency', fa: 'پوند انگلیس', en: 'British pound', unit: 'unit', src: { kind: 'tgju', key: 'price_gbp' }, badge: '£', approx: { fx: 'gbp' } },
  { id: 'aed', group: 'currency', fa: 'درهم امارات', en: 'UAE dirham', unit: 'unit', src: { kind: 'tgju', key: 'price_aed' }, badge: 'AED', approx: { fx: 'aed' } },
  { id: 'try', group: 'currency', fa: 'لیر ترکیه', en: 'Turkish lira', unit: 'unit', src: { kind: 'tgju', key: 'price_try' }, badge: '₺', approx: { fx: 'try' } },
  { id: 'cny', group: 'currency', fa: 'یوان چین', en: 'Chinese yuan', unit: 'unit', src: { kind: 'tgju', key: 'price_cny' }, badge: '¥', approx: { fx: 'cny' } },
  { id: 'cad', group: 'currency', fa: 'دلار کانادا', en: 'Canadian dollar', unit: 'unit', src: { kind: 'tgju', key: 'price_cad' }, badge: 'C$', approx: { fx: 'cad' } },
  { id: 'aud', group: 'currency', fa: 'دلار استرالیا', en: 'Australian dollar', unit: 'unit', src: { kind: 'tgju', key: 'price_aud' }, badge: 'A$', approx: { fx: 'aud' } },
  { id: 'chf', group: 'currency', fa: 'فرانک سوئیس', en: 'Swiss franc', unit: 'unit', src: { kind: 'tgju', key: 'price_chf' }, badge: 'CHF', approx: { fx: 'chf' } },
  { id: 'iqd', group: 'currency', fa: 'دینار عراق', en: 'Iraqi dinar', unit: 'unit', src: { kind: 'tgju', key: 'price_iqd' }, badge: 'IQD' },
];

/** Kinds of funds (Ali, 18 Dec: fixed-income funds must be easy to find). */
export const FUND_KINDS = ['fixed', 'commodity', 'equity'] as const;
export type FundKind = (typeof FUND_KINDS)[number];

/** The groups in the order of the Assets screen. Cash, accounts and crypto are the existing wallets. */
export const ASSET_GROUPS: AssetInfo['group'][] = ['metal', 'coin', 'currency', 'stock', 'fund', 'bond', 'other'];

/** Groups found by symbol on the stock exchange (tsetmc.com); a price can also be typed. */
export const EXCHANGE_GROUPS: ReadonlySet<AssetInfo['group']> = new Set(['stock', 'fund', 'bond']);

/** Default unit of each group. */
export const GROUP_UNIT: Record<AssetInfo['group'], string> = {
  metal: 'gram', coin: 'piece', currency: 'unit', stock: 'share', fund: 'unit', bond: 'unit', other: 'unit',
};

export const presetById = (id: string) => ASSET_PRESETS.find((p) => p.id === id);

/**
 * Investment category of each asset group (0.10.1, Ali: investments and assets are linked). Buying with one of these
 * categories in the expense form records an asset buy; an asset buy is shown under its category.
 */
export const GROUP_CATEGORY: Record<AssetInfo['group'], string> = {
  metal: 'investing.gold', coin: 'investing.gold', currency: 'investing.fx', stock: 'investing.stock', fund: 'investing.stock', bond: 'investing.bond', other: 'investing.other',
};
/** The asset groups an investment category takes (the first one is the default for a new asset). */
export const CATEGORY_GROUPS: Record<string, AssetInfo['group'][]> = {
  'investing.gold': ['metal', 'coin'], 'investing.fx': ['currency'], 'investing.stock': ['stock', 'fund'], 'investing.bond': ['bond'], 'investing.other': ['other'],
};

/** Groups whose name is the official market name (no name box): coins, currencies and exchange instruments. */
export const OFFICIAL_NAME_GROUPS: ReadonlySet<string> = new Set(['coin', 'currency', 'stock', 'fund', 'bond']);
