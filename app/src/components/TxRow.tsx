import { ArrowLeftRight, Layers, UserRound } from 'lucide-react';
import type { Category, Entry, Person, Tag, Wallet } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { entryAmount, entryFee, walletNet } from '../lib/ledger';
import { formatNumber } from '../lib/money';
import { useSettings } from '../lib/settings';
import { catName, walletName } from '../lib/store';
import { CatIcon } from './CatIcon';
import { formatJalali } from './Inputs';

export interface Lookups {
  cats: Map<string, Category>;
  wallets: Map<string, Wallet>;
  people: Map<string, Person>;
  /** Projects, events and members (names shown under the entry). */
  tags?: Map<string, Tag>;
}

/**
 * One line in a list. Colour rule: anything that takes money out of the user's accounts,
 * or adds to what the user owes, is red; money in or money owed to the user is green.
 */
export function TxRow({ entry, look, onOpen, showDate = false }: { entry: Entry; look: Lookups; onOpen: (e: Entry) => void; showDate?: boolean }) {
  const { t, lang, unit } = useSettings();
  const m = entry.meta;
  const fee = entryFee(entry);
  // Money in/out of the user's accounts, leaving out the bank fee (shown on its own line).
  const net = walletNet(entry) + fee;
  let title = '';
  let sub: string[] = [];
  let tone: 'in' | 'out' | 'move' = net < 0 ? 'out' : net > 0 ? 'in' : 'move';
  let icon = <Layers size={20} />;
  let iconCls = 'kind-transfer';

  if (m.form === 'simple') {
    const cat = m.categoryId ? look.cats.get(m.categoryId) : undefined;
    const parent = cat?.parentId ? look.cats.get(cat.parentId) : undefined;
    const from = walletName(look.wallets.get(m.walletId), lang);
    if (entry.kind === 'transfer') {
      const to = walletName(look.wallets.get(m.toWalletId ?? ''), lang);
      title = `${from} ${lang === 'fa' ? '←' : '→'} ${to}`;
      sub = [t('kind.transfer'), entry.note ?? ''];
      tone = 'move';
      icon = <ArrowLeftRight size={20} />;
    } else {
      title = entry.note || catName(cat, lang);
      sub = [entry.note ? (parent ? `${catName(parent, lang)} › ${catName(cat, lang)}` : catName(cat, lang)) : parent ? catName(parent, lang) : '', from];
      icon = <CatIcon name={cat?.icon} />;
      iconCls = 'kind-' + entry.kind;
    }
  } else if (m.form === 'combined') {
    const nf = m.legs.filter((l) => l.side === 'from').length;
    const nt = m.legs.filter((l) => l.side === 'to').length;
    title = entry.note || t('cmb.title');
    sub = [`${formatNumber(nf, lang)} ${t('cmb.sources')} ${lang === 'fa' ? '←' : '→'} ${formatNumber(nt, lang)} ${t('cmb.dests')}`];
    iconCls = tone === 'out' ? 'kind-expense' : tone === 'in' ? 'kind-income' : 'kind-transfer';
  } else {
    const p = look.people.get(m.personId);
    title = `${p?.name ?? ''} · ${t(`op.${m.op}`)}`;
    sub = [m.counter.startsWith('e:') ? t('op.viaOpening') : '', entry.note ?? ''];
    if (net === 0) tone = m.op === 'receive' ? 'out' : 'in'; // goods on credit: bought = red, sold = green
    icon = <UserRound size={20} />;
    iconCls = tone === 'out' ? 'kind-expense' : 'kind-income';
  }
  const tagNames = (entry.tags ?? []).map((id) => look.tags?.get(id)?.name).filter(Boolean) as string[];
  if (showDate) sub.push(formatJalali(entry.date, lang, false, false));
  if (entry.time) sub.push(lang === 'fa' ? entry.time.replace(/\d/g, (c) => '۰۱۲۳۴۵۶۷۸۹'[+c]) : entry.time);

  const amount = entry.kind === 'combined' || entry.kind === 'person' ? (net !== 0 ? Math.abs(net) : entryAmount(entry)) : entryAmount(entry);
  const sign = tone === 'in' ? '+' : tone === 'out' ? '−' : '';

  return (
    <li>
      <button type="button" className="tx-row" onClick={() => onOpen(entry)}>
        <span className={'tx-icon ' + iconCls}>{icon}</span>
        <span className="tx-main">
          <b>{title}</b>
          <small>{sub.filter(Boolean).join(' · ')}</small>
          {tagNames.length > 0 && <small className="tx-tags">{tagNames.map((n) => <span key={n}>{n}</span>)}</small>}
        </span>
        <span className={'tx-amount is-' + tone}>
          <span className="num">{sign}{formatMoney(amount, unit, lang)}</span>
          {fee ? (
            <small className="is-out">{t('tx.fee')} <span className="num">−{formatMoney(fee, unit, lang)}</span></small>
          ) : (
            <small>{unitLabel(unit, lang)}</small>
          )}
        </span>
      </button>
    </li>
  );
}
