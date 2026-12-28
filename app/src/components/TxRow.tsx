import { ArrowLeftRight, Layers, TrendingUp, UserRound } from 'lucide-react';
import type { Key } from '../lib/i18n';
import { isMoney, type Category, type Entry, type Person, type Plan, type Tag, type Wallet } from '../lib/db';
import { formatMoney } from '../lib/format';
import { assetMoves, entryAmount, entryFee, walletNet, type AssetMove } from '../lib/ledger';
import { qtyText } from '../lib/assets';
import { instalmentLabel } from '../lib/due-text';
import { formatNumber, localDigits } from '../lib/money';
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
  /** Loans and instalment purchases ("instalment 3 of 12"). */
  plans?: Map<string, Plan>;
}

/**
 * One line in a list. Colour rule: anything that takes money out of the user's accounts,
 * or adds to what the user owes, is red; money in or money owed to the user is green.
 */
/** Title, small line and colour of an entry: the category first, the note small under it (a tester, 20 Dec). */
export function entryText(entry: Entry, look: Lookups, t: (k: Key) => string, lang: 'fa' | 'en') {
  const m = entry.meta;
  const fee = entryFee(entry);
  // Money in/out of the user's accounts, leaving out the bank fee (shown small under the amount).
  const net = walletNet(entry) + fee;
  let title = '';
  let sub: string[] = [];
  let tone: 'in' | 'out' | 'move' = net < 0 ? 'out' : net > 0 ? 'in' : 'move';
  let icon = <Layers size={20} />;
  let iconCls = 'kind-transfer';
  const moves = assetMoves(entry);
  const asset = entry.aq ? look.wallets.get(entry.aq.w) : undefined;
  const moveText = (mv: AssetMove) => {
    const a = look.wallets.get(mv.w);
    return a?.asset ? `${t(mv.q > 0 ? 'as.bought' : 'as.sold')} ${walletName(a, lang)} · ${qtyText(Math.abs(mv.q), a.asset.unit, t, lang)}` : '';
  };
  const assetName = (mv: AssetMove) => walletName(look.wallets.get(mv.w), lang);
  if (entry.aq && asset?.asset) {
    // A buy or sale of an asset (Investment, 0.10.3: not an expense category): "Bought Gold 18k", quantity under it.
    title = `${t(moves[0].q > 0 ? 'as.bought' : 'as.sold')} ${walletName(asset, lang)}`;
    sub = [`${t('inv.title')} · ${qtyText(Math.abs(moves[0].q), asset.asset.unit, t, lang)}`, entry.note ?? ''];
    tone = 'move';
    icon = <TrendingUp size={20} />;
    iconCls = 'kind-invest';
  } else if (m.form === 'simple') {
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
      // Category first, the note small under it (a tester, 20 Dec).
      title = catName(cat, lang) || entry.note || t(`kind.${entry.kind}` as Key); // a deleted category: the note or the kind
      sub = [entry.note ?? '', parent ? catName(parent, lang) : '', from];
      icon = <CatIcon name={cat?.icon} />;
      iconCls = 'kind-' + entry.kind;
    }
  } else if (m.form === 'combined') {
    const nf = m.legs.filter((l) => l.side === 'from').length;
    const nt = m.legs.filter((l) => l.side === 'to').length;
    // Asset rows (0.10.2) are named by their asset, category rows by their category.
    const ids = m.legs.map((l) => (l.type === 'category' ? l.ref : l.forCategory)).filter(Boolean) as string[];
    const cats = [...new Set([...moves.map(assetName), ...[...new Set(ids)].map((id) => catName(look.cats.get(id), lang))])].filter(Boolean);
    title = cats.length === 1 ? cats[0] : cats.length > 1 ? `${cats[0]} ${t('cmb.andMore').replace('{n}', formatNumber(cats.length - 1, lang))}` : t('cmb.title');
    sub = [entry.note ?? '', ...moves.map(moveText), ...m.legs.map((l) => l.note ?? ''), `${formatNumber(nf, lang)} ${t('cmb.sources')} ${lang === 'fa' ? '←' : '→'} ${formatNumber(nt, lang)} ${t('cmb.dests')}`];
    // Only accounts and assets (a pure buy / sale / swap): money changed form, so it is a neutral move.
    if (moves.length && m.legs.every((l) => l.type === 'wallet')) tone = 'move';
    iconCls = tone === 'out' ? 'kind-expense' : tone === 'in' ? 'kind-income' : 'kind-transfer';
  } else {
    const p = look.people.get(m.personId);
    title = `${p?.name ?? ''} · ${t(`op.${m.op}`)}`;
    sub = [m.counter.startsWith('e:') ? t('op.viaOpening') : '', entry.note ?? ''];
    if (net === 0) tone = m.op === 'receive' ? 'out' : 'in'; // goods on credit: bought = red, sold = green
    icon = <UserRound size={20} />;
    iconCls = tone === 'out' ? 'kind-expense' : 'kind-income';
  }
  // An asset's ledger line is money too, so `net` of an investment is not the amount moved: use the rows (0.10.2).
  const amount = moves.length ? entryAmount(entry) : entry.kind === 'combined' || entry.kind === 'person' ? (net !== 0 ? Math.abs(net) : entryAmount(entry)) : entryAmount(entry);
  return { title, sub, tone, icon, iconCls, fee, net, amount };
}

/** Home's "last transactions" (Shahab, 22 Dec): the main category only, no sub-category, note or time. */
function briefTitle(entry: Entry, look: Lookups, full: string, t: (k: Key) => string, lang: 'fa' | 'en'): string {
  const m = entry.meta;
  if (entry.aq || m.form === 'person') return full;
  if (entry.kind === 'transfer') return t('kind.transfer');
  const main = (id?: string) => {
    let c = id ? look.cats.get(id) : undefined;
    while (c?.parentId && look.cats.get(c.parentId)) c = look.cats.get(c.parentId);
    return catName(c, lang);
  };
  if (m.form === 'simple') return main(m.categoryId) || t(`kind.${entry.kind}` as Key);
  const names = [...new Set(m.legs.map((l) => main(l.type === 'category' ? l.ref : l.forCategory)).filter(Boolean))];
  return names.length === 1 ? names[0] : t('cmb.title');
}

/** The user's own accounts in an entry (Shahab, 23 Dec: before the date on Home, before the time in Transactions): "from ← to" for a transfer. */
function briefAccount(entry: Entry, look: Lookups, lang: 'fa' | 'en'): string {
  const m = entry.meta;
  const ids = m.form === 'simple' ? [m.walletId, m.toWalletId ?? ''] : entry.accts.filter((a) => a.startsWith('w:')).map((a) => a.slice(2));
  const all = [...new Set(ids)].map((id) => look.wallets.get(id)).filter((w) => !!w);
  const money = all.filter(isMoney);
  const move = entry.kind === 'transfer' && !entry.aq;
  const names = (money.length && !move ? money : all).map((w) => walletName(w, lang));
  return names.join(move ? (lang === 'fa' ? ' ← ' : ' → ') : lang === 'fa' ? '، ' : ', ');
}

/** "instalment 3 of 12" of an entry that paid one; '' for any other entry. */
function instalmentOf(entry: Entry, look: Lookups, t: (k: Key) => string, lang: 'fa' | 'en'): string {
  const { src } = entry;
  if (src?.kind !== 'plan' || !src.n) return '';
  const of = look.plans?.get(src.id)?.rows.length;
  // A deleted plan: its paid instalments stay, without "of how many".
  return of ? instalmentLabel(src.n, of, t, lang) : t('due.instOnly').replace('{n}', formatNumber(src.n, lang));
}

/**
 * `brief`: Home. `accountFirst`: the Transactions screen: account, time, then an instalment's number; never the note (Shahab, 23 Dec).
 *
 * Always two lines, never three (Shahab, 0.29.0): what it was and the amount; then where, when and the fee. Both lines use the whole width of
 * the row. On a small phone the account's name is cut first; a tag that has no room is left out (the form shows them all).
 */
export function TxRow({ entry, look, onOpen, showDate = false, brief = false, accountFirst = false }: { entry: Entry; look: Lookups; onOpen: (e: Entry) => void; showDate?: boolean; brief?: boolean; accountFirst?: boolean }) {
  const { t, lang, unit } = useSettings();
  const text = entryText(entry, look, t, lang);
  const { tone, icon, iconCls, fee, amount } = text;
  // A transfer's accounts are on the line under it, so its title is the word "Transfer".
  const title = brief ? briefTitle(entry, look, text.title, t, lang) : accountFirst && entry.kind === 'transfer' && !entry.aq ? t('kind.transfer') : text.title;
  const where = brief || accountFirst ? briefAccount(entry, look, lang) : text.sub.filter(Boolean).join(' · ');
  const when = [
    showDate || brief ? formatJalali(entry.date, lang, false, false) : '',
    entry.time && !brief ? localDigits(entry.time, lang) : '',
    accountFirst ? instalmentOf(entry, look, t, lang) : '',
  ].filter(Boolean);
  const tagNames = brief ? [] : ((entry.tags ?? []).map((id) => look.tags?.get(id)?.name).filter(Boolean) as string[]);
  const sign = tone === 'in' ? '+' : tone === 'out' ? '−' : '';

  return (
    <li>
      <button type="button" className="tx-row" onClick={() => onOpen(entry)}>
        <span className={'tx-icon ' + iconCls}>{icon}</span>
        <span className="tx-two">
          <span className="tx-line">
            <b className="tx-title">{title}</b>
            <b className={'tx-sum num is-' + tone}>{sign}{formatMoney(amount, unit, lang)}</b>
          </span>
          <span className="tx-line is-sub">
            <span className="tx-meta">
              <span className="tx-where">
                {where && <span dir={entry.kind === 'transfer' ? undefined : 'auto'}>{where}</span>}
                {when.map((x) => <span key={x}>{x}</span>)}
              </span>
              {tagNames.map((n) => <span key={n} className="tx-tag">{n}</span>)}
            </span>
            {fee > 0 && <span className="tx-fee">{t('tx.fee')} <span className="num">−{formatMoney(fee, unit, lang)}</span></span>}
          </span>
        </span>
      </button>
    </li>
  );
}
