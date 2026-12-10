/** Iranian banks and credit institutions the user can pick when adding a bank account. */
export interface Bank {
  code: string;
  fa: string;
  en: string;
  color: string;
}

export const BANKS: Bank[] = [
  { code: 'melli', fa: 'ملی', en: 'Melli', color: '#1b4f9c' },
  { code: 'mellat', fa: 'ملت', en: 'Mellat', color: '#c8102e' },
  { code: 'saderat', fa: 'صادرات', en: 'Saderat', color: '#1d3a8a' },
  { code: 'tejarat', fa: 'تجارت', en: 'Tejarat', color: '#1f4b99' },
  { code: 'sepah', fa: 'سپه', en: 'Sepah', color: '#1b5e9e' },
  { code: 'keshavarzi', fa: 'کشاورزی', en: 'Keshavarzi', color: '#2e7d32' },
  { code: 'maskan', fa: 'مسکن', en: 'Maskan', color: '#e46c0a' },
  { code: 'refah', fa: 'رفاه کارگران', en: 'Refah', color: '#0f6cbd' },
  { code: 'postbank', fa: 'پست بانک', en: 'Post Bank', color: '#2e7d32' },
  { code: 'tosee_saderat', fa: 'توسعه صادرات', en: 'EDBI', color: '#006b54' },
  { code: 'sanat_madan', fa: 'صنعت و معدن', en: 'Sanat va Madan', color: '#0b3d91' },
  { code: 'tosee_taavon', fa: 'توسعه تعاون', en: 'Tosee Taavon', color: '#00897b' },
  { code: 'pasargad', fa: 'پاسارگاد', en: 'Pasargad', color: '#f2b705' },
  { code: 'saman', fa: 'سامان', en: 'Saman', color: '#00a3e0' },
  { code: 'parsian', fa: 'پارسیان', en: 'Parsian', color: '#8b1e3f' },
  { code: 'eghtesad_novin', fa: 'اقتصاد نوین', en: 'Eghtesad Novin', color: '#6a1b9a' },
  { code: 'karafarin', fa: 'کارآفرین', en: 'Karafarin', color: '#00897b' },
  { code: 'sina', fa: 'سینا', en: 'Sina', color: '#1565c0' },
  { code: 'shahr', fa: 'شهر', en: 'Shahr', color: '#d32f2f' },
  { code: 'dey', fa: 'دی', en: 'Dey', color: '#00838f' },
  { code: 'sarmayeh', fa: 'سرمایه', en: 'Sarmayeh', color: '#37474f' },
  { code: 'khavarmianeh', fa: 'خاورمیانه', en: 'Middle East Bank', color: '#ad8b00' },
  { code: 'gardeshgari', fa: 'گردشگری', en: 'Gardeshgari', color: '#c62828' },
  { code: 'iranzamin', fa: 'ایران‌زمین', en: 'Iran Zamin', color: '#4e342e' },
  { code: 'resalat', fa: 'قرض‌الحسنه رسالت', en: 'Resalat', color: '#2e7d32' },
  { code: 'mehr_iran', fa: 'قرض‌الحسنه مهر ایران', en: 'Mehr Iran', color: '#43a047' },
  { code: 'melal', fa: 'مؤسسه اعتباری ملل', en: 'Melal', color: '#1565c0' },
  { code: 'noor', fa: 'مؤسسه اعتباری نور', en: 'Noor', color: '#f9a825' },
  { code: 'blu', fa: 'بلو', en: 'Blu Bank', color: '#1e88e5' },
  { code: 'other', fa: 'سایر', en: 'Other', color: '#6d6887' },
];

export const bankByCode = (code?: string) => BANKS.find((b) => b.code === code);
