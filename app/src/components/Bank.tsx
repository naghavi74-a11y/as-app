import { useEffect, useState, type CSSProperties } from 'react';
import { Banknote, ChartLine, Coins, FileText, Gem, Layers, Shapes, Wallet as WalletIcon } from 'lucide-react';
import { presetById } from '../data/assets';
import { bankByCode } from '../data/banks';
import { coinLogo } from '../data/coin-logos';
import { venueByCode, venueLogo } from '../data/venues';
import { coinSym } from '../lib/crypto/coins';
import { isVenue, type Wallet } from '../lib/db';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';

/**
 * A logo file (0.24.2, Shahab). One that didn't load leaves its place empty, never a name or a broken picture, and is tried again
 * by itself: after 2, 8 and 30 seconds, and when the internet is back.
 */
function LogoImg({ file, size }: { file: string; size: number }) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!failed) return;
    const again = () => (setFailed(false), setTries((n) => n + 1));
    const wait = [2_000, 8_000, 30_000][tries];
    const timer = wait ? setTimeout(again, wait) : undefined;
    window.addEventListener('online', again);
    return () => (clearTimeout(timer), window.removeEventListener('online', again));
  }, [failed, tries]);
  if (failed) return null;
  return <img key={tries} src={`${import.meta.env.BASE_URL}${file}`} alt="" width={size} height={size} loading="lazy" onError={() => setFailed(true)} />;
}

/** The bank's logo (files supplied by Ali in public/banks); a coloured badge with its short name when there is no logo. */
export function BankBadge({ code, size = 36 }: { code?: string; size?: number }) {
  const { lang } = useSettings();
  const b = bankByCode(code);
  if (!b) return null;
  if (b.logo)
    return (
      <span className={'bank-logo' + (b.tile ? ' logo-tile' : '')} style={{ width: size, height: size }} aria-hidden="true">
        <LogoImg key={b.logoFile} file={`banks/${b.logoFile}`} size={size} />
      </span>
    );
  const label = lang === 'fa' ? b.short : b.abbr;
  const fs = Math.max(8, Math.min(size * 0.34, (size * 1.5) / Math.max(label.length, 2)));
  return (
    <span className="bank-badge" style={{ width: size, height: size, background: b.color, fontSize: fs }} aria-hidden="true">
      {label}
    </span>
  );
}

/** An exchange's or broker's logo (public/venues); one with no logo gets a quiet badge with its first letter. */
export function VenueBadge({ code, name, size = 36 }: { code?: string; name?: string; size?: number }) {
  const { lang } = useSettings();
  const v = venueByCode(code);
  if (v?.logo)
    return (
      <span className={'bank-logo venue-logo' + (v.tile ? ' logo-tile' : '')} style={{ width: size, height: size }} aria-hidden="true">
        <LogoImg key={v.code} file={`venues/${venueLogo(v)}`} size={size} />
      </span>
    );
  const letter = [...((v && (lang === 'fa' ? v.fa : v.en)) || name || '؟')][0].toUpperCase();
  return <span className="coin-mark venue-letter" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">{letter}</span>;
}

/** Snapp Pay's or DigiPay's logo (public/venues). */
export function ProviderBadge({ code, size = 36 }: { code: string; size?: number }) {
  return (
    <span className="bank-logo venue-logo" style={{ width: size, height: size }} aria-hidden="true">
      <LogoImg key={code} file={`venues/${code}.svg`} size={size} />
    </span>
  );
}

/** A crypto coin: its logo (public/coins), or its symbol on a quiet badge when there is none. */
export function CoinBadge({ coin, sym, size = 36 }: { coin?: string; sym: string; size?: number }) {
  const logo = coinLogo(coin);
  if (logo)
    return (
      <span className="coin-logo" style={{ width: size, height: size }} aria-hidden="true">
        <LogoImg key={logo} file={`coins/${logo}`} size={size} />
      </span>
    );
  const s = sym.replace(/[^A-Za-z0-9₮]/g, '').slice(0, 4) || '?';
  return <span className="coin-mark" style={{ width: size, height: size, fontSize: Math.max(8, size * (s.length > 3 ? 0.26 : 0.3)) }} aria-hidden="true">{s}</span>;
}

const ASSET_ICON = { metal: Gem, coin: Coins, crypto: Coins, stock: ChartLine, fund: Layers, bond: FileText, other: Shapes, currency: Banknote };

/** Icon for an asset (0.9.7): the currency sign, or the group's icon, on a soft bronze tile. */
export function AssetMark({ w, size = 36 }: { w: Wallet; size?: number }) {
  const g = w.asset?.group ?? 'other';
  if (w.asset?.src.kind === 'coin') return <CoinBadge coin={w.asset.src.key} sym={coinSym(w.asset.src.key)} size={size} />;
  const sign = g === 'currency' ? presetById(w.asset?.preset ?? '')?.badge : undefined;
  const Icon = ASSET_ICON[g];
  return (
    <span className="bank-badge is-soft" style={{ width: size, height: size, '--hue': 'var(--invest)', fontSize: Math.max(9, size * (sign && sign.length > 2 ? 0.26 : 0.42)) } as CSSProperties} aria-hidden="true">
      {sign ?? <Icon size={size * 0.5} />}
    </span>
  );
}

/** Icon for any account: bank badge, exchange or broker logo, cash note, digital wallet or asset. */
export function WalletMark({ w, size = 36 }: { w: Wallet; size?: number }) {
  if (w.type === 'bank') return <BankBadge code={w.bankCode} size={size} />;
  if (w.type === 'asset') return <AssetMark w={w} size={size} />;
  if (isVenue(w)) return <VenueBadge code={w.venue} name={w.name} size={size} />;
  return (
    <span className="bank-badge is-soft" style={{ width: size, height: size, '--hue': w.type === 'digital' ? 'var(--brand)' : 'var(--mint)' } as CSSProperties} aria-hidden="true">
      {w.type === 'digital' ? <WalletIcon size={size * 0.5} /> : <Banknote size={size * 0.5} />}
    </span>
  );
}

export const lastDigits = (w: Wallet) => w.cardNumber?.slice(-4) ?? w.cardLast4 ?? '';

export function CardTail({ w }: { w: Wallet }) {
  const { lang } = useSettings();
  const d = lastDigits(w);
  return d ? <small className="num card-tail">**{localDigits(d, lang)}</small> : null;
}
