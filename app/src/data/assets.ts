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
}

/** Troy ounce in grams; pound in kilograms. */
const OUNCE_G = 31.1034768;
const LB_KG = 0.45359237;

export const ASSET_PRESETS: AssetPreset[] = [
  // Gold and metals
  { id: 'gold18', group: 'metal', fa: 'طلای ۱۸ عیار', en: 'Gold 18k', unit: 'gram', src: { kind: 'tgju', key: 'geram18' } },
  { id: 'gold24', group: 'metal', fa: 'طلای ۲۴ عیار', en: 'Gold 24k', unit: 'gram', src: { kind: 'tgju', key: 'geram24' } },
  { id: 'mesghal', group: 'metal', fa: 'طلای آبشده (مثقال)', en: 'Melted gold (mesghal)', unit: 'mesghal', src: { kind: 'tgju', key: 'mesghal' } },
  { id: 'silver999', group: 'metal', fa: 'نقره ۹۹۹', en: 'Silver 999', unit: 'gram', src: { kind: 'tgju', key: 'silver_999' } },
  { id: 'silver925', group: 'metal', fa: 'نقره ۹۲۵', en: 'Silver 925', unit: 'gram', src: { kind: 'tgju', key: 'silver_925' } },
  { id: 'platinum', group: 'metal', fa: 'پلاتین', en: 'Platinum', unit: 'gram', src: { kind: 'tgjuUsd', key: 'platinum', mul: 1 / OUNCE_G } },
  { id: 'copper', group: 'metal', fa: 'مس', en: 'Copper', unit: 'kg', src: { kind: 'tgjuUsd', key: 'basemetal-copper', mul: 1 / LB_KG } },
  // Gold coins
  { id: 'emami', group: 'coin', fa: 'سکه امامی', en: 'Emami coin', unit: 'piece', src: { kind: 'tgju', key: 'sekee' } },
  { id: 'bahar', group: 'coin', fa: 'سکه بهار آزادی', en: 'Bahar Azadi coin', unit: 'piece', src: { kind: 'tgju', key: 'sekeb' } },
  { id: 'nim', group: 'coin', fa: 'نیم سکه', en: 'Half coin', unit: 'piece', src: { kind: 'tgju', key: 'nim' } },
  { id: 'rob', group: 'coin', fa: 'ربع سکه', en: 'Quarter coin', unit: 'piece', src: { kind: 'tgju', key: 'rob' } },
  { id: 'gerami', group: 'coin', fa: 'سکه گرمی', en: 'Gram coin', unit: 'piece', src: { kind: 'tgju', key: 'gerami' } },
  // Currencies (free market)
  { id: 'usd', group: 'currency', fa: 'دلار آمریکا', en: 'US dollar', unit: 'unit', src: { kind: 'tgju', key: 'price_dollar_rl' }, badge: '$' },
  { id: 'eur', group: 'currency', fa: 'یورو', en: 'Euro', unit: 'unit', src: { kind: 'tgju', key: 'price_eur' }, badge: '€' },
  { id: 'gbp', group: 'currency', fa: 'پوند انگلیس', en: 'British pound', unit: 'unit', src: { kind: 'tgju', key: 'price_gbp' }, badge: '£' },
  { id: 'aed', group: 'currency', fa: 'درهم امارات', en: 'UAE dirham', unit: 'unit', src: { kind: 'tgju', key: 'price_aed' }, badge: 'AED' },
  { id: 'try', group: 'currency', fa: 'لیر ترکیه', en: 'Turkish lira', unit: 'unit', src: { kind: 'tgju', key: 'price_try' }, badge: '₺' },
  { id: 'cny', group: 'currency', fa: 'یوان چین', en: 'Chinese yuan', unit: 'unit', src: { kind: 'tgju', key: 'price_cny' }, badge: '¥' },
  { id: 'cad', group: 'currency', fa: 'دلار کانادا', en: 'Canadian dollar', unit: 'unit', src: { kind: 'tgju', key: 'price_cad' }, badge: 'C$' },
  { id: 'aud', group: 'currency', fa: 'دلار استرالیا', en: 'Australian dollar', unit: 'unit', src: { kind: 'tgju', key: 'price_aud' }, badge: 'A$' },
  { id: 'chf', group: 'currency', fa: 'فرانک سوئیس', en: 'Swiss franc', unit: 'unit', src: { kind: 'tgju', key: 'price_chf' }, badge: 'CHF' },
  { id: 'iqd', group: 'currency', fa: 'دینار عراق', en: 'Iraqi dinar', unit: 'unit', src: { kind: 'tgju', key: 'price_iqd' }, badge: 'IQD' },
];

/** The groups in the order of the Assets screen. Cash, accounts and crypto are the existing wallets. */
export const ASSET_GROUPS: AssetInfo['group'][] = ['metal', 'coin', 'currency', 'stock', 'fund', 'bond', 'other'];

/** Groups found by symbol on the stock exchange (tsetmc.com); a price can also be typed. */
export const EXCHANGE_GROUPS: ReadonlySet<AssetInfo['group']> = new Set(['stock', 'fund', 'bond']);

/** Default unit of each group. */
export const GROUP_UNIT: Record<AssetInfo['group'], string> = {
  metal: 'gram', coin: 'piece', currency: 'unit', stock: 'share', fund: 'unit', bond: 'unit', other: 'unit',
};

export const presetById = (id: string) => ASSET_PRESETS.find((p) => p.id === id);
