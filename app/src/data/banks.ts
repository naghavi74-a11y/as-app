/**
 * Iranian banks and credit institutions.
 * `bins` are the first 6 digits of the bank's 16-digit cards, used to recognise the bank from a card number.
 * `short` / `abbr` appear inside the small round bank badge (Persian / English).
 *
 * Neo-banks (Blu, Wepod, …) issue their cards under their mother bank's 6-digit prefix; the 7th and 8th
 * digits (the "product code") tell them apart. `prefixes8` holds those 8-digit prefixes where they are
 * known. Detection tries the 8-digit prefixes first, then the 6-digit ones. A neo-bank whose 8-digit
 * prefix is not public yet is still offered as a choice when its mother bank is detected.
 */
export interface Bank {
  code: string;
  fa: string;
  en: string;
  short: string;
  abbr: string;
  color: string;
  bins: string[];
  /** 8-digit card prefixes (digits 1–8) that belong to this bank; used for neo-banks. */
  prefixes8?: string[];
  /** For a neo-bank: the code of its mother bank. */
  parent?: string;
  /** true when a logo file exists in public/banks (files supplied by Ali and Shahab). */
  logo?: boolean;
  /** The logo's file name in public/banks: <code>.svg, .png for the logos from Shahab, .webp for the heavy ones. */
  logoFile?: string;
  /** The logo is a full tile: no white box around it. */
  tile?: boolean;
}

export const BANKS: Bank[] = [
  { code: 'melli', fa: 'ملی', en: 'Melli', short: 'ملی', abbr: 'BMI', color: '#1b4f9c', bins: ['603799', '170019', '636214'] }, // 636214: former Ayandeh cards (Ayandeh was dissolved into Melli, 2025)
  { code: 'mellat', fa: 'ملت', en: 'Mellat', short: 'ملت', abbr: 'MLT', color: '#c8102e', bins: ['610433', '991975'] },
  { code: 'saderat', fa: 'صادرات', en: 'Saderat', short: 'صادرات', abbr: 'BSI', color: '#1d3a8a', bins: ['603769'] },
  { code: 'tejarat', fa: 'تجارت', en: 'Tejarat', short: 'تجارت', abbr: 'TJT', color: '#1f4b99', bins: ['627353', '585983'] },
  { code: 'sepah', fa: 'سپه', en: 'Sepah', short: 'سپه', abbr: 'SPH', color: '#1b5e9e', bins: ['589210', '627381', '639599', '636949', '505801', '639370'] }, // + cards of Ansar, Ghavamin, Hekmat, Kosar, Mehr Eghtesad (merged into Sepah)
  { code: 'keshavarzi', fa: 'کشاورزی', en: 'Keshavarzi', short: 'کشاورزی', abbr: 'BKI', color: '#2e7d32', bins: ['603770', '639217'] },
  { code: 'maskan', fa: 'مسکن', en: 'Maskan', short: 'مسکن', abbr: 'MSK', color: '#e46c0a', bins: ['628023'] },
  { code: 'refah', fa: 'رفاه کارگران', en: 'Refah', short: 'رفاه', abbr: 'RFH', color: '#0f6cbd', bins: ['589463'] },
  { code: 'postbank', fa: 'پست بانک', en: 'Post Bank', short: 'پست', abbr: 'PST', color: '#2e7d32', bins: ['627760'] },
  { code: 'tosee_saderat', fa: 'توسعه صادرات', en: 'EDBI', short: 'توسعه', abbr: 'EDB', color: '#006b54', bins: ['627648', '207177'] },
  { code: 'sanat_madan', fa: 'صنعت و معدن', en: 'Sanat va Madan', short: 'معدن', abbr: 'BIM', color: '#0b3d91', bins: ['627961'] },
  { code: 'tosee_taavon', fa: 'توسعه تعاون', en: 'Tosee Taavon', short: 'تعاون', abbr: 'TTB', color: '#00897b', bins: ['502908'] },
  { code: 'pasargad', fa: 'پاسارگاد', en: 'Pasargad', short: 'پاسارگاد', abbr: 'BPI', color: '#b38f00', bins: ['502229', '639347'] },
  { code: 'saman', fa: 'سامان', en: 'Saman', short: 'سامان', abbr: 'SMN', color: '#00a3e0', bins: ['621986'] },
  { code: 'parsian', fa: 'پارسیان', en: 'Parsian', short: 'پارسیان', abbr: 'PRS', color: '#8b1e3f', bins: ['622106', '639194', '627884'] },
  { code: 'eghtesad_novin', fa: 'اقتصاد نوین', en: 'Eghtesad Novin', short: 'نوین', abbr: 'ENB', color: '#6a1b9a', bins: ['627412'] },
  { code: 'karafarin', fa: 'کارآفرین', en: 'Karafarin', short: 'کارآفرین', abbr: 'KAR', color: '#00897b', bins: ['627488', '502910'] },
  { code: 'sina', fa: 'سینا', en: 'Sina', short: 'سینا', abbr: 'SIN', color: '#1565c0', bins: ['639346'] },
  { code: 'shahr', fa: 'شهر', en: 'Shahr', short: 'شهر', abbr: 'SHR', color: '#d32f2f', bins: ['502806', '504706'] },
  { code: 'dey', fa: 'دی', en: 'Dey', short: 'دی', abbr: 'DEY', color: '#00838f', bins: ['502938'] },
  { code: 'sarmayeh', fa: 'سرمایه', en: 'Sarmayeh', short: 'سرمایه', abbr: 'SRM', color: '#37474f', bins: ['639607'] },
  { code: 'khavarmianeh', fa: 'خاورمیانه', en: 'Middle East Bank', short: 'خاورمیانه', abbr: 'MEB', color: '#ad8b00', bins: ['585947'] },
  { code: 'gardeshgari', fa: 'گردشگری', en: 'Gardeshgari', short: 'گردشگری', abbr: 'GRD', color: '#c62828', bins: ['505416'] },
  { code: 'iranzamin', fa: 'ایران‌زمین', en: 'Iran Zamin', short: 'زمین', abbr: 'IZB', color: '#4e342e', bins: ['505785'] },
  { code: 'resalat', fa: 'قرض‌الحسنه رسالت', en: 'Resalat', short: 'رسالت', abbr: 'RSL', color: '#2e7d32', bins: ['504172'] },
  { code: 'mehr_iran', fa: 'قرض‌الحسنه مهر ایران', en: 'Mehr Iran', short: 'مهر', abbr: 'MHR', color: '#43a047', bins: ['606373'] },
  { code: 'melal', fa: 'مؤسسه اعتباری ملل', en: 'Melal', short: 'ملل', abbr: 'MLL', color: '#1565c0', bins: ['606256'] },
  { code: 'noor', fa: 'مؤسسه اعتباری نور', en: 'Noor', short: 'نور', abbr: 'NUR', color: '#f9a825', bins: ['507677'] },
  // ---- Neo-banks (digital banks of a mother bank) ----
  // Sources (Dec 2026): Blu 6219-86-19 / 6219-86-18 and Wepod 5022-29-15 (given by Shahab, 0.6.2). The others share
  // the mother bank's cards with no public product code yet.
  { code: 'blu', fa: 'بلوبانک', en: 'Blu Bank', short: 'بلو', abbr: 'BLU', color: '#004b87', bins: [], prefixes8: ['62198619', '62198618'], parent: 'saman' },
  { code: 'wepod', fa: 'ویپاد', en: 'Wepod', short: 'ویپاد', abbr: 'WPD', color: '#0e7490', bins: [], prefixes8: ['50222915'], parent: 'pasargad' },
  { code: 'bankino', fa: 'بانکینو', en: 'Bankino', short: 'بانکینو', abbr: 'BKN', color: '#4f46e5', bins: [], parent: 'khavarmianeh' },
  { code: 'tobank', fa: 'توبانک', en: 'Tobank', short: 'توبانک', abbr: 'TOB', color: '#0284c7', bins: [], parent: 'gardeshgari' },
  { code: 'omidbank', fa: 'امیدبانک', en: 'Omid Bank', short: 'امید', abbr: 'OMD', color: '#1e3a8a', bins: [], parent: 'sepah' },
  { code: 'baran', fa: 'باران', en: 'Baran', short: 'باران', abbr: 'BRN', color: '#2e7d32', bins: [], parent: 'keshavarzi' },
  { code: 'other', fa: 'سایر', en: 'Other', short: 'بانک', abbr: 'BNK', color: '#6d6887', bins: [] },
];

const WITH_LOGO = new Set(["bankino", "baran", "blu", "dey", "eghtesad_novin", "gardeshgari", "iranzamin", "karafarin", "keshavarzi", "khavarmianeh", "maskan", "mehr_iran", "mellat", "melal", "melli", "noor", "omidbank", "parsian", "pasargad", "postbank", "refah", "resalat", "saderat", "saman", "sanat_madan", "sarmayeh", "sepah", "shahr", "sina", "tejarat", "tobank", "tosee_saderat", "tosee_taavon", "wepod"]);
/** Logos sent by Shahab as pictures (neo-banks 0.6.2, Melal and Noor 0.15.2), made into 128×128 PNG files. */
const PNG_LOGO = new Set(['baran', 'melal', 'noor', 'omidbank', 'tobank']);
/** Logos that are a tile in the bank's own colour (0.30.1, Shahab): they fill the whole box, no white around them. */
const TILE_LOGO = new Set(['wepod']);
/**
 * Four of Ali's files hold thousands of tiny shapes (Melli: 372 KB) and were drawn again while Home's accounts were swiped. The
 * same logos as small pictures (160×160, 0.18.5); the files themselves are in docs/brand/bank-logos.
 */
const WEBP_LOGO = new Set(['melli', 'pasargad', 'sepah', 'tejarat']);
for (const b of BANKS) {
  b.logo = WITH_LOGO.has(b.code);
  b.tile = TILE_LOGO.has(b.code);
  if (b.logo) b.logoFile = `${b.code}.${PNG_LOGO.has(b.code) ? 'png' : WEBP_LOGO.has(b.code) ? 'webp' : 'svg'}`;
}

/**
 * Banks taken off the list (0.6.2): merged into Sepah, and Ayandeh (dissolved into Melli). Accounts and cheques
 * saved with an old code are moved by the Dexie v8 upgrade; this map also keeps any old code readable.
 */
export const MERGED_BANKS: Record<string, string> = {
  ansar: 'sepah', ghavamin: 'sepah', hekmat: 'sepah', kosar: 'sepah', mehr_eghtesad: 'sepah', ayandeh: 'melli',
};
/** Old names of the merged banks, so an account that kept its automatic name is renamed with it. */
export const MERGED_NAMES: Record<string, { fa: string; en: string }> = {
  ansar: { fa: 'انصار', en: 'Ansar' }, ghavamin: { fa: 'قوامین', en: 'Ghavamin' }, hekmat: { fa: 'حکمت ایرانیان', en: 'Hekmat' },
  kosar: { fa: 'کوثر', en: 'Kosar' }, mehr_eghtesad: { fa: 'مهر اقتصاد', en: 'Mehr Eghtesad' }, ayandeh: { fa: 'آینده', en: 'Ayandeh' },
};

/**
 * Neo-banks taken off the list (0.15.2, Shahab): no longer offered anywhere. An account, cheque or loan saved with one
 * keeps its name and amounts and shows its mother bank's logo; an SMS that names one still finds that account.
 */
export const REMOVED_BANKS = [
  { code: 'abank', fa: 'آبانک', parent: 'melli' },
  { code: 'banket', fa: 'بانکت', parent: 'mehr_iran' },
];

export const bankByCode = (code?: string) => {
  const c = code ? MERGED_BANKS[code] ?? REMOVED_BANKS.find((b) => b.code === code)?.parent ?? code : code;
  return BANKS.find((b) => b.code === c);
};

/** Recognise the bank from a card number: a neo-bank's 8-digit prefix first, then the bank's 6-digit prefix. */
export function bankByCard(digits: string): Bank | undefined {
  if (digits.length >= 8) {
    const p8 = digits.slice(0, 8);
    const neo = BANKS.find((b) => b.prefixes8?.includes(p8));
    if (neo) return neo;
  }
  return digits.length >= 6 ? BANKS.find((b) => b.bins.includes(digits.slice(0, 6))) : undefined;
}

export const isNeoBank = (b?: Bank) => !!b?.parent;

/** A mother bank and its neo-banks (for a detected card: the user can say which app the card is from). */
export function bankFamily(code?: string): Bank[] {
  const b = bankByCode(code);
  if (!b) return [];
  const motherCode = b.parent ?? b.code;
  const mother = bankByCode(motherCode);
  const kids = BANKS.filter((x) => x.parent === motherCode);
  return kids.length && mother ? [mother, ...kids] : [];
}

/** Default account name: "بانک ملت" / "Mellat Bank", but neo-banks and credit institutions by their own name ("بلوبانک", "مؤسسه اعتباری ملل"). */
export const defaultBankName = (b: Bank, lang: 'fa' | 'en') => (b.parent || b.fa.startsWith('مؤسسه') ? (lang === 'fa' ? b.fa : b.en) : lang === 'fa' ? `بانک ${b.fa}` : `${b.en} Bank`);
