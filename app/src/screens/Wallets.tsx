import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Banknote, Copy, Landmark, Link2, Pencil, Plus, Wallet as WalletIcon } from 'lucide-react';
import { FileDown } from 'lucide-react';
import { isAndroidApp } from '../lib/sms-native';
import { ReportScreen } from './ReportCenter';
import { BankBadge, lastDigits, WalletMark } from '../components/Bank';
import { formatJalali } from '../components/Inputs';
import { AmountInput } from '../components/Inputs';
import { FieldError, need, useForm } from '../components/Form';
import { BigAmount, ConfirmPopup, DeleteButton, Sheet, SubScreen, useToast } from '../components/ui';
import { BANKS, bankByCard, bankByCode, bankFamily, defaultBankName } from '../data/banks';
import { cleanCard, cleanSheba, groupCard, luhnOk, maskCard, shebaOk } from '../lib/card';
import { accountTotals, feeFrom, statement, walletBalances } from '../lib/ledger';
import { entryText, type Lookups } from '../components/TxRow';
import { db, isVenue, type Entry, type Wallet, type WalletType } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { fromRials, toRials, digitsOnly, localDigits } from '../lib/money';
import { HIDDEN, useSettings } from '../lib/settings';
import { digitalValue, makeExchange, removeWallet, saveWallet, useCategories, useEntries, usePeople, usePrices, useWallets, walletName } from '../lib/store';
import { VenueForm } from '../components/Venue';
import { exchangeIn } from '../data/venues';
import { BrokerHoldings, venueValue } from './Broker';
import { DigitalWallet } from './Digital';
import { ChartCandlestick } from 'lucide-react';

// ---------------- list ----------------
export function WalletsScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  // Assets (0.9.7) live on their own screen.
  const all = useWallets();
  const wallets = all.filter((w) => w.type !== 'asset');
  const entries = useEntries();
  const prices = usePrices();
  const balances = useMemo(() => walletBalances(wallets, accountTotals(entries)), [wallets, entries]);
  const [adding, setAdding] = useState(false);

  return (
    <SubScreen
      title={t('wallets.title')}
      onBack={onBack}
      action={
        <button type="button" className="btn-primary is-small" onClick={() => setAdding(true)}>
          <Plus size={18} /> {t('add')}
        </button>
      }
    >
      <ul className="card list">
        {wallets.map((w) => {
          const v = w.type === 'digital' ? digitalValue(w, prices, entries).rials : (balances.get(w.id) ?? 0) + (isVenue(w) ? venueValue(w, all, entries, prices) : 0);
          const bank = bankByCode(w.bankCode);
          return (
            <li key={w.id}>
              <button type="button" className="list-row" onClick={() => onOpen(w.id)}>
                <WalletMark w={w} size={40} />
                <span className="list-main">
                  <b>{walletName(w, lang)}</b>
                  <small>
                    {w.type === 'bank' ? (lang === 'fa' ? bank?.fa : bank?.en) : w.type === 'digital' ? t('wallets.typeDigital') : isVenue(w) ? `${t('ven.cash')}: ${hideBalances ? HIDDEN : formatMoney(balances.get(w.id) ?? 0, unit, lang)}` : t('wallets.cash')}
                    {lastDigits(w) ? ` · **${localDigits(lastDigits(w), lang)}` : ''}
                  </small>
                </span>
                <span className={'num list-amount' + (v < 0 && !hideBalances ? ' is-out' : '')}>
                  {hideBalances ? HIDDEN : <>{v < 0 ? '−' : ''}{formatMoney(v, unit, lang)} <small>{unitLabel(unit, lang)}</small></>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <AddWalletSheet open={adding} onClose={() => setAdding(false)} onCreated={onOpen} />
    </SubScreen>
  );
}

// ---------------- add / edit ----------------
function AddWalletSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useSettings();
  const [type, setType] = useState<WalletType | null>(null);
  useEffect(() => {
    if (open) setType(null);
  }, [open]);
  if (type === 'exchange') return <VenueForm open={open} onClose={onClose} onSaved={(id) => { onClose(); onCreated(id); }} />;
  if (type) return <WalletForm open={open} type={type} onClose={onClose} onSaved={(id) => { onClose(); onCreated(id); }} />;
  const opt = (k: WalletType, icon: ReactNode, title: string, cls: string) => (
    <button type="button" className={'choice ' + cls} onClick={() => setType(k)}>
      <span className="choice-icon">{icon}</span>
      <span className="choice-text"><strong>{title}</strong></span>
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title={t('wallets.add')}>
      <div className="choices">
        {opt('bank', <Landmark size={22} />, t('wallets.typeBank'), 'is-income')}
        {opt('digital', <WalletIcon size={22} />, t('wallets.typeDigital'), 'is-transfer')}
        {opt('exchange', <ChartCandlestick size={22} />, t('ven.type'), 'is-transfer')}
        {opt('cash', <Banknote size={22} />, t('wallets.typeCash'), 'is-neutral')}
      </div>
    </Sheet>
  );
}

function WalletForm({ open, type, wallet, onClose, onSaved }: { open: boolean; type: WalletType; wallet?: Wallet; onClose: () => void; onSaved: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const [name, setName] = useState(wallet ? walletName(wallet, lang) : '');
  const [card, setCard] = useState(wallet?.cardNumber ?? '');
  const [manualBank, setManualBank] = useState(bankByCode(wallet?.bankCode)?.code ?? '');
  const [accountNumber, setAccountNumber] = useState(wallet?.accountNumber ?? '');
  const [sheba, setSheba] = useState(wallet?.sheba ?? '');
  const [opening, setOpening] = useState(wallet ? fromRials(wallet.initialBalance, unit) : 0);

  const detected = bankByCard(card);
  // A detected mother bank may really be one of its neo-banks (same card prefix): the user can pick it.
  const family = detected ? bankFamily(detected.code) : [];
  const pickedInFamily = family.some((b) => b.code === manualBank) ? manualBank : undefined;
  const bankCode = pickedInFamily ?? detected?.code ?? manualBank;
  const bank = bankByCode(bankCode);
  const cardComplete = card.length === 16;
  const cardValid = cardComplete && luhnOk(card);

  const isBank = type === 'bank';
  const finalName = name.trim() || (isBank && bank ? defaultBankName(bank, lang) : '');
  const form = useForm([open], () => [
    need(isBank && !card, 'card', t('wallets.cardNeed')),
    need(isBank && card && !cardComplete, 'card', t('form.cardShort').replace('{n}', localDigits(String(16 - card.length), lang))),
    need(isBank && cardComplete && !cardValid, 'card', t('wallets.cardInvalid')),
    need(isBank && cardValid && !bankCode, 'bank', t('wallets.cardUnknown')),
    need(!isBank && !finalName && !wallet?.builtin, 'name', t('wallets.needName')),
    need(isBank && sheba && !shebaOk(sheba), 'sheba', t('wallets.shebaInvalid')),
  ]);
  const save = form.save(async () => {
    const id = await saveWallet({
      id: wallet?.id,
      type,
      name: wallet?.builtin && !name.trim() ? '' : finalName,
      bankCode: type === 'bank' ? bankCode : undefined,
      cardNumber: type === 'bank' ? card : undefined,
      cardLast4: undefined,
      accountNumber: type === 'bank' ? digitsOnly(accountNumber) || undefined : undefined,
      sheba: type === 'bank' ? sheba || undefined : undefined,
      initialBalance: type === 'digital' ? 0 : toRials(opening, unit),
    });
    toast({ text: t('wallets.saved'), tone: 'ok' });
    onSaved(id);
  });

  const title = type === 'bank' ? t('wallets.typeBank') : type === 'digital' ? t('wallets.typeDigital') : t('wallets.typeCash');
  return (
    <Sheet open={open} onClose={onClose} title={title} full form={form} footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}>
      {type === 'bank' && (
        <>
          {/* 0.11.2 (Ali): bank SMS name the account by its account number or Sheba far more often than by the card. */}
          <div className="field">
            <span className="field-label">{t('wallets.cardNumber')}</span>
            <div className="card-input">
              {bank ? <BankBadge code={bank.code} size={40} /> : <span className="bank-badge is-empty" style={{ width: 40, height: 40 }} />}
              <input
                className="input num-input card-number"
                inputMode="numeric"
                autoComplete="off"
                placeholder="•••• •••• •••• ••••"
                value={groupCard(card)}
                onChange={(e) => setCard(cleanCard(e.target.value))}
                aria-label={t('wallets.cardNumber')}
              />
            </div>
            <FieldError text={form.err('card') ?? (cardComplete && !cardValid ? t('wallets.cardInvalid') : undefined)} />
            {bank && <p className="hint">{t('wallets.bank')}: <b>{lang === 'fa' ? bank.fa : bank.en}</b>{bank.parent && <> · {t('wallets.neoOf')} {lang === 'fa' ? bankByCode(bank.parent)?.fa : bankByCode(bank.parent)?.en}</>}</p>}
            {family.length > 1 && (
              <div className="field is-tight">
                <span className="field-label">{t('wallets.neoAsk')}</span>
                <div className="bank-grid">
                  {family.map((b) => (
                    <button key={b.code} type="button" className={'bank-chip' + (bankCode === b.code ? ' is-on' : '')} aria-pressed={bankCode === b.code} onClick={() => setManualBank(b.code)}>
                      <BankBadge code={b.code} size={26} />
                      {lang === 'fa' ? b.fa : b.en}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {card.length >= 6 && !detected && (
              <>
                {form.err('bank') ? <FieldError text={form.err('bank')} /> : <p className="hint is-warn">{t('wallets.cardUnknown')}</p>}
                <div className="bank-grid">
                  {BANKS.map((b) => (
                    <button key={b.code} type="button" className={'bank-chip' + (manualBank === b.code ? ' is-on' : '')} onClick={() => setManualBank(b.code)}>
                      <BankBadge code={b.code} size={26} />
                      {lang === 'fa' ? b.fa : b.en}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="hint">{t('wallets.cardStoredNote')}</p>
          </div>
        </>
      )}
      <label className="field">
        <span className="field-label">{t('name')}{type === 'bank' ? <small> ({t('optional')})</small> : null}</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={type === 'bank' ? (bank ? defaultBankName(bank, lang) : t('wallets.bankNamePh')) : type === 'digital' ? t('wallets.digitalNamePh') : t('wallets.cashNamePh')}
        />
        <FieldError text={form.err('name')} />
      </label>
      {type === 'bank' && (
        <>
          <label className="field">
            <span className="field-label">{t('wallets.accountNumber')} <small>({t('optional')})</small></span>
            <input className="input num-input" inputMode="numeric" value={localDigits(accountNumber, lang)} onChange={(e) => setAccountNumber(e.target.value.replace(/[^0-9۰-۹٠-٩.\-]/g, ''))} />
          </label>
          <label className="field">
            <span className="field-label">{t('wallets.sheba')} <small>({t('optional')})</small></span>
            <input className="input num-input" inputMode="numeric" placeholder="IR" value={sheba} onChange={(e) => setSheba(cleanSheba(e.target.value))} />
            <FieldError text={form.err('sheba') ?? (sheba.length === 26 && !shebaOk(sheba) ? t('wallets.shebaInvalid') : undefined)} />
          </label>
        </>
      )}
      {type !== 'digital' && (
        <div className="field">
          <span className="field-label">{t('wallets.opening')}</span>
          <AmountInput value={opening} onChange={setOpening} label={t('wallets.opening')} big={false} />
        </div>
      )}
      {type === 'digital' && <p className="hint">{t('wallets.readOnlyNote')}</p>}
    </Sheet>
  );
}

// ---------------- detail ----------------
export function WalletDetail({ id, onBack, onOpenEntry, onInvest, onOpenAsset, onSmsNumbers }: { id: string; onBack: () => void; onOpenEntry: (e: Entry) => void; onInvest: (mode?: 'buy' | 'sell', assetId?: string, at?: string) => void; onOpenAsset: (id: string) => void; onSmsNumbers: (walletId: string) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const wallets = useWallets(true);
  const entries = useEntries();
  const w = wallets.find((x) => x.id === id);
  const [editing, setEditing] = useState(false);
  const [report, setReport] = useState(false);
  const [asking, setAsking] = useState(false);
  const rows = useMemo(() => statement(entries, 'w:' + id, w?.initialBalance ?? 0), [entries, id, w?.initialBalance]);
  const cats = useCategories();
  const people = usePeople(true);
  const look: Lookups = useMemo(
    () => ({ cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((x) => [x.id, x])), people: new Map(people.map((p) => [p.id, p])) }),
    [cats, wallets, people],
  );
  if (!w) return null;
  // Named after an exchange but kept as a digital wallet (it had an address or a longer name in the v17 upgrade).
  const exch = w.type === 'digital' ? exchangeIn(w.name) : undefined;
  const bal = rows.length ? rows[rows.length - 1].balance : w.initialBalance;

  const remove = async () => {
    await removeWallet(w.id);
    toast({ text: t('wallets.deleted'), action: { label: t('undo'), run: () => db.wallets.update(w.id, { archived: false }) } });
    onBack();
  };

  return (
    <SubScreen
      title={walletName(w, lang)}
      onBack={onBack}
      action={
        <button type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={t('edit')} title={t('edit')}>
          <Pencil size={18} />
        </button>
      }
    >
      {w.type === 'digital' ? (
        <>
          <DigitalWallet w={w} onInvest={onInvest} onOpenCoin={onOpenAsset} />
          {exch && (
            <section className="card">
              <h2>{t('ven.makeIt').replace('{name}', lang === 'fa' ? exch.fa : exch.en)}</h2>
              <p className="hint">{t('ven.makeNote')}</p>
              <button type="button" className="btn-ghost is-block" onClick={() => makeExchange(w, exch.code)}>{t('ven.make')}</button>
            </section>
          )}
        </>
      ) : (
        <>
          {w.type === 'exchange' && <DigitalWallet w={w} cash={bal} onInvest={onInvest} onOpenCoin={onOpenAsset} />}
          {w.type === 'broker' && <BrokerHoldings w={w} cash={bal} onInvest={onInvest} onOpenAsset={onOpenAsset} />}
          {!isVenue(w) && <section className="card hero">
            <p className="muted small">{t('wallets.balance')}</p>
            {hideBalances ? <BigAmount value={HIDDEN} /> : <BigAmount value={`${bal < 0 ? '−' : ''}${formatMoney(bal, unit, lang)}`} unit={unitLabel(unit, lang)} tone={bal < 0 ? 'is-out' : ''} />}
            {w.type === 'bank' && <BankDetails w={w} />}
            {w.type === 'bank' && isAndroidApp() && (
              <div className="bank-row">
                <span className="muted small">{t('sms.nums.short')}</span>
                <span className="bank-val num" dir="ltr">{w.smsFrom?.map((k) => localDigits(k, lang)).join(' · ')}</span>
                <button type="button" className="chip" onClick={() => onSmsNumbers(w.id)}><Link2 size={14} /> {t('sms.nums.choose')}</button>
              </div>
            )}
          </section>}
          <section className="card">
            <div className="card-head">
              <h2>{t('wallets.statement')}</h2>
              <button type="button" className="chip" onClick={() => setReport(true)}><FileDown size={16} /> {t('rp.statementBtn')}</button>
            </div>
            {rows.length === 0 ? (
              <p className="muted">{t('people.noRows')}</p>
            ) : (
              <ul className="stmt-list">
                {[...rows].reverse().slice(0, 100).map((r) => {
                  // Bank-style line: category as the title, note small under it; the fee small under the amount (0.10.1).
                  const fee = Math.min(r.cr, feeFrom(r.entry, w.id));
                  const amt = r.dr - r.cr + fee;
                  const x = entryText(r.entry, look, t, lang);
                  const small = [...x.sub.slice(0, 2), formatJalali(r.entry.date, lang, false, false) + (r.entry.time ? ' · ' + localDigits(r.entry.time, lang) : '')].filter(Boolean).join(' · ');
                  return (
                    <li key={r.entry.id}>
                      <button type="button" className="stmt-row" onClick={() => onOpenEntry(r.entry)}>
                        <span className="list-main">
                          <b>{x.title}</b>
                          <small>{small}</small>
                        </span>
                        <span className="stmt-amt">
                          <b className={'num ' + (amt < 0 ? 'is-out' : amt > 0 ? 'is-in' : 'is-move')}>{amt < 0 ? '−' : amt > 0 ? '+' : ''}{formatMoney(Math.abs(amt), unit, lang)}</b>
                          {fee > 0 && <small className="num is-out">{t('tx.fee')} −{formatMoney(fee, unit, lang)}</small>}
                          <small className="num muted">{hideBalances ? HIDDEN : formatMoney(r.balance, unit, lang)}</small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
      {w.builtin !== 'cash' && (
        <DeleteButton label={t('wallets.delete')} onClick={() => setAsking(true)} />
      )}
      <ConfirmPopup open={asking} onClose={() => setAsking(false)} title={t('deleteAsk').replace('{name}', walletName(w, lang))} text={t('wallets.deleteNote')} yes={[{ label: t('delete'), run: remove }]} />
      {isVenue(w) ? <VenueForm open={editing} wallet={w} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} /> : <WalletForm open={editing} type={w.type} wallet={w} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      {report && <ReportScreen id="account" initial={{ walletId: w.id }} onClose={() => setReport(false)} onOpenEntry={onOpenEntry} />}
    </SubScreen>
  );
}

function BankDetails({ w }: { w: Wallet }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [show, setShow] = useState(false);
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      toast(t('wallets.copied'));
    } catch {
      toast({ text: t('form.noCopy'), tone: 'warn' });
    }
  };
  const row = (label: string, value: string, shown: string) => (
    <div className="bank-row">
      <span className="muted small">{label}</span>
      <span className="bank-val num">{localDigits(shown, lang)}</span>
      <button type="button" className="icon-btn is-quiet" onClick={() => copy(value)} aria-label={t('wallets.copy')} title={t('wallets.copy')}><Copy size={16} /></button>
    </div>
  );
  return (
    <div className="bank-details">
      {w.cardNumber && (
        <div className="bank-row">
          <BankBadge code={w.bankCode} size={28} />
          {/* A tap on the number shows all of it: the only eye in the app is on Home (Shahab, 24 Dec). */}
          <button type="button" className="bank-val num is-tap" onClick={() => setShow(!show)} aria-pressed={show} title={show ? t('wallets.hideNum') : t('wallets.show')}>{localDigits(show ? groupCard(w.cardNumber) : maskCard(w.cardNumber), lang)}</button>
          <button type="button" className="icon-btn is-quiet" onClick={() => copy(w.cardNumber!)} aria-label={t('wallets.copy')} title={t('wallets.copy')}><Copy size={16} /></button>
        </div>
      )}
      {w.accountNumber && row(t('wallets.accountNumber'), w.accountNumber, w.accountNumber)}
      {w.sheba && row(t('wallets.sheba'), w.sheba, w.sheba)}
    </div>
  );
}
