/** CSV (UTF-8 with BOM so Excel shows Persian correctly). Money in the chosen unit, plain numbers. */
import { jalaliText, moneyValue, type Cell, type Col, type ReportDoc } from '../report/doc';
import type { Unit } from '../settings';

const latin = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
const q = (v: string | number | null | undefined) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const num = (n: number) => String(Math.round(n * 100) / 100);

export function docToCsv(doc: ReportDoc, unit: Unit, unitLine: string): Blob {
  const out: string[] = [];
  const line = (cells: (string | number | null | undefined)[]) => out.push(cells.map(q).join(','));
  const val = (c: Col, v: Cell) => {
    if (v === null || v === undefined || v === '') return '';
    if (c.type === 'money' && typeof v === 'number') return num(Math.round(moneyValue(v, unit)));
    if ((c.type === 'num' || c.type === 'pct') && typeof v === 'number') return num(v);
    if (c.type === 'date' && typeof v === 'string') return latin(jalaliText(v, 'en'));
    return String(v);
  };
  line([doc.title]);
  line([doc.subtitle]);
  line([unitLine]);
  out.push('');
  for (const s of doc.summary) line([s.label, s.type === 'money' ? num(Math.round(moneyValue(s.value, unit))) : num(s.value), s.note ?? '']);
  if (doc.summary.length) out.push('');
  for (const t of doc.tables) {
    if (t.title) line([t.title]);
    line(t.cols.map((c) => c.label));
    for (const r of t.rows) {
      if (r.heading) line([r.heading]);
      else line(t.cols.map((c, i) => (i === 0 && r.level ? '  '.repeat(r.level) : '') + val(c, r.cells[c.key])));
    }
    if (t.total) line(t.cols.map((c) => val(c, t.total!.cells[c.key])));
    out.push('');
  }
  for (const n of doc.notes) line([n]);
  return new Blob(['﻿' + out.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}
