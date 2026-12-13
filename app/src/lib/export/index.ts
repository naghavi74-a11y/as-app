/** Turns a report into a file: PDF, Excel, CSV or a picture. */
import type { ReportDoc } from '../report/doc';
import type { Lang } from '../i18n';
import type { Unit } from '../settings';
import { docToCsv } from './csv';
import { makePdf } from './pdf';
import { canvasJpeg, canvasPng, renderDoc, type RenderLabels } from './render';
import { docToXlsx } from './xlsx';

export type ExportFormat = 'pdf' | 'xlsx' | 'csv' | 'png';
export const EXT: Record<ExportFormat, string> = { pdf: 'pdf', xlsx: 'xlsx', csv: 'csv', png: 'png' };

export interface ExportLabels extends RenderLabels {
  sheet: string;
}

export async function exportDoc(doc: ReportDoc, format: ExportFormat, lang: Lang, unit: Unit, labels: ExportLabels): Promise<Blob> {
  if (format === 'csv') return docToCsv(doc, unit, `${labels.generated} · ${labels.unit}`);
  if (format === 'xlsx') return docToXlsx(doc, unit, lang, { generated: labels.generated, unit: labels.unit, sheet: labels.sheet });
  if (format === 'png') {
    const r = await renderDoc(doc, { mode: 'image', lang, unit, labels });
    return canvasPng(r.canvases[0]);
  }
  const r = await renderDoc(doc, { mode: 'pdf', lang, unit, labels });
  const pages = [];
  for (const cv of r.canvases) pages.push({ jpeg: await canvasJpeg(cv), w: cv.width, h: cv.height });
  return makePdf(pages, r.landscape, doc.title);
}
