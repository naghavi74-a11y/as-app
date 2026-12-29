/**
 * The phone's SMS chats (0.16.0, Ali: "the app opens the phone's SMS log and the user selects each chat and links it to a
 * bank account"). Android only. Only linked numbers are recorded; the engine (sms-judge.ts) only marks the ones that look
 * like a bank. The chats are read from the phone each time and never saved.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Ban, Link2, MessageSquareText, Search, Unlink, UserRound } from 'lucide-react';
import { BankBadge, WalletMark } from '../components/Bank';
import { FieldError, need, useForm } from '../components/Form';
import { formatJalali } from '../components/Inputs';
import { Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import { bankByCode, defaultBankName } from '../data/banks';
import { db, type SmsRecord, type Wallet } from '../lib/db';
import { formatMoney } from '../lib/format';
import type { Key } from '../lib/i18n';
import { formatNumber, localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { BANK_SCORE, judgeSms } from '../lib/sms-judge';
import { phoneChat, phoneChats, readLinked, tellReceiver, turnOn, type PhoneChat } from '../lib/sms-native';
import { senderKey, type IncomingSms } from '../lib/sms-pipeline';
import { dismissSender, linkedWallets, linkSender, personalNumber } from '../lib/sms-senders';
import { stamp } from '../lib/sms-classify';
import { useWallets, walletName } from '../lib/store';
import { BalanceLine } from './Sms';

/** Kept while the app is open, so coming back from a chat shows the list at once. */
let cache: PhoneChat[] | undefined;

export function SmsChatsScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (key: string) => void }) {
  const { t, lang } = useSettings();
  const wallets = useWallets();
  const refused = useLiveQuery(() => db.smsSenders.where('status').equals('other').primaryKeys(), []) ?? [];
  const [chats, setChats] = useState<PhoneChat[] | undefined>(cache);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'banks' | 'all'>('banks');
  const [people, setPeople] = useState(false);
  const load = () => {
    setFailed(false);
    phoneChats().then((list) => setChats((cache = list)), () => setFailed(true));
  };
  useEffect(load, []);
  const isBank = (c: PhoneChat) => (c.verdict.bank && !refused.includes(c.key)) || linkedWallets(c.key, wallets).length > 0;
  const find = q.trim().toLowerCase();
  const hit = (c: PhoneChat) => !find || c.key.includes(senderKey(find)) || c.last.toLowerCase().includes(find);
  // A search looks everywhere; people's numbers are out of the way otherwise (a bank never sends from one).
  const shown = (chats ?? []).filter((c) => hit(c) && (find || (tab === 'banks' ? isBank(c) : people || !c.personal)));
  const hidden = tab === 'all' && !find && !people ? (chats ?? []).filter((c) => c.personal).length : 0;

  return (
    <SubScreen title={t('sms.chats.title')} onBack={onBack}>
      <label className="search">
        <Search size={18} aria-hidden="true" />
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('sms.chats.search')} placeholder={t('sms.chats.search')} />
      </label>
      {!find && (
        <Segmented<'banks' | 'all'>
          label={t('sms.chats.title')}
          value={tab}
          onChange={setTab}
          options={[{ value: 'banks', label: `${t('sms.chats.banks')}${chats ? ` (${formatNumber(chats.filter(isBank).length, lang)})` : ''}` }, { value: 'all', label: t('sms.chats.all') }]}
        />
      )}
      {failed ? (
        <div className="empty">
          <MessageSquareText size={40} className="muted" />
          <p>{t('sms.chats.failed')}</p>
          <button type="button" className="btn-primary" onClick={() => turnOn().then(load)}>{t('sms.chats.again')}</button>
        </div>
      ) : !chats ? (
        <p className="muted" role="status">{t('sms.chats.loading')}</p>
      ) : (
        <>
          {!shown.length && <p className="muted">{t(tab === 'banks' && !find ? 'sms.chats.noBanks' : 'sms.chats.empty')}</p>}
          {shown.length > 0 && (
            <ul className="card list">
              {shown.slice(0, 300).map((c) => {
                const mine = linkedWallets(c.key, wallets);
                const code = mine[0]?.bankCode ?? (c.verdict.bank ? c.verdict.code : undefined);
                return (
                  <li key={c.key}>
                    <button type="button" className="list-row chat-row" onClick={() => onOpen(c.key)}>
                      {bankByCode(code) ? <BankBadge code={code} size={40} /> : <span className="avatar">{c.personal ? <UserRound size={18} /> : <MessageSquareText size={18} />}</span>}
                      <span className="list-main">
                        <b><bdi dir="ltr">{localDigits(c.from, lang)}</bdi></b>
                        {mine.length > 0 ? <small className="is-in chat-linked"><Link2 size={13} /> {mine.map((w) => walletName(w, lang)).join('، ')}</small> : <small dir="auto">{c.personal ? t('sms.chats.person') : c.last}</small>}
                      </span>
                      <span className="chat-side">
                        <small className="muted">{formatJalali(stamp(c.at).date, lang, false, false)}</small>
                        {!mine.length && isBank(c) && <em className="tag">{t('sms.chats.bankTag')}</em>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {hidden > 0 && <button type="button" className="link-btn" onClick={() => setPeople(true)}>{t('sms.chats.showPeople').replace('{n}', formatNumber(hidden, lang))}</button>}
        </>
      )}
    </SubScreen>
  );
}

/** One chat: what it says, and which account it is linked to. */
export function SmsChatScreen({ id, forWallet, onBack, onAccounts }: { id: string; forWallet?: string; onBack: () => void; onAccounts: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const [list, setList] = useState<IncomingSms[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [linking, setLinking] = useState(false);
  const linked = linkedWallets(id, wallets);
  const refused = useLiveQuery(() => db.smsSenders.get(id), [id])?.status === 'other';
  // The bank's balance in the newest recorded SMS, when TraWealth says something else (old SMS were just added).
  const last = useLiveQuery(async () => (await db.smsInbox.where('status').equals('recorded').toArray()).filter((r) => senderKey(r.from) === id).sort((a, b) => b.at - a.at)[0] as SmsRecord | undefined, [id]);
  useEffect(() => {
    phoneChat(id).then(setList, () => setFailed(true));
  }, [id]);
  const judged = useMemo(() => (list ?? []).map((m) => ({ ...m, j: judgeSms(m.body) })), [list]);
  const from = list?.[0]?.from ?? id;

  const unlink = async () => {
    const old = linked.map((w) => w.id);
    await linkSender(id, []);
    await tellReceiver();
    toast({ text: t('sms.link.unlinked'), action: { label: t('undo'), run: async () => { await linkSender(id, old); await tellReceiver(); } } });
  };
  const refuse = async () => {
    await dismissSender(id);
    toast({ text: t('sms.link.refused'), action: { label: t('undo'), run: () => db.smsSenders.delete(id) } });
    onBack();
  };

  return (
    <SubScreen title={`\u2066${localDigits(from, lang)}\u2069`} onBack={onBack}>
      <section className="card">
        {linked.length > 0 ? (
          <>
            <h2>{t('sms.link.linkedTo')}</h2>
            <ul className="chat-accounts">{linked.map((w) => <li key={w.id}><WalletMark w={w} size={32} /> <b>{walletName(w, lang)}</b></li>)}</ul>
            {last?.balanceDiff !== undefined && <BalanceLine rec={last} />}
            <div className="foot-row">
              <button type="button" className="btn-ghost" onClick={() => setLinking(true)}>{t('sms.link.change')}</button>
              <button type="button" className="btn-ghost is-danger" onClick={unlink}><Unlink size={16} /> {t('sms.link.unlink')}</button>
            </div>
          </>
        ) : (
          <>
            <button type="button" className="btn-primary is-block" onClick={() => setLinking(true)}><Link2 size={18} /> {t('sms.link.button')}</button>
            {!refused && !personalNumber(id) && <button type="button" className="link-btn chat-refuse" onClick={refuse}><Ban size={14} /> {t('sms.link.notMine')}</button>}
          </>
        )}
      </section>
      {failed && <p className="form-error">{t('sms.chats.failed')}</p>}
      {!list && !failed && <p className="muted" role="status">{t('sms.chats.loading')}</p>}
      <ul className="chat">
        {judged.map((m, i) => {
          const at = stamp(m.at);
          const tx = m.j.kind === 'money' && (m.j.score >= BANK_SCORE || (linked.length > 0 && m.j.moved)) ? m.j.tx : undefined;
          return (
            <li key={i} className={'chat-msg' + (tx ? ' is-tx' : '')}>
              <p dir="auto">{m.body}</p>
              <small className="muted">
                {formatJalali(at.date, lang, false, false)} · {localDigits(at.time, lang)}
                {tx && <b className={'num ' + (tx.dir === 'out' ? 'is-out' : 'is-in')}><bdi dir="ltr">{tx.dir === 'out' ? '−' : '+'}{formatMoney(tx.amount, unit, lang)}</bdi></b>}
              </small>
            </li>
          );
        })}
      </ul>
      <LinkSheet open={linking} id={id} from={from} wallets={wallets.filter((w) => w.type === 'bank')} now={linked} start={forWallet} onClose={() => setLinking(false)} onAccounts={onAccounts} />
    </SubScreen>
  );
}

const DAYS = [0, 7, 30, 90] as const;

/** "Which account, and from when?" Nothing is chosen for the user (unless they came from an account's own page). */
function LinkSheet({ open, id, from, wallets, now, start, onClose, onAccounts }: { open: boolean; id: string; from: string; wallets: Wallet[]; now: Wallet[]; start?: string; onClose: () => void; onAccounts: () => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>([]);
  const [days, setDays] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);
  const isNew = !now.length;
  useEffect(() => {
    if (!open) return;
    setPicked(now.length ? now.map((w) => w.id) : wallets.some((w) => w.id === start) ? [start!] : []);
    setDays(undefined);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const form = useForm([open], () => [
    need(!wallets.length, 'accounts', t('sms.noBank')),
    need(wallets.length && !picked.length, 'accounts', t('sms.link.needAccount')),
    need(isNew && days === undefined, 'from', t('sms.link.needFrom')),
  ]);
  const save = form.save(async () => {
    setBusy(true);
    try {
      await linkSender(id, picked);
      const n = await readLinked(id, Date.now() - (days ?? 0) * 86400000);
      toast({ text: n ? t('sms.link.recorded').replace('{n}', formatNumber(n, lang)) : t('sms.link.done'), tone: 'ok' });
      onClose();
    } finally {
      setBusy(false);
    }
  });
  const flip = (w: string) => setPicked((l) => (l.includes(w) ? l.filter((x) => x !== w) : [...l, w]));
  return (
    <Sheet open={open} onClose={onClose} title={t('sms.link.button')} form={form} footer={<button type="button" className="btn-primary is-block" disabled={busy} onClick={save}>{t(busy ? 'sms.chats.loading' : 'sms.link.save')}</button>}>
      <p className="chat-from"><bdi dir="ltr" className="num">{localDigits(from, lang)}</bdi></p>
      <div className="field">
        <span className="field-label">{t('sms.link.accounts')}</span>
        <div className="link-accounts" role="group" aria-label={t('sms.link.accounts')}>
          {wallets.map((w) => {
            const on = picked.includes(w.id);
            const bank = bankByCode(w.bankCode);
            return (
              <button key={w.id} type="button" className={'link-account' + (on ? ' is-on' : '')} role="checkbox" aria-checked={on} onClick={() => flip(w.id)}>
                <span className="tick" aria-hidden="true" />
                <WalletMark w={w} size={36} />
                <span className="list-main"><b>{walletName(w, lang)}</b>{w.cardNumber ? <small dir="ltr" className="num">{'•••• ' + localDigits(w.cardNumber.slice(-4), lang)}</small> : bank && <small>{defaultBankName(bank, lang)}</small>}</span>
              </button>
            );
          })}
        </div>
        <FieldError text={form.err('accounts')} />
        {!wallets.length && <button type="button" className="btn-ghost" onClick={onAccounts}>{t('sms.link.addAccount')}</button>}
      </div>
      <div className="field">
        <span className="field-label">{t('sms.link.from')}{!isNew && <small> ({t('optional')})</small>}</span>
        <div className="chips" role="radiogroup" aria-label={t('sms.link.from')}>
          {DAYS.map((d) => <button key={d} type="button" role="radio" className={'chip is-select' + (days === d ? ' is-on' : '')} aria-checked={days === d} onClick={() => setDays(d)}>{t(`sms.link.d${d}` as Key)}</button>)}
        </div>
        <FieldError text={form.err('from')} />
      </div>
    </Sheet>
  );
}
