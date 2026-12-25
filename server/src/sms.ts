/**
 * Sending the login code by SMS (Part 6). Set on the server (Liara → app → Settings → environment variables):
 *   SMS_PROVIDER = kavenegar | smsir
 *   SMS_API_KEY  = the API key from the SMS service's panel
 *   SMS_TEMPLATE = the name (Kavenegar) or number (SMS.ir) of the approved "verify" template; its one parameter is the
 *                  code (Kavenegar: %token%, SMS.ir: #CODE#)
 *   SMS_LINE     (SMS.ir only, instead of SMS_TEMPLATE) the account's sending line, with or without 98, for a
 *                plain message until a template is approved
 * Template-based "verify" messages are delivered even to numbers that block advertising SMS, and are the cheapest
 * kind. Without SMS_PROVIDER the server can't send codes (phone login answers "not set up"), except in the test
 * server on a computer (`console`), which only prints the code.
 */
export type SmsResult = { ok: true } | { ok: false; why: string };

export interface SmsSender {
  name: string;
  send(phone98: string, code: string): Promise<SmsResult>;
}

/** 989121234567 → 09121234567 (what Iranian SMS services expect). */
const local = (p: string) => '0' + p.slice(2);

const kavenegar = (key: string, template: string): SmsSender => ({
  name: 'kavenegar',
  async send(phone, code) {
    const url = `https://api.kavenegar.com/v1/${encodeURIComponent(key)}/verify/lookup.json?receptor=${local(phone)}&token=${code}&template=${encodeURIComponent(template)}`;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const j = (await r.json().catch(() => ({}))) as { return?: { status?: number; message?: string } };
      return j.return?.status === 200 ? { ok: true } : { ok: false, why: `kavenegar ${j.return?.status ?? r.status}: ${j.return?.message ?? ''}` };
    } catch (e) {
      return { ok: false, why: `kavenegar: ${String(e)}` };
    }
  },
});

/**
 * SMS.ir sending line as SMS.ir knows it. Panels and SMS show it with the country code (98500031613164490), the API
 * wants it without (500031613164490), and 17 digits don't even fit in a JS number (it was rounded and refused as
 * "invalid line", 18 Dec). So: digits only, a leading 98 dropped when the rest is still a full line number.
 */
export const smsirLineNumber = (line: string) => {
  const d = line.replace(/\D/g, '');
  return d.length > 12 && d.startsWith('98') ? d.slice(2) : d;
};

/** SMS.ir's answer for a line the account doesn't have. */
const BAD_LINE = 101;

/** SMS.ir without an approved template: a plain message from the account's own line (SMS_LINE). */
export const smsirLine = (key: string, line: string, fetcher: typeof fetch = fetch): SmsSender => {
  let current = smsirLineNumber(line);
  const send = async (phone: string, code: string) => {
    const r = await fetcher('https://api.sms.ir/v1/send/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/plain', 'x-api-key': key },
      // lineNumber written as the exact digits (a JS number would round a long line)
      body: `{"lineNumber":${current},"messageText":${JSON.stringify(`کد ورود TraWealth: ${code}\nاین کد را به کسی ندهید.`)},"mobiles":[${JSON.stringify(local(phone))}]}`,
      signal: AbortSignal.timeout(15000),
    });
    return { r, j: (await r.json().catch(() => ({}))) as { status?: number; message?: string } };
  };
  /** The account's own lines, to recover from a mistyped SMS_LINE. */
  const accountLine = async (): Promise<string | null> => {
    const r = await fetcher('https://api.sms.ir/v1/line', { headers: { Accept: 'application/json', 'x-api-key': key }, signal: AbortSignal.timeout(15000) });
    const j = (await r.json().catch(() => ({}))) as { data?: unknown };
    const lines = Array.isArray(j.data) ? j.data.map((x) => String(x)) : [];
    return lines.find((l) => current.endsWith(l) || l.endsWith(current)) ?? lines[0] ?? null;
  };
  return {
    name: 'smsir-line',
    async send(phone, code) {
      try {
        let { r, j } = await send(phone, code);
        if (j.status === BAD_LINE) {
          const l = await accountLine();
          if (l && l !== current) {
            console.error(`[sms] SMS_LINE ${current} refused by SMS.ir; using the account's line ${l}`);
            current = l;
            ({ r, j } = await send(phone, code));
          }
        }
        return j.status === 1 ? { ok: true } : { ok: false, why: `smsir-line ${j.status ?? r.status}: ${j.message ?? ''}` };
      } catch (e) {
        return { ok: false, why: `smsir-line: ${String(e)}` };
      }
    },
  };
};

const smsir = (key: string, template: string): SmsSender => ({
  name: 'smsir',
  async send(phone, code) {
    try {
      const r = await fetch('https://api.sms.ir/v1/send/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/plain', 'x-api-key': key },
        body: JSON.stringify({ mobile: local(phone), templateId: Number(template), parameters: [{ name: 'CODE', value: code }] }),
        signal: AbortSignal.timeout(15000),
      });
      const j = (await r.json().catch(() => ({}))) as { status?: number; message?: string };
      return j.status === 1 ? { ok: true } : { ok: false, why: `smsir ${j.status ?? r.status}: ${j.message ?? ''}` };
    } catch (e) {
      return { ok: false, why: `smsir: ${String(e)}` };
    }
  },
});

/** Test server only: prints the code instead of sending it. */
export const consoleSms = (): SmsSender => ({
  name: 'console',
  async send(phone, code) {
    console.log(`[sms] login code for ${local(phone)}: ${code}`);
    return { ok: true };
  },
});

export function smsFromEnv(env: Record<string, string | undefined> = process.env): SmsSender | null {
  const p = (env.SMS_PROVIDER || '').toLowerCase();
  const key = env.SMS_API_KEY || '';
  const tpl = env.SMS_TEMPLATE || '';
  if (p === 'console') return consoleSms();
  // SMS.ir: a verify template is best (delivered even to numbers that block adverts); until one is approved, the
  // account's own line (SMS_LINE) sends a plain message.
  if ((p === 'smsir' || p === 'sms.ir') && key && !tpl && env.SMS_LINE) return smsirLine(key, env.SMS_LINE);
  if (!key || !tpl) return null;
  if (p === 'kavenegar') return kavenegar(key, tpl);
  if (p === 'smsir' || p === 'sms.ir') return smsir(key, tpl);
  return null;
}
