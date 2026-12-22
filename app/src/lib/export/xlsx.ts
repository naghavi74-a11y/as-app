/**
 * A small Excel (.xlsx) writer: one sheet per report, right-to-left in Persian, real numbers
 * (money in the chosen unit with thousands separators, percentages as %), colours for money in/out.
 * Written by hand (no big library) so it works offline and keeps the app small.
 */
import { strToU8, zipSync } from 'fflate';
import { cellTone, jalaliText, moneyValue, type Cell, type Col, type ReportDoc, type Row, type Tone } from '../report/doc';
import type { Lang } from '../i18n';
import type { Unit } from '../settings';

type Font = 'normal' | 'bold' | 'title' | 'muted';
interface Style {
  font: Font;
  color?: 'red' | 'green';
  fmt?: 'money' | 'exact' | 'pct' | 'num';
  fill?: 'head' | 'total' | 'section';
  indent?: number;
  wrap?: boolean;
  align?: 'center';
}
interface XCell {
  v: string | number | null;
  s: Style;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const colName = (i: number) => {
  let s = '';
  i++;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
};
const latin = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export interface XlsxLabels {
  generated: string;
  unit: string;
  sheet: string;
}

export function docToXlsx(doc: ReportDoc, unit: Unit, lang: Lang, labels: XlsxLabels): Blob {
  const rows: XCell[][] = [];
  const merges: string[] = [];
  const width = Math.max(2, ...doc.tables.map((t) => t.cols.length));
  const mergedRows = new Set<number>();
  const full = (r: number) => {
    mergedRows.add(r - 1);
    merges.push(`A${r}:${colName(width - 1)}${r}`);
  };
  const toneColor = (t?: Tone) => (t === 'out' ? 'red' : t === 'in' ? 'green' : undefined);

  const valueOf = (col: Pick<Col, 'type'>, v: Cell): string | number | null => {
    if (v === null || v === undefined || v === '') return null;
    if (col.type === 'money') return typeof v === 'number' ? moneyValue(v, unit) : latin(String(v));
    if (col.type === 'pct' || col.type === 'num') return typeof v === 'number' ? v : latin(String(v));
    if (col.type === 'date') return typeof v === 'string' ? latin(jalaliText(v, 'en')) : String(v);
    return typeof v === 'number' ? v : String(v);
  };
  const fmtOf = (col: Col): Style['fmt'] => (col.type === 'money' ? 'money' : col.type === 'pct' ? 'pct' : col.type === 'num' ? 'num' : undefined);

  rows.push([{ v: doc.title, s: { font: 'title' } }]);
  full(rows.length);
  rows.push([{ v: doc.subtitle, s: { font: 'muted' } }]);
  full(rows.length);
  rows.push([{ v: `${labels.generated} · ${labels.unit}`, s: { font: 'muted' } }]);
  full(rows.length);
  rows.push([]);
  for (const s of doc.summary) {
    const v = s.type === 'money' ? moneyValue(s.value, unit) : s.type === 'date' ? null : s.value;
    rows.push([
      { v: s.label, s: { font: 'muted' } },
      { v, s: { font: 'bold', color: toneColor(s.tone), fmt: s.type === 'pct' ? 'pct' : s.type === 'num' ? 'num' : 'money' } },
      ...(s.note ? [{ v: s.note, s: { font: 'muted' as const } }] : []),
    ]);
  }
  if (doc.summary.length) rows.push([]);

  for (const table of doc.tables) {
    if (table.title) {
      rows.push([{ v: table.title, s: { font: 'bold', fill: 'section' } }]);
      full(rows.length);
    }
    rows.push(table.cols.map((c) => ({ v: c.label, s: { font: 'bold' as const, fill: 'head' as const, wrap: true, align: 'center' as const } })));
    if (!table.rows.length && table.empty) {
      rows.push([{ v: table.empty, s: { font: 'muted' } }]);
    }
    const line = (r: Row, isTotal: boolean) => {
      if (r.heading) {
        rows.push([{ v: r.heading, s: { font: 'bold', fill: 'section' } }]);
        full(rows.length);
        return;
      }
      rows.push(
        table.cols.map((c, i) => ({
          v: valueOf(c, r.cells[c.key]),
          s: {
            font: r.bold || isTotal ? 'bold' : 'normal',
            color: toneColor(cellTone(c, r)),
            // An instalment in Toman keeps its last rial on the sheet too.
            fmt: c.exact && typeof r.cells[c.key] === 'number' && !Number.isInteger(moneyValue(r.cells[c.key] as number, unit)) ? 'exact' : fmtOf(c),
            fill: isTotal ? 'total' : undefined,
            indent: i === 0 || c.wide ? r.level : undefined,
            wrap: c.wide,
          },
        })),
      );
    };
    for (const r of table.rows) line(r, false);
    if (table.total) line(table.total, true);
    rows.push([]);
  }
  for (const n of doc.notes) {
    rows.push([{ v: n, s: { font: 'muted', wrap: true } }]);
    full(rows.length);
  }

  // Column widths from the longest text in each column (capped).
  const widths = new Array(width).fill(10);
  rows.forEach((r, ri) => {
    r.forEach((c, i) => {
      if (c.v === null || mergedRows.has(ri)) return;
      const len = typeof c.v === 'number' ? String(Math.round(c.v)).length * 1.35 + 2 : String(c.v).length;
      widths[i] = Math.min(i === 0 ? 42 : 34, Math.max(widths[i], len * 1.1 + 2));
    });
  });

  // ---------- styles ----------
  const styleKeys: string[] = [];
  const styleList: Style[] = [];
  const styleId = (s: Style) => {
    const k = JSON.stringify(s);
    let i = styleKeys.indexOf(k);
    if (i < 0) {
      styleKeys.push(k);
      styleList.push(s);
      i = styleKeys.length - 1;
    }
    return i + 1; // 0 is the default style
  };
  const sheetRows = rows
    .map((r, ri) => {
      if (!r.length) return `<row r="${ri + 1}"/>`;
      const cells = r
        .map((c, ci) => {
          const ref = `${colName(ci)}${ri + 1}`;
          const s = styleId(c.s);
          if (c.v === null) return `<c r="${ref}" s="${s}"/>`;
          if (typeof c.v === 'number' && Number.isFinite(c.v)) return `<c r="${ref}" s="${s}"><v>${c.v}</v></c>`;
          return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(String(c.v))}</t></is></c>`;
        })
        .join('');
      const ht = ri === 0 ? ' ht="26" customHeight="1"' : '';
      return `<row r="${ri + 1}"${ht}>${cells}</row>`;
    })
    .join('');

  const fontXml = (s: Style) => {
    const color = s.color === 'red' ? 'FFC92A2A' : s.color === 'green' ? 'FF0B8A62' : s.font === 'muted' ? 'FF6E6A84' : s.font === 'title' ? 'FF4B32D6' : 'FF1C1A29';
    const b = s.font === 'bold' || s.font === 'title' ? '<b/>' : '';
    const sz = s.font === 'title' ? 15 : 11;
    return `<font>${b}<sz val="${sz}"/><color rgb="${color}"/><name val="Tahoma"/><family val="2"/></font>`;
  };
  const fills = ['head', 'total', 'section'];
  const fillColor: Record<string, string> = { head: 'FFEFEBFF', total: 'FFF4F3F8', section: 'FFFFFFFF' };
  const numFmtId = (s: Style) => (s.fmt === 'money' || s.fmt === 'num' ? 164 : s.fmt === 'pct' ? 165 : s.fmt === 'exact' ? 166 : 0);
  const xfs = styleList
    .map((s, i) => {
      const fillId = s.fill ? fills.indexOf(s.fill) + 2 : 0;
      const border = s.fill === 'head' ? 1 : 0;
      const align = [s.indent ? `indent="${s.indent}"` : '', s.wrap ? 'wrapText="1"' : '', s.align ? `horizontal="${s.align}"` : '', 'vertical="center"'].filter(Boolean).join(' ');
      return `<xf numFmtId="${numFmtId(s)}" fontId="${i + 1}" fillId="${fillId}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`;
    })
    .join('');
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0;[Red]\\-#,##0"/><numFmt numFmtId="165" formatCode="0.0%"/><numFmt numFmtId="166" formatCode="#,##0.0;[Red]\\-#,##0.0"/></numFmts>
<fonts count="${styleList.length + 1}"><font><sz val="11"/><color rgb="FF1C1A29"/><name val="Tahoma"/><family val="2"/></font>${styleList.map(fontXml).join('')}</fonts>
<fills count="${fills.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.map((f) => `<fill><patternFill patternType="solid"><fgColor rgb="${fillColor[f]}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFB9B3D6"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${styleList.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xfs}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0"${lang === 'fa' ? ' rightToLeft="1"' : ''}/></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.round(w)}" customWidth="1"/>`).join('')}</cols>
<sheetData>${sheetRows}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="${width > 6 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  const sheetName = esc(labels.sheet.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Report');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title)}</dc:title><dc:creator>A&amp;S</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`),
    'docProps/app.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>A&amp;S</Application></Properties>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(stylesXml),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
  };
  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
