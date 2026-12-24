import { FitTable } from './FitTable';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useSettings } from '../lib/settings';
import { unitLabel } from '../lib/format';

/** Width of an element, kept up to date. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function useCompact() {
  const { lang } = useSettings();
  const f = new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 });
  // Whole amounts, like everywhere (0.19.0): only thousands and millions are shortened ("1.2M").
  return (v: number) => f.format(Math.round(v));
}

/** Clean axis ticks from 0 (or a negative minimum) to the maximum. */
function ticks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

/** How wide the numbers beside a chart are: "۳۰۰ میلیون" needs more room than "300M" (Shahab, 22 Dec: they ran into the bars). */
let ruler: CanvasRenderingContext2D | null | undefined;
function labelWidth(texts: string[]): number {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return 48;
  ruler.font = '500 13px Vazirmatn, system-ui, sans-serif';
  return Math.ceil(Math.max(20, ...texts.map((x) => ruler!.measureText(x).width))) + 10;
}

interface Tip {
  x: number;
  y: number;
  body: ReactNode;
}

function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 70), width - 70);
  return (
    <div className="chart-tip" style={{ left, top: Math.max(tip.y - 8, 0) }} role="status">
      {tip.body}
    </div>
  );
}

export interface Series {
  key: string;
  name: string;
  color: string;
}

// In a Persian page SVG text runs from right to left: textAnchor "start" is its RIGHT edge there, "end" its left one.

/**
 * Columns over time (one or two series side by side). In Persian the time axis runs right to left, like the text.
 * Values are already in the display unit.
 */
export function Columns({
  labels,
  series,
  values,
  height = 220,
  reference,
  format,
  onPick,
  ariaLabel,
}: {
  labels: string[];
  series: Series[];
  values: number[][];
  height?: number;
  reference?: { name: string; value: number };
  format: (v: number) => string;
  onPick?: (i: number) => void;
  ariaLabel: string;
}) {
  const { dir } = useSettings();
  const compact = useCompact();
  const [ref, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const [hover, setHover] = useState(-1);
  const max = Math.max(1, ...values.flat(), reference?.value ?? 0);
  const yt = ticks(0, max);
  const pad = { top: 12, bottom: 28, side: labelWidth(yt.map(compact)) };
  const top = yt[yt.length - 1];
  const plotW = Math.max(0, W - pad.side - 8);
  const plotH = height - pad.top - pad.bottom;
  const n = labels.length;
  const band = plotW / Math.max(n, 1);
  const barW = Math.min(24, Math.max(3, (band * 0.7 - (series.length - 1) * 2) / series.length));
  const rtl = dir === 'rtl';
  const axisX = rtl ? W - pad.side : pad.side; // value axis sits on the reading-start side
  const bandX = (i: number) => (rtl ? axisX - (i + 1) * band : axisX + 8 + i * band);
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const showEvery = Math.ceil(n / Math.max(1, Math.floor(plotW / Math.max(24, labelWidth(labels) + 2))));

  const col = (x: number, v: number, color: string, k: string) => {
    if (v <= 0) return null;
    const h = Math.max(1, plotH - (y(v) - pad.top));
    const r = Math.min(4, barW / 2, h);
    const y0 = pad.top + plotH;
    const d = `M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + barW - r} Q${x + barW},${y0 - h} ${x + barW},${y0 - h + r} V${y0} Z`;
    return <path key={k} d={d} fill={color} className="chart-bar" />;
  };

  return (
    <div className="chart" ref={ref} onMouseLeave={() => { setTip(null); setHover(-1); }}>
      {W > 0 && (
        <svg key={JSON.stringify(values)} width={W} height={height} role="img" aria-label={ariaLabel}>
          {yt.map((v) => (
            <g key={v}>
              <line x1={rtl ? 0 : pad.side} x2={rtl ? W - pad.side : W} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={rtl ? W : pad.side - 6} y={y(v) + 4} textAnchor={rtl ? 'start' : 'end'} className="chart-tick">{compact(v)}</text>
            </g>
          ))}
          {labels.map((lab, i) => {
            const x0 = bandX(i);
            const groupW = series.length * barW + (series.length - 1) * 2;
            const start = x0 + (band - groupW) / 2;
            return (
              <g key={i}>
                {hover === i && <rect x={x0} y={pad.top} width={band} height={plotH} className="chart-hover" />}
                {/* Part 7: each column rises in turn (styles.css .chart-bar, --k) */}
                <g style={{ '--k': i } as CSSProperties}>{series.map((s, si) => col(rtl ? start + (series.length - 1 - si) * (barW + 2) : start + si * (barW + 2), values[i][si], s.color, s.key))}</g>
                {i % showEvery === 0 && <text x={x0 + band / 2} y={height - 8} textAnchor="middle" className="chart-tick">{lab}</text>}
                <rect
                  x={x0}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  onMouseMove={(e) => {
                    setHover(i);
                    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setTip({
                      x: e.clientX - box.left,
                      y: Math.min(...values[i].map(y)) ,
                      body: (
                        <>
                          <b>{lab}</b>
                          {series.map((s, si) => (
                            <span key={s.key} className="tip-row"><i style={{ background: s.color }} />{s.name}: <b className="num">{format(values[i][si])}</b></span>
                          ))}
                        </>
                      ),
                    });
                  }}
                  onClick={() => onPick?.(i)}
                  style={{ cursor: onPick ? 'pointer' : 'default' }}
                />
              </g>
            );
          })}
          {reference && reference.value > 0 && (
            <g className="chart-ref">
              <line x1={rtl ? 0 : pad.side} x2={rtl ? W - pad.side : W} y1={y(reference.value)} y2={y(reference.value)} />
              <text x={rtl ? 4 : W - 4} y={y(reference.value) - 5} textAnchor="end">{reference.name} {format(reference.value)}</text>
            </g>
          )}
          <line x1={rtl ? 0 : pad.side} x2={rtl ? W - pad.side : W} y1={pad.top + plotH} y2={pad.top + plotH} className="chart-axis" />
        </svg>
      )}
      <Tooltip tip={tip} width={W} />
      {series.length > 1 && (
        <div className="chart-legend">
          {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.name}</span>)}
        </div>
      )}
    </div>
  );
}

/** One line over time with a soft area wash, end label and crosshair. Handles negative values. */
export function Line({
  labels,
  values,
  color,
  height = 200,
  format,
  ariaLabel,
}: {
  labels: string[];
  values: number[];
  color: string;
  height?: number;
  format: (v: number) => string;
  ariaLabel: string;
}) {
  const { dir } = useSettings();
  const compact = useCompact();
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState(-1);
  const lo = Math.min(0, ...values);
  const hi = Math.max(1, ...values);
  const yt = ticks(lo, hi);
  const pad = { top: 14, bottom: 28, side: labelWidth(yt.map(compact)), end: 12 };
  const ymin = yt[0];
  const ymax = yt[yt.length - 1];
  const plotW = Math.max(0, W - pad.side - pad.end);
  const plotH = height - pad.top - pad.bottom;
  const rtl = dir === 'rtl';
  const n = values.length;
  const x = (i: number) => {
    const t = n > 1 ? i / (n - 1) : 0.5;
    return rtl ? W - pad.side - t * plotW : pad.side + t * plotW;
  };
  const y = (v: number) => pad.top + plotH - ((v - ymin) / (ymax - ymin || 1)) * plotH;
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const area = `${x(0)},${y(Math.max(ymin, 0))} ${pts} ${x(n - 1)},${y(Math.max(ymin, 0))}`;
  const showEvery = Math.ceil(n / Math.max(1, Math.floor(plotW / Math.max(24, labelWidth(labels) + 2))));
  const last = n - 1;

  return (
    <div
      className="chart"
      ref={ref}
      onMouseLeave={() => setHover(-1)}
      onMouseMove={(e) => {
        const box = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        const px = e.clientX - box.left;
        let best = 0;
        for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
        setHover(best);
      }}
    >
      {W > 0 && n > 0 && (
        <svg key={JSON.stringify(values)} width={W} height={height} role="img" aria-label={ariaLabel}>
          {yt.map((v) => (
            <g key={v}>
              <line x1={rtl ? pad.end : pad.side} x2={rtl ? W - pad.side : W - pad.end} y1={y(v)} y2={y(v)} className={v === 0 ? 'chart-axis' : 'chart-grid'} />
              <text x={rtl ? W : pad.side - 6} y={y(v) + 4} textAnchor={rtl ? 'start' : 'end'} className="chart-tick">{compact(v)}</text>
            </g>
          ))}
          <polygon points={area} fill={color} opacity={0.1} className="chart-area" />
          <polyline points={pts} pathLength={1} className="chart-line" fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {labels.map((l, i) => i % showEvery === 0 && <text key={i} x={x(i)} y={height - 8} textAnchor="middle" className="chart-tick">{l}</text>)}
          <circle cx={x(last)} cy={y(values[last])} r={5} fill={color} className="chart-dot" />
          {hover >= 0 && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotH} className="chart-cross" />
              <circle cx={x(hover)} cy={y(values[hover])} r={5} fill={color} className="chart-dot" />
            </g>
          )}
        </svg>
      )}
      {hover >= 0 && (
        <Tooltip tip={{ x: x(hover), y: y(values[hover]), body: <><b>{labels[hover]}</b><span className="tip-row"><b className="num">{format(values[hover])}</b></span></> }} width={W} />
      )}
    </div>
  );
}

/** A share or a change; above ten times it only says "999%+". */
export const pctOf = (v: number, lang: 'fa' | 'en') => new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { style: 'percent', maximumFractionDigits: 0 }).format(Math.min(v, 9.99)) + (v > 9.99 ? '+' : '');

// ---------------- parts of a whole ----------------
/** Six colours told apart by colour-blind people too (tokens.css --c1…--c6), then one grey for all the rest. */
export const SLICES = 6;
export const sliceColor = (i: number) => (i < SLICES ? `var(--c${i + 1})` : 'var(--c-rest)');

export interface Slice { id: string; name: string; amount: number }

/** The largest parts, one colour each, and everything smaller as one grey part. */
function grouped(slices: Slice[], restName: string): Slice[] {
  const sorted = slices.filter((s) => s.amount > 0).sort((a, b) => b.amount - a.amount);
  const rest = sorted.slice(SLICES);
  return rest.length > 1 ? [...sorted.slice(0, SLICES), { id: '', name: restName, amount: rest.reduce((s, x) => s + x.amount, 0) }] : sorted;
}

/**
 * A pie (ring) of the parts of a whole, largest first; the smallest ones become one grey "other" slice. The middle shows
 * the whole, or the slice that is touched. Amounts are in rials; `format` writes them.
 */
export function Donut({ slices, format, label }: { slices: Slice[]; format: (rials: number) => string; label: string }) {
  const { t, lang, unit } = useSettings();
  const compact = useCompact();
  const [on, setOn] = useState(-1);
  const parts = grouped(slices, t('chart.rest'));
  const total = parts.reduce((s, x) => s + x.amount, 0);
  if (!total) return null;
  const R0 = 78;
  const C = 2 * Math.PI * R0;
  const gap = parts.length > 1 ? 3 : 0;
  let from = 0;
  const arcs = parts.map((p, i) => {
    const len = (p.amount / total) * C;
    const a = { p, i, at: from, len: Math.max(1, len - gap) };
    from += len;
    return a;
  });
  const cur = on >= 0 && on < parts.length ? parts[on] : undefined;
  const whole = unit === 'toman' ? total / 10 : total;
  return (
    <div className="donut">
      <svg viewBox="0 0 200 200" role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${pctOf(p.amount / total, lang)}`).join('، ')}`} onMouseLeave={() => setOn(-1)}>
        <g transform="rotate(-90 100 100)">
          {arcs.map((a) => (
            <circle
              key={a.p.id || 'rest'} cx={100} cy={100} r={R0} fill="none" stroke={sliceColor(a.i)} className={'donut-arc' + (on === a.i ? ' is-on' : on >= 0 ? ' is-off' : '')}
              style={{ '--k': a.i } as CSSProperties} strokeDasharray={`${a.len} ${C - a.len}`} strokeDashoffset={-a.at}
              onMouseEnter={() => setOn(a.i)} onClick={() => setOn((x) => (x === a.i ? x : a.i))}
            />
          ))}
        </g>
      </svg>
      <div className="donut-mid" role="status">
        <small>{cur ? cur.name : label}</small>
        <b className="num-mixed">{cur ? pctOf(cur.amount / total, lang) : compact(whole)}</b>
        <small className="num-mixed">{cur ? format(cur.amount) : unitLabel(unit, lang)}</small>
      </div>
    </div>
  );
}

/** The names of a pie's slices: colour, name, share. */
export function DonutLegend({ slices, format }: { slices: Slice[]; format: (rials: number) => string }) {
  const { t, lang } = useSettings();
  const sorted = grouped(slices, t('chart.rest'));
  const total = sorted.reduce((s, x) => s + x.amount, 0) || 1;
  return (
    <ul className="donut-legend">
      {sorted.map((s, i) => (
        <li key={s.id}>
          <i style={{ background: sliceColor(i) }} />
          <span>{s.name}</span>
          <b className="num">{format(s.amount)}</b>
          <small className="num">{pctOf(s.amount / total, lang)}</small>
        </li>
      ))}
    </ul>
  );
}

/** One share of a whole as a small ring. */
export function Ring({ value, color, size = 64 }: { value: number; color: string; size?: number }) {
  const { lang } = useSettings();
  const v = Math.min(1, Math.max(0, value));
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx={32} cy={32} r={27} className="ring-back" />
        <circle cx={32} cy={32} r={27} pathLength={1} stroke={color} strokeDasharray={`${v} 1`} transform="rotate(-90 32 32)" className="ring-part" />
      </svg>
      <b className="num">{pctOf(value, lang)}</b>
    </span>
  );
}

/** Tiny columns without an axis, beside a number: the shape of the last months. The last one stands out. */
export function Spark({ values, color }: { values: number[]; color: string }) {
  const { dir } = useSettings();
  if (values.length < 3) return null;
  const max = Math.max(1, ...values);
  const n = values.length;
  const w = 100 / n;
  return (
    <svg className="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
      {values.map((v, i) => {
        const h = Math.max(1, (Math.max(0, v) / max) * 24);
        return <rect key={i} x={(dir === 'rtl' ? n - 1 - i : i) * w + w * 0.14} y={24 - h} width={w * 0.72} height={h} rx={0.8} fill={color} opacity={i === n - 1 ? 1 : 0.32} />;
      })}
    </svg>
  );
}

/** Ranked list with a thin bar per row: the readable way to show "where money went". */
export function BarList({
  rows,
  color,
  format,
  onPick,
  upIsGood,
}: {
  rows: { id: string; name: string; icon?: ReactNode; amount: number; prev: number }[];
  /** One colour, or one per row (the slices of the pie above). */
  color: string | ((i: number) => string);
  format: (v: number) => string;
  onPick?: (id: string) => void;
  upIsGood: boolean;
}) {
  const { t, lang } = useSettings();
  const total = rows.reduce((s, r) => s + Math.max(0, r.amount), 0) || 1;
  const max = Math.max(1, ...rows.map((r) => r.amount));
  const pct = (v: number) => pctOf(v, lang);
  return (
    <ul className="barlist">
      {rows.map((r, i) => {
        const change = r.prev > 0 ? (r.amount - r.prev) / r.prev : null;
        const good = change !== null && (upIsGood ? change > 0 : change < 0);
        return (
          <li key={r.id}>
            <button type="button" className="barlist-row" onClick={() => onPick?.(r.id)} disabled={!onPick}>
              {r.icon && <span className="cat-icon is-small">{r.icon}</span>}
              <span className="barlist-main">
                <span className="barlist-top">
                  <b>{r.name}</b>
                  <span className="num">{format(r.amount)}</span>
                </span>
                <span className="barlist-track"><span style={{ width: `${Math.max(1.5, (r.amount / max) * 100)}%`, background: typeof color === 'string' ? color : color(i) }} /></span>
                <span className="barlist-meta">
                  <small>{t('rep.share')} {pct(Math.max(0, r.amount) / total)}</small>
                  {change !== null && Math.abs(change) >= 0.005 ? (
                    <small className={good ? 'is-in' : 'is-out'}>{change > 0 ? '▲' : '▼'} {pct(Math.abs(change))}</small>
                  ) : r.prev === 0 && r.amount > 0 ? (
                    <small className="muted">{t('rep.new')}</small>
                  ) : null}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Accessible table view of a chart. */
export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  const { t } = useSettings();
  return (
    <details className="chart-table">
      <summary>{t('rep.table')}</summary>
      <FitTable
        watch={rows}
        rows={() => rows.map((r, i) => ({ key: i, title: r[0], cells: r.slice(1).map((c, j) => ({ label: head[j + 1], value: c, className: 'num' })) }))}
        table={
          <table className="stmt">
            <thead><tr>{head.map((h, i) => <th key={i} className={i ? 'n' : ''}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'n num' : ''}>{c}</td>)}</tr>)}</tbody>
          </table>
        }
      />
    </details>
  );
}
