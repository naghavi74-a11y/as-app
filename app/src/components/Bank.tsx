import { Banknote, Wallet as WalletIcon } from 'lucide-react';
import { bankByCode } from '../data/banks';
import type { Wallet } from '../lib/db';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';

/** The bank's logo (files supplied by Ali in public/banks); a coloured badge with its short name when there is no logo. */
export function BankBadge({ code, size = 36 }: { code?: string; size?: number }) {
  const { lang } = useSettings();
  const b = bankByCode(code);
  if (!b) return null;
  if (b.logo)
    return (
      <span className="bank-logo" style={{ width: size, height: size }} aria-hidden="true">
        <img src={`${import.meta.env.BASE_URL}banks/${b.logoFile}`} alt="" width={size} height={size} loading="lazy" />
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

/** Icon for any money account: bank badge, cash note or digital wallet. */
export function WalletMark({ w, size = 36 }: { w: Wallet; size?: number }) {
  if (w.type === 'bank') return <BankBadge code={w.bankCode} size={size} />;
  return (
    <span className="bank-badge" style={{ width: size, height: size, background: w.type === 'digital' ? 'var(--purple)' : 'var(--mint)' }} aria-hidden="true">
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
