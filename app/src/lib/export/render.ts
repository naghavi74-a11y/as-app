/**
 * Draws a report on canvas pages (A4 for PDF, one tall picture for sharing). The browser does the Persian
 * letter shaping and right-to-left ordering, so the text always looks right in every app the file is
 * opened in. Layout first (to know page breaks and the page count), then drawing.
 */
import { cellTone, cellText, type Col, type ReportDoc, type Row, type Table, type Tone } from '../report/doc';
import type { Lang } from '../i18n';
import type { Unit } from '../settings';
import { formatNumber } from '../money';

export interface RenderLabels {
  brand: string;
  generated: string;
  unit: string;
  page: (n: number, total: number) => string;
  more: (n: number) => string;
}
export interface RenderOpts {
  mode: 'pdf' | 'image';
  lang: Lang;
  unit: Unit;
  labels: RenderLabels;
}
export interface Rendered {
  canvases: HTMLCanvasElement[];
  landscape: boolean;
}

const FONT = 'Vazirmatn, Tahoma, "Segoe UI", sans-serif';
const C = {
  ink: '#171c1f',
  muted: '#5a6568',
  line: '#dfe5e3',
  head: '#e2f3f1',
  zebra: '#f8faf9',
  total: '#eff3f2',
  section: '#f0f7f6',
  accent: '#0a7672',
  red: '#cc2b2b',
  green: '#0b8a62',
};
const toneColor = (t?: Tone) => (t === 'out' ? C.red : t === 'in' ? C.green : C.ink);
const isNumeric = (c: Col) => c.type === 'money' || c.type === 'num' || c.type === 'pct';

type Op = (ctx: CanvasRenderingContext2D) => void;
interface Page {
  ops: Op[];
}

export async function renderDoc(doc: ReportDoc, opts: RenderOpts): Promise<Rendered> {
  const { lang, unit, mode, labels } = opts;
  const rtl = lang === 'fa';
  try {
    await Promise.all([document.fonts.load(`400 16px Vazirmatn`), document.fonts.load(`700 16px Vazirmatn`)]);
  } catch {
    /* falls back to Tahoma */
  }
  const measureCanvas = document.createElement('canvas');
  const m = measureCanvas.getContext('2d')!;
  const font = (size: number, bold = false) => `${bold ? 700 : 400} ${size}px ${FONT}`;
  const width = (text: string, size: number, bold = false) => {
    m.font = font(size, bold);
    return m.measureText(text).width;
  };
  const fit = (text: string, maxW: number, size: number, bold = false) => {
    if (width(text, size, bold) <= maxW) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (width(text.slice(0, mid) + '…', size, bold) <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo) + '…';
  };
  const wrap = (text: string, maxW: number, size: number, bold = false, maxLines = 3): string[] => {
    if (!text) return [''];
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (width(next, size, bold) <= maxW || !cur) cur = next;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) {
      const keep = lines.slice(0, maxLines);
      keep[maxLines - 1] = fit(lines.slice(maxLines - 1).join(' '), maxW, size, bold);
      return keep;
    }
    return lines.map((l) => fit(l, maxW, size, bold));
  };

  // ---------- page geometry ----------
  const S = 2; // pixels per CSS pixel
  const M = mode === 'image' ? 24 : 34;
  const baseSize = mode === 'image' ? 11.5 : 10;
  const textOf = (c: Col, r: Row) => cellText(c.type, r.cells[c.key], unit, lang, c.exact);

  /** Column widths for a table that fits `avail`, dropping minor columns or shrinking text if needed. */
  const plan = (t: Table, avail: number) => {
    let cols = t.cols;
    let size = baseSize;
    const natural = (c: Col, sz: number) => {
      let w = width(c.label, sz, true) + 12;
      const sample = t.rows.length > 400 ? t.rows.filter((_, i) => i % Math.ceil(t.rows.length / 400) === 0) : t.rows;
      for (const r of [...sample, ...(t.total ? [t.total] : [])]) w = Math.max(w, width(textOf(c, r), sz, !!r.bold) + 12 + (r.level ? r.level * 12 : 0));
      const cap = c.wide ? 420 : c.type === 'text' ? 170 : c.type === 'date' ? 86 : c.type === 'money' ? 140 : 70;
      return Math.min(w, cap);
    };
    for (let attempt = 0; attempt < 12; attempt++) {
      const widths = cols.map((c) => natural(c, size));
      const wideIdx = cols.findIndex((c) => c.wide);
      const need = widths.reduce((a, b) => a + b, 0) - (wideIdx >= 0 ? widths[wideIdx] : 0) + (wideIdx >= 0 ? Math.min(widths[wideIdx], 130) : 0);
      if (need <= avail) {
        const extra = avail - widths.reduce((a, b) => a + b, 0);
        if (wideIdx >= 0) widths[wideIdx] = Math.max(widths[wideIdx] + extra, Math.min(widths[wideIdx], 130));
        else widths.forEach((_, i) => (widths[i] += extra / widths.length));
        // The wide column may have lost width: never more than what is available.
        const sum = widths.reduce((a, b) => a + b, 0);
        if (sum > avail && wideIdx >= 0) widths[wideIdx] -= sum - avail;
        return { cols, widths, size };
      }
      const minor = cols.findIndex((c, i) => i > 0 && !c.wide && /^(time|detail|tags|fee|phone|type|role|count|status)$/.test(c.key));
      if (minor >= 0 && (mode === 'image' || attempt > 2)) cols = cols.filter((_, i) => i !== minor);
      else if (size > 7.5) size -= 0.5;
      else cols = cols.filter((c, i) => i === 0 || c.wide || i !== cols.length - 1);
    }
    const widths = cols.map(() => avail / cols.length);
    return { cols, widths, size };
  };

  // Landscape for PDFs whose tables don't fit a portrait page.
  let landscape = false;
  if (mode === 'pdf') {
    const portraitAvail = 794 - 2 * M;
    for (const t of doc.tables) {
      const p = plan(t, portraitAvail);
      if (p.cols.length < t.cols.length || p.size < baseSize - 0.6) landscape = true;
    }
  }
  const W = mode === 'image' ? 640 : landscape ? 1123 : 794;
  const H = mode === 'image' ? Infinity : landscape ? 794 : 1123;
  const avail = W - 2 * M;
  const footerH = 26;
  const maxImageH = 6800;

  const pages: Page[] = [];
  let page: Page;
  let y = M;
  const X = (off: number, w: number) => (rtl ? W - M - off - w : M + off);
  const newPage = () => {
    page = { ops: [] };
    pages.push(page);
    y = M;
    if (pages.length > 1) {
      const title = fit(doc.title, avail, 9.5);
      page.ops.push((ctx) => drawText(ctx, title, X(0, avail), y + 10, avail, 9.5, false, C.muted, 'start'));
      y += 22;
    }
  };
  const bottom = () => H - M - footerH;
  const ensure = (h: number) => {
    if (y + h > bottom()) {
      newPage();
      return true;
    }
    return false;
  };

  function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, baseline: number, w: number, size: number, bold: boolean, color: string, align: 'start' | 'end' | 'center', ltr = false) {
    ctx.font = font(size, bold);
    ctx.fillStyle = color;
    ctx.direction = ltr || !rtl ? 'ltr' : 'rtl';
    ctx.textBaseline = 'alphabetic';
    const startRight = rtl;
    if (align === 'center') {
      ctx.textAlign = 'center';
      ctx.fillText(text, x + w / 2, baseline);
    } else if ((align === 'start') === startRight) {
      ctx.textAlign = 'right';
      ctx.fillText(text, x + w, baseline);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(text, x, baseline);
    }
  }

  newPage();
  // ---------- header ----------
  {
    const brand = `A&S · ${labels.brand}`;
    const titleLines = wrap(doc.title, avail, 18, true, 2);
    const subLines = wrap(doc.subtitle, avail, 11, false, 2);
    const meta = `${labels.generated} · ${labels.unit}`;
    const y0 = y;
    page!.ops.push((ctx) => {
      drawText(ctx, brand, X(0, avail), y0 + 11, avail, 10, true, C.accent, 'start');
      titleLines.forEach((l, i) => drawText(ctx, l, X(0, avail), y0 + 38 + i * 26, avail, 18, true, C.ink, 'start'));
      const sy = y0 + 38 + titleLines.length * 26 - 4;
      subLines.forEach((l, i) => drawText(ctx, l, X(0, avail), sy + i * 17, avail, 11, false, C.muted, 'start'));
      const my = sy + subLines.length * 17 + 2;
      drawText(ctx, meta, X(0, avail), my, avail, 9, false, C.muted, 'start');
      ctx.fillStyle = C.accent;
      ctx.fillRect(M, my + 10, avail, 1.5);
    });
    y = y0 + 38 + titleLines.length * 26 - 4 + subLines.length * 17 + 2 + 24;
  }

  // ---------- summary boxes ----------
  if (doc.summary.length) {
    const per = mode === 'image' ? 2 : landscape ? 5 : 4;
    const gap = 8;
    const bw = (avail - gap * (per - 1)) / per;
    const bh = 54;
    for (let i = 0; i < doc.summary.length; i += per) {
      ensure(bh + gap);
      const rowY = y;
      doc.summary.slice(i, i + per).forEach((s, j) => {
        const x = X(j * (bw + gap), bw);
        const label = fit(s.label, bw - 16, 9.5);
        const v = s.type === 'money' ? cellText('money', s.value, unit, lang, s.exact) : s.type === 'pct' ? cellText('pct', s.value, unit, lang) : s.type === 'num' ? formatNumber(s.value, lang) : cellText('date', String(s.value), unit, lang);
        const value = fit(v, bw - 16, 14, true);
        const note = s.note ? fit(s.note, bw - 16, 8.5) : '';
        page!.ops.push((ctx) => {
          ctx.fillStyle = '#fafcfb';
          ctx.strokeStyle = C.line;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(x, rowY, bw, bh, 8);
          else ctx.rect(x, rowY, bw, bh);
          ctx.fill();
          ctx.stroke();
          drawText(ctx, label, x + 8, rowY + 17, bw - 16, 9.5, false, C.muted, 'start');
          drawText(ctx, value, x + 8, rowY + 37, bw - 16, 14, true, toneColor(s.tone), 'start', true);
          if (note) drawText(ctx, note, x + 8, rowY + 49, bw - 16, 8.5, false, C.muted, 'start');
        });
      });
      y += bh + gap;
    }
    y += 6;
  }

  // ---------- tables ----------
  let truncated = 0;
  for (const t of doc.tables) {
    if (truncated) break;
    const p = plan(t, avail);
    const { cols, widths, size } = p;
    const offs: number[] = [];
    widths.reduce((acc, w, i) => ((offs[i] = acc), acc + w), 0);
    const lineH = size * 1.55;
    const headLines = cols.map((c, i) => wrap(c.label, widths[i] - 10, size, true, 2));
    const headH = Math.max(...headLines.map((l) => l.length)) * lineH + 10;

    const drawHead = () => {
      const hy = y;
      page!.ops.push((ctx) => {
        ctx.fillStyle = C.head;
        ctx.fillRect(M, hy, avail, headH);
        cols.forEach((c, i) => {
          const x = X(offs[i], widths[i]);
          headLines[i].forEach((l, k) => drawText(ctx, l, x + 5, hy + 5 + (k + 1) * lineH - lineH * 0.3, widths[i] - 10, size, true, C.ink, isNumeric(c) ? 'end' : 'start'));
        });
      });
      y += headH;
    };
    if (t.title) {
      ensure(24 + headH + lineH + 10);
      const ty = y;
      const title = fit(t.title, avail, 12.5, true);
      page!.ops.push((ctx) => drawText(ctx, title, X(0, avail), ty + 15, avail, 12.5, true, C.ink, 'start'));
      y += 24;
    } else ensure(headH + lineH + 10);
    drawHead();

    const rows = [...t.rows];
    if (!rows.length && t.empty) {
      const ey = y;
      const msg = t.empty;
      page!.ops.push((ctx) => drawText(ctx, msg, X(0, avail), ey + lineH, avail, size, false, C.muted, 'center'));
      y += lineH + 10;
    }
    const all: { r: Row; total: boolean }[] = [...rows.map((r) => ({ r, total: false })), ...(t.total ? [{ r: t.total, total: true }] : [])];
    for (let idx = 0; idx < all.length; idx++) {
      const { r, total } = all[idx];
      if (mode === 'image' && y > maxImageH && !total) {
        truncated = all.length - idx - (t.total ? 1 : 0);
        break;
      }
      if (r.heading) {
        const hh = lineH + 8;
        if (ensure(hh)) drawHead();
        const ry = y;
        const text = fit(r.heading, avail - 10, size, true);
        page!.ops.push((ctx) => {
          ctx.fillStyle = C.section;
          ctx.fillRect(M, ry, avail, hh);
          drawText(ctx, text, X(0, avail) + 5, ry + 4 + lineH * 0.8, avail - 10, size, true, C.ink, 'start');
        });
        y += hh;
        continue;
      }
      const bold = !!r.bold || total;
      const cellLines = cols.map((c, i) => {
        const txt = textOf(c, r);
        const indent = (i === 0 || c.wide) && r.level ? r.level * 12 : 0;
        const w = widths[i] - 10 - indent;
        return c.type === 'text' ? wrap(txt, w, size, bold, c.wide ? 3 : 2) : [fit(txt, w, size, bold)];
      });
      const rh = Math.max(...cellLines.map((l) => l.length)) * lineH + 8;
      if (ensure(rh)) drawHead();
      const ry = y;
      const zebra = idx % 2 === 1;
      page!.ops.push((ctx) => {
        if (total) {
          ctx.fillStyle = C.total;
          ctx.fillRect(M, ry, avail, rh);
          ctx.fillStyle = '#a9bfbc';
          ctx.fillRect(M, ry, avail, 1);
        } else if (zebra) {
          ctx.fillStyle = C.zebra;
          ctx.fillRect(M, ry, avail, rh);
        }
        cols.forEach((c, i) => {
          const indent = (i === 0 || c.wide) && r.level ? r.level * 12 : 0;
          const x = X(offs[i], widths[i]);
          const color = toneColor(cellTone(c, r));
          cellLines[i].forEach((l, k) => {
            const bx = rtl ? x + 5 : x + 5 + indent;
            drawText(ctx, l, bx, ry + 4 + (k + 1) * lineH - lineH * 0.3, widths[i] - 10 - indent, size, bold, color, isNumeric(c) || c.type === 'date' ? 'end' : 'start', isNumeric(c));
          });
        });
        ctx.fillStyle = C.line;
        ctx.fillRect(M, ry + rh - 0.5, avail, 0.5);
      });
      y += rh;
    }
    y += 16;
  }
  if (truncated) {
    const ny = y;
    const msg = labels.more(truncated);
    page!.ops.push((ctx) => drawText(ctx, msg, X(0, avail), ny + 12, avail, 10.5, true, C.accent, 'center'));
    y += 26;
  }
  // ---------- notes ----------
  for (const n of doc.notes) {
    const lines = wrap(n, avail, 9, false, 6);
    ensure(lines.length * 14 + 6);
    const ny = y;
    page!.ops.push((ctx) => lines.forEach((l, i) => drawText(ctx, l, X(0, avail), ny + 11 + i * 14, avail, 9, false, C.muted, 'start')));
    y += lines.length * 14 + 6;
  }

  // ---------- draw ----------
  const finalH = mode === 'image' ? Math.ceil(y + M + footerH) : H;
  const canvases = pages.map((pg, i) => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(W * S);
    cv.height = Math.round(finalH * S);
    const ctx = cv.getContext('2d')!;
    ctx.scale(S, S);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, finalH);
    for (const op of pg.ops) op(ctx);
    // Footer
    const fy = finalH - M + 4;
    ctx.fillStyle = C.line;
    ctx.fillRect(M, fy - 16, avail, 0.75);
    drawText(ctx, 'A&S', X(0, 60), fy, 60, 8.5, true, C.accent, 'start', true);
    if (mode === 'pdf') drawText(ctx, labels.page(i + 1, pages.length), M, fy, avail, 8.5, false, C.muted, 'center');
    return cv;
  });
  return { canvases, landscape };
}

/** Canvas → JPEG bytes. */
export function canvasJpeg(cv: HTMLCanvasElement, quality = 0.86): Promise<Uint8Array> {
  return new Promise((res, rej) =>
    cv.toBlob(
      (b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a)), rej) : rej(new Error('jpeg'))),
      'image/jpeg',
      quality,
    ),
  );
}
export function canvasPng(cv: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('png'))), 'image/png'));
}
