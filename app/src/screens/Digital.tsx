import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Ban, ChartLine, ChevronDown, ChevronUp, ClipboardPaste, Copy, ExternalLink, Minus, Pencil, Plus, QrCode, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { FieldError, need, useForm } from '../components/Form';
import { CoinBadge } from '../components/Bank';
import { BigAmount, ConfirmPopup, PromptSheet, Segmented, Sheet, useToast } from '../components/ui';
import { PickField } from '../components/PickField';
import { CoinPicker } from '../components/CoinPicker';
import { CoinPlaceField } from '../components/CoinPlace';
import { VenueSplit } from '../components/Venue';
import { QtyInput } from './Assets';
import { db, type CryptoSource, type Entry, type Holding, type Wallet } from '../lib/db';
import { coinRows, coinWalletId, moveCoins, placeMode, toAssets, undoMove } from '../lib/crypto/holdings';
import { accountTotals } from '../lib/ledger';
import { changeText, formatMoney, unitLabel } from '../lib/format';
import { isKey, type Key } from '../lib/i18n';
import { digitsOnly, formatAmount, fromRials, localDigits, parseDecimal, toRials } from '../lib/money';
import { refreshPrices, setManualPrice, unitPrice } from '../lib/prices';
import { HIDDEN, useSettings } from '../lib/settings';
import { useEntries, usePrices, useWallets } from '../lib/store';
import { coinSym, isCoinKey } from '../lib/crypto/coins';
import { EVM_NETS, netById, netName } from '../lib/crypto/networks';
import { LIVE_READ_MS, newHolding, readWallet, sourceFrom, walletPortfolio, type AssetLine } from '../lib/crypto/portfolio';
import { evmTokenInfo, solMintInfo } from '../lib/crypto/readers';
import { recognizeMany, type Recognition } from '../lib/crypto/recognize';

type T = (k: Key) => string;
const short = (v: string) => (v.length > 22 ? `${v.slice(0, 10)}…${v.slice(-8)}` : v);

/** What an address is, in words. */
function describe(what: string, nets: string[], extra: string | undefined, t: T, lang: 'fa' | 'en'): string {
  const k = `recog.${what}`;
  if (isKey(k)) return t(k);
  if (what === 'cosmos' && extra) return `${t('recog.addressOf')} ${nets.map((n) => netName(n, lang)).join('، ')}`;
  if (nets.length && nets[0] !== 'other') return `${t('recog.addressOf')} ${nets.map((n) => netName(n, lang)).join(lang === 'fa' ? '، ' : ', ')}`;
  return t('recog.unknown');
}
/** The networks an address will be checked on, in words. */
function netsText(nets: string[], t: T, lang: 'fa' | 'en'): string {
  const evm = nets.filter((n) => netById(n)?.family === 'evm');
  const rest = nets.filter((n) => netById(n)?.family !== 'evm');
  const parts: string[] = [];
  if (evm.length > 3) parts.push(`${t('dwa.allEvm')} (${localDigits(String(evm.length), lang)} ${t('dwa.netsCount')})`);
  else parts.push(...evm.map((n) => netName(n, lang)));
  parts.push(...rest.map((n) => netName(n, lang)));
  return parts.join(lang === 'fa' ? '، ' : ', ');
}
const listNets = (nets: string[], lang: 'fa' | 'en', max = 3) => {
  const names = nets.map((n) => netName(n, lang));
  return names.length > max ? `${names.slice(0, max).join(lang === 'fa' ? '، ' : ', ')} +${localDigits(String(names.length - max), lang)}` : names.join(lang === 'fa' ? '، ' : ', ');
};

// =====================================================================================
// The digital wallet screen
// =====================================================================================
/** `cash`: the wallet is an exchange account (0.18.0): this much cash is there too, and its coins are only counted by hand and by trades. */
export function DigitalWallet({ w, cash, onInvest, onOpenCoin }: { w: Wallet; cash?: number; onInvest: (mode: 'buy' | 'sell', assetId?: string, at?: string) => void; onOpenCoin: (assetId: string) => void }) {
  const { t, lang, unit } = useSettings();
  const prices = usePrices();
  const toast = useToast();
  const entries = useEntries();
  const [moving, setMoving] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [priceErr, setPriceErr] = useState(false);
  const [adding, setAdding] = useState(false);
  const [manual, setManual] = useState<{ holding?: Holding; asset?: string; net?: string; note?: string } | null>(null);
  const [addingToken, setAddingToken] = useState(false);
  const [assetOpen, setAssetOpen] = useState<string | null>(null);
  const [srcOpen, setSrcOpen] = useState<string | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [pricing, setPricing] = useState<string | null>(null);

  const read = async (full = false) => {
    setReading(true);
    try {
      await readWallet(w.id, { full });
      const p = await refreshPrices(false);
      setPriceErr(!p.ok);
    } finally {
      setReading(false);
    }
  };

  // Live: prices every minute, balances every 3 minutes, while the screen is open and visible.
  const lastRead = w.crypto?.at ?? 0;
  const hasSources = !!w.sources?.length;
  useEffect(() => {
    refreshPrices(false).then((p) => setPriceErr(!p.ok));
    if (hasSources && Date.now() - lastRead > LIVE_READ_MS) read();
    const pTimer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshPrices(false).then((p) => setPriceErr(!p.ok));
    }, 60 * 1000);
    const rTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && hasSources) read();
    }, LIVE_READ_MS);
    return () => {
      clearInterval(pTimer);
      clearInterval(rTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.id, hasSources]);

  const p = useMemo(() => walletPortfolio(w, prices, lang, entries), [w, prices, lang, entries]);
  const total = p.total + (cash ?? 0);
  // An exchange has cash and coins, nothing else (Shahab, 0.18.3): what was typed into one before can go to Assets.
  const stray = cash === undefined ? [] : p.lines.filter((l) => !isCoinKey(l.coin));
  const lines = stray.length ? p.lines.filter((l) => isCoinKey(l.coin)) : p.lines;
  const toAsset = async (l: AssetLine) => {
    const undo = await toAssets(w, l.coin, l.name, l.rials ?? 0);
    toast({ text: t('ven.movedOut').replace('{name}', l.name), action: { label: t('undo'), run: undo } });
  };
  const showIn = w.showIn ?? 'local';
  const usdt = unitPrice('usdt', prices).rials;
  const { hideBalances } = useSettings();
  /** An amount and its unit, in the money this wallet is shown in. */
  const shown = (rials: number): [value: string, unit?: string] =>
    showIn === 'usdt' ? (usdt ? [formatAmount(Math.abs(rials) / usdt, lang), 'USDT'] : ['—']) : [formatMoney(rials, unit, lang), unitLabel(unit, lang)];
  const show = (rials: number) => shown(rials).join(' ');
  const newestPrice = Math.max(0, ...[...prices.values()].map((x) => x.at ?? 0));
  const time = (ms: number) => new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { hour: '2-digit', minute: '2-digit' }).format(ms);
  const base = p.total - p.change24Rials;
  const changePct = base > 0 ? (p.change24Rials / base) * 100 : 0;
  const fails = w.crypto?.fails ?? [];

  const hideToken = async (coin: string) => {
    await db.wallets.update(w.id, { hiddenTokens: [...new Set([...(w.hiddenTokens ?? []), coin])] });
    toast(t('dw.hidden'));
  };

  const assetRow = (l: AssetLine) => (
    <li key={l.coin}>
      <button type="button" className="asset-row" onClick={() => setAssetOpen(l.coin)}>
        <CoinBadge coin={l.coin} sym={l.sym} size={40} />
        <span className="asset-main">
          <b>{l.name}</b>
          <small>
            <span className="num" dir="ltr">{hideBalances ? HIDDEN : `${formatAmount(l.amount, lang)} ${l.sym}`}</span>
            {l.nets.length ? ` · ${listNets(l.nets, lang, 2)}` : ''}
          </small>
        </span>
        <span className="asset-value">
          {l.rials !== undefined ? (
            <>
              <b className="num-mixed">{hideBalances ? HIDDEN : show(l.rials)}</b>
              {!!l.change24 && <small className={l.change24 > 0 ? 'is-in' : 'is-out'}>{changeText(l.change24, lang)}</small>}
            </>
          ) : (
            <small className="is-warn-text">{t('dw.noPrice')}</small>
          )}
        </span>
      </button>
    </li>
  );

  return (
    <>
      <section className="card dw-total hero">
        <div className="card-head">
          <p className="muted small">{t(cash === undefined ? 'dw.value' : 'ven.total')}</p>
          <span className="dw-live">
            {reading ? (
              <span className="muted small">{t('dw.reading')}</span>
            ) : (
              <span className="small">
                <span className="live-dot" aria-hidden="true" /> {t('dw.live')}
                {newestPrice || lastRead ? ` · ${t('dw.updated')} ${time(Math.max(newestPrice, lastRead))}` : ''}
              </span>
            )}
            <button type="button" className="icon-btn" onClick={() => read(true)} disabled={reading} aria-label={t('refresh')} title={t('refresh')}>
              <RefreshCw size={18} className={reading ? 'spin' : ''} />
            </button>
          </span>
        </div>
        {hideBalances ? <BigAmount value={HIDDEN} /> : reading && !p.total ? <p className="balance-value"><span className="skeleton" aria-label={t('dw.reading')} /></p> : <BigAmount value={(total < 0 ? '−' : '') + shown(total)[0]} unit={shown(total)[1]} />}
        {cash !== undefined && <VenueSplit w={w} cash={cash} held={p.total} heldName={t('ven.coins')} show={show} />}
        {Math.abs(changePct) >= 0.01 && (
          <p className={'dw-change ' + (p.change24Rials > 0 ? 'is-in' : 'is-out')}>
            {hideBalances ? changeText(changePct, lang) : <>{p.change24Rials > 0 ? '+' : '−'}{show(Math.abs(p.change24Rials))} ({changeText(changePct, lang)})</>} {t('dw.change24')}
          </p>
        )}
        <Segmented<'local' | 'usdt'>
          label={t('wallets.showIn')}
          value={showIn}
          onChange={(v) => db.wallets.update(w.id, { showIn: v })}
          options={[{ value: 'local', label: unitLabel(unit, lang) }, { value: 'usdt', label: 'USDT' }]}
        />
        {priceErr && <p className="hint is-warn">{t('dw.priceError')}</p>}
        {fails.length > 0 && !reading && <p className="hint is-warn">{t('dw.failSummary')}</p>}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{t(cash === undefined ? 'dw.assets' : 'ven.coins')}</h2>
        </div>
        {/* 0.13.0 (Ali): coins are bought and sold here too, from any account. */}
        <div className="range-row dw-trade">
          <button type="button" className="btn-primary tone-transfer" onClick={() => onInvest('buy', undefined, w.id)}><Plus size={18} /> {t('coin.buy')}</button>
          <button type="button" className="btn-ghost" onClick={() => onInvest('sell', undefined, w.id)} disabled={!lines.some((l) => l.amount > 0)}><Minus size={18} /> {t('coin.sell')}</button>
        </div>
        {lines.length === 0 && p.others.length === 0 ? (
          <p className="muted">{reading ? t('dw.reading') : t(cash === undefined ? 'dw.empty' : 'ven.noCoins')}</p>
        ) : (
          <ul className="asset-list">{lines.map(assetRow)}</ul>
        )}
        {p.others.length > 0 && (
          <div className="dw-others">
            <button type="button" className="link-btn" onClick={() => setShowOthers(!showOthers)} aria-expanded={showOthers}>
              {t('dw.others')} ({localDigits(String(p.others.length), lang)}) {showOthers ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {showOthers && (
              <>
                <ul className="asset-list is-quiet">
                  {p.others.map((l) => (
                    <li key={l.coin} className="other-row">
                      <span className="asset-main">
                        <b dir="auto">{l.name.slice(0, 40)}</b>
                        <small><span className="num" dir="ltr">{hideBalances ? HIDDEN : formatAmount(l.amount, lang)} {l.sym.slice(0, 16)}</span> · {listNets(l.nets, lang, 1)}</small>
                      </span>
                      <button type="button" className="icon-btn is-quiet" onClick={() => hideToken(l.coin)} aria-label={t('dw.hide')} title={t('dw.hide')}>
                        <Ban size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {!!w.hiddenTokens?.length && showOthers && (
          <button type="button" className="link-btn is-tiny" onClick={() => db.wallets.update(w.id, { hiddenTokens: [] })}>{t('dw.showHidden')}</button>
        )}
        <button type="button" className="btn-ghost is-block dw-add" onClick={() => (cash === undefined ? setAdding(true) : setManual({}))}>
          <Plus size={18} /> {t(cash === undefined ? 'dw.add' : 'ven.addCoin')}
        </button>
      </section>
      {stray.length > 0 && (
        <section className="card list">
          <div className="card-head"><h2>{t('ven.stray')}</h2></div>
          <p className="hint is-warn">{t('ven.strayNote')}</p>
          {stray.map((l) => (
            <div key={l.coin} className="list-row">
              <CoinBadge coin={l.coin} sym={l.sym} size={32} />
              <span className="list-main"><b>{l.name}</b><small>{hideBalances ? HIDDEN : formatAmount(l.amount, lang)}</small></span>
              <button type="button" className="chip" onClick={() => toAsset(l)}>{t('ven.moveOut')}</button>
            </div>
          ))}
        </section>
      )}

      {hasSources && (
        <section className="card">
          <h2>{t('dw.sources')}</h2>
          <ul className="list">
            {w.sources!.map((s) => {
              const live = w.crypto?.live[s.id];
              const checked = w.crypto?.checked[s.id];
              const myFails = fails.filter((f) => f.src === s.id);
              return (
                <li key={s.id}>
                  <button type="button" className="list-row" onClick={() => setSrcOpen(s.id)}>
                    <span className="list-main">
                      <b>{s.label || describe(s.what, s.nets, s.extra, t, lang)}</b>
                      <small className="addr" dir="ltr">{short(s.value)}</small>
                      <small>
                        {checked === undefined
                          ? reading ? t('dw.reading') : t('dw.notReadYet')
                          : live?.length
                            ? `${t('dw.foundOn')}: ${listNets(live, lang)}`
                            : t('dw.notUsed')}
                        {myFails.length > 0 && <span className="is-warn-text"> · {localDigits(String(myFails.length), lang)} {t('dw.readFail')}</span>}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {cash === undefined && <p className="hint dw-note"><ShieldAlert size={14} /> {t('dw.readOnly')}</p>}

      <AddSheet
        open={adding}
        w={w}
        onClose={() => setAdding(false)}
        onManual={(m) => {
          setAdding(false);
          setManual(m);
        }}
        onToken={() => {
          setAdding(false);
          setAddingToken(true);
        }}
        onAdded={() => {
          setAdding(false);
          toast(t('dwa.added'));
          read();
        }}
      />
      <ManualSheet w={w} state={manual} onClose={() => setManual(null)} />
      <TokenSheet w={w} open={addingToken} onClose={() => setAddingToken(false)} onAdded={() => { setAddingToken(false); toast(t('tok.added')); read(true); }} />
      <AssetSheet
        w={w}
        line={[...p.lines, ...p.others].find((l) => l.coin === assetOpen)}
        onClose={() => setAssetOpen(null)}
        show={show}
        onPrice={(c) => setPricing(c)}
        onEditHolding={(h) => { setAssetOpen(null); setManual({ holding: h }); }}
        onHide={(c) => { setAssetOpen(null); hideToken(c); }}
        entries={entries}
        onTrade={(m, c) => { setAssetOpen(null); onInvest(m, coinWalletId(c), w.id); }}
        onMove={(c) => { setAssetOpen(null); setMoving(c); }}
        onCoin={(c) => onOpenCoin(coinWalletId(c))}
      />
      <MoveSheet w={w} coin={moving} have={p.lines.find((l) => l.coin === moving)?.amount ?? 0} entries={entries} onClose={() => setMoving(null)} />
      <SourceSheet w={w} src={w.sources?.find((s) => s.id === srcOpen)} onClose={() => setSrcOpen(null)} />
      <PriceSheet asset={pricing} onClose={() => setPricing(null)} />
    </>
  );
}

// =====================================================================================
// Adding: one field for everything
// =====================================================================================
interface BarcodeDetectorLike {
  detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
const qrSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

function QrScanner({ onResult, onClose }: { onResult: (v: string) => void; onClose: () => void }) {
  const { t } = useSettings();
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    (async () => {
      try {
        const Ctor = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
        const det = new Ctor({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const codes = await det.detect(video.current);
            if (codes[0]?.rawValue) return onResult(codes[0].rawValue);
          } catch {
            /* keep trying */
          }
          timer = window.setTimeout(tick, 300);
        };
        tick();
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onResult]);
  return (
    <div className="qr-box">
      <video ref={video} playsInline muted className="qr-video" />
      <p className="hint">{err ? t('dwa.scanNo') : t('dwa.scanHint')}</p>
      <button type="button" className="chip" onClick={onClose}>{t('close')}</button>
    </div>
  );
}

const MANUAL_KINDS = new Set(['private', 'manual', 'unknown', 'invoice']);

function AddSheet({
  open, w, onClose, onAdded, onManual, onToken,
}: {
  open: boolean;
  w: Wallet;
  onClose: () => void;
  onAdded: () => void;
  onManual: (m: { asset?: string; net?: string; note?: string }) => void;
  onToken: () => void;
}) {
  const { t, lang } = useSettings();
  const [text, setText] = useState('');
  const [label, setLabel] = useState('');
  const toast = useToast();
  const [nearOk, setNearOk] = useState(false);
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    if (open) {
      setText('');
      setLabel('');
      setNearOk(false);
      setScanning(false);
    }
  }, [open]);

  const found = useMemo(() => (text.trim() ? recognizeMany(text) : []), [text]);
  const secret = found.find((r) => r.kind === 'secret');
  const addable = found.filter((r) => r.kind === 'address' || r.kind === 'xpub' || r.kind === 'name');
  const existing = new Set((w.sources ?? []).map((s) => s.value.toLowerCase()));
  const fresh = addable.filter((r) => !existing.has(r.value.toLowerCase()));
  const needNear = fresh.some((r) => r.confirm === 'nearImplicit');
  const single = found.length === 1 ? found[0] : null;

  const paste = async () => {
    try {
      const v = await navigator.clipboard.readText();
      if (v) setText(v);
    } catch {
      toast({ text: t('form.noPaste'), tone: 'warn' });
    }
  };
  const form = useForm([open], () => [
    need(!text.trim(), 'text', t('form.needAddress')),
    // The text is there but nothing in it can be added: the card under it says what it is.
    need(text.trim() && !fresh.length, 'text', t(addable.length ? 'dwa.already' : 'dwa.cantAdd')),
    need(needNear && !nearOk, 'near', t('form.needNear')),
  ]);
  const add = form.save(async () => {
    const list = fresh.map((r) => sourceFrom(r, fresh.length === 1 ? label : undefined));
    await db.wallets.update(w.id, { sources: [...(w.sources ?? []), ...list] });
    onAdded();
  });
  // If the secret was pasted, clear it from the field right away (it is never stored).
  useEffect(() => {
    if (secret) setText('');
  }, [secret]);
  const [secretShown, setSecretShown] = useState<Recognition | null>(null);
  useEffect(() => {
    if (secret) setSecretShown(secret);
    else if (text) setSecretShown(null);
  }, [secret, text]);

  const manualFor = (r: Recognition) =>
    onManual({
      asset: r.kind === 'invoice' ? 'btc' : netById(r.nets[0])?.coin,
      net: r.nets[0] && r.nets[0] !== 'other' ? r.nets[0] : undefined,
      note: r.kind === 'invoice' ? undefined : r.value,
    });

  const card = (r: Recognition, i: number) => {
    if (r.kind === 'address' || r.kind === 'xpub' || r.kind === 'name') {
      const dup = existing.has(r.value.toLowerCase());
      return (
        <div key={i} className="recog is-ok">
          <b>{describe(r.what, r.nets, r.extra, t, lang)}</b>
          <code className="addr" dir="ltr">{short(r.value)}</code>
          {dup ? (
            <small className="is-warn-text">{t('dwa.already')}</small>
          ) : (
            <small>{t('dwa.checks')}: {netsText(r.nets, t, lang)}</small>
          )}
          {r.kind === 'xpub' && <small className="muted">{t('dwa.xpubNote')}</small>}
          {r.what === 'xrpX' && r.extra && <small className="is-warn-text">{t('dwa.tagNote')}</small>}
        </div>
      );
    }
    if (r.kind === 'typo' || r.kind === 'testnet') {
      return (
        <div key={i} className="recog is-warn">
          <AlertTriangle size={18} />
          <span>{r.kind === 'testnet' ? t('dwa.testnet') : r.what === 'evmChecksum' ? t('dwa.evmChecksum') : t('dwa.typo')}</span>
        </div>
      );
    }
    if (MANUAL_KINDS.has(r.kind)) {
      const note = r.kind === 'private' ? t('dwa.privateNote') : r.kind === 'invoice' ? t('dwa.lightning') : r.kind === 'manual' ? t('dwa.manualNote') : t('dwa.unknownNote');
      return (
        <div key={i} className="recog is-manual">
          {r.kind !== 'unknown' && r.kind !== 'invoice' && <b>{describe(r.what, r.nets, r.extra, t, lang)}</b>}
          <span>{note}</span>
          <button type="button" className="chip" onClick={() => manualFor(r)}>
            <Pencil size={16} /> {t('dwa.manualTitle')}
          </button>
        </div>
      );
    }
    return null;
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('dwa.title')}
      form={form}
      footer={
        <button type="button" className="btn-primary is-block" onClick={add}>
          {fresh.length > 1 ? `${t('dwa.buttonMany')} (${localDigits(String(fresh.length), lang)})` : t('dwa.button')}
        </button>
      }
    >
      <label className="field">
        <span className="field-label">{t('dwa.field')}</span>
        <textarea
          className="input addr-input"
          dir="ltr"
          rows={2}
          value={text}
          placeholder={t('dwa.ph')}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
        />
        <FieldError text={form.err('text')} />
      </label>
      <div className="row-actions is-tight">
        {!!navigator.clipboard?.readText && (
          <button type="button" className="chip" onClick={paste}><ClipboardPaste size={16} /> {t('dwa.paste')}</button>
        )}
        {qrSupported() && (
          <button type="button" className="chip" onClick={() => setScanning(true)}><QrCode size={16} /> {t('dwa.scan')}</button>
        )}
      </div>
      {scanning && <QrScanner onResult={(v) => { setScanning(false); setText(v); }} onClose={() => setScanning(false)} />}

      {secretShown && (
        <div className="recog is-danger" role="alert">
          <ShieldAlert size={20} />
          <span>
            <b>{t('dwa.secretTitle')}</b>
            <br />
            {secretShown.what === 'seed' ? t('dwa.seed') : t('dwa.privateKey')}
            <br />
            {t('dwa.secretHow')}
          </span>
        </div>
      )}
      {found.length > 1 && <p className="hint">{t('dwa.multiNote')}</p>}
      {!secret && found.map(card)}
      {needNear && (
        <label className="check-row">
          <input type="checkbox" checked={nearOk} onChange={(e) => setNearOk(e.target.checked)} />
          <span>{t('dwa.nearConfirm')}</span>
        </label>
      )}
      <FieldError text={form.err('near')} />
      {single && fresh.length === 1 && (
        <label className="field">
          <span className="field-label">{t('dw.label')}</span>
          <input className="input" value={label} placeholder={t('dw.labelPh')} onChange={(e) => setLabel(e.target.value)} />
        </label>
      )}

      <div className="dw-alt">
        <button type="button" className="link-btn" onClick={() => onManual({})}><Pencil size={16} /> {t('dw.addManual')}</button>
        <button type="button" className="link-btn" onClick={onToken}><Plus size={16} /> {t('dw.addToken')}</button>
      </div>
      <p className="hint">{t('dw.readOnly')}</p>
    </Sheet>
  );
}

// =====================================================================================
// Coins typed by hand
// =====================================================================================
function ManualSheet({ w, state, onClose }: { w: Wallet; state: { holding?: Holding; asset?: string; net?: string; note?: string } | null; onClose: () => void }) {
  const { t } = useSettings();
  const toast = useToast();
  const [asset, setAsset] = useState(''); // nothing chosen by default (Ali, 0.10.4)
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!state) return;
    setAsset(state.holding?.asset ?? state.asset ?? '');
    setAmount(state.holding?.amount ?? '');
    setNote(state.holding?.note ?? state.note ?? '');
  }, [state]);
  const value = parseDecimal(amount);
  const editing = state?.holding;
  const form = useForm([state], () => [need(!asset, 'coin', t('coin.needCoin')), need(!(value > 0), 'amount', t('as.needQty'))]);
  const save = form.save(async () => {
    const list = w.holdings ?? [];
    const holdings = editing
      ? list.map((h) => (h.id === editing.id ? { ...h, asset, amount: String(value), note: note.trim() || undefined } : h))
      : [...list, newHolding(asset, String(value), state?.net, note.trim() || undefined)];
    await db.wallets.update(w.id, { holdings });
    onClose();
    refreshPrices(true);
  });
  const remove = async () => {
    if (!editing) return;
    await db.wallets.update(w.id, { holdings: (w.holdings ?? []).filter((h) => h.id !== editing.id) });
    toast(t('dw.removed'));
    onClose();
  };
  return (
    <Sheet
      open={!!state}
      onClose={onClose}
      title={editing ? t('dw.editAmount') : t('dwa.manualTitle')}
      form={form}
      footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}
    >
      <CoinPicker coinsOnly={w.type === 'exchange'} value={asset} onChange={setAsset} error={form.err('coin')} />
      <label className="field">
        <span className="field-label">{t('dwa.amount')}</span>
        <input className="input num-input" dir="ltr" inputMode="decimal" value={amount} placeholder="0.0" onChange={(e) => setAmount(e.target.value)} />
        <FieldError text={form.err('amount')} />
      </label>
      <label className="field">
        <span className="field-label">{t('dwa.note')}</span>
        <input className="input" dir="auto" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {editing && (
        <button type="button" className="btn-ghost is-danger" onClick={remove}><Trash2 size={18} /> {t('delete')}</button>
      )}
    </Sheet>
  );
}

// =====================================================================================
// A token added by its contract
// =====================================================================================
function TokenSheet({ w, open, onClose, onAdded }: { w: Wallet; open: boolean; onClose: () => void; onAdded: () => void }) {
  const { t, lang } = useSettings();
  const [net, setNet] = useState('eth');
  const [contract, setContract] = useState('');
  const [info, setInfo] = useState<{ sym: string; dec: number; name?: string; t22?: boolean } | null | 'none'>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setContract('');
      setInfo(null);
    }
  }, [open]);
  useEffect(() => setInfo(null), [net, contract]);
  const nets = ['sol', ...EVM_NETS.map((n) => n.id)];
  const c = contract.trim();
  const valid = net === 'sol' ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(c) : /^0x[0-9a-fA-F]{40}$/.test(c);
  const form = useForm([open, net], () => [need(!c, 'contract', t('form.needContract')), need(c && !valid, 'contract', t('form.badContract'))]);
  const check = form.save(async () => {
    setBusy(true);
    try {
      if (net === 'sol') {
        const m = await solMintInfo(c);
        setInfo(m ? { sym: c.slice(0, 4).toUpperCase(), dec: m.dec, t22: m.t22 } : 'none');
      } else {
        const m = await evmTokenInfo(net, c);
        setInfo(m ?? 'none');
      }
    } catch {
      form.show('contract', t('form.netOff'));
    } finally {
      setBusy(false);
    }
  });
  const add = async () => {
    if (!info || info === 'none') return;
    const list = (w.customTokens ?? []).filter((x) => !(x.net === net && x.contract.toLowerCase() === c.toLowerCase()));
    await db.wallets.update(w.id, { customTokens: [...list, { net, contract: c, sym: info.sym, dec: info.dec, name: info.name, t22: info.t22 }] });
    onAdded();
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('tok.title')}
      form={form}
      footer={
        info && info !== 'none' ? (
          <button type="button" className="btn-primary is-block" onClick={add}>{t('dwa.button')}</button>
        ) : (
          <button type="button" className="btn-primary is-block" disabled={busy} onClick={check}>{busy ? '…' : t('tok.check')}</button>
        )
      }
    >
      <div className="field">
        <span className="field-label">{t('tok.net')}</span>
        <PickField label={t('tok.net')} placeholder={t('tok.net')} value={net} onChange={setNet} options={nets.map((n) => ({ id: n, name: netName(n, lang) }))} />
      </div>
      <label className="field">
        <span className="field-label">{t('tok.contract')}</span>
        <input className="input addr-input" dir="ltr" value={contract} spellCheck={false} autoCapitalize="off" onChange={(e) => { setContract(e.target.value); form.clear(); }} />
        <FieldError text={form.err('contract') ?? (info === 'none' ? t('tok.notFound') : undefined)} />
      </label>
      {info && info !== 'none' && (
        <div className="recog is-ok">
          <b>{t('tok.found')}: {info.name ? `${info.name} ` : ''}({info.sym})</b>
          {net === 'sol' && (
            <label className="field">
              <span className="field-label">{lang === 'fa' ? 'نماد' : 'Symbol'}</span>
              <input className="input" dir="ltr" value={info.sym} onChange={(e) => setInfo({ ...info, sym: e.target.value.toUpperCase().slice(0, 12) || '?' })} />
            </label>
          )}
        </div>
      )}
    </Sheet>
  );
}

// =====================================================================================
// One asset: where it is, and its price
// =====================================================================================
function AssetSheet({
  w, line, onClose, show, onPrice, onEditHolding, onHide, entries, onTrade, onMove, onCoin,
}: {
  w: Wallet;
  line?: AssetLine;
  onClose: () => void;
  show: (rials: number) => string;
  onPrice: (coin: string) => void;
  onEditHolding: (h: Holding) => void;
  onHide: (coin: string) => void;
  entries: Entry[];
  onTrade: (mode: 'buy' | 'sell', coin: string) => void;
  onMove: (coin: string) => void;
  onCoin: (coin: string) => void;
}) {
  const { t, lang, unit, hideBalances } = useSettings();
  const prices = usePrices();
  const toast = useToast();
  const wallets = useWallets();
  const row = useMemo(() => (line && !line.unknown ? coinRows(wallets, entries, accountTotals(entries), prices, lang).find((r) => r.key === line.coin) : undefined), [line, wallets, entries, prices, lang]);
  if (!line) return null;
  const pr = unitPrice(line.coin, prices);
  const srcName = (id: string) => {
    const s = w.sources?.find((x) => x.id === id);
    return s ? s.label || short(s.value) : '';
  };
  const priceSrc = pr.manual ? t('dw.src.manual') : pr.src ? t(`dw.src.${pr.src}` as Key) : '';
  return (
    <Sheet open onClose={onClose} title={`${line.name} (${line.sym})`}>
      <p className="balance-value num-mixed">{line.rials === undefined ? t('dw.noPrice') : hideBalances ? HIDDEN : show(line.rials)}</p>
      <p className="num" dir="ltr">{hideBalances ? HIDDEN : formatAmount(line.amount, lang)} {line.sym}</p>
      {!line.unknown && (
        <div className="price-row">
          <span className="muted small">{t('dw.unitPrice')}</span>
          <span className="num-mixed">{pr.rials ? `${formatMoney(pr.rials, unit, lang)} ${unitLabel(unit, lang)}` : '—'}</span>
          {!!pr.change24 && <small className={pr.change24 > 0 ? 'is-in' : 'is-out'}>{changeText(pr.change24, lang)}</small>}
          {priceSrc && <small className="muted">{priceSrc}</small>}
          <button type="button" className="chip" onClick={() => { onClose(); onPrice(line.coin); }}><Pencil size={14} /> {pr.rials ? t('dw.setPrice') : t('dw.setPrice')}</button>
        </div>
      )}
      {!line.unknown && (
        <>
          {row && row.gain !== 0 && !hideBalances && (
            <p className={'small ' + (row.gain > 0 ? 'is-in' : 'is-out')}>{t(row.gain > 0 ? 'as.profit' : 'as.loss')}: <b className="num">{formatMoney(Math.abs(row.gain), unit, lang)}</b> {unitLabel(unit, lang)}</p>
          )}
          <div className="row-actions is-tight coin-acts">
            <button type="button" className="chip" onClick={() => onTrade('buy', line.coin)}><Plus size={16} /> {t('coin.buyShort')}</button>
            <button type="button" className="chip" onClick={() => onTrade('sell', line.coin)}><Minus size={16} /> {t('coin.sellShort')}</button>
            <button type="button" className="chip" onClick={() => onMove(line.coin)}><ArrowLeftRight size={16} /> {t('coin.move')}</button>
            <button type="button" className="chip" onClick={() => onCoin(line.coin)}><ChartLine size={16} /> {t('coin.page')}</button>
          </div>
        </>
      )}
      <h3 className="small muted">{t('dw.perNetwork')}</h3>
      <ul className="holdings">
        {line.parts.map((part, i) => {
          const manualId = part.src.startsWith('manual:') ? part.src.slice(7) : null;
          const h = manualId ? w.holdings?.find((x) => x.id === manualId) : undefined;
          return (
            <li key={part.src + (part.net ?? '') + i} className="holding">
              <span className="holding-main">
                <b className="num" dir="ltr">{hideBalances ? HIDDEN : formatAmount(part.amount, lang)} {part.sym}</b>
                <small>
                  {part.net ? netName(part.net, lang) : ''}
                  {part.staked ? ` · ${t('dw.staked')}` : ''}
                  {part.src === 'trades' ? t('coin.traded') : manualId ? `${part.net ? ' · ' : ''}${t(h?.move ? 'coin.moved' : 'dw.manualEntry')}${h?.note ? ` · ${short(h.note)}` : ''}` : ` · ${srcName(part.src)}`}
                </small>
              </span>
              {h?.move && (
                <button type="button" className="icon-btn is-quiet" onClick={async () => { await undoMove(h.move!); toast(t('coin.moveUndone')); }} aria-label={t('coin.moveUndo')} title={t('coin.moveUndo')}><Trash2 size={16} /></button>
              )}
              {h && !h.move && (
                <button type="button" className="icon-btn is-quiet" onClick={() => onEditHolding(h)} aria-label={t('dw.editAmount')} title={t('dw.editAmount')}><Pencil size={16} /></button>
              )}
            </li>
          );
        })}
      </ul>
      {line.unknown && (
        <>
          <button type="button" className="chip" onClick={() => onHide(line.coin)}><Ban size={16} /> {t('dw.hide')}</button>
        </>
      )}
    </Sheet>
  );
}

// =====================================================================================
// Coins sent from this wallet to another of the user's (0.13.0)
// =====================================================================================
function MoveSheet({ w, coin, have, entries, onClose }: { w: Wallet; coin: string | null; have: number; entries: Entry[]; onClose: () => void }) {
  const { t } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const [qty, setQty] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    setQty('');
    setTo('');
  }, [coin]);
  const q = parseDecimal(qty);
  const fromMode = coin ? placeMode(w, coin, entries) : 'hand';
  const form = useForm([coin], () => [
    need(!to, 'to', t('coin.needTo')),
    need(!(q > 0), 'qty', t('as.needQty')),
    need(fromMode === 'hand' && q > have + 1e-9, 'qty', t('coin.moveTooMuch')),
  ]);
  if (!coin) return null;
  const save = form.save(async () => {
    const dest = wallets.find((x) => x.id === to)!;
    const move = await moveCoins({ key: coin, qty: q, from: w, to: dest, fromMode, toMode: placeMode(dest, coin, entries) });
    onClose();
    toast({ text: t('coin.moveDone'), action: { label: t('undo'), run: () => undoMove(move) } });
  });
  return (
    <Sheet open onClose={onClose} title={`${t('coin.moveTitle')} · ${coinSym(coin)}`} form={form} footer={<button type="button" className="btn-primary is-block" onClick={save}>{t('save')}</button>}>
      <CoinPlaceField coinKey={coin} side="buy" value={to} onChange={setTo} entries={entries} exclude={w.id} error={form.err('to')} />
      <QtyInput value={qty} onChange={setQty} label={t('as.qty')} unit={`sym:${coinSym(coin)}`} max={fromMode === 'hand' ? have : undefined} error={form.err('qty')} />
    </Sheet>
  );
}

// =====================================================================================
// One address / key
// =====================================================================================
function SourceSheet({ w, src, onClose }: { w: Wallet; src?: CryptoSource; onClose: () => void }) {
  const { t, lang } = useSettings();
  const toast = useToast();
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [src?.id]);
  if (!src) return null;
  const live = w.crypto?.live[src.id] ?? [];
  const checked = w.crypto?.checked[src.id];
  const fails = (w.crypto?.fails ?? []).filter((f) => f.src === src.id);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(src.value);
      toast(t('wallets.copied'));
    } catch {
      toast({ text: t('form.noCopy'), tone: 'warn' });
    }
  };
  const remove = async () => {
    const left = (w.sources ?? []).filter((s) => s.id !== src.id);
    const crypto = w.crypto ? { ...w.crypto, bals: w.crypto.bals.filter((b) => b.src !== src.id), fails: w.crypto.fails.filter((f) => f.src !== src.id) } : undefined;
    await db.wallets.update(w.id, { sources: left, crypto });
    toast(t('dw.removed'));
    onClose();
  };
  const addrFor = (net: string) => src.forNet?.[net] ?? src.resolved ?? src.value;
  return (
    <>
      <Sheet open={!renaming} onClose={onClose} title={src.label || describe(src.what, src.nets, src.extra, t, lang)}>
        <p className="muted small">{describe(src.what, src.nets, src.extra, t, lang)}</p>
        <div className="addr-full">
          <code dir="ltr">{src.value}</code>
          <button type="button" className="icon-btn is-quiet" onClick={copy} aria-label={t('dw.copy')} title={t('dw.copy')}><Copy size={16} /></button>
        </div>
        {src.resolved && <p className="hint" dir="ltr">→ {src.resolved}</p>}
        <p className="small">
          {checked === undefined ? t('dw.notReadYet') : live.length ? `${t('dw.foundOn')}:` : t('dw.notUsed')}
          {checked !== undefined && <span className="muted"> ({localDigits(String(checked), lang)} {t('dw.checkedNets')})</span>}
        </p>
        {live.length > 0 && (
          <ul className="net-links">
            {live.map((n) => {
              const ex = netById(n)?.explorer;
              return (
                <li key={n}>
                  {ex ? (
                    <a href={ex.replace('{a}', encodeURIComponent(addrFor(n)))} target="_blank" rel="noreferrer noopener">{netName(n, lang)} <ExternalLink size={13} /></a>
                  ) : (
                    netName(n, lang)
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {fails.length > 0 && (
          <ul className="fail-list hint is-warn">
            {fails.map((f) => <li key={f.net}>{netName(f.net, lang)}: {t(`fail.${f.kind}` as Key)}</li>)}
          </ul>
        )}
        <div className="row-actions">
          <button type="button" className="chip" onClick={() => setRenaming(true)}><Pencil size={16} /> {t('dw.rename')}</button>
          <button type="button" className="chip is-danger" onClick={() => setConfirm(true)}><Trash2 size={16} /> {t('dw.remove')}</button>
        </div>
        <ConfirmPopup open={confirm} onClose={() => setConfirm(false)} title={t('dw.removeAsk')} text={t('dw.removeNote')} yes={[{ label: t('delete'), run: remove }]} />
      </Sheet>
      <PromptSheet
        open={renaming}
        title={t('dw.rename')}
        label={t('dw.label')}
        initial={src.label ?? ''}
        onClose={() => setRenaming(false)}
        onSubmit={async (v) => {
          await db.wallets.update(w.id, { sources: (w.sources ?? []).map((s) => (s.id === src.id ? { ...s, label: v.trim() || undefined } : s)) });
          setRenaming(false);
        }}
      />
    </>
  );
}

// =====================================================================================
// Price per unit (automatic or typed)
// =====================================================================================
export function PriceSheet({ asset, onClose }: { asset: string | null; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const prices = usePrices();
  if (!asset) return null;
  const current = unitPrice(asset, prices);
  return (
    <PromptSheet
      open
      title={`${t('dw.unitPrice')} · ${coinSym(asset)}`}
      label={`${t('dw.unitPrice')} (${unitLabel(unit, lang)})`}
      initial={current.rials ? String(Math.round(fromRials(current.rials, unit))) : ''}
      onClose={onClose}
      check={(v) => !Number(digitsOnly(v)) && t('form.needPrice')}
      onSubmit={async (v) => {
        await setManualPrice(asset, toRials(Number(digitsOnly(v)), unit));
        onClose();
      }}
      extra={
        current.manual ? (
          <button type="button" className="chip" onClick={async () => { await setManualPrice(asset, undefined); onClose(); }}>{t('dw.priceClear')}</button>
        ) : undefined
      }
    />
  );
}
