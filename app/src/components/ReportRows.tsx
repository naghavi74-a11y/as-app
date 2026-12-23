/**
 * The rows of a report on a phone (0.14.1, Shahab: "they are messy… no horizontal scrolling"). Every report uses the same
 * row: what it is, its one amount at the end, and only what helps under them (a bar, a chip, up to three small values).
 * Rows of one day, or of one kind, come under one heading. A main category opens its sub-categories, a row with more to
 * say opens it, a transaction opens itself. Which column goes where: `Phone` in lib/report/doc.ts + lib/report/screen.ts.
 */
import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cellText, cellTone, jalaliText, type Col, type Row, type Table } from '../lib/report/doc';
import type { TableLook } from '../lib/report/screen';
import { weekdayOf } from '../lib/jalali';
import { localDigits } from '../lib/money';
import { useSettings } from '../lib/settings';
import { sliceColor } from './Charts';

const has = (v: unknown) => v !== undefined && v !== null && v !== '';
const tint = (x?: string) => (x === 'in' ? ' is-in' : x === 'out' ? ' is-out' : '');

/** Rows of one kind next to each other, kinds in the order they first appear. */
function together(rows: Row[], key: string): Row[] {
  const by = new Map<string, Row[]>();
  for (const r of rows) { const k = String(r.cells[key] ?? ''); by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by.values()].flat();
}

export function ReportRows({ tb, rows: given, look, onOpenEntry }: { tb: Table; rows: Row[]; look: TableLook; onOpenEntry?: (id: string) => void }) {
  const { t, lang, unit } = useSettings();
  const [open, setOpen] = useState<Set<number>>(new Set());
  const p = look.phone!;
  const rows = p.group ? together(given, p.group) : given;
  const col = (key?: string) => tb.cols.find((c) => c.key === key);
  const text = (c: Col, r: Row) => {
    const raw = cellText(c.type, r.cells[c.key], unit, lang, c.exact);
    const s = /^\d+\/\d+$/.test(raw) ? localDigits(raw, lang) : raw; // "3/24"
    // A change says its direction with an arrow, not only with a colour.
    return c.type === 'pct' && (c.tone === 'sign' || c.tone === 'signOut' || c.key === 'pct') && typeof r.cells[c.key] === 'number' ? `${Number(r.cells[c.key]) < 0 ? '▼' : '▲'} ${s.replace(/^[-−\u200e]+/, '')}` : s;
  };
  const toggle = (k: number) => setOpen((o) => { const n = new Set(o); if (!n.delete(k)) n.add(k); return n; });

  const mainOf = (r: Row) => p.amounts.map(col).find((c) => !!c && has(r.cells[c.key]))?.key;
  const facts = (keys: string[] | undefined, r: Row, cls = 'rx-facts') => {
    const list = (keys ?? []).map(col).filter((c): c is Col => !!c && has(r.cells[c.key]) && c.key !== mainOf(r));
    return list.length ? <span className={cls}>{list.map((c) => <span key={c.key}><small>{c.label}</small><b className={(c.type === 'text' ? '' : 'num') + tint(cellTone(c, r))}>{text(c, r)}</b></span>)}</span> : null;
  };
  const share = (r: Row): number | undefined => {
    const v = r.cells[p.bar ?? ''];
    if (typeof v === 'number') return v;
    const m = typeof v === 'string' ? v.match(/^(\d+)\/(\d+)$/) : null;
    return m ? Number(m[1]) / Math.max(1, Number(m[2])) : undefined;
  };

  /** One row. `dot` = its place among the main rows, for the colour of the picture above. */
  const body = (r: Row, o: { total?: boolean; dot?: number; arrow?: boolean; isOpen?: boolean }) => {
    const all = p.amounts.map(col).filter((c): c is Col => !!c && has(r.cells[c.key]));
    const shown = o.total ? all.filter((c) => r.cells[c.key] !== 0 || all.length === 1) : all.slice(0, 1);
    const signed = (c: Col) => {
      const tone = cellTone(c, r);
      return !o.total && p.amounts.length > 1 && !p.label && Number(r.cells[c.key]) > 0 ? (tone === 'out' ? '−' : tone === 'in' ? '+' : '') : '';
    };
    const subs = (p.sub ?? []).map((k) => r.cells[k]).filter(has).map(String);
    if (p.time && r.cells[p.time]) subs.unshift(String(r.cells[p.time]));
    const side = col(p.side);
    const of = col(p.of);
    const chip = p.chip && has(r.cells[p.chip]) ? String(r.cells[p.chip]) : '';
    const bar = o.total ? undefined : share(r);
    const over = p.bar && r.tones?.[p.bar] === 'out';
    return (
      <>
        <span className="rx-line">
        {o.dot !== undefined && <i className="rx-dot" style={{ background: sliceColor(o.dot) }} />}
        <span className="rx-main">
          {(has(r.cells[p.title]) || chip) && <b>{String(r.cells[p.title] ?? '')}{chip && <em className={'rx-chip' + tint(r.tones?.[p.chip!])}>{chip}</em>}</b>}
          {subs.length > 0 && <small>{subs.join(' · ')}</small>}
        </span>
        <span className="rx-amt">
          {shown.map((c) => (
            <span key={c.key}>
              <b className={'num' + tint(cellTone(c, r))}>{signed(c)}{text(c, r)}</b>
              {(p.label || (o.total && shown.length > 1)) && <small className="rx-under">{c.label}</small>}
              {tb.cols.filter((u) => u.under === c.key && r.cells[u.key]).map((u) => <small key={u.key} className={'rx-under' + tint(cellTone(u, r))}>{u.label} <span className="num">{text(u, r)}</span></small>)}
            </span>
          ))}
          {of && has(r.cells[of.key]) && <small>{t('viz.of').replace('{x}', text(of, r))}</small>}
          {side && has(r.cells[side.key]) && <small className={tint(cellTone(side, r)).trim()}>{side.type === 'pct' ? '' : `${side.label} `}<span className="num">{text(side, r)}</span></small>}
        </span>
        {o.arrow && <ChevronDown size={18} className={'rx-arrow' + (o.isOpen ? ' is-open' : '')} aria-hidden="true" />}
        </span>
        {bar !== undefined && <span className="rx-bar"><i style={{ width: `${Math.min(100, Math.max(bar > 0 ? 1.5 : 0, bar * 100))}%`, background: over ? 'var(--chart-out)' : o.dot !== undefined ? sliceColor(o.dot) : 'var(--brand)' }} /></span>}
        {!o.total && facts(p.facts, r)}
      </>
    );
  };

  // A journal: each transaction with its lines under it.
  if (p.voucher) {
    const groups: { head: Row; lines: Row[] }[] = [];
    for (const r of rows) (r.level ? groups[groups.length - 1]?.lines.push(r) : groups.push({ head: r, lines: [] }));
    const amount = (r: Row) => p.amounts.map(col).filter((c): c is Col => !!c && has(r.cells[c.key]));
    return (
      <ul className="rx">
        {groups.map((g, k) => {
          const id = g.head.entryId;
          const inner = (
            <>
              <span className="rx-vhead"><small className="num">{cellText('num', g.head.cells.no, unit, lang)}</small><b>{String(g.head.cells[p.title] ?? '')}</b><small className="num">{jalaliText(String(g.head.cells[p.date!]), lang)}</small></span>
              {g.lines.map((l, i) => amount(l).map((c) => (
                <span key={i + c.key} className={'rx-vline' + (c.key === p.amounts[1] ? ' is-credit' : '')}><small>{c.label}</small><span>{String(l.cells[p.title] ?? '')}</span><b className="num">{text(c, l)}</b></span>
              )))}
            </>
          );
          return <li key={k}>{id && onOpenEntry ? <button type="button" className="rx-voucher rx-row" onClick={() => onOpenEntry(id)}>{inner}</button> : <div className="rx-voucher">{inner}</div>}</li>;
        })}
        {tb.total && <li className="rx-total"><div className="rx-row">{body(tb.total, { total: true })}</div></li>}
      </ul>
    );
  }

  const out: ReactNode[] = [];
  // The colour of a row = its place by size, the way the picture above picks its colours.
  const key = tb.pie ?? p.amounts[0];
  const bySize = rows.filter((r) => !r.level && Number(r.cells[key]) > 0).sort((a, b) => Number(b.cells[key]) - Number(a.cells[key]));
  let heading = '';
  rows.forEach((r, k) => {
    if (r.heading) { out.push(<li key={k} className="rx-head">{r.heading}</li>); return; }
    if (look.skipEmpty && !tb.cols.some((c) => c.type === 'money' && c.key !== 'balance' && r.cells[c.key])) return;
    if (r.level && look.fold) return; // Drawn inside its main row.
    const iso = p.date && r.cells[p.date] ? String(r.cells[p.date]) : '';
    const head = iso ? `${weekdayOf(iso, lang)} ${jalaliText(iso, lang)}` : p.group ? String(r.cells[p.group] ?? '') : '';
    if (head && head !== heading) out.push(<li key={'h' + k} className="rx-head">{head}</li>);
    heading = head;
    const coloured = (look.dots || (tb.pie && !look.noPie)) && !r.level;
    const place = coloured ? bySize.indexOf(r) : -1;
    const kids: Row[] = [];
    if (look.fold) for (let i = k + 1; i < rows.length && rows[i].level; i++) kids.push(rows[i]);
    const more = facts(p.more, r, 'rx-more');
    const isOpen = open.has(k);
    const link = r.entryId && onOpenEntry;
    const opens = !link && (kids.length > 0 || !!more);
    const inner = body(r, { dot: place >= 0 ? place : undefined, arrow: opens, isOpen });
    out.push(
      <li key={k} className={(r.bold && !look.fold ? 'is-bold' : '') + (r.level && !look.fold ? ' is-sub' : '')}>
        {link || opens ? <button type="button" className="rx-row" aria-expanded={opens ? isOpen : undefined} onClick={() => (link ? onOpenEntry!(r.entryId!) : toggle(k))}>{inner}</button> : <div className="rx-row">{inner}</div>}
        {opens && isOpen && (
          <div className="rx-inside">
            {more}
            {kids.map((c, i) => <div key={i} className="rx-row is-sub">{body(c, {})}</div>)}
          </div>
        )}
      </li>,
    );
  });
  return (
    <ul className="rx">
      {out}
      {tb.total && <li className="rx-total"><div className="rx-row">{body(tb.total, { total: true })}</div></li>}
    </ul>
  );
}
