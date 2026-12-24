/**
 * The money of a buy or sale (0.18.0, Shahab): the price of one unit and the total fill in by themselves from today's price
 * and stay changeable; at an exchange or broker the trading fee too. One set of fields for the Investment form, "add an
 * asset" and the asset rows of a combined transaction. The numbers come from `tradePlan()` (lib/trade.ts), never from here.
 */
import { useId, useState } from 'react';
import type { Wallet } from '../lib/db';
import { unitOne } from '../lib/assets';
import { formatMoney, formatUnitPrice, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { digitsOnly, formatNumber, fromRials, localDigits, parseDecimal, whole as wholePart } from '../lib/money';
import { useSettings } from '../lib/settings';
import { tradePlan, type TradeAt, type TradePlan, type TradeSum } from '../lib/trade';
import { STOCK_KINDS, type TradeKind } from '../lib/trade-fees';
import { FieldError } from './Form';
import { AmountInput, ZerosButton } from './Inputs';
import { PickField } from './PickField';

/** An amount in a box, grouped by thousands while it is typed. `value` 0 = empty. `text`: how a number not typed here looks. `whole`: no decimals (all but the price of one unit). */
export function NumBox({ value, onChange, label, unit, text, error, whole: only }: { value: number; onChange: (v: number) => void; label: string; unit: string; text?: string; error?: string; whole?: boolean }) {
  const { lang } = useSettings();
  const id = useId();
  const [typed, setTyped] = useState('');
  const mark = lang === 'fa' ? '٫' : '.';
  const mine = typed !== '' && parseDecimal(typed) === value;
  const [whole, part] = typed.split('.');
  const shown = mine ? formatNumber(Number(whole || 0), lang) + (part === undefined ? '' : mark + localDigits(part, lang)) : value ? text ?? formatNumber(value, lang, 8) : '';
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <span className="qty-row">
        <span className="money-box">
        <input id={id} className="input num-input" inputMode={only ? 'numeric' : 'decimal'} autoComplete="off" value={shown} placeholder={localDigits('0', lang)}
          onChange={(e) => {
            // A decimal point is '.' or '٫'; ',' and '٬' only group the thousands.
            const [a, ...rest] = e.target.value.replace(/[٬,]/g, '').split(/[.٫]/);
            const next = digitsOnly(a).slice(0, 15) + (rest.length && !only ? '.' + digitsOnly(rest.join('')).slice(0, 8) : '');
            setTyped(next);
            onChange(parseDecimal(next));
          }} />
        <ZerosButton value={value} onChange={onChange} />
        </span>
        <span className="muted">{unit}</span>
      </span>
      <FieldError text={error} />
    </div>
  );
}

/** Price of one unit and the total under it. */
export function PriceFields({ sum, setSum, plan, q, live, unitKey, side, label, priceLabel, error }: {
  sum: TradeSum;
  setSum: (s: TradeSum) => void;
  plan: TradePlan;
  q: number;
  /** Today's price in rials per unit (0 = unknown). */
  live: number;
  unitKey: string;
  side: 'buy' | 'sell';
  /** Another name for the total (what something owned before cost). */
  label?: string;
  priceLabel?: string;
  error?: string;
}) {
  const { t, lang, unit } = useSettings();
  const p1 = fromRials(plan.price, unit);
  const priceText = formatUnitPrice(plan.price, unit, lang);
  const total = label ?? t(plan.hasFee ? 'tr.total' : side === 'buy' ? 'as.paid' : 'as.received');
  return (
    <>
      <NumBox
        label={priceLabel ?? t('tr.price').replace('{u}', unitOne(unitKey, t, lang))} unit={unitLabel(unit, lang)}
        value={p1} text={priceText}
        onChange={(price) => setSum({ ...sum, by: 'price', price, total: 0 })}
      />
      <div className="field">
        <span className="field-label">{total}</span>
        <AmountInput value={fromRials(plan.gross, unit)} onChange={(v) => setSum({ ...sum, by: 'total', price: 0, total: v })} tone={side === 'buy' ? 'transfer' : 'income'} label={total} big={false} error={error} />
        {sum.by !== 'live' && live > 0 && q > 0 && Math.round(live * q) !== plan.gross && (
          <button type="button" className="link-btn" onClick={() => setSum({ ...sum, by: 'live', price: 0, total: 0 })}>{t('as.useLive').replace('{v}', formatMoney(Math.round(live * q), unit, lang))}</button>
        )}
      </div>
    </>
  );
}

/** The broker's or exchange's fee: worked out, changeable, and what the account really gives or gets. */
export function TradeFeeField({ sum, setSum, plan, at, q, live, error }: { sum: TradeSum; setSum: (s: TradeSum) => void; plan: TradePlan; at: TradeAt; q: number; live: number; error?: string }) {
  const { t, lang, unit } = useSettings();
  if (!plan.hasFee) return null;
  const usual = tradePlan({ ...sum, fee: undefined }, q, live, unit, at).fee;
  const u = unitLabel(unit, lang);
  const n = (rials: number) => formatNumber(wholePart(fromRials(rials, unit)), lang);
  const rate = plan.rate === undefined ? '' : ` (${formatNumber(plan.rate, lang, 5)}${lang === 'fa' ? '٪' : '%'})`;
  const buy = at.side === 'buy';
  return (
    <div className="field fee-field">
      {plan.kind !== 'coin' && (
        <div className="field">
          <span className="field-label">{t('tr.kind')}</span>
          <PickField label={t('tr.kind')} placeholder={t('cmb.pick')} value={plan.kind} onChange={(k) => setSum({ ...sum, kind: k as TradeKind, fee: undefined })} options={STOCK_KINDS.map((k) => ({ id: k, name: t(`tr.k.${k}` as Key) }))} />
        </div>
      )}
      <NumBox label={t('tr.fee') + rate} unit={u} value={fromRials(plan.fee, unit)} text={n(plan.fee)} whole onChange={(fee) => setSum({ ...sum, fee })} error={error} />
      {sum.fee !== undefined && plan.gross > 0 && plan.fee !== usual && (
        <button type="button" className="link-btn is-tiny fee-default" onClick={() => setSum({ ...sum, fee: undefined })}>{t('tr.auto').replace('{v}', `${n(usual)} ${u}`)}</button>
      )}
      {plan.gross > 0 && (
        <dl className="fee-sum">
          <div><dt>{t('tr.total')}</dt><dd className="num">{n(plan.gross)}</dd></div>
          <div><dt>{t('tr.fee')}</dt><dd className="num is-out">{n(plan.fee)}</dd></div>
          <div className="is-total"><dt>{t(buy ? 'tr.leaves' : 'tr.comes')}</dt><dd><span className="num">{n(plan.net)}</span> <small>{u}</small></dd></div>
        </dl>
      )}
    </div>
  );
}

/** Under an exchange or broker that is paid from: a warning when the buy needs more cash than is there. Never blocks. */
export function CashLeft({ wallet, cash, needs }: { wallet?: Wallet; cash: number; needs: number }) {
  const { t, lang, unit, hideBalances } = useSettings();
  if (!wallet || needs <= cash) return null;
  return <p className="hint is-warn">{t('ven.lowCash').replace('{v}', hideBalances ? '•••' : `${cash < 0 ? '−' : ''}${formatMoney(cash, unit, lang)} ${unitLabel(unit, lang)}`)}</p>;
}
