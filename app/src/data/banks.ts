/**
 * Iranian banks and credit institutions.
 * `bins` are the first 6 digits of the bank's 16-digit cards, used to recognise the bank from a card number.
 * `short` / `abbr` appear inside the small round bank badge (Persian / English).
 */
export interface Bank {
  code: string;
  fa: string;
  en: string;
  short: string;
  abbr: string;
  color: string;
  bins: string[];
  /** true when public/banks/<code>.svg exists (logo files supplied by Ali). */
  logo?: boolean;
}

export const BANKS: Bank[] = [
  { code: 'melli', fa: 'ملی', en: 'Melli', short: 'ملی', abbr: 'BMI', color: '#1b4f9c', bins: ['603799', '170019'] },
  { code: 'mellat', fa: 'ملت', en: 'Mellat', short: 'ملت', abbr: 'MLT', color: '#c8102e', bins: ['610433', '991975'] },
  { code: 'saderat', fa: 'صادرات', en: 'Saderat', short: 'صادرات', abbr: 'BSI', color: '#1d3a8a', bins: ['603769'] },
  { code: 'tejarat', fa: 'تجارت', en: 'Tejarat', short: 'تجارت', abbr: 'TJT', color: '#1f4b99', bins: ['627353', '585983'] },
  { code: 'sepah', fa: 'سپه', en: 'Sepah', short: 'سپه', abbr: 'SPH', color: '#1b5e9e', bins: ['589210'] },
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
  { code: 'ayandeh', fa: 'آینده', en: 'Ayandeh', short: 'آینده', abbr: 'AYN', color: '#5d4037', bins: ['636214'] },
  { code: 'resalat', fa: 'قرض‌الحسنه رسالت', en: 'Resalat', short: 'رسالت', abbr: 'RSL', color: '#2e7d32', bins: ['504172'] },
  { code: 'mehr_iran', fa: 'قرض‌الحسنه مهر ایران', en: 'Mehr Iran', short: 'مهر', abbr: 'MHR', color: '#43a047', bins: ['606373'] },
  { code: 'melal', fa: 'مؤسسه اعتباری ملل', en: 'Melal', short: 'ملل', abbr: 'MLL', color: '#1565c0', bins: ['606256'] },
  { code: 'noor', fa: 'مؤسسه اعتباری نور', en: 'Noor', short: 'نور', abbr: 'NUR', color: '#f9a825', bins: ['507677'] },
  { code: 'ansar', fa: 'انصار (ادغام در سپه)', en: 'Ansar (now Sepah)', short: 'انصار', abbr: 'ANS', color: '#c62828', bins: ['627381'] },
  { code: 'ghavamin', fa: 'قوامین (ادغام در سپه)', en: 'Ghavamin (now Sepah)', short: 'قوامین', abbr: 'GHV', color: '#1b7a3a', bins: ['639599'] },
  { code: 'hekmat', fa: 'حکمت ایرانیان (ادغام در سپه)', en: 'Hekmat (now Sepah)', short: 'حکمت', abbr: 'HKM', color: '#2c3e7a', bins: ['636949'] },
  { code: 'kosar', fa: 'کوثر (ادغام در سپه)', en: 'Kosar (now Sepah)', short: 'کوثر', abbr: 'KSR', color: '#8e1a5f', bins: ['505801'] },
  { code: 'mehr_eghtesad', fa: 'مهر اقتصاد (ادغام در سپه)', en: 'Mehr Eghtesad (now Sepah)', short: 'مهر', abbr: 'MEG', color: '#1b8a4a', bins: ['639370'] },
  { code: 'other', fa: 'سایر', en: 'Other', short: 'بانک', abbr: 'BNK', color: '#6d6887', bins: [] },
];

const WITH_LOGO = new Set(["ansar", "ayandeh", "blu", "dey", "eghtesad_novin", "gardeshgari", "ghavamin", "hekmat", "iranzamin", "karafarin", "keshavarzi", "khavarmianeh", "kosar", "maskan", "mehr_eghtesad", "mehr_iran", "mellat", "melli", "parsian", "pasargad", "postbank", "refah", "resalat", "saderat", "saman", "sanat_madan", "sarmayeh", "sepah", "shahr", "sina", "tejarat", "tosee_saderat", "tosee_taavon"]);
for (const b of BANKS) b.logo = WITH_LOGO.has(b.code);

export const bankByCode = (code?: string) => BANKS.find((b) => b.code === code);

/** Recognise the bank from the first 6 digits of a card number. */
export const bankByCard = (digits: string) => (digits.length >= 6 ? BANKS.find((b) => b.bins.includes(digits.slice(0, 6))) : undefined);
