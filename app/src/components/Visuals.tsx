/**
 * The pictures of the reports (0.14.1, Shahab: "be creative and use whatever type is suitable; add a heat map"): heat maps
 * (calendar, day × hour, names × months), waterfall, treemap, bars around zero, in/out columns, stacked columns, balance
 * bars and a timeline. What each one shows is decided in lib/report/screen.ts.
 *
 * All are drawn with plain boxes, so right-to-left comes by itself and nothing is wider than its card. Each has one line
 * on top that says what is touched (tap, slide a finger over it, or the arrow keys); before that it says the main thing.
 * Colours: spending goes from mint over violet to wine (--hot-*, 0.29.0), other amounts are one hue from light to dark (--heat-*); red / grey / green for loss and profit, and the pie's
 * colours for parts. Amounts are in rials.
 */
import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { finMonthOf, isoToJalali, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO } from '../lib/jalali';
import { localDigits } from '../lib/money';
import { pctText } from '../lib/report/doc';
import type { Day, HeatTone, Visual } from '../lib/report/screen';
import { useSettings } from '../lib/settings';
import { Line, sliceColor, useCompact } from './Charts';
import { formatJalali } from './Inputs';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function useText() {
  const { t, lang, unit } = useSettings();
  const compact = useCompact();
  const money = (r: number) => `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`;
  return {
    t, lang, money,
    full: (r: number) => `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)} ${unitLabel(unit, lang)}`,
    short: (r: number) => compact(unit === 'toman' ? r / 10 : r),
    pct: (v: number) => pctText(v, lang),
    n: (v: number) => localDigits(String(v), lang),
    months: lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN,
  };
}

/** The line above a picture. */
function Say({ name, value, tone }: { name: ReactNode; value?: ReactNode; tone?: 'in' | 'out' }) {
  return <p className="viz-say" role="status"><span>{name}</span>{value !== undefined && <b className={'num-mixed' + (tone ? ` is-${tone}` : '')}>{value}</b>}</p>;
}

/** A picture made of parts [data-i]: touch, slide or arrow keys pick one. `row` = how far up and down arrows go. */
function Board({ n, at, onAt, row = 1, label, className, style, children }: {
  n: number; at: number; onAt: (i: number) => void; row?: number; label: string; className: string; style?: CSSProperties; children: ReactNode;
}) {
  const { dir } = useSettings();
  const pick = (e: PointerEvent) => {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-i]');
    if (el && e.currentTarget.contains(el)) onAt(Number(el.dataset.i));
  };
  const key = (e: KeyboardEvent) => {
    const side = dir === 'rtl' ? -1 : 1;
    const by = e.key === 'ArrowRight' ? side : e.key === 'ArrowLeft' ? -side : e.key === 'ArrowDown' ? row : e.key === 'ArrowUp' ? -row : 0;
    if (!by) return;
    e.preventDefault();
    onAt(Math.min(n - 1, Math.max(0, at < 0 ? 0 : at + by)));
  };
  return (
    <div
      className={'viz ' + className + (at >= 0 ? ' has-pick' : '')} style={style} role="group" aria-label={label} tabIndex={0}
      onPointerDown={pick} onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons) && pick(e)} onKeyDown={key}
    >
      {children}
    </div>
  );
}

// ---------------- heat ----------------
/** Five steps by rank, so one big payment (the rent) doesn't make every other day look empty. 0 = nothing. */
export function heatLevels(values: number[]): (v: number) => number {
  const s = values.filter((v) => v > 0).sort((a, b) => a - b);
  return (v) => {
    if (v <= 0 || !s.length) return 0;
    let below = 0;
    while (below < s.length && s[below] <= v) below++;
    return Math.min(5, Math.max(1, Math.ceil((below / s.length) * 5)));
  };
}

/** `at`: the step of what the line on top says. A budget has its own key: "over" is not a step but a warning. */
function HeatKey({ tone, at = 0 }: { tone: HeatTone; at?: number }) {
  const { t } = useSettings();
  if (tone !== 'use') {
    return (
      <div className={'heat-key heat-' + tone} aria-hidden="true">
        <small>{t('viz.less')}</small>
        <span className="heat-bar">{at > 0 && <b className={'h' + at} style={{ '--at': at } as CSSProperties} />}</span>
        <small>{t('viz.more')}</small>
      </div>
    );
  }
  return (
    <div className={'heat-key heat-' + tone} aria-hidden="true">
      <small>{t('viz.less')}</small>
      {[1, 2, 3, 4, 5].map((l) => <i key={l} className={'h' + l} />)}
      <small>{t('viz.more')}</small>
      <i className="h-over" /><small>{t('viz.over')}</small>
    </div>
  );
}

const WEEK_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
const WEEK_EN = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr'];
const weekCol = (iso: string) => (new Date(iso + 'T12:00:00Z').getUTCDay() + 1) % 7;

/** Money (or entries) by day. One month: a calendar. Longer: a row per month, a column per day. */
export function CalendarHeat({ days, tone, label }: { days: Day[]; tone: HeatTone; label: string }) {
  const { t, lang, full, n, months } = useText();
  const [at, setAt] = useState(-1);
  const level = heatLevels(days.map((d) => d.amount));
  const say = (v: number) => (tone === 'count' ? (v ? t('viz.entries').replace('{n}', n(v)) : t('viz.nothing')) : v ? full(v) : t(tone === 'in' ? 'viz.noneIn' : 'viz.none'));
  const top = days.reduce((a, d) => (d.amount > a.amount ? d : a), days[0]);
  const cur = at >= 0 && at < days.length ? days[at] : undefined;
  const today = todayISO();
  const byMonth = days.length > 32;
  const show = cur ?? top;
  const head = <Say name={<>{!cur && top.amount > 0 && `${t('viz.peak')}: `}{formatJalali(show.date, lang, true)}</>} value={say(show.amount)} tone={tone === 'in' ? 'in' : tone === 'out' && show.amount ? 'out' : undefined} />;
  if (!byMonth) {
    const blank = weekCol(days[0].date);
    return (
      <>
        {head}
        <Board n={days.length} at={at} onAt={setAt} row={7} label={label} className={'heat-cal heat-' + tone}>
          {(lang === 'fa' ? WEEK_FA : WEEK_EN).map((w, i) => <small key={w} className={i === 6 ? 'is-off' : ''}>{w}</small>)}
          {Array.from({ length: blank }, (_, i) => <span key={'b' + i} />)}
          {days.map((d, i) => <i key={d.date} data-i={i} className={'h' + level(d.amount) + (i === at ? ' is-at' : '') + (d.date === today ? ' is-today' : d.date > today ? ' is-next' : '')}>{n(isoToJalali(d.date)[2])}</i>)}
        </Board>
        <HeatKey tone={tone} at={level(show.amount)} />
      </>
    );
  }
  const rows: { m: string; cells: { i: number; v: number }[] }[] = [];
  let last = '';
  days.forEach((d, i) => {
    const [y, m] = finMonthOf(d.date);
    if (`${y}-${m}` !== last) { last = `${y}-${m}`; rows.push({ m: months[m - 1], cells: [] }); }
    rows[rows.length - 1].cells.push({ i, v: d.amount });
  });
  return (
    <>
      {head}
      <Board n={days.length} at={at} onAt={setAt} row={30} label={label} className={'heat-year heat-' + tone}>
        {rows.map((r, k) => (
          <div key={k} className="heat-line">
            <small>{r.m}</small>
            <span>{r.cells.map((c) => <i key={c.i} data-i={c.i} className={'h' + level(c.v) + (c.i === at ? ' is-at' : '')} />)}</span>
          </div>
        ))}
      </Board>
      <HeatKey tone={tone} at={level(show.amount)} />
    </>
  );
}

/** When money is spent: part of the day × day of the week. */
function WeekHeat({ cells, label }: { cells: number[][]; label: string }) {
  const { t, lang, full } = useText();
  const [at, setAt] = useState(-1);
  const flat = cells.flat();
  const level = heatLevels(flat);
  const names = lang === 'fa' ? ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'] : ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const cur = at >= 0 ? at : flat.indexOf(Math.max(...flat));
  return (
    <>
      <Say name={`${names[cur % 7]}، ${t(`viz.part${Math.floor(cur / 7)}` as Key)}`.replace('،', lang === 'fa' ? '،' : ',')} value={flat[cur] ? full(flat[cur]) : t('viz.none')} tone={flat[cur] ? 'out' : undefined} />
      <Board n={35} at={at} onAt={setAt} row={7} label={label} className="heat-week heat-out">
        <span />
        {(lang === 'fa' ? WEEK_FA : WEEK_EN).map((w, i) => <small key={w} className={i === 6 ? 'is-off' : ''}>{w}</small>)}
        {cells.map((row, r) => [
          <small key={'p' + r} className="heat-name">{t(`viz.part${r}` as Key)}</small>,
          ...row.map((v, c) => <i key={r + '-' + c} data-i={r * 7 + c} className={'h' + level(v) + (at === r * 7 + c ? ' is-at' : '')} />),
        ])}
      </Board>
      <HeatKey tone="out" at={level(flat[cur])} />
    </>
  );
}

function MatrixHeat({ v, label }: { v: Extract<Visual, { kind: 'matrix' }>; label: string }) {
  const { full, pct, n, months } = useText();
  const [at, setAt] = useState(-1);
  const flat = v.rows.flatMap((r) => r.values);
  const rank = heatLevels(flat);
  const cls = (x: number) => (v.tone === 'use' ? (x > 1 ? 'h-over' : 'h' + (x <= 0 ? 0 : Math.max(1, Math.ceil(x * 5)))) : 'h' + rank(x));
  const C = v.months.length;
  const cur = at >= 0 && at < flat.length ? at : flat.indexOf(Math.max(...flat));
  const mo = v.months[cur % C];
  return (
    <>
      <Say name={`${v.rows[Math.floor(cur / C)].name} · ${months[mo.m - 1]} ${n(mo.y)}`} value={v.tone === 'use' ? pct(flat[cur]) : full(flat[cur])} tone={v.tone === 'in' ? 'in' : v.tone === 'out' || flat[cur] > 1 ? 'out' : undefined} />
      <Board n={flat.length} at={at} onAt={setAt} row={C} label={label} className={'heat-matrix heat-' + v.tone} style={{ '--n': C } as CSSProperties}>
        <span />
        {v.months.map((m) => <small key={`${m.y}-${m.m}`}>{n(m.m)}</small>)}
        {v.rows.map((r, k) => [
          <small key={'n' + k} className="heat-name">{r.name}</small>,
          ...r.values.map((x, c) => <i key={k + '-' + c} data-i={k * C + c} className={cls(x) + (at === k * C + c ? ' is-at' : '')} />),
        ])}
      </Board>
      <HeatKey tone={v.tone} at={rank(flat[cur])} />
    </>
  );
}

// ---------------- steps and bars ----------------
const at0 = (from: number, size: number, i: number): CSSProperties => ({ insetInlineStart: `${from}%`, width: `${Math.max(0.8, size)}%`, '--k': i }) as CSSProperties;

/** Income builds up, spending takes it down again; the last bar is what is left. */
function Waterfall({ steps, label }: { steps: Extract<Visual, { kind: 'waterfall' }>['steps']; label: string }) {
  const { money } = useText();
  let run = 0;
  const bars = steps.map((s) => {
    const from = s.total ? 0 : run;
    const to = s.total ? s.amount : run + s.amount;
    if (!s.total) run = to;
    return { ...s, lo: Math.min(from, to), hi: Math.max(from, to) };
  });
  const lo = Math.min(0, ...bars.map((b) => b.lo));
  const span = Math.max(1, ...bars.map((b) => b.hi)) - lo;
  return (
    <ul className="viz viz-steps" aria-label={label}>
      {bars.map((b, i) => (
        <li key={i} className={b.total ? 'is-total' : ''}>
          <span>{b.name}</span>
          <b className={'num ' + (b.amount < 0 ? 'is-out' : 'is-in')}>{b.amount < 0 ? '−' : b.total ? '' : '+'}{money(Math.abs(b.amount))}</b>
          <span className="viz-lane"><i className={b.amount < 0 ? 'is-out' : 'is-in'} style={at0(((b.lo - lo) / span) * 100, ((b.hi - b.lo) / span) * 100, i)} /></span>
        </li>
      ))}
    </ul>
  );
}

function Diverge({ items, label }: { items: { name: string; amount: number }[]; label: string }) {
  const { money } = useText();
  const up = Math.max(0, ...items.map((i) => i.amount));
  const down = Math.max(0, ...items.map((i) => -i.amount));
  const span = up + down || 1;
  const zero = (down / span) * 100;
  return (
    <ul className="viz viz-steps is-diverge" aria-label={label} style={{ '--zero': `${zero}%` } as CSSProperties}>
      {items.map((x, i) => {
        const w = (Math.abs(x.amount) / span) * 100;
        return (
          <li key={i}>
            <span>{x.name}</span>
            <b className={'num ' + (x.amount < 0 ? 'is-out' : 'is-in')}>{x.amount < 0 ? '−' : '+'}{money(Math.abs(x.amount))}</b>
            <span className="viz-lane"><i className={x.amount < 0 ? 'is-out' : 'is-in'} style={at0(x.amount < 0 ? zero - w : zero, w, i)} /></span>
          </li>
        );
      })}
    </ul>
  );
}

/** Which labels under columns have room. */
const everyNth = (n: number, fit: number) => Math.max(1, Math.ceil(n / fit));

function Mirror({ v, label }: { v: Extract<Visual, { kind: 'mirror' }>; label: string }) {
  const { full, short } = useText();
  const [at, setAt] = useState(-1);
  const n = v.labels.length;
  const U = Math.max(0, ...v.up);
  const D = Math.max(0, ...v.down);
  const all = U + D || 1;
  const wide = v.short.some((s) => s.length > 3);
  const every = everyNth(n, wide ? 5 : 10);
  return (
    <>
      <p className="viz-say is-two" role="status">
        <span>{at >= 0 ? v.labels[at] : v.labels.length > 1 ? `${v.labels[0]} – ${v.labels[n - 1]}` : v.labels[0]}</span>
        <b className="is-in"><i className="is-in" />{v.names[0]} <span className="num-mixed">{full(at >= 0 ? v.up[at] : sum(v.up))}</span></b>
        <b className="is-out"><i className="is-out" />{v.names[1]} <span className="num-mixed">{full(at >= 0 ? v.down[at] : sum(v.down))}</span></b>
      </p>
      <Board n={n} at={at} onAt={setAt} label={label} className="viz-cols">
        {U > 0 && <small className="viz-max">{short(U)}</small>}
        {v.labels.map((l, i) => (
          <span key={l + i} data-i={i} className={'viz-col' + (i === at ? ' is-at' : '')} style={{ '--k': i } as CSSProperties}>
            <span style={{ flexGrow: U / all }}>{v.up[i] > 0 && <i className="is-in" style={{ height: `${(v.up[i] / U) * 100}%` }} />}</span>
            <span className="is-down" style={{ flexGrow: D / all }}>{v.down[i] > 0 && <i className="is-out" style={{ height: `${(v.down[i] / D) * 100}%` }} />}</span>
          </span>
        ))}
        {D > 0 && <small className="viz-max is-low">{short(D)}</small>}
      </Board>
      <div className="viz-axis" aria-hidden="true">{v.short.map((s, i) => i % every === 0 && <small key={i} style={{ flexGrow: Math.min(every, n - i) }}>{s}</small>)}</div>
    </>
  );
}

function Stack({ v, label }: { v: Extract<Visual, { kind: 'stack' }>; label: string }) {
  const { full, short } = useText();
  const [at, setAt] = useState(-1);
  const n = v.labels.length;
  const max = Math.max(1, ...v.a.map((x, i) => x + v.b[i]));
  const one = (xs: number[]) => (at >= 0 ? xs[at] : sum(xs));
  const marks = [0, Math.floor((n - 1) / 2), n - 1].filter((x, i, l) => l.indexOf(x) === i);
  return (
    <>
      <p className="viz-say is-two" role="status">
        <span>{at >= 0 ? v.labels[at] : `${v.labels[0]} – ${v.labels[n - 1]}`}</span>
        <b><i style={{ background: 'var(--c1)' }} />{v.names[0]} <span className="num-mixed">{full(one(v.a))}</span></b>
        <b><i style={{ background: 'var(--c2)' }} />{v.names[1]} <span className="num-mixed">{full(one(v.b))}</span></b>
      </p>
      <Board n={n} at={at} onAt={setAt} label={label} className="viz-cols is-stack">
        <small className="viz-max">{short(max)}</small>
        {v.labels.map((l, i) => (
          <span key={l} data-i={i} className={'viz-col' + (i === at ? ' is-at' : '') + (v.now >= 0 && i < v.now ? ' is-past' : '')} style={{ '--k': i } as CSSProperties}>
            <span>
              {v.b[i] > 0 && <i style={{ height: `${(v.b[i] / max) * 100}%`, background: 'var(--c2)' }} />}
              {v.a[i] > 0 && <i style={{ height: `${(v.a[i] / max) * 100}%`, background: 'var(--c1)' }} />}
            </span>
          </span>
        ))}
      </Board>
      <div className="viz-ends" aria-hidden="true">{marks.map((m) => <small key={m}>{v.labels[m]}</small>)}</div>
    </>
  );
}

// ---------------- areas ----------------
interface Box { i: number; x: number; y: number; w: number; h: number }
/** Squarified treemap: areas in proportion, as square as they can be. */
export function squarify(values: number[], W: number, H: number): Box[] {
  const total = sum(values) || 1;
  const area = values.map((v) => (v / total) * W * H);
  const out: Box[] = [];
  let x = 0; let y = 0; let w = W; let h = H; let i = 0;
  while (i < area.length) {
    const side = Math.min(w, h);
    let row: number[] = [];
    let worst = Infinity;
    let j = i;
    for (; j < area.length; j++) {
      const next = [...row, area[j]];
      const s = sum(next);
      const bad = Math.max(...next.map((a) => Math.max((side * side * a) / (s * s), (s * s) / (side * side * a))));
      if (bad > worst) break;
      row = next;
      worst = bad;
    }
    const s = sum(row);
    const thick = s / side;
    let off = 0;
    row.forEach((a, k) => {
      const len = a / thick;
      out.push(w >= h ? { i: i + k, x, y: y + off, w: thick, h: len } : { i: i + k, x: x + off, y, w: len, h: thick });
      off += len;
    });
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    i = j;
  }
  return out;
}

function Treemap({ items, label }: { items: Extract<Visual, { kind: 'treemap' }>['items']; label: string }) {
  const { t, full, pct } = useText();
  const [at, setAt] = useState(-1);
  const W = 100;
  const H = 66;
  const boxes = squarify(items.map((i) => i.amount), W, H);
  const total = sum(items.map((i) => i.amount)) || 1;
  const cur = items[at >= 0 && at < items.length ? at : 0];
  const signed = (c: number) => `${c > 0 ? '▲' : c < 0 ? '▼' : ''} ${pct(Math.abs(c))}`;
  // Loss red, profit green, full colour at 30% and more; the middle is grey.
  const tint = (c?: number) => (c === undefined || Math.abs(c) < 0.005 ? undefined : { background: `color-mix(in oklab, var(${c > 0 ? '--chart-in' : '--chart-out'}) ${Math.round(18 + Math.min(1, Math.abs(c) / 0.3) * 34)}%, var(--surface-2))` });
  return (
    <>
      <Say name={cur.name} value={<>{full(cur.amount)}{cur.change !== undefined && <small className={cur.change < 0 ? 'is-out' : 'is-in'}> {signed(cur.change)}</small>}</>} />
      <Board n={items.length} at={at} onAt={setAt} label={label} className="viz-tree">
        {boxes.map((b) => {
          const it = items[b.i];
          const big = b.w > 19 && b.h > 13;
          return (
            <span key={b.i} data-i={b.i} className={'viz-tile' + (at === b.i ? ' is-at' : '')} style={{ insetInlineStart: `${b.x}%`, top: `${(b.y / H) * 100}%`, width: `${b.w}%`, height: `${(b.h / H) * 100}%` }}>
              <span style={tint(it.change)}>
                {big && <b>{it.name}</b>}
                {big && b.h > 19 && <small className="num-mixed">{it.change !== undefined && Math.abs(it.change) >= 0.005 ? signed(it.change) : pct(it.amount / total)}</small>}
              </span>
            </span>
          );
        })}
      </Board>
      {items.some((i) => i.change !== undefined) && (
        <div className="heat-key" aria-hidden="true"><small>{t('viz.loss')}</small>{[-0.3, -0.1, 0, 0.1, 0.3].map((c) => <i key={c} className="h0" style={tint(c)} />)}<small>{t('viz.profit')}</small></div>
      )}
    </>
  );
}

/** Everything owned as one bar; under it, how much of that is owed and how much is really the user's. */
function BalanceBars({ v, label }: { v: Extract<Visual, { kind: 'balance' }>; label: string }) {
  const { t, full, pct } = useText();
  const [at, setAt] = useState(-1);
  const A = sum(v.owned.map((x) => x.amount));
  const L = sum(v.owed.map((x) => x.amount));
  const max = Math.max(A, L, 1);
  const parts = [
    ...v.owned.map((x, i) => ({ name: x.name, amount: x.amount, color: sliceColor(i), of: A })),
    ...v.owed.map((x) => ({ name: x.name, amount: x.amount, color: 'var(--chart-out)', of: A })),
    ...(A > L ? [{ name: t('viz.yours'), amount: A - L, color: 'var(--brand)', of: A }] : []),
  ];
  const cur = at >= 0 ? parts[at] : parts[parts.length - 1];
  const bar = (list: typeof parts, from: number) => (
    <span className="viz-parts">
      {list.map((p, k) => <i key={k} data-i={from + k} className={at === from + k ? 'is-at' : ''} style={{ width: `${(p.amount / max) * 100}%`, background: p.color }} />)}
    </span>
  );
  return (
    <>
      <Say name={cur.name} value={<>{full(cur.amount)}{cur.of > 0 && <small> {pct(cur.amount / cur.of)}</small>}</>} />
      <Board n={parts.length} at={at} onAt={setAt} label={label} className="viz-balance">
        <small>{t('viz.owned')}</small>
        {bar(parts.slice(0, v.owned.length), 0)}
        <small>{t('viz.owed')}</small>
        {bar(parts.slice(v.owned.length), v.owned.length)}
      </Board>
      <div className="chart-legend">
        {L > 0 && <span><i style={{ background: 'var(--chart-out)' }} />{t('rp.liabilities')}</span>}
        {A > L && <span><i style={{ background: 'var(--brand)' }} />{t('viz.yours')}</span>}
      </div>
    </>
  );
}

function Timeline({ v, label }: { v: Extract<Visual, { kind: 'timeline' }>; label: string }) {
  const { t, lang, money } = useText();
  const day = (iso: string) => Date.parse(iso) / 864e5;
  const from = Math.min(...v.items.map((i) => day(i.from)));
  const to = Math.max(...v.items.map((i) => day(i.to)), day(v.today));
  const span = Math.max(1, to - from);
  const x = (iso: string) => ((day(iso) - from) / span) * 100;
  return (
    <>
      <ul className="viz viz-steps is-time" aria-label={label} style={{ '--zero': `${x(v.today)}%` } as CSSProperties}>
        {v.items.map((i, k) => (
          <li key={k}>
            <span>{i.name}</span>
            <b className="num">{i.amount ? money(i.amount) : ''}</b>
            <span className="viz-lane"><i style={{ ...at0(x(i.from), Math.max(2, x(i.to) - x(i.from)), k), background: i.done ? 'var(--c-rest)' : 'var(--c1)' }} /></span>
          </li>
        ))}
      </ul>
      <div className="viz-ends" aria-hidden="true"><small>{formatJalali(v.items.reduce((a, i) => (i.from < a ? i.from : a), v.items[0].from), lang)}</small><small>{day(v.today) >= to ? t('viz.today') : formatJalali(v.items.reduce((a, i) => (i.to > a ? i.to : a), v.items[0].to), lang)}</small></div>
      <div className="chart-legend"><span><i style={{ background: 'var(--c1)' }} />{t('tag.open')}</span><span><i style={{ background: 'var(--c-rest)' }} />{t('tag.done')}</span></div>
    </>
  );
}

export function Picture({ v, label }: { v: Visual; label: string }) {
  const { unit } = useSettings();
  const { full } = useText();
  switch (v.kind) {
    case 'calendar': return <CalendarHeat days={v.days} tone={v.tone} label={label} />;
    case 'week': return <WeekHeat cells={v.cells} label={label} />;
    case 'matrix': return <MatrixHeat v={v} label={label} />;
    case 'waterfall': return <Waterfall steps={v.steps} label={label} />;
    case 'diverge': return <Diverge items={v.items} label={label} />;
    case 'treemap': return <Treemap items={v.items} label={label} />;
    case 'mirror': return <Mirror v={v} label={label} />;
    case 'stack': return <Stack v={v} label={label} />;
    case 'balance': return <BalanceBars v={v} label={label} />;
    case 'timeline': return <Timeline v={v} label={label} />;
    case 'line': {
      const f = unit === 'toman' ? 10 : 1;
      return <Line ariaLabel={label} labels={v.labels} values={v.values.map((x) => x / f)} color="var(--brand)" height={180} format={(x) => full(x * f)} />;
    }
  }
}
