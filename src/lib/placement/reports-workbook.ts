import ExcelJS from "exceljs";
import type { PlacementReportPeriodSummary } from "@/lib/placement/reports-types";

const NAVY = "FF102A43";
const BLUE = "FF173B67";
const WHITE = "FFFFFFFF";
const LINE = "FFE5E7EB";

export type PlacementReportSheetTable = {
  name: string;
  reportLabel: string;
  headers: string[];
  rows: (string | number)[][];
};

const SUMMARY_METRICS: { label: string; key: keyof PlacementReportPeriodSummary }[] = [
  { label: "Drives", key: "drives" },
  { label: "Eligible", key: "eligible" },
  { label: "Registered", key: "registered" },
  { label: "Present", key: "present" },
  { label: "Final Selected", key: "finalSelected" },
  { label: "Offers Issued", key: "offersIssued" },
  { label: "Accepted", key: "accepted" },
  { label: "Awaiting Joining", key: "awaitingJoining" },
  { label: "Joined", key: "joined" },
  { label: "Not Joined", key: "notJoined" },
];

function writePreface(
  sheet: ExcelJS.Worksheet,
  reportLabel: string,
  periodLabel: string,
  generatedAt: string,
) {
  sheet.addRow(["ISSM"]);
  sheet.addRow(["Placement Report"]);
  sheet.addRow(["Report", reportLabel]);
  sheet.addRow(["Period", periodLabel]);
  sheet.addRow(["Generated", generatedAt]);
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: NAVY }, name: "Calibri" };
  sheet.getRow(2).font = { bold: true, size: 13, color: { argb: BLUE }, name: "Calibri" };
  for (const rowNumber of [3, 4, 5]) {
    sheet.getRow(rowNumber).getCell(1).font = { bold: true, color: { argb: NAVY }, name: "Calibri" };
  }
  sheet.addRow([]);
}

function writeSummaryBlock(sheet: ExcelJS.Worksheet, summary: PlacementReportPeriodSummary) {
  for (const metric of SUMMARY_METRICS) {
    const row = sheet.addRow([metric.label, summary[metric.key]]);
    row.getCell(1).font = { bold: true, color: { argb: NAVY }, name: "Calibri" };
    row.getCell(2).numFmt = "#,##0";
    row.getCell(2).alignment = { horizontal: "right" };
  }
  sheet.addRow([]);
}

function writeTable(
  sheet: ExcelJS.Worksheet,
  headers: string[],
  rows: (string | number)[][],
) {
  const header = sheet.addRow(headers);
  header.font = { bold: true, color: { argb: WHITE }, name: "Calibri" };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BLUE } };
    cell.alignment = { vertical: "middle" };
    cell.border = {
      bottom: { style: "thin", color: { argb: LINE } },
    };
  });
  header.height = 22;
  const headerRow = header.number;
  for (const values of rows) {
    const row = sheet.addRow(values);
    values.forEach((value, index) => {
      if (typeof value === "number") {
        const cell = row.getCell(index + 1);
        cell.numFmt = "#,##0";
        cell.alignment = { horizontal: "right" };
      }
    });
  }
  const lastRow = Math.max(headerRow, headerRow + rows.length);
  const lastColumn = Math.max(1, headers.length);
  sheet.autoFilter = {
    from: { row: headerRow, column: 1 },
    to: { row: lastRow, column: lastColumn },
  };
  sheet.views = [{ state: "frozen", ySplit: headerRow, xSplit: 0, showGridLines: true }];
  headers.forEach((label, index) => {
    let width = Math.max(12, label.length + 3);
    for (const values of rows) {
      const text = String(values[index] ?? "");
      width = Math.max(width, Math.min(42, text.length + 2));
    }
    sheet.getColumn(index + 1).width = Math.min(42, width);
  });
}

function prepareSheet(workbook: ExcelJS.Workbook, name: string) {
  const sheet = workbook.addWorksheet(name, {
    properties: { defaultRowHeight: 18 },
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.getColumn(1).width = 22;
  sheet.getColumn(2).width = 24;
  return sheet;
}

export async function buildPlacementReportWorkbook(input: {
  periodLabel: string;
  generatedAt: string;
  summary: PlacementReportPeriodSummary;
  tables: PlacementReportSheetTable[];
  includeSummarySheet: boolean;
}): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ISSM";
  workbook.created = new Date();

  if (input.includeSummarySheet) {
    const sheet = prepareSheet(workbook, "Summary");
    writePreface(sheet, "Placement Report", input.periodLabel, input.generatedAt);
    writeSummaryBlock(sheet, input.summary);
    sheet.getColumn(1).width = 24;
    sheet.getColumn(2).width = 18;
  }

  for (const table of input.tables) {
    const sheet = prepareSheet(workbook, table.name);
    writePreface(sheet, table.reportLabel, input.periodLabel, input.generatedAt);
    if (!input.includeSummarySheet) {
      writeSummaryBlock(sheet, input.summary);
    }
    writeTable(sheet, table.headers, table.rows);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}
