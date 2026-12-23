/**
 * Reading a digital wallet's addresses, and adding everything up into one portfolio.
 */
import { db, holdsCoins, newId, type CryptoCache, type CryptoSource, type Entry, type Holding, type Wallet } from '../db';
import { assetMoves } from '../ledger';
import { refreshPrices, unitPrice, type PriceMap } from '../prices';
import { coinName, coinSym } from './coins';
import { netById } from './networks';
import { ReadError, type FailKind } from './net';
import { readNet, resolveAdaHandle, resolveEns, resolveSns, resolveTonDns } from './readers';
import type { Recognition } from './recognize';

/** How often addresses are read while the wallet is open. */
export const LIVE_READ_MS = 3 * 60 * 1000;
/** How often every possible network is checked again (to find new places an address is used). */
export const FULL_READ_MS = 60 * 60 * 1000;

const running = new Map<string, Promise<void>>();
const queued = new Map<string, Promise<void>>();

/** At app start: fresh prices, and balances of digital wallets read more than 3 minutes ago. */
export async function refreshDigitalWallets(): Promise<void> {
  await refreshPrices(false);
  const wallets = await db.wallets.where('type').anyOf('digital', 'exchange').toArray();
  const stale = wallets.filter((w) => !w.archived && w.sources?.length && Date.now() - (w.crypto?.at ?? 0) > LIVE_READ_MS);
  await Promise.all(stale.map((w) => readWallet(w.id).catch(() => undefined)));
  if (stale.length) await refreshPrices(false);
}

/** Turns a recognition into a source to store. */
export function sourceFrom(r: Recognition, label?: string): CryptoSource {
  return {
    id: newId(),
    value: r.value,
    kind: r.kind === 'xpub' ? 'xpub' : r.kind === 'name' ? 'name' : 'address',
    what: r.what,
    nets: r.nets,
    forNet: r.forNet,
    extra: r.extra,
    label: label?.trim() || undefined,
    addedAt: Date.now(),
  };
}

async function resolveName(src: CryptoSource): Promise<string | null> {
  const net = src.nets[0];
  if (net === 'eth') return resolveEns(src.value);
  if (net === 'ton') return resolveTonDns(src.value);
  if (net === 'sol') return resolveSns(src.value);
  if (net === 'ada') return resolveAdaHandle(src.value);
  return null;
}

/**
 * Reads a wallet's sources. `full` checks every network a source could be on; otherwise only the
 * networks where it was found before (plus everything for new sources).
 */
export function readWallet(walletId: string, opts: { full?: boolean } = {}): Promise<void> {
  const busy = running.get(walletId);
  if (busy) {
    // A reading is already running (it may have started before a new address was added): read once more after it.
    let q = queued.get(walletId);
    if (!q) {
      q = busy.then(() => {
        queued.delete(walletId);
        return readWallet(walletId, opts);
      });
      queued.set(walletId, q);
    }
    return q;
  }
  const job = (async () => {
    const w = await db.wallets.get(walletId);
    if (!w || !holdsCoins(w)) return;
    const prev: CryptoCache = w.crypto ?? { at: 0, fullAt: 0, bals: [], live: {}, checked: {}, fails: [] };
    const full = opts.full || Date.now() - prev.fullAt > FULL_READ_MS;
    const sources = w.sources ?? [];
    const next: CryptoCache = {
      at: Date.now(),
      fullAt: full ? Date.now() : prev.fullAt,
      bals: [],
      live: { ...prev.live },
      checked: { ...prev.checked },
      fails: [],
    };
    const resolvedUpdates: Record<string, string> = {};
    await Promise.all(
      sources.map(async (src) => {
        let address = src.value;
        if (src.kind === 'name') {
          const r = await resolveName(src).catch(() => null);
          if (!r) {
            next.fails.push({ src: src.id, net: src.nets[0], kind: 'notFound' });
            next.bals.push(...prev.bals.filter((b) => b.src === src.id));
            return;
          }
          address = r;
          if (r !== src.resolved) resolvedUpdates[src.id] = r;
        }
        const known = prev.live[src.id];
        // Full reading: every network the address could be on. Otherwise only where it was found (new addresses: all).
        const readable = src.nets.filter((n) => netById(n)?.read);
        const nets = full || !known || !prev.checked[src.id] ? readable : known.length ? known : readable.slice(0, 1);
        const live: string[] = [];
        await Promise.all(
          nets.map(async (net) => {
            const addr = src.forNet?.[net] ?? address;
            try {
              const r = await readNet(net, addr, { custom: w.customTokens ?? [], extra: src.extra, full });
              if (r.seen || r.bals.some((b) => b.amount > 0)) live.push(net);
              next.bals.push(...r.bals.map((b) => ({ ...b, src: src.id })));
            } catch (e) {
              const kind: FailKind = e instanceof ReadError ? e.kind : 'other';
              // Keep the last good reading of this network, so the total doesn't drop.
              const old = prev.bals.filter((b) => b.src === src.id && b.net === net);
              next.bals.push(...old);
              if (old.length || nets.length === 1 || known?.includes(net)) next.fails.push({ src: src.id, net, kind });
              if (old.some((b) => b.amount > 0)) live.push(net);
            }
          }),
        );
        if (nets === readable) {
          next.live[src.id] = live;
          next.checked[src.id] = readable.length;
        } else next.live[src.id] = [...new Set([...(known ?? []), ...live])];
      }),
    );
    // Keep only balances worth showing: anything above zero, plus the main network's coin of each source.
    next.bals = next.bals.filter((b) => {
      if (b.amount > 0) return true;
      const src = w.sources?.find((s) => s.id === b.src);
      const live = next.live[b.src] ?? [];
      const main = live[0] ?? src?.nets[0];
      return b.net === main && b.coin === netById(b.net)?.coin && !b.staked;
    });
    const fresh = await db.wallets.get(walletId);
    if (!fresh) return;
    const sourcesNow = (fresh.sources ?? []).map((s) => (resolvedUpdates[s.id] ? { ...s, resolved: resolvedUpdates[s.id] } : s));
    await db.wallets.update(walletId, { crypto: next, sources: sourcesNow });
  })();
  const done = job.finally(() => running.delete(walletId));
  running.set(walletId, done);
  return done;
}

// =====================================================================================
// Portfolio: everything added up by coin
// =====================================================================================
/** Asset wallets that hold a coin's cost (0.13.0): 'coin.usdt'. */
export const COIN_ID = 'coin.';
const handCache = new WeakMap<Entry[], Map<string, Map<string, number>>>();
/**
 * Coins bought (+) and sold (−) in the app, by the digital wallet they are kept in (0.13.0). Trades at a wallet whose
 * address is read are left out: the address shows them by itself, so nothing counts twice.
 */
export function tradedCoins(entries: Entry[]): Map<string, Map<string, number>> {
  const known = handCache.get(entries);
  if (known) return known;
  const out = new Map<string, Map<string, number>>();
  for (const e of entries)
    for (const mv of assetMoves(e)) {
      if (!mv.at || mv.read || !mv.w.startsWith(COIN_ID)) continue;
      const m = out.get(mv.at) ?? new Map<string, number>();
      const k = mv.w.slice(COIN_ID.length);
      m.set(k, Math.round(((m.get(k) ?? 0) + mv.q) * 1e8) / 1e8);
      out.set(mv.at, m);
    }
  handCache.set(entries, out);
  return out;
}

export interface AssetPart {
  /** Source id, "manual:<holding id>", or "trades" (bought / sold in the app). */
  src: string;
  net?: string;
  amount: number;
  sym: string;
  staked?: boolean;
  contract?: string;
}
export interface AssetLine {
  coin: string;
  sym: string;
  name: string;
  amount: number;
  /** Value in rials (undefined: no price). */
  rials?: number;
  /** Price change in rials over 24 hours (for the total's change). */
  change24Rials?: number;
  change24?: number;
  unknown: boolean;
  parts: AssetPart[];
  nets: string[];
}
export interface Portfolio {
  total: number;
  change24Rials: number;
  lines: AssetLine[];
  /** Tokens without a price (often airdropped spam): shown apart. */
  others: AssetLine[];
  /** Coins that have no price yet. */
  missing: string[];
}

export function walletPortfolio(w: Wallet, prices: PriceMap, lang: 'fa' | 'en', entries: Entry[]): Portfolio {
  const by = new Map<string, AssetLine>();
  const hidden = new Set(w.hiddenTokens ?? []);
  const add = (coin: string, sym: string, name: string | undefined, part: AssetPart, unknown: boolean) => {
    let l = by.get(coin);
    if (!l) {
      l = { coin, sym: unknown ? sym : coinSym(coin, sym), name: unknown ? name ?? sym : coinName(coin, lang, name ?? sym), amount: 0, unknown, parts: [], nets: [] };
      by.set(coin, l);
    }
    l.amount += part.amount;
    l.parts.push(part);
    if (part.net && !l.nets.includes(part.net)) l.nets.push(part.net);
  };
  const live = new Set((w.sources ?? []).map((s) => s.id));
  for (const b of w.crypto?.bals ?? []) {
    if (!live.has(b.src) || hidden.has(b.coin)) continue;
    add(b.coin, b.sym, b.name, { src: b.src, net: b.net, amount: b.amount, sym: b.sym, staked: b.staked, contract: b.contract }, !!b.unknown);
  }
  for (const h of w.holdings ?? []) {
    add(h.asset, h.asset.toUpperCase(), undefined, { src: 'manual:' + h.id, net: h.net, amount: Number(h.amount) || 0, sym: coinSym(h.asset) }, false);
  }
  for (const [coin, q] of tradedCoins(entries).get(w.id) ?? []) if (q) add(coin, coin.toUpperCase(), undefined, { src: 'trades', amount: q, sym: coinSym(coin) }, false);
  // Coins typed, bought or moved here and all gone again: nothing to show.
  for (const [k, l] of by) {
    l.amount = Math.round(l.amount * 1e12) / 1e12;
    if (l.amount <= 1e-9 && l.parts.some((p) => p.src === 'trades' || p.src.startsWith('manual:'))) by.delete(k);
  }
  let total = 0;
  let change24Rials = 0;
  const missing: string[] = [];
  const lines: AssetLine[] = [];
  const others: AssetLine[] = [];
  for (const l of by.values()) {
    const p = unitPrice(l.coin, prices);
    if (p.rials) {
      l.rials = l.amount * p.rials;
      l.change24 = p.manual ? undefined : p.change24;
      if (l.change24) l.change24Rials = l.rials - l.rials / (1 + l.change24 / 100);
      total += l.rials;
      change24Rials += l.change24Rials ?? 0;
      lines.push(l);
    } else if (l.unknown) others.push(l);
    else {
      if (l.amount > 0) missing.push(l.coin);
      lines.push(l);
    }
  }
  lines.sort((a, b) => (b.rials ?? -1) - (a.rials ?? -1) || b.amount - a.amount);
  others.sort((a, b) => a.sym.localeCompare(b.sym));
  return { total: Math.round(total), change24Rials, lines, others, missing };
}

/** Value of the coins in a digital wallet or on an exchange, in rials (for lists and Home). */
export function digitalTotal(w: Wallet, prices: PriceMap, entries: Entry[]): { rials: number; missing: string[] } {
  const p = walletPortfolio(w, prices, 'en', entries);
  return { rials: p.total, missing: p.missing };
}

export const newHolding = (asset: string, amount: string, net?: string, note?: string): Holding => ({ id: newId(), asset, amount, net, note });
