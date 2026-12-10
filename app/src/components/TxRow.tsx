import { ArrowLeftRight } from 'lucide-react';
import type { Category, Tx, Wallet } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { useSettings } from '../lib/settings';
import { catName, walletName } from '../lib/store';
import { CatIcon } from './CatIcon';
import { formatJalali } from './Inputs';

/** One transaction line. Expenses (and every withdrawal) are red, income green, transfers neutral. */
export function TxRow({
  tx,
  cats,
  wallets,
  onOpen,
  showDate = false,
}: {
  tx: Tx;
  cats: Map<string, Category>;
  wallets: Map<string, Wallet>;
  onOpen: (tx: Tx) => void;
  showDate?: boolean;
}) {
  const { t, lang, unit } = useSettings();
  const cat = tx.categoryId ? cats.get(tx.categoryId) : undefined;
  const parent = cat?.parentId ? cats.get(cat.parentId) : undefined;
  const from = walletName(wallets.get(tx.walletId), lang);
  const to = walletName(wallets.get(tx.toWalletId ?? ''), lang);

  const title =
    tx.kind === 'transfer' ? `${from} ← ${to}`.replace('←', lang === 'fa' ? '←' : '→') : tx.note || catName(cat, lang);
  const subParts =
    tx.kind === 'transfer'
      ? [t('kind.transfer'), tx.note]
      : [tx.note ? (parent ? `${catName(parent, lang)} › ${catName(cat, lang)}` : catName(cat, lang)) : parent ? catName(parent, lang) : '', from];
  if (showDate) subParts.push(formatJalali(tx.date, lang, false, false));

  const sign = tx.kind === 'income' ? '+' : tx.kind === 'expense' ? '−' : '';
  const cls = tx.kind === 'income' ? 'is-in' : tx.kind === 'expense' ? 'is-out' : 'is-move';

  return (
    <li>
      <button type="button" className="tx-row" onClick={() => onOpen(tx)}>
        <span className={'tx-icon kind-' + tx.kind}>{tx.kind === 'transfer' ? <ArrowLeftRight size={20} /> : <CatIcon name={cat?.icon} />}</span>
        <span className="tx-main">
          <b>{title}</b>
          <small>{subParts.filter(Boolean).join(' · ')}</small>
        </span>
        <span className={'tx-amount ' + cls}>
          <span className="num">
            {sign}
            {formatMoney(tx.amount, unit, lang)}
          </span>
          {tx.kind === 'transfer' && tx.fee ? (
            <small className="is-out">
              {t('tx.fee')} <span className="num">−{formatMoney(tx.fee, unit, lang)}</span>
            </small>
          ) : (
            <small>{unitLabel(unit, lang)}</small>
          )}
        </span>
      </button>
    </li>
  );
}
