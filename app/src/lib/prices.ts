import { ASSETS } from '../data/assets';
import { db, type Price } from './db';

/**
 * Prices come from nobitex.ir. During testing the app reaches it through the test server
 * (path /ext/nobitex → apiv2.nobitex.ir; the old api.nobitex.ir address no longer answers from Iranian
 * networks); in the released app our own server in Iran will play that role.
 * Nobitex answers "failed" for the WHOLE request if one symbol isn't listed there, so unknown symbols
 * are dropped and the request is repeated.
 */
const NOBITEX = '/ext/nobitex';
const STALE_MS = 5 * 60 * 1000;

interface NobitexStats {
  status?: string;
  stats?: Record<string, { latest?: string; bestSell?: string; isClosed?: boolean }>;
}

export async function refreshPrices(force = false): Promise<{ ok: boolean; error?: string }> {
  const existing = await db.prices.toArray();
  const newest = Math.max(0, ...existing.map((p) => p.at ?? 0));
  if (!force && Date.now() - newest < STALE_MS) return { ok: true };

  let codes = ASSETS.filter((a) => a.nobitex).map((a) => a.nobitex!);
  try {
    let data: NobitexStats | undefined;
    for (let attempt = 0; attempt < 5 && codes.length; attempt++) {
      const res = await fetch(`${NOBITEX}/market/stats?srcCurrency=${codes.join(',')}&dstCurrency=rls`);
      const body = (await res.json().catch(() => ({}))) as NobitexStats & { message?: string };
      const bad = /symbol "([^"]+)" is not a valid/i.exec(body.message ?? '')?.[1]?.toLowerCase();
      if (bad && codes.includes(bad)) {
        codes = codes.filter((c) => c !== bad);
        continue;
      }
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      data = body;
      break;
    }
    if (!data || data.status !== 'ok' || !data.stats) return { ok: false, error: 'bad response' };
    const at = Date.now();
    await db.transaction('rw', db.prices, async () => {
      for (const a of ASSETS) {
        if (!a.nobitex) continue;
        const s = data.stats![`${a.nobitex}-rls`];
        const v = Number(s?.latest || s?.bestSell);
        if (!v) continue;
        const old = await db.prices.get(a.code);
        await db.prices.put({ ...old, asset: a.code, rials: Math.round(v), at });
      }
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function setManualPrice(asset: string, rials: number | undefined) {
  const old = await db.prices.get(asset);
  await db.prices.put({ ...old, asset, manualRials: rials });
}

export type PriceMap = Map<string, Price>;

/**
 * Rial value of one unit of an asset.
 * A typed price always wins. US dollar cash falls back to the USDT price.
 */
export function unitPrice(asset: string, prices: PriceMap): { rials?: number; approx: boolean; manual: boolean } {
  const p = prices.get(asset);
  if (p?.manualRials) return { rials: p.manualRials, approx: false, manual: true };
  if (p?.rials) return { rials: p.rials, approx: false, manual: false };
  if (asset === 'usd') {
    const u = prices.get('usdt');
    const r = u?.manualRials ?? u?.rials;
    if (r) return { rials: r, approx: true, manual: false };
  }
  return { approx: false, manual: false };
}
