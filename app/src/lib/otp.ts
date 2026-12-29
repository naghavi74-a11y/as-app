/**
 * The login code straight from its SMS (0.34.0, Shahab). It only fills in what the user would type; typing always works.
 * - Android app: Google's own question "Allow TraWealth to read the message below?" (SMS User Consent, OtpPlugin.java). It shows one
 *   message, the one with the code, and hands it over only after "Allow". No SMS permission is needed for it.
 * - Chrome on Android: the browser's question (WebOTP). It comes only when the SMS ends with the line `@trawealth.ir #12345`.
 * - iPhone: the keyboard offers the code by itself (`autocomplete="one-time-code"` on the field, CodeBoxes.tsx).
 */
import { registerPlugin } from '@capacitor/core';
import { isAndroidApp } from './sms-native';

interface OtpPlugin {
  /** Waits up to five minutes. No text = the user said no, nothing came, or this phone can't. */
  waitForSms(): Promise<{ text?: string }>;
  stop(): Promise<void>;
}
const Otp = registerPlugin<OtpPlugin>('Otp');

export const CODE_LENGTH = 5;
/** Digits only, in any script. */
export const codeDigits = (s: string) =>
  s.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');

/** Our code in an SMS, only when the SMS names us: the code of another service must never be sent to our server. */
export function codeInSms(text: string): string | null {
  if (!/trawealth|تراولث/i.test(text)) return null;
  const m = /(?<![\d۰-۹٠-٩])[\d۰-۹٠-٩]{5}(?![\d۰-۹٠-٩])/.exec(text);
  return m && codeDigits(m[0]);
}

/** Starts listening (before the SMS is asked for). Gives back how to stop. */
export function listenForCode(onCode: (code: string) => void): () => void {
  let over = false;
  const got = (code: string | null | undefined) => {
    if (!over && code?.length === CODE_LENGTH) onCode(code);
  };
  if (isAndroidApp()) {
    Otp.waitForSms().then((r) => got(r.text && codeInSms(r.text))).catch(() => undefined); // an older app without it
    return () => {
      over = true;
      Otp.stop().catch(() => undefined);
    };
  }
  if (typeof window === 'undefined' || !('OTPCredential' in window)) return () => { over = true; };
  const ac = new AbortController();
  navigator.credentials
    .get({ otp: { transport: ['sms'] }, signal: ac.signal } as CredentialRequestOptions)
    .then((c) => got(codeDigits((c as unknown as { code?: string } | null)?.code ?? '')))
    .catch(() => undefined); // stopped, refused, or not possible here
  return () => {
    over = true;
    ac.abort();
  };
}
