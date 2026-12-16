/**
 * The AI that reads unclear bank SMS (Shahab, 16 Dec). Any OpenAI-compatible chat service works, so the provider and
 * model can be changed with settings only (Liara → the app → environment variables):
 *   AI_API_KEY   the service's key (stays on the server; the app never sees it)
 *   AI_BASE_URL  default https://api.avalai.ir/v1 (AvalAI); e.g. Liara AI or any other OpenAI-compatible address
 *   AI_MODEL     default gpt-4.1-mini (e.g. gemini-2.5-flash-lite for a cheaper one)
 *   AI_DAILY     most SMS one account may send per day (default 300)
 * The app sends only masked text (sms-ai.ts maskForAi); the server masks again before sending, asks for the fixed JSON
 * answer, and checks it (validateAi) before giving it back.
 */
import { maskForAi, SMS_PROMPT, validateAi } from '../../app/src/lib/sms-ai';

export interface AiConfig {
  key: string;
  base: string;
  model: string;
  daily: number;
}

export function aiFromEnv(env: Record<string, string | undefined> = process.env): AiConfig | null {
  if (!env.AI_API_KEY) return null;
  return {
    key: env.AI_API_KEY,
    base: (env.AI_BASE_URL || 'https://api.avalai.ir/v1').replace(/\/$/, ''),
    model: env.AI_MODEL || 'gpt-4.1-mini',
    daily: Number(env.AI_DAILY) || 300,
  };
}

export type ChatFn = (cfg: AiConfig, system: string, user: string) => Promise<string>;

/** One chat completion; returns the model's text. */
export const openAiChat: ChatFn = async (cfg, system, user) => {
  const r = await fetch(`${cfg.base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0,
      max_tokens: 500,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`ai ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? '';
};

/** Reads one SMS. Returns the checked JSON answer, or { error }. */
export async function readSms(cfg: AiConfig, chat: ChatFn, text: string, from: string): Promise<{ result: unknown } | { error: string }> {
  const masked = maskForAi(text);
  const out = await chat(cfg, SMS_PROMPT, `Sender: ${from.replace(/[^\p{L}\p{N}+ ._-]/gu, '').slice(0, 40) || 'unknown'}\nSMS:\n${masked}`);
  let json: unknown;
  try {
    json = JSON.parse(out.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim());
  } catch {
    return { error: 'not-json' };
  }
  const c = validateAi(json, masked);
  if (!c.ok) return { error: `invalid: ${c.error}` };
  return { result: c.value };
}
