/**
 * A report as data: the screen, the PDF, the image, Excel and CSV are all drawn from the same document.
 * Money is kept in rials (converted to Toman/Rial only when shown or exported), dates as Gregorian ISO
 * (shown in Jalali), so every output agrees.
 */
import { isoToJalali } from '../jalali';
import { exactMoney, formatMoney, unitLabel } from '../format';
import { formatNumber, fromRials, localDigits } from '../money';
import type { Lang } from '../i18n';
import type { Unit } from '../settings';

export type CellType = 'text' | 'money' | 'date' | 'num' | 'pct';
/** in = green (money in / owed to you), out = red (spent / you owe), move = neutral. */
export type Tone = 'in' | 'out' | 'move';
export type Cell = string | number | null | undefined;

export interface Col {
  key: string;
  label: string;
  type: CellType;
  /**
   * Colour for the whole column. 'sign' = green when positive, red when negative; 'signOut' = the reverse
   * (e.g. a rise in spending); 'neg' = red only when negative (balances).
   */
  tone?: Tone | 'sign' | 'signOut' | 'neg';
  /** The column that takes the remaining width (descriptions). */
  wide?: boolean;
  /**
   * On screen, show this column as a small line under another column's value (0.10.1: the bank fee under the amount)
   * instead of a column of its own. Exports keep it as a normal column.
   */
  under?: string;
  /** Money agreed to the rial (instalments, payments): never rounded to a toman (0.14.1). */
  exact?: boolean;
}
export interface Row {
  cells: Record<string, Cell>;
  /** Indent (sub-categories, journal lines). */
  level?: number;
  bold?: boolean;
  /** Colour per cell (overrides the column's). */
  tones?: Record<string, Tone | undefined>;
  /** Tapping the row opens this entry. */
  entryId?: string;
  /** A section heading row (spans the table). */
  heading?: string;
}
export interface Table {
  title?: string;
  /** On screen, a pie of this money column above the table, one slice per main row (0.13.1, Shahab: go graphical). */
  pie?: string;
  /** On screen, columns above the table: the text column under them and up to two money columns (in, out). */
  columns?: { label: string; in: string; out: string };
  cols: Col[];
  rows: Row[];
  total?: Row;
  /** Text when there are no rows. */
  empty?: string;
  /**
   * Phone view (0.10.1, a tester: short, bank-style statements with no sideways scrolling): which columns make a row
   * of the short list. Tapping a row opens the transaction for the rest. Exports always use the full table.
   */
  mobile?: Phone;
}
/** Which columns make one row on a phone (keys of `cols`). */
export interface Phone {
  /** Rows of the same day come under one heading. */
  date?: string;
  time?: string;
  title: string;
  sub?: string[];
  /** The first of these with a value is the row's amount; a total row shows them all. */
  amounts: string[];
  /** Say the amount's column name too (debit or credit). */
  label?: boolean;
  /** Small, under the amount. */
  side?: string;
  /** The amount's limit: "of 5,000,000". */
  of?: string;
  /** A share (0 to 1, or "3/12") drawn as a bar. */
  bar?: string;
  /** A short state, as a chip. */
  chip?: string;
  /** Up to three more values on one line. */
  facts?: string[];
  /** Shown when the row is tapped. */
  more?: string[];
  /** Rows with the same value in this column come under one heading. */
  group?: string;
  /** A journal: a main row with its debit and credit lines. */
  voucher?: boolean;
}
export interface SummaryItem {
  label: string;
  value: number;
  type: 'money' | 'num' | 'pct' | 'date';
  tone?: Tone;
  exact?: boolean;
  /** Smaller text under the value. */
  note?: string;
}
export interface ReportDoc {
  /** Short English slug, for file names. */
  slug: string;
  title: string;
  /** Period and filters, in words. */
  subtitle: string;
  summary: SummaryItem[];
  tables: Table[];
  notes: string[];
  /** Rich cards for the analysis report (the screen shows these instead of a table). */
  insights?: Insight[];
}
export interface Insight {
  id: string;
  tone: 'good' | 'warn' | 'bad' | 'info';
  title: string;
  text: string;
  items?: { label: string; value?: string; tone?: Tone }[];
  /**
   * The finding as a picture (0.13.1, screen only). Money in rials.
   * - pie: the parts of a whole; takes the place of `items`.
   * - bars: a bar for each of `items`; with `of`, the bar is filled up to that item's own limit (a budget).
   * - ring: one share. - columns: amounts by day of the week; takes the place of `items`.
   */
  chart?:
    | { kind: 'pie'; parts: { id: string; name: string; amount: number }[] }
    | { kind: 'bars'; values: number[]; of?: number[] }
    | { kind: 'ring'; value: number; tone: Tone }
    | { kind: 'columns'; labels: string[]; values: number[] };
}

// ---------------- formatting ----------------
export const jalaliText = (iso: string, lang: Lang) => {
  const [y, m, d] = isoToJalali(iso);
  return localDigits(`${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`, lang);
};

export function moneyText(rials: number, unit: Unit, lang: Lang, withUnit = false, exact = false): string {
  const s = `${rials < 0 ? '−' : ''}${(exact ? exactMoney : formatMoney)(Math.abs(rials), unit, lang)}`;
  return withUnit ? `${s} ${unitLabel(unit, lang)}` : s;
}

export function pctText(v: number, lang: Lang): string {
  if (!Number.isFinite(v)) return '—';
  return new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { style: 'percent', maximumFractionDigits: Math.abs(v) < 0.1 ? 1 : 0 }).format(v);
}

/** A cell as text, the way the screen, PDF and image show it. */
export function cellText(type: CellType, v: Cell, unit: Unit, lang: Lang, exact = false): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'string') return type === 'date' ? jalaliText(v, lang) : v;
  if (type === 'money') return moneyText(v, unit, lang, false, exact);
  if (type === 'pct') return pctText(v, lang);
  if (type === 'num') return formatNumber(v, lang);
  return String(v);
}

/** Number to put in Excel/CSV for a money cell (in the chosen unit). */
export const moneyValue = (rials: number, unit: Unit) => fromRials(rials, unit);

/** The colour of a cell (column tone, row override, or sign). */
export function cellTone(col: Col, row: Row): Tone | undefined {
  const t = row.tones?.[col.key];
  if (t) return t;
  if (!col.tone) return undefined;
  const v = row.cells[col.key];
  if (col.tone === 'neg') return typeof v === 'number' && v < 0 ? 'out' : undefined;
  if (col.tone === 'sign' || col.tone === 'signOut') {
    if (typeof v !== 'number' || v === 0) return undefined;
    return v > 0 ? (col.tone === 'sign' ? 'in' : 'out') : col.tone === 'sign' ? 'out' : 'in';
  }
  return typeof v === 'number' && v !== 0 ? col.tone : undefined;
}

/** A safe file name: letters, digits, dash. */
export function fileName(doc: ReportDoc, ext: string, from?: string, to?: string): string {
  const d = (iso: string) => {
    const [y, m, dd] = isoToJalali(iso);
    return `${y}${String(m).padStart(2, '0')}${String(dd).padStart(2, '0')}`;
  };
  const range = from && to && from > '0001' && to < '9999' ? `-${d(from)}-${d(to)}` : '';
  return `AS-${doc.slug}${range}.${ext}`;
}
