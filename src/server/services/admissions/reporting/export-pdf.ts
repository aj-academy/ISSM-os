import "server-only";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { AdmissionsReportResult } from "@/server/services/admissions/reporting";

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\t/g, " ").trim();
}

/**
 * Deterministic A4 PDF for admissions reports — same rows as on-screen / XLSX.
 */
export async function buildAdmissionsReportPdf(input: {
  report: AdmissionsReportResult;
  generatedAtLabel: string;
  filterSummary: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 40;
  const usableWidth = pageWidth - margin * 2;
  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  function ensureSpace(needed: number) {
    if (y - needed < margin + 28) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
      drawFooter();
      return true;
    }
    return false;
  }

  function drawFooter() {
    page.drawText(`ISSM Admissions · ${input.report.title}`, {
      x: margin,
      y: 22,
      size: 8,
      font,
      color: rgb(0.4, 0.4, 0.45),
    });
  }

  function writeLine(text: string, size = 10, bold = false, color = rgb(0.1, 0.12, 0.16)) {
    ensureSpace(size + 6);
    page.drawText(text.slice(0, 110), {
      x: margin,
      y: y - size,
      size,
      font: bold ? fontBold : font,
      color,
    });
    y -= size + 6;
  }

  drawFooter();
  writeLine("ISSM Admissions", 14, true);
  writeLine(input.report.title, 12, true);
  writeLine(`Period: ${input.report.dateRangeLabel}`, 9);
  writeLine(`Generated: ${input.generatedAtLabel}`, 9);
  writeLine(`Filters: ${input.filterSummary || "None"}`, 9);
  y -= 6;

  writeLine("Summary", 11, true);
  if (input.report.summary.length === 0) {
    writeLine("No summary metrics for this selection.", 9);
  } else {
    for (const stat of input.report.summary) {
      writeLine(`${stat.label}: ${cellText(stat.value)}`, 9);
    }
  }
  y -= 8;

  writeLine("Details", 11, true);
  if (input.report.rows.length === 0) {
    writeLine("No report data for the selected filters.", 9);
  } else {
    const colCount = Math.max(1, input.report.columns.length);
    const colWidth = usableWidth / colCount;
    const header = input.report.columns.map((c) => c.label);

    function drawTableHeader() {
      ensureSpace(18);
      let x = margin;
      for (const label of header) {
        page.drawText(label.slice(0, 18), {
          x,
          y: y - 9,
          size: 8,
          font: fontBold,
          color: rgb(0.15, 0.15, 0.2),
        });
        x += colWidth;
      }
      y -= 14;
      page.drawLine({
        start: { x: margin, y },
        end: { x: pageWidth - margin, y },
        thickness: 0.5,
        color: rgb(0.75, 0.75, 0.78),
      });
      y -= 6;
    }

    drawTableHeader();
    for (const row of input.report.rows) {
      const refreshed = ensureSpace(12);
      if (refreshed) drawTableHeader();
      let x = margin;
      for (const column of input.report.columns) {
        page.drawText(cellText(row[column.key]).slice(0, 18), {
          x,
          y: y - 8,
          size: 8,
          font,
          color: rgb(0.12, 0.12, 0.14),
        });
        x += colWidth;
      }
      y -= 12;
    }
  }

  // Stamp page numbers after all pages exist.
  const pages = pdf.getPages();
  pages.forEach((p, index) => {
    p.drawText(`Page ${index + 1} of ${pages.length}`, {
      x: pageWidth - margin - 72,
      y: 22,
      size: 8,
      font,
      color: rgb(0.4, 0.4, 0.45),
    });
  });

  return pdf.save();
}
