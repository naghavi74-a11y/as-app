import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Archive, Banknote, Copy, Eye, EyeOff, Landmark, Pencil, Plus, RefreshCw, Trash2, Wallet as WalletIcon } from 'lucide-react';
import { BankBadge, lastDigits, WalletMark } from '../components/Bank';
import { formatJalali } from '../components/Inputs';
import { AmountInput } from '../components/Inputs';
import { PromptSheet, Segmented, Sheet, SubScreen, useToast } from '../components/ui';
import { ASSETS, assetByCode } from '../data/assets';
import { BANKS, bankByCard, bankByCode, bankFamily, defaultBankName } from '../data/banks';
import { cleanCard, cleanSheba, groupCard, luhnOk, maskCard, shebaOk } from '../lib/card';
import { accountTotals, statement, walletBalances } from '../lib/ledger';
import { readAddresses, detectNetwork, cleanAddress, NETWORKS } from '../lib/chains';
import { isXpub, type XpubKind } from '../lib/btcxpub';
import { db, newId, type Entry, type Network, type Wallet, type WalletType } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { formatAmount, fromRials, parseDecimal, toRials, digitsOnly, localDigits } from '../lib/money';
import { refreshPrices, setManualPrice, unitPrice } from '../lib/prices';
import { useSettings } from '../lib/settings';
import { archiveWallet, assetSymbol, digitalHoldings, digitalValue, saveWallet, useEntries, usePrices, useWallets, walletName } from '../lib/store';

// ---------------- list ----------------
export function WalletsScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const wallets = useWallets();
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
          const v = w.type === 'digital' ? digitalValue(w, prices).rials : balances.get(w.id) ?? 0;
          const bank = bankByCode(w.bankCode);
          return (
            <li key={w.id}>
              <button type="button" className="list-row" onClick={() => onOpen(w.id)}>
                <WalletMark w={w} size={40} />
                <span className="list-main">
                  <b>{walletName(w, lang)}</b>
                  <small>
                    {w.type === 'bank' ? (lang === 'fa' ? bank?.fa : bank?.en) : w.type === 'digital' ? t('wallets.typeDigital') : t('wallets.cash')}
                    {lastDigits(w) ? ` · **${localDigits(lastDigits(w), lang)}` : ''}
                  </small>
                </span>
                <span className={'num list-amount' + (v < 0 ? ' is-out' : '')}>
                  {v < 0 ? '−' : ''}{formatMoney(v, unit, lang)} <small>{unitLabel(unit, lang)}</small>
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
  if (type) return <WalletForm open={open} type={type} onClose={onClose} onSaved={(id) => { onClose(); onCreated(id); }} />;
  const opt = (k: WalletType, icon: ReactNode, title: string, hint: string, cls: string) => (
    <button type="button" className={'choice ' + cls} onClick={() => setType(k)}>
      <span className="choice-icon">{icon}</span>
      <span className="choice-text"><strong>{title}</strong><small>{hint}</small></span>
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title={t('wallets.add')}>
      <div className="choices">
        {opt('bank', <Landmark size={22} />, t('wallets.typeBank'), t('wallets.typeBankHint'), 'is-income')}
        {opt('digital', <WalletIcon size={22} />, t('wallets.typeDigital'), t('wallets.typeDigitalHint'), 'is-transfer')}
        {opt('cash', <Banknote size={22} />, t('wallets.typeCash'), t('wallets.typeCashHint'), 'is-neutral')}
      </div>
    </Sheet>
  );
}

function WalletForm({ open, type, wallet, onClose, onSaved }: { open: boolean; type: WalletType; wallet?: Wallet; onClose: () => void; onSaved: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const [name, setName] = useState(wallet ? walletName(wallet, lang) : '');
  const [card, setCard] = useState(wallet?.cardNumber ?? '');
  const [manualBank, setManualBank] = useState(wallet?.bankCode ?? '');
  const [accountNumber, setAccountNumber] = useState(wallet?.accountNumber ?? '');
  const [sheba, setSheba] = useState(wallet?.sheba ?? '');
  const [opening, setOpening] = useState(wallet ? fromRials(wallet.initialBalance, unit) : 0);
  const [error, setError] = useState('');

  const detected = bankByCard(card);
  // A detected mother bank may really be one of its neo-banks (same card prefix): the user can pick it.
  const family = detected ? bankFamily(detected.code) : [];
  const pickedInFamily = family.some((b) => b.code === manualBank) ? manualBank : undefined;
  const bankCode = pickedInFamily ?? detected?.code ?? manualBank;
  const bank = bankByCode(bankCode);
  const cardComplete = card.length === 16;
  const cardValid = cardComplete && luhnOk(card);

  const save = async () => {
    if (type === 'bank') {
      if (!cardComplete) return setError(t('wallets.cardNeed'));
      if (!cardValid) return setError(t('wallets.cardInvalid'));
      if (!bankCode) return setError(t('wallets.cardUnknown'));
      if (sheba && !shebaOk(sheba)) return setError(t('wallets.shebaInvalid'));
    }
    const finalName = name.trim() || (type === 'bank' && bank ? defaultBankName(bank, lang) : '');
    if (!finalName && !wallet?.builtin) return setError(t('wallets.needName'));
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
    toast(t('wallets.saved'));
    onSaved(id);
  };

  const title = type === 'bank' ? t('wallets.typeBank') : type === 'digital' ? t('wallets.typeDigital') : t('wallets.typeCash');
  return (
    <Sheet open={open} onClose={onClose} title={title} full footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}>
      {type === 'bank' && (
        <>
          <div className="field">
            <span className="field-label">{t('wallets.cardNumber')}</span>
            <div className="card-input">
              {bank ? <BankBadge code={bank.code} size={40} /> : <span className="bank-badge is-empty" style={{ width: 40, height: 40 }} />}
              <input
                data-autofocus
                className={'input num-input card-number' + (cardComplete && !cardValid ? ' is-bad' : '')}
                inputMode="numeric"
                autoComplete="off"
                placeholder="•••• •••• •••• ••••"
                value={groupCard(card)}
                onChange={(e) => { setCard(cleanCard(e.target.value)); setError(''); }}
                aria-label={t('wallets.cardNumber')}
              />
            </div>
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
            {cardComplete && !cardValid && <p className="hint is-bad">{t('wallets.cardInvalid')}</p>}
            {card.length >= 6 && !detected && (
              <>
                <p className="hint is-warn">{t('wallets.cardUnknown')}</p>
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
            {sheba.length === 26 && !shebaOk(sheba) && <p className="hint is-bad">{t('wallets.shebaInvalid')}</p>}
          </label>
        </>
      )}
      {type !== 'digital' && (
        <div className="field">
          <span className="field-label">{t('wallets.opening')}</span>
          <AmountInput value={opening} onChange={setOpening} label={t('wallets.opening')} big={false} />
          <p className="hint">{t('wallets.openingHint')}</p>
        </div>
      )}
      {type === 'digital' && <p className="hint">{t('wallets.readOnlyNote')}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Sheet>
  );
}

// ---------------- detail ----------------
export function WalletDetail({ id, onBack, onOpenEntry }: { id: string; onBack: () => void; onOpenEntry: (e: Entry) => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets(true);
  const entries = useEntries();
  const w = wallets.find((x) => x.id === id);
  const [editing, setEditing] = useState(false);
  const rows = useMemo(() => statement(entries, 'w:' + id, w?.initialBalance ?? 0), [entries, id, w?.initialBalance]);
  if (!w) return null;
  const bal = rows.length ? rows[rows.length - 1].balance : w.initialBalance;
  const entryLabel = (e: Entry) => t(`kind.${e.kind === 'person' ? 'person' : e.kind}`);

  const archive = async () => {
    await archiveWallet(w.id);
    toast({ text: t('wallets.archived'), action: { label: t('undo'), run: () => db.wallets.update(w.id, { archived: false }) } });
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
        <DigitalWallet w={w} />
      ) : (
        <>
          <section className="card">
            <p className="muted small">{t('wallets.balance')}</p>
            <p className={'balance-value' + (bal < 0 ? ' is-out' : '')}>
              <span className="num">{bal < 0 ? '−' : ''}{formatMoney(bal, unit, lang)}</span> <span className="unit">{unitLabel(unit, lang)}</span>
            </p>
            {w.type === 'bank' && <BankDetails w={w} />}
          </section>
          <section className="card">
            <h2>{t('wallets.statement')}</h2>
            {rows.length === 0 ? (
              <p className="muted">{t('people.noRows')}</p>
            ) : (
              <ul className="stmt-list">
                {[...rows].reverse().slice(0, 100).map((r) => (
                  <li key={r.entry.id}>
                    <button type="button" className="stmt-row" onClick={() => onOpenEntry(r.entry)}>
                      <span className="list-main">
                        <b>{r.entry.note || entryLabel(r.entry)}</b>
                        <small>{formatJalali(r.entry.date, lang, false, false)}{r.entry.time ? ' · ' + localDigits(r.entry.time, lang) : ''}</small>
                      </span>
                      <span className="stmt-amt">
                        <b className={'num ' + (r.dr - r.cr < 0 ? 'is-out' : 'is-in')}>{r.dr - r.cr < 0 ? '−' : '+'}{formatMoney(Math.abs(r.dr - r.cr), unit, lang)}</b>
                        <small className="num muted">{formatMoney(r.balance, unit, lang)}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {w.builtin !== 'cash' && (
        <button type="button" className="btn-ghost is-danger" onClick={archive}>
          <Archive size={18} /> {t('wallets.archive')}
        </button>
      )}
      <WalletForm open={editing} type={w.type} wallet={w} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
    </SubScreen>
  );
}

function DigitalWallet({ w }: { w: Wallet }) {
  const { t, lang, unit } = useSettings();
  const prices = usePrices();
  const [busy, setBusy] = useState(false);
  const [priceErr, setPriceErr] = useState(false);
  const [addingAddr, setAddingAddr] = useState(false);
  const [addingHolding, setAddingHolding] = useState(false);
  const [pricing, setPricing] = useState<string | null>(null);

  const refresh = async (force: boolean) => {
    setBusy(true);
    const p = await refreshPrices(force);
    setPriceErr(!p.ok);
    if (w.addresses?.length && (force || !w.chainCache || Date.now() - w.chainCache.at > 5 * 60 * 1000)) {
      const r = await readAddresses(w.addresses, w.chainCache?.items ?? []);
      await db.wallets.update(w.id, { chainCache: { at: Date.now(), items: r.items, errors: [], fails: r.failures } });
    }
    setBusy(false);
  };
  useEffect(() => {
    refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.id, w.addresses?.length]);

  const showIn = w.showIn ?? 'local';
  const usdt = unitPrice('usdt', prices).rials;
  const show = (rials: number) =>
    showIn === 'usdt'
      ? usdt ? `${formatAmount(rials / usdt, lang)} USDT` : '—'
      : `${formatMoney(rials, unit, lang)} ${unitLabel(unit, lang)}`;

  const holdings = digitalHoldings(w);
  const total = digitalValue(w, prices);
  const newestPrice = Math.max(0, ...[...prices.values()].map((p) => p.at ?? 0));
  const time = (ms: number) => new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { hour: '2-digit', minute: '2-digit' }).format(ms);

  const removeHolding = (hid: string) => db.wallets.update(w.id, { holdings: (w.holdings ?? []).filter((h) => h.id !== hid) });
  const removeAddress = (aid: string) => db.wallets.update(w.id, { addresses: (w.addresses ?? []).filter((a) => a.id !== aid), chainCache: undefined });

  return (
    <>
      <section className="card">
        <div className="card-head">
          <p className="muted small">{t('wallets.value')}</p>
          <button type="button" className="icon-btn" onClick={() => refresh(true)} disabled={busy} aria-label={t('refresh')} title={t('refresh')}>
            <RefreshCw size={18} className={busy ? 'spin' : ''} />
          </button>
        </div>
        <p className="balance-value num-mixed">{show(total.rials)}</p>
        <Segmented<'local' | 'usdt'>
          label={t('wallets.showIn')}
          value={showIn}
          onChange={(v) => db.wallets.update(w.id, { showIn: v })}
          options={[{ value: 'local', label: unitLabel(unit, lang) }, { value: 'usdt', label: 'USDT' }]}
        />
        <p className="hint">
          {t('wallets.priceSource')}{newestPrice ? ` · ${time(newestPrice)}` : ''}
          {w.chainCache ? ` · ${t('wallets.lastRead')} ${time(w.chainCache.at)}` : ''}
        </p>
        {priceErr && <p className="hint is-warn">{t('wallets.priceError')}</p>}
        {!!w.chainCache?.fails?.length && (
          <div className="hint is-warn">
            <p>{t('wallets.readError')}</p>
            <ul className="fail-list">
              {w.chainCache.fails.map((f) => (
                <li key={f.address}>
                  {NETWORKS.find((x) => x.id === f.network)?.[lang === 'fa' ? 'fa' : 'en']} <code dir="ltr">…{f.address.slice(-6)}</code>: {t(`wallets.fail.${f.kind}`)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="card">
        {holdings.length === 0 ? (
          <p className="muted">{t('wallets.emptyDigital')}</p>
        ) : (
          <ul className="holdings">
            {holdings.map((h, i) => {
              const a = assetByCode(h.asset);
              const p = unitPrice(h.asset, prices);
              const manualId = h.source === 'manual' ? (w.holdings ?? [])[i - (holdings.length - (w.holdings ?? []).length)]?.id : undefined;
              return (
                <li key={h.source + h.asset + i} className="holding">
                  <span className="holding-main">
                    <b>{formatAmount(h.amount, lang)} <span className="sym">{assetSymbol(h.asset)}</span></b>
                    <small>{(lang === 'fa' ? a?.fa : a?.en) ?? h.asset} · {h.source === 'manual' ? t('wallets.priceManual') : h.source}</small>
                  </span>
                  <span className="holding-value">
                    {p.rials ? <b className="num-mixed">{show(h.amount * p.rials)}</b> : <button type="button" className="chip is-warn" onClick={() => setPricing(h.asset)}>{t('wallets.setPrice')}</button>}
                    {p.rials ? (
                      <button type="button" className="link-btn is-tiny" onClick={() => setPricing(h.asset)}>
                        {p.manual ? t('wallets.priceManual') : p.approx ? t('wallets.priceApprox') : t('wallets.pricePerUnit')}
                      </button>
                    ) : null}
                  </span>
                  {manualId && (
                    <button type="button" className="icon-btn is-quiet" onClick={() => removeHolding(manualId)} aria-label={t('delete')} title={t('delete')}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="row-actions">
          <button type="button" className="chip" onClick={() => setAddingAddr(true)}><Plus size={16} /> {t('wallets.addAddress')}</button>
          <button type="button" className="chip" onClick={() => setAddingHolding(true)}><Plus size={16} /> {t('wallets.addHolding')}</button>
        </div>
      </section>

      {!!w.addresses?.length && (
        <section className="card">
          <h2>{t('wallets.addresses')}</h2>
          <ul className="addr-list">
            {w.addresses.map((a) => (
              <li key={a.id}>
                <span className="addr-net">
                  {NETWORKS.find((n) => n.id === a.network)?.[lang === 'fa' ? 'fa' : 'en']}
                  {isXpub(a.address) && <> · {t(`wallets.xpub.${a.address.slice(0, 4) as XpubKind}`)}</>}
                </span>
                <code className="addr">{isXpub(a.address) ? `${a.address.slice(0, 10)}…${a.address.slice(-6)}` : a.address}</code>
                <button type="button" className="icon-btn is-quiet" onClick={() => removeAddress(a.id)} aria-label={t('delete')} title={t('delete')}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="hint">{t('wallets.readOnlyNote')}</p>

      <AddressSheet open={addingAddr} onClose={() => setAddingAddr(false)} onAdd={async (network, address) => {
        await db.wallets.update(w.id, { addresses: [...(w.addresses ?? []), { id: newId(), network, address }], chainCache: undefined });
        setAddingAddr(false);
      }} />
      <HoldingSheet open={addingHolding} onClose={() => setAddingHolding(false)} onAdd={async (asset, amount) => {
        await db.wallets.update(w.id, { holdings: [...(w.holdings ?? []), { id: newId(), asset, amount }] });
        setAddingHolding(false);
        refreshPrices(false);
      }} />
      <PriceSheet asset={pricing} onClose={() => setPricing(null)} />
    </>
  );
}

function AddressSheet({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (n: Network, a: string) => void }) {
  const { t, lang } = useSettings();
  const [address, setAddress] = useState('');
  const [network, setNetwork] = useState<Network | ''>('');
  useEffect(() => { if (open) { setAddress(''); setNetwork(''); } }, [open]);
  const clean = cleanAddress(address);
  const detected = detectNetwork(clean);
  const net = network || detected;
  // An address that doesn't match the chosen network can never be read, so it can't be added.
  const mismatch = !!clean && !!net && detected !== net;
  return (
    <Sheet open={open} onClose={onClose} title={t('wallets.addAddress')} footer={
      <button type="button" className="btn-primary is-block" disabled={!clean || !net || mismatch} onClick={() => net && onAdd(net, clean)}>{t('add')}</button>
    }>
      <label className="field">
        <span className="field-label">{t('wallets.addresses')}</span>
        <input data-autofocus className="input addr-input" dir="ltr" value={address} placeholder={t('wallets.addressPh')} onChange={(e) => setAddress(e.target.value)} />
      </label>
      {clean && !detected && <p className="hint is-warn">{t('wallets.addrUnknown')}</p>}
      {isXpub(clean) && <p className="hint">{t(`wallets.xpub.${clean.slice(0, 4) as XpubKind}`)}. {t('wallets.xpubNote')}</p>}
      {clean && detected && mismatch && <p className="hint is-warn">{t('wallets.addrMismatch')}</p>}
      <div className="field">
        <span className="field-label">{t('wallets.network')}</span>
        <div className="chips">
          {NETWORKS.map((n) => (
            <button key={n.id} type="button" className={'chip is-select' + (net === n.id ? ' is-on' : '')} onClick={() => setNetwork(n.id)}>
              {lang === 'fa' ? n.fa : n.en}
            </button>
          ))}
        </div>
        {address.trim() && !detected && !network && <p className="hint is-warn">{t('wallets.unknownNetwork')}</p>}
      </div>
      <p className="hint">{t('wallets.readOnlyNote')}</p>
    </Sheet>
  );
}

function HoldingSheet({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (asset: string, amount: string) => void }) {
  const { t, lang } = useSettings();
  const [asset, setAsset] = useState('usdt');
  const [amount, setAmount] = useState('');
  useEffect(() => { if (open) { setAsset('usdt'); setAmount(''); } }, [open]);
  const value = parseDecimal(amount);
  return (
    <Sheet open={open} onClose={onClose} title={t('wallets.addHolding')} footer={
      <button type="button" className="btn-primary is-block" disabled={!value} onClick={() => onAdd(asset, String(value))}>{t('add')}</button>
    }>
      <label className="field">
        <span className="field-label">{t('wallets.asset')}</span>
        <select className="input" value={asset} onChange={(e) => setAsset(e.target.value)}>
          {ASSETS.map((a) => <option key={a.code} value={a.code}>{(lang === 'fa' ? a.fa : a.en)} ({a.symbol})</option>)}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{t('wallets.qty')}</span>
        <input data-autofocus className="input num-input" inputMode="decimal" value={amount} placeholder="0.0" onChange={(e) => setAmount(e.target.value)} />
      </label>
    </Sheet>
  );
}

function PriceSheet({ asset, onClose }: { asset: string | null; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const prices = usePrices();
  const a = asset ? assetByCode(asset) : undefined;
  const current = asset ? unitPrice(asset, prices) : undefined;
  const [manual, setManual] = useState(false);
  useEffect(() => setManual(false), [asset]);
  if (!asset) return null;
  if (manual)
    return (
      <PromptSheet
        open
        title={`${t('wallets.pricePerUnit')} · ${a?.symbol ?? asset}`}
        label={`${t('wallets.pricePerUnit')} (${unitLabel(unit, lang)})`}
        initial={current?.rials ? String(Math.round(fromRials(current.rials, unit))) : ''}
        onClose={onClose}
        onSubmit={async (v) => {
          const n = Number(digitsOnly(v));
          await setManualPrice(asset, n ? toRials(n, unit) : undefined);
          onClose();
        }}
      />
    );
  return (
    <Sheet open onClose={onClose} title={`${t('wallets.pricePerUnit')} · ${a?.symbol ?? asset}`}>
      <p className="balance-value num-mixed">
        {current?.rials ? `${formatMoney(current.rials, unit, lang)} ${unitLabel(unit, lang)}` : t('wallets.noPrice')}
      </p>
      <p className="hint">{current?.manual ? t('wallets.priceManual') : current?.approx ? t('wallets.priceApprox') : a?.nobitex ? t('wallets.priceSource') : ''}</p>
      <div className="row-actions">
        <button type="button" className="chip" onClick={() => setManual(true)}><Pencil size={16} /> {t('wallets.setPrice')}</button>
        {current?.manual && (
          <button type="button" className="chip" onClick={async () => { await setManualPrice(asset, undefined); onClose(); }}>{t('wallets.priceClear')}</button>
        )}
      </div>
    </Sheet>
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
      /* clipboard not available on this address */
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
          <span className="bank-val num">{localDigits(show ? groupCard(w.cardNumber) : maskCard(w.cardNumber), lang)}</span>
          <button type="button" className="icon-btn is-quiet" onClick={() => setShow(!show)} aria-label={show ? t('wallets.hideNum') : t('wallets.show')} title={show ? t('wallets.hideNum') : t('wallets.show')}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
          <button type="button" className="icon-btn is-quiet" onClick={() => copy(w.cardNumber!)} aria-label={t('wallets.copy')} title={t('wallets.copy')}><Copy size={16} /></button>
        </div>
      )}
      {w.accountNumber && row(t('wallets.accountNumber'), w.accountNumber, w.accountNumber)}
      {w.sheba && row(t('wallets.sheba'), w.sheba, w.sheba)}
    </div>
  );
}
