/**
 * Exchanges and stockbrokers (0.18.0, Shahab): where cash and coins / stocks are kept together.
 * Brokers: every member on the Brokers' Association list (seba.ir, Aban 1405). Exchanges: the Iranian ones and the
 * large global ones listed on arzdigital.com (Dey 1405). `fee` = the exchange's highest normal fee for a coin trade,
 * in percent; only a starting value, the user can change it for their own account. Logos: public/venues/, `venueLogo()`.
 */
export type VenueKind = 'exchange' | 'broker';

export interface Venue {
  code: string;
  kind: VenueKind;
  fa: string;
  en: string;
  logo?: boolean;
  /** The logo is a tile in the brand's own colour (SVG): it fills the whole box, no white around it (0.30.1, Shahab). */
  tile?: boolean;
  /** Outside Iran. */
  world?: boolean;
  /** Percent of the trade's value. */
  fee?: number;
}

/** The venue's logo file in public/venues. */
export const venueLogo = (v: Venue) => `${v.code}.${v.tile ? 'svg' : 'webp'}`;

export const VENUES: Venue[] = [
  // ---- Iranian exchanges ----
  { code: 'nobitex', kind: 'exchange', fa: 'نوبیتکس', en: 'Nobitex', logo: true, fee: 0.25 },
  { code: 'wallex', kind: 'exchange', fa: 'والکس', en: 'Wallex', logo: true, tile: true, fee: 0.3 },
  { code: 'bitpin', kind: 'exchange', fa: 'بیت‌پین', en: 'Bitpin', logo: true, fee: 0.35 },
  { code: 'ramzinex', kind: 'exchange', fa: 'رمزینکس', en: 'Ramzinex', logo: true, fee: 0.25 },
  { code: 'abantether', kind: 'exchange', fa: 'آبان‌تتر', en: 'Aban Tether', logo: true, fee: 0.3 },
  { code: 'tetherland', kind: 'exchange', fa: 'تترلند', en: 'Tetherland', logo: true },
  { code: 'tabdeal', kind: 'exchange', fa: 'تبدیل', en: 'Tabdeal', logo: true, fee: 0.35 },
  { code: 'bit24', kind: 'exchange', fa: 'بیت۲۴', en: 'Bit24', logo: true, fee: 0.2 },
  { code: 'ompfinex', kind: 'exchange', fa: 'او‌ام‌پی فینکس', en: 'OMPFinex', logo: true, fee: 0.35 },
  { code: 'exir', kind: 'exchange', fa: 'اکسیر', en: 'Exir', logo: true, fee: 0.3 },
  { code: 'kifpoolme', kind: 'exchange', fa: 'کیف پول من', en: 'KifPoolMe', logo: true, fee: 0.2 },
  { code: 'arzplus', kind: 'exchange', fa: 'ارزپلاس', en: 'ArzPlus', logo: true, fee: 0.2 },
  { code: 'saraf', kind: 'exchange', fa: 'صراف', en: 'Saraf', logo: true, fee: 0.75 },
  { code: 'raastin', kind: 'exchange', fa: 'راستین', en: 'Raastin', logo: true, fee: 0.2 },
  { code: 'efex', kind: 'exchange', fa: 'افکس', en: 'Efex', logo: true, fee: 0.3 },
  { code: 'pooleno', kind: 'exchange', fa: 'پول‌نو', en: 'Pooleno', logo: true, fee: 0.5 },
  { code: 'swapwallet', kind: 'exchange', fa: 'سواپ‌ولت', en: 'SwapWallet', logo: true, fee: 0.2 },
  { code: 'xpay', kind: 'exchange', fa: 'ایکس‌پی', en: 'XPay', logo: true },
  { code: 'hamtapay', kind: 'exchange', fa: 'همتاپی', en: 'HamtaPay', logo: true, fee: 0.32 },
  { code: 'balinex', kind: 'exchange', fa: 'بالینکس', en: 'Balinex', logo: true, fee: 0.24 },
  { code: 'asretether', kind: 'exchange', fa: 'عصر تتر', en: 'Asr Tether', logo: true, fee: 0.3 },
  { code: 'poulyar', kind: 'exchange', fa: 'پولیار', en: 'Poulyar', logo: true, fee: 0.35 },
  { code: 'hitobit', kind: 'exchange', fa: 'هیتوبیت', en: 'Hitobit', logo: true, fee: 0.29 },
  { code: 'iranexchange', kind: 'exchange', fa: 'ایران اکسچنج', en: 'IranExchange', logo: true, fee: 0.49 },
  { code: 'eterex', kind: 'exchange', fa: 'اتراکس', en: 'Eterex', logo: true, fee: 0.1 },
  { code: 'mazdax', kind: 'exchange', fa: 'مزدکس', en: 'Mazdax', logo: true, fee: 0.116 },
  { code: 'bitbarg', kind: 'exchange', fa: 'بیت‌برگ', en: 'BitBarg', logo: true, fee: 2 },
  { code: 'arzinja', kind: 'exchange', fa: 'ارزینجا', en: 'Arzinja', logo: true, fee: 0.5 },
  { code: 'pingi', kind: 'exchange', fa: 'پینگی', en: 'Pingi', logo: true, fee: 0.35 },
  { code: 'ariomex', kind: 'exchange', fa: 'آریومکس', en: 'Ariomex', logo: true, fee: 0.35 },
  { code: 'changefa', kind: 'exchange', fa: 'چنج‌فا', en: 'ChangeFa', logo: true },
  { code: 'bitwana', kind: 'exchange', fa: 'بیت‌وانا', en: 'Bitwana', logo: true, fee: 0.25 },
  { code: 'afratether', kind: 'exchange', fa: 'افراتتر', en: 'Afra Tether', logo: true },
  { code: 'ubitex', kind: 'exchange', fa: 'یوبیتکس', en: 'Ubitex', logo: true, fee: 0.25 },
  { code: 'cafearz', kind: 'exchange', fa: 'کافه ارز', en: 'Cafe Arz', logo: true, fee: 1 },
  { code: 'twox', kind: 'exchange', fa: 'توایکس', en: 'Twox', logo: true, fee: 0.2 },
  { code: 'exnovin', kind: 'exchange', fa: 'اکس‌نوین', en: 'ExNovin', logo: true, fee: 0.33 },
  { code: 'exino', kind: 'exchange', fa: 'اکسینو', en: 'Exino', logo: true },
  { code: 'asacoine', kind: 'exchange', fa: 'آساکوین', en: 'Asacoine', logo: true, fee: 0.3 },
  { code: 'sarmayex', kind: 'exchange', fa: 'سرمایکس', en: 'Sarmayex', logo: true, fee: 0.34 },
  { code: 'bidarz', kind: 'exchange', fa: 'بیدارز', en: 'Bidarz', logo: true, fee: 0.22 },
  // ---- Global exchanges ----
  { code: 'binance', kind: 'exchange', fa: 'بایننس', en: 'Binance', logo: true, world: true },
  { code: 'bybit', kind: 'exchange', fa: 'بای‌بیت', en: 'Bybit', logo: true, world: true },
  { code: 'okx', kind: 'exchange', fa: 'اوکی‌اکس', en: 'OKX', logo: true, world: true },
  { code: 'kucoin', kind: 'exchange', fa: 'کوکوین', en: 'KuCoin', logo: true, world: true },
  { code: 'bingx', kind: 'exchange', fa: 'بینگ‌ایکس', en: 'BingX', logo: true, world: true },
  { code: 'coinex', kind: 'exchange', fa: 'کوینکس', en: 'CoinEx', logo: true, world: true },
  { code: 'toobit', kind: 'exchange', fa: 'توبیت', en: 'Toobit', logo: true, world: true },
  { code: 'lbank', kind: 'exchange', fa: 'ال‌بنک', en: 'LBank', logo: true, world: true },
  { code: 'xt', kind: 'exchange', fa: 'ایکس‌تی', en: 'XT.com', logo: true, world: true },
  { code: 'mexc', kind: 'exchange', fa: 'مکسی', en: 'MEXC', logo: true, world: true },
  { code: 'bitunix', kind: 'exchange', fa: 'بیت‌یونیکس', en: 'Bitunix', logo: true, world: true },
  { code: 'bitget', kind: 'exchange', fa: 'بیت‌گت', en: 'Bitget', logo: true, world: true },
  { code: 'gate', kind: 'exchange', fa: 'گیت', en: 'Gate', logo: true, world: true },
  { code: 'coinbase', kind: 'exchange', fa: 'کوین‌بیس', en: 'Coinbase', logo: true, world: true },
  { code: 'kraken', kind: 'exchange', fa: 'کراکن', en: 'Kraken', logo: true, world: true },
  { code: 'cryptocom', kind: 'exchange', fa: 'کریپتو دات‌کام', en: 'Crypto.com', logo: true, world: true },
  { code: 'bitfinex', kind: 'exchange', fa: 'بیتفینکس', en: 'Bitfinex', logo: true, world: true },
  { code: 'bitstamp', kind: 'exchange', fa: 'بیت‌استمپ', en: 'Bitstamp', logo: true, world: true },
  { code: 'gemini', kind: 'exchange', fa: 'جمینای', en: 'Gemini', logo: true, world: true },
  { code: 'bitvavo', kind: 'exchange', fa: 'بیت‌واوو', en: 'Bitvavo', logo: true, world: true },
  { code: 'upbit', kind: 'exchange', fa: 'آپ‌بیت', en: 'Upbit', logo: true, world: true },
  { code: 'kcex', kind: 'exchange', fa: 'کی‌سی‌ایکس', en: 'KCEX', logo: true, world: true },
  { code: 'phemex', kind: 'exchange', fa: 'فمکس', en: 'Phemex', logo: true, world: true },
  { code: 'whitebit', kind: 'exchange', fa: 'وایت‌بیت', en: 'WhiteBIT', logo: true, world: true },
  { code: 'poloniex', kind: 'exchange', fa: 'پولونیکس', en: 'Poloniex', logo: true, world: true },
  { code: 'bitmex', kind: 'exchange', fa: 'بیتمکس', en: 'BitMEX', logo: true, world: true },
  { code: 'bitmart', kind: 'exchange', fa: 'بیت‌مارت', en: 'BitMart', logo: true, world: true },
  { code: 'ourbit', kind: 'exchange', fa: 'اوربیت', en: 'Ourbit', logo: true, world: true },
  { code: 'orangex', kind: 'exchange', fa: 'اورنج‌ایکس', en: 'OrangeX', logo: true, world: true },
  { code: 'bitrue', kind: 'exchange', fa: 'بیترو', en: 'Bitrue', logo: true, world: true },
  { code: 'ascendex', kind: 'exchange', fa: 'اسنداکس', en: 'AscendEX', logo: true, world: true },
  { code: 'digifinex', kind: 'exchange', fa: 'دیجی‌فاینکس', en: 'DigiFinex', logo: true, world: true },
  { code: 'latoken', kind: 'exchange', fa: 'لاتوکن', en: 'LATOKEN', logo: true, world: true },
  { code: 'bydfi', kind: 'exchange', fa: 'بای‌دی‌فای', en: 'BYDFi', logo: true, world: true },
  { code: 'cexio', kind: 'exchange', fa: 'سی‌ای‌ایکس', en: 'CEX.IO', logo: true, world: true },
  // ---- Stockbrokers ----
  { code: 'b_mofid', kind: 'broker', fa: 'مفید', en: 'Mofid', logo: true },
  { code: 'b_agah', kind: 'broker', fa: 'آگاه', en: 'Agah', logo: true },
  { code: 'b_farabi', kind: 'broker', fa: 'فارابی', en: 'Farabi', logo: true },
  { code: 'b_mobin', kind: 'broker', fa: 'مبین سرمایه', en: 'Mobin Sarmaye', logo: true },
  { code: 'b_kian', kind: 'broker', fa: 'توسعه معاملات کیان', en: 'Kian', logo: true },
  { code: 'b_charisma', kind: 'broker', fa: 'کاریزما', en: 'Charisma', logo: true },
  { code: 'b_bidar', kind: 'broker', fa: 'اقتصاد بیدار', en: 'Eghtesad Bidar', logo: true },
  { code: 'b_mellat', kind: 'broker', fa: 'بانک ملت', en: 'Bank Mellat', logo: true },
  { code: 'b_melli', kind: 'broker', fa: 'بانک ملی ایران', en: 'Bank Melli', logo: true },
  { code: 'b_saderat', kind: 'broker', fa: 'بانک صادرات ایران', en: 'Bank Saderat', logo: true },
  { code: 'b_tejarat', kind: 'broker', fa: 'بانک تجارت', en: 'Bank Tejarat', logo: true },
  { code: 'b_sepah', kind: 'broker', fa: 'بانک سپه', en: 'Bank Sepah', logo: true },
  { code: 'b_pasargad', kind: 'broker', fa: 'بانک پاسارگاد', en: 'Bank Pasargad', logo: true },
  { code: 'b_saman', kind: 'broker', fa: 'بانک سامان', en: 'Saman Bank', logo: true },
  { code: 'b_eghtesad_novin', kind: 'broker', fa: 'بانک اقتصاد نوین', en: 'EN Bank', logo: true },
  { code: 'b_keshavarzi', kind: 'broker', fa: 'بانک کشاورزی', en: 'Bank Keshavarzi', logo: true },
  { code: 'b_maskan', kind: 'broker', fa: 'بانک مسکن', en: 'Bank Maskan', logo: true },
  { code: 'b_refah', kind: 'broker', fa: 'بانک رفاه کارگران', en: 'Refah Bank', logo: true },
  { code: 'b_sanat_madan', kind: 'broker', fa: 'بانک صنعت و معدن', en: 'Bank Sanat va Madan', logo: true },
  { code: 'b_khavarmianeh', kind: 'broker', fa: 'بانک خاورمیانه', en: 'Middle East Bank', logo: true },
  { code: 'b_karafarin', kind: 'broker', fa: 'بانک کارآفرین', en: 'Karafarin Bank', logo: true },
  { code: 'b_dey', kind: 'broker', fa: 'بانک دی', en: 'Day Bank', logo: true },
  { code: 'b_ayandeh', kind: 'broker', fa: 'بانک آینده', en: 'Ayandeh Bank', logo: true },
  { code: 'b_ansar', kind: 'broker', fa: 'بانک انصار', en: 'Ansar Bank', logo: true },
  { code: 'b_parsian', kind: 'broker', fa: 'پارسیان', en: 'Parsian', logo: true },
  { code: 'b_shahr', kind: 'broker', fa: 'شهر', en: 'Shahr', logo: true },
  { code: 'b_sina', kind: 'broker', fa: 'سینا', en: 'Sina', logo: true },
  { code: 'b_ordibehesht', kind: 'broker', fa: 'اردیبهشت ایرانیان', en: 'Ordibehesht Iranian', logo: true },
  { code: 'b_arg', kind: 'broker', fa: 'ارگ هومن', en: 'Arg Hooman', logo: true },
  { code: 'b_etebar_taban', kind: 'broker', fa: 'اعتبار تابان', en: 'Etebar Taban', logo: true },
  { code: 'b_alvand', kind: 'broker', fa: 'الوند', en: 'Alvand', logo: true },
  { code: 'b_omid_sahm', kind: 'broker', fa: 'امید سهم', en: 'Omid Sahm', logo: true },
  { code: 'b_amin_avid', kind: 'broker', fa: 'امین آوید', en: 'Amin Avid', logo: true },
  { code: 'b_amin_sahm', kind: 'broker', fa: 'امین سهم', en: 'Amin Sahm', logo: true },
  { code: 'b_pishro', kind: 'broker', fa: 'اندیشه و بینش پیشرو', en: 'Pishro', logo: true },
  { code: 'b_aseman', kind: 'broker', fa: 'اوراق بهادار آسمان', en: 'Aseman', logo: true },
  { code: 'b_padash', kind: 'broker', fa: 'اوراق بهادار پاداش', en: 'Padash', logo: true },
  { code: 'b_ideal', kind: 'broker', fa: 'ایده آل کوشا', en: 'Ideal Koosha', logo: true },
  { code: 'b_isatis', kind: 'broker', fa: 'ایساتیس پویا', en: 'Isatis Pooya', logo: true },
  { code: 'b_imen', kind: 'broker', fa: 'ایمن بورس', en: 'Imen Bourse', logo: true },
  { code: 'b_aban', kind: 'broker', fa: 'آبان', en: 'Aban', logo: true },
  { code: 'b_abtin', kind: 'broker', fa: 'آبتین استاک', en: 'Abtin Stock' },
  { code: 'b_apadana', kind: 'broker', fa: 'آپادانا', en: 'Apadana', logo: true },
  { code: 'b_atisaz', kind: 'broker', fa: 'آتی ساز بازار', en: 'Atisaz Bazar', logo: true },
  { code: 'b_atieh', kind: 'broker', fa: 'آتیه', en: 'Atieh', logo: true },
  { code: 'b_arman', kind: 'broker', fa: 'آرمان تدبیر نقش جهان', en: 'Arman Tadbir', logo: true },
  { code: 'b_armoon', kind: 'broker', fa: 'آرمون بورس', en: 'Armoon Bourse', logo: true },
  { code: 'b_aftab', kind: 'broker', fa: 'آفتاب درخشان خاورمیانه', en: 'Aftab Derakhshan', logo: true },
  { code: 'b_kharazmi', kind: 'broker', fa: 'آینده نگر خوارزمی', en: 'Kharazmi' },
  { code: 'b_bazar_saham', kind: 'broker', fa: 'بازار سهام', en: 'Bazar Saham', logo: true },
  { code: 'b_bahonar', kind: 'broker', fa: 'باهنر', en: 'Bahonar', logo: true },
  { code: 'b_borhan', kind: 'broker', fa: 'برهان سهند', en: 'Borhan Sahand', logo: true },
  { code: 'b_bahman', kind: 'broker', fa: 'بهمن', en: 'Bahman', logo: true },
  { code: 'b_behin', kind: 'broker', fa: 'بهین پویا', en: 'Behin Pooya', logo: true },
  { code: 'b_ebraz', kind: 'broker', fa: 'بورس ابراز', en: 'Ebraz', logo: true },
  { code: 'b_behgozin', kind: 'broker', fa: 'بورس بهگزین', en: 'Behgozin', logo: true },
  { code: 'b_bimeh', kind: 'broker', fa: 'بورس بیمه ایران', en: 'Bimeh Iran', logo: true },
  { code: 'b_boursiran', kind: 'broker', fa: 'بورسیران', en: 'Boursiran', logo: true },
  { code: 'b_pars_ideh', kind: 'broker', fa: 'پارس ایده بنیان', en: 'Pars Ideh Bonyan' },
  { code: 'b_pouyan', kind: 'broker', fa: 'پویان', en: 'Pouyan', logo: true },
  { code: 'b_pouyesh', kind: 'broker', fa: 'پویش البرز', en: 'Pouyesh Alborz', logo: true },
  { code: 'b_sarvin', kind: 'broker', fa: 'سروین', en: 'Sarvin' },
  { code: 'b_tamadon', kind: 'broker', fa: 'تأمین سرمایه تمدن', en: 'Tamadon', logo: true },
  { code: 'b_novin', kind: 'broker', fa: 'تأمین سرمایه نوین', en: 'Novin Investment Bank', logo: true },
  { code: 'b_tadbirgaran', kind: 'broker', fa: 'تدبیرگران فردا', en: 'Tadbirgaran Farda', logo: true },
  { code: 'b_tavazon', kind: 'broker', fa: 'توازن بازار', en: 'Tavazon Bazar', logo: true },
  { code: 'b_tavana', kind: 'broker', fa: 'توانا', en: 'Tavana', logo: true },
  { code: 'b_dana', kind: 'broker', fa: 'توسعه اندیشه دانا', en: 'Andisheh Dana', logo: true },
  { code: 'b_donya', kind: 'broker', fa: 'توسعه سرمایه دنیا', en: 'Sarmayeh Donya' },
  { code: 'b_farda', kind: 'broker', fa: 'توسعه فردا', en: 'Tosee Farda', logo: true },
  { code: 'b_tosee_keshavarzi', kind: 'broker', fa: 'توسعه کشاورزی', en: 'Tosee Keshavarzi' },
  { code: 'b_kheradmand', kind: 'broker', fa: 'توسعه معاملات خردمند', en: 'Kheradmand' },
  { code: 'b_namad', kind: 'broker', fa: 'توسعه نماد', en: 'Tosee Namad', logo: true },
  { code: 'b_jahan_sahm', kind: 'broker', fa: 'جهان سهم', en: 'Jahan Sahm' },
  { code: 'b_hafez', kind: 'broker', fa: 'حافظ', en: 'Hafez', logo: true },
  { code: 'b_khobregan', kind: 'broker', fa: 'خبرگان سهام', en: 'Khobregan Saham', logo: true },
  { code: 'b_khalij_fars', kind: 'broker', fa: 'خلیج فارس', en: 'Khalij Fars' },
  { code: 'b_dara', kind: 'broker', fa: 'دارا', en: 'Dara' },
  { code: 'b_danayan', kind: 'broker', fa: 'دانایان', en: 'Danayan', logo: true },
  { code: 'b_daliran', kind: 'broker', fa: 'دلیران پارس', en: 'Daliran Pars' },
  { code: 'b_donyaye_khobreh', kind: 'broker', fa: 'دنیای خبره', en: 'Donyaye Khobreh', logo: true },
  { code: 'b_donyaye_novin', kind: 'broker', fa: 'دنیای نوین', en: 'Donyaye Novin', logo: true },
  { code: 'b_rahin', kind: 'broker', fa: 'راهین', en: 'Rahin', logo: true },
  { code: 'b_razavi', kind: 'broker', fa: 'رضوی', en: 'Razavi' },
  { code: 'b_sardo', kind: 'broker', fa: 'ساردو خاورمیانه', en: 'Sardo', logo: true },
  { code: 'b_sav_afarin', kind: 'broker', fa: 'ساوآفرین', en: 'Sav Afarin' },
  { code: 'b_sepehr', kind: 'broker', fa: 'سپهر باستان', en: 'Sepehr Bastan', logo: true },
  { code: 'b_setareh_jonoub', kind: 'broker', fa: 'ستاره جنوب', en: 'Setareh Jonoub', logo: true },
  { code: 'b_sarmayeh_melli', kind: 'broker', fa: 'سرمایه گذاری ملی ایران', en: 'National Investment', logo: true },
  { code: 'b_sarmayeh_danesh', kind: 'broker', fa: 'سرمایه و دانش', en: 'Sarmayeh va Danesh', logo: true },
  { code: 'b_barez', kind: 'broker', fa: 'سهام بارز', en: 'Saham Barez', logo: true },
  { code: 'b_shayan', kind: 'broker', fa: 'سهام پژوهان شایان', en: 'Saham Pajoohan Shayan', logo: true },
  { code: 'b_sahamgostaran', kind: 'broker', fa: 'سهام گستران شرق', en: 'Saham Gostaran', logo: true },
  { code: 'b_sahm_azin', kind: 'broker', fa: 'سهم آذین', en: 'Sahm Azin', logo: true },
  { code: 'b_sahm_ashna', kind: 'broker', fa: 'سهم آشنا', en: 'Sahm Ashna', logo: true },
  { code: 'b_sahmyar', kind: 'broker', fa: 'سهم یار', en: 'Sahmyar' },
  { code: 'b_seavolex', kind: 'broker', fa: 'سی ولکس', en: 'Seavolex', logo: true },
  { code: 'b_shakhes', kind: 'broker', fa: 'شاخص سهام', en: 'Shakhes Saham' },
  { code: 'b_saba_tamin', kind: 'broker', fa: 'صبا تأمین', en: 'Saba Tamin', logo: true },
  { code: 'b_saba_jahad', kind: 'broker', fa: 'صبا جهاد', en: 'Saba Jahad', logo: true },
  { code: 'b_fakher', kind: 'broker', fa: 'فاخر', en: 'Fakher' },
  { code: 'b_fadak', kind: 'broker', fa: 'فدک', en: 'Fadak', logo: true },
  { code: 'b_firouzeh', kind: 'broker', fa: 'فیروزه آسیا', en: 'Firouzeh Asia', logo: true },
  { code: 'b_karamad', kind: 'broker', fa: 'کارآمد', en: 'Karamad', logo: true },
  { code: 'b_ganjineh', kind: 'broker', fa: 'گنجینه سپهر پارت', en: 'Ganjineh Sepehr', logo: true },
  { code: 'b_loghman', kind: 'broker', fa: 'لقمان', en: 'Loghman', logo: true },
  { code: 'b_artan', kind: 'broker', fa: 'معاملات آرتان', en: 'Artan', logo: true },
  { code: 'b_melal', kind: 'broker', fa: 'ملل پویا', en: 'Melal Pooya', logo: true },
  { code: 'b_mehr_eghtesad', kind: 'broker', fa: 'مهر اقتصاد ایرانیان', en: 'Mehr Eghtesad' },
  { code: 'b_mehrafarin', kind: 'broker', fa: 'مهرآفرین', en: 'Mehrafarin', logo: true },
  { code: 'b_negah_novin', kind: 'broker', fa: 'نگاه نوین', en: 'Negah Novin', logo: true },
  { code: 'b_nahayat', kind: 'broker', fa: 'نهایت نگر', en: 'Nahayat Negar', logo: true },
  { code: 'b_hamerz', kind: 'broker', fa: 'هامرز', en: 'Hamerz', logo: true },
  { code: 'b_rabin', kind: 'broker', fa: 'هوشمند رابین', en: 'Hooshmand Rabin', logo: true },
  { code: 'b_vista', kind: 'broker', fa: 'ویستا', en: 'Vista' },
  { code: 'b_yazdan', kind: 'broker', fa: 'یزدان', en: 'Yazdan', logo: true },
];

const BY_CODE = new Map(VENUES.map((v) => [v.code, v]));
export const venueByCode = (code?: string) => (code ? BY_CODE.get(code) : undefined);

/** Persian and Latin spellings made the same: ي/ی, ك/ک, half-spaces, spaces and dots left out. */
export const venueKey = (s: string) =>
  s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا').replace(/[\s\u200c.\-_]/g, '');

/** The exchange or broker a typed name means (whole name only). */
export function venueByName(name: string, kind?: VenueKind): Venue | undefined {
  const k = venueKey(name.replace(/^(صرافی|کارگزاری|شرکت کارگزاری)\s+/, ''));
  return k ? VENUES.find((v) => (!kind || v.kind === kind) && (venueKey(v.fa) === k || venueKey(v.en) === k)) : undefined;
}

/** The exchange a longer name speaks of ("My Nobitex wallet"): only to offer it, never to change anything by itself. */
export function exchangeIn(name: string): Venue | undefined {
  const k = venueKey(name);
  return VENUES.find((v) => v.kind === 'exchange' && [v.fa, v.en].map(venueKey).some((x) => x.length > 4 && k.includes(x)));
}

export function searchVenues(q: string, kind: VenueKind): Venue[] {
  const k = venueKey(q);
  return VENUES.filter((v) => v.kind === kind && (!k || venueKey(v.fa).includes(k) || venueKey(v.en).includes(k)));
}
