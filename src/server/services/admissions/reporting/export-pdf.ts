import "server-only";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { AdmissionsReportResult } from "@/server/services/admissions/reporting";

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\t/g, " ").replace(/\r?\n/g, " ").trim();
}

function wrapText(value: string, maxChars: number): string[] {
  const text = value || "-";
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line && word.length > maxChars) {
      for (let i = 0; i < word.length; i += maxChars) lines.push(word.slice(i, i + maxChars));
      continue;
    }
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["-"];
}

/**
 * Deterministic landscape PDF for Admissions reports.
 * Uses wrapped cells and repeated headers so long labels/data remain readable.
 */
export async function buildAdmissionsReportPdf(input: {
  report: AdmissionsReportResult;
  generatedAtLabel: string;
  filterSummary: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageWidth = 841.89;
  const pageHeight = 595.28;
  const margin = 32;
  const usableWidth = pageWidth - margin * 2;
  const bodySize = 7.2;
  const lineHeight = 9;
  const headerHeight = 30;
  const colCount = Math.max(1, input.report.columns.length);
  const colWidth = usableWidth / colCount;
  const charsPerColumn = Math.max(8, Math.floor(colWidth / 4.1));

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  function drawFooter() {
    page.drawText(`ISSM College OS - Admissions | ${input.report.title}`, {
      x: margin,
      y: 16,
      size: 7,
      font,
      color: rgb(0.4, 0.4, 0.45),
    });
  }

  function ensureSpace(needed: number) {
    if (y - needed < margin + 24) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
      drawFooter();
      return true;
    }
    return false;
  }

  function drawTextLine(text: string, size = 9, bold = false) {
    ensureSpace(size + 7);
    page.drawText(text, {
      x: margin,
      y: y - size,
      size,
      font: bold ? fontBold : font,
      color: rgb(0.1, 0.12, 0.16),
    });
    y -= size + 7;
  }

  function drawTableHeader() {
    ensureSpace(headerHeight);
    let x = margin;
    const maxLines = Math.max(
      1,
      ...input.report.columns.map((column) =>
        wrapText(column.label, charsPerColumn).length,
      ),
    );
    const height = Math.max(headerHeight, maxLines * lineHeight + 8);
    page.drawRectangle({
      x: margin,
      y: y - height,
      width: usableWidth,
      height,
      color: rgb(0.93, 0.95, 0.98),
    });
    for (const column of input.report.columns) {
      const lines = wrapText(column.label, charsPerColumn);
      lines.forEach((line, index) => {
        page.drawText(line, {
          x: x + 3,
          y: y - 10 - index * lineHeight,
          size: bodySize,
          font: fontBold,
          color: rgb(0.12, 0.14, 0.2),
        });
      });
      x += colWidth;
    }
    y -= height;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.5,
      color: rgb(0.65, 0.68, 0.73),
    });
  }

  drawFooter();
  drawTextLine("ISSM Admissions", 14, true);
  drawTextLine(input.report.title, 12, true);
  drawTextLine(`Period: ${input.report.dateRangeLabel}`, 8);
  drawTextLine(`Generated: ${input.generatedAtLabel}`, 8);
  drawTextLine(`Filters: ${input.filterSummary || "None"}`, 8);
  if (input.report.truncated) {
    drawTextLine(
      "Note: detail rows are limited to the first 2,000 records; summary metrics use the full filtered dataset.",
      8,
    );
  }
  y -= 4;

  drawTextLine("Summary", 10, true);
  if (input.report.summary.length === 0) {
    drawTextLine("No summary metrics for this selection.", 8);
  } else {
    for (const stat of input.report.summary) {
      drawTextLine(`${stat.label}: ${cellText(stat.value)}`, 8);
    }
  }
  y -= 4;

  drawTextLine("Details", 10, true);
  if (input.report.rows.length === 0) {
    drawTextLine("No report data for the selected filters.", 8);
  } else {
    drawTableHeader();
    for (const row of input.report.rows) {
      const linesByColumn = input.report.columns.map((column) =>
        wrapText(cellText(row[column.key]), charsPerColumn),
      );
      const rowHeight = Math.max(18, Math.max(...linesByColumn.map((lines) => lines.length)) * lineHeight + 6);
      if (y - rowHeight < margin + 24) {
        page = pdf.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
        drawFooter();
        drawTableHeader();
      }
      let x = margin;
      for (const lines of linesByColumn) {
        lines.forEach((line, index) => {
          page.drawText(line, {
            x: x + 3,
            y: y - 10 - index * lineHeight,
            size: bodySize,
            font,
            color: rgb(0.12, 0.12, 0.14),
          });
        });
        x += colWidth;
      }
      y -= rowHeight;
      page.drawLine({
        start: { x: margin, y },
        end: { x: pageWidth - margin, y },
        thickness: 0.25,
        color: rgb(0.84, 0.84, 0.86),
      });
    }
  }

  const pages = pdf.getPages();
  pages.forEach((p, index) => {
    p.drawText(`Page ${index + 1} of ${pages.length}`, {
      x: pageWidth - margin - 62,
      y: 16,
      size: 7,
      font,
      color: rgb(0.4, 0.4, 0.45),
    });
  });

  return pdf.save();
}
