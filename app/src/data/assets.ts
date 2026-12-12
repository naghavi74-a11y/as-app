/**
 * Assets a digital wallet can hold. `nobitex` is the code used on nobitex.ir for prices.
 * Assets without a Nobitex code need a price typed by the user.
 */
export interface Asset {
  code: string;
  fa: string;
  en: string;
  symbol: string;
  nobitex?: string;
}

export const ASSETS: Asset[] = [
  { code: 'usdt', fa: 'تتر', en: 'Tether', symbol: 'USDT', nobitex: 'usdt' },
  { code: 'usdc', fa: 'یو‌اس‌دی‌سی', en: 'USD Coin', symbol: 'USDC', nobitex: 'usdc' },
  { code: 'btc', fa: 'بیت‌کوین', en: 'Bitcoin', symbol: 'BTC', nobitex: 'btc' },
  { code: 'eth', fa: 'اتریوم', en: 'Ethereum', symbol: 'ETH', nobitex: 'eth' },
  { code: 'bnb', fa: 'بی‌ان‌بی', en: 'BNB', symbol: 'BNB', nobitex: 'bnb' },
  { code: 'trx', fa: 'ترون', en: 'TRON', symbol: 'TRX', nobitex: 'trx' },
  // Toncoin is not listed on Nobitex (checked Dec 2026): its price is typed by the user.
  { code: 'ton', fa: 'تون‌کوین', en: 'Toncoin', symbol: 'TON' },
  { code: 'sol', fa: 'سولانا', en: 'Solana', symbol: 'SOL', nobitex: 'sol' },
  { code: 'xrp', fa: 'ریپل', en: 'XRP', symbol: 'XRP', nobitex: 'xrp' },
  { code: 'doge', fa: 'دوج‌کوین', en: 'Dogecoin', symbol: 'DOGE', nobitex: 'doge' },
  { code: 'ada', fa: 'کاردانو', en: 'Cardano', symbol: 'ADA', nobitex: 'ada' },
  { code: 'ltc', fa: 'لایت‌کوین', en: 'Litecoin', symbol: 'LTC', nobitex: 'ltc' },
  { code: 'not', fa: 'ناتکوین', en: 'Notcoin', symbol: 'NOT', nobitex: 'not' },
  { code: 'paxg', fa: 'طلای پکس', en: 'PAX Gold', symbol: 'PAXG', nobitex: 'paxg' },
  { code: 'usd', fa: 'دلار (اسکناس)', en: 'US dollar (cash)', symbol: 'USD' },
  { code: 'eur', fa: 'یورو (اسکناس)', en: 'Euro (cash)', symbol: 'EUR' },
  { code: 'aed', fa: 'درهم امارات', en: 'UAE dirham', symbol: 'AED' },
  { code: 'try', fa: 'لیر ترکیه', en: 'Turkish lira', symbol: 'TRY' },
  { code: 'gold18', fa: 'طلای ۱۸ عیار (گرم)', en: 'Gold 18k (gram)', symbol: 'g 18k' },
  { code: 'coin_emami', fa: 'سکه امامی', en: 'Emami gold coin', symbol: 'Coin' },
];

export const assetByCode = (code: string) => ASSETS.find((a) => a.code === code);
