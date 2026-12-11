import { digitsOnly } from './money';

/** Luhn checksum: every valid Iranian bank card passes it. */
export function luhnOk(digits: string): boolean {
  if (!/^\d{16}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 16; i++) {
    let d = Number(digits[i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export const cleanCard = (s: string) => digitsOnly(s).slice(0, 16);

/** "6037991234567890" → "6037 9912 3456 7890" */
export const groupCard = (digits: string) => digits.replace(/(\d{4})(?=\d)/g, '$1 ');

/** "6037991234567890" → "6037 **** **** 7890" */
export const maskCard = (digits: string) =>
  digits.length === 16 ? `${digits.slice(0, 4)} **** **** ${digits.slice(12)}` : groupCard(digits);

/** Sheba (IBAN): IR + 24 digits; standard ISO 7064 mod-97 check. */
export function shebaOk(input: string): boolean {
  const s = input.replace(/\s/g, '').toUpperCase();
  const body = s.startsWith('IR') ? s : 'IR' + digitsOnly(s);
  if (!/^IR\d{24}$/.test(body)) return false;
  const moved = body.slice(4) + '1827' + body.slice(2, 4); // I=18, R=27
  let rem = 0;
  for (const ch of moved) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

export const cleanSheba = (s: string) => {
  const d = digitsOnly(s).slice(0, 24);
  return d ? 'IR' + d : '';
};
