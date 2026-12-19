import "server-only";

import ExcelJS from "exceljs";
import { toCsv } from "@/lib/imports/csv";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  SOURCE_LEAD_HISTORY_COLUMNS,
  SOURCE_LEAD_SOURCE_SUMMARY_COLUMNS,
  SOURCE_LEAD_SUMMARY_COLUMNS,
  applicationStatusLabel,
  callOutcomeLabel,
  leadStatusLabel,
  sourceLeadSummaryStats,
  summarizeSourceLeads,
  type SourceLeadSummaryInput,
} from "@/lib/admissions/source-lead-report";
import {
  sanitizeSpreadsheetCell,
  sanitizeSpreadsheetText,
  spreadsheetMobileText,
} from "@/lib/admissions/spreadsheet-safe";
import {
  loadSourceLeadDataset,
  sourceLeadDisplayRow,
  type SourceLeadPreparedRow,
} from "@/server/services/admissions/reporting/source-lead";
import type { AdmissionsReportRow } from "@/server/services/admissions/reporting/types";

function csvSafe(value: unknown): string {
  return sanitizeSpreadsheetText(value);
}

function summaryInputs(rows: SourceLeadPreparedRow[]): SourceLeadSummaryInput[] {
  return rows.map((row) => ({
    leadStatus: row.lead.status,
    nextFollowUpAt: row.lead.next_follow_up_at,
    applicationStatus: row.applicationStatus,
    attemptCount: row.attemptCount,
    latestOutcome: row.latest?.outcome ?? null,
  }));
}

function sourceSummaryRows(rows: SourceLeadPreparedRow[]) {
  const bySource = new Map<string, SourceLeadPreparedRow[]>();
  for (const row of rows) {
    const list = bySource.get(row.sourceLabel) ?? [];
    list.push(row);
    bySource.set(row.sourceLabel, list);
  }
  return [...bySource.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([source, group]) => {
      const counts = summarizeSourceLeads(summaryInputs(group));
      return {
        source,
        totalLeads: counts.totalLeads,
        contactedLeads: counts.contactedLeads,
        notContactedLeads: counts.notContactedLeads,
        interestedLeads: counts.interestedLeads,
        notInterestedLeads: counts.notInterestedLeads,
        followUpPending: counts.followUpPending,
        applicationsSubmitted: counts.applicationsSubmitted,
        totalCallAttempts: counts.totalCallAttempts,
      };
    });
}

function historyRows(rows: SourceLeadPreparedRow[], timeZone: string, staffNames: Map<string, string>) {
  const out: Array<Record<string, string | number>> = [];
  for (const row of rows) {
    const base = {
      name: sourceLeadDisplayRow(row, timeZone).name ?? "—",
      mobile: spreadsheetMobileText(row.lead.mobile),
      email: row.lead.email ?? "",
      source: row.sourceLabel,
      programme: row.programme,
      assignedTo: row.assignedTo,
      leadStatus: leadStatusLabel(row.lead.status),
      applicationStatus: applicationStatusLabel(row.applicationStatus),
    };
    if (row.calls.length === 0) {
      out.push({
        ...base,
        callStaff: "—",
        calledAt: "—",
        callStatus: "Not Contacted",
        feedback: "Not Contacted",
        contactState: "Not Contacted",
      });
      continue;
    }
    for (const call of row.calls) {
      out.push({
        ...base,
        callStaff: call.staffUserId ? (staffNames.get(call.staffUserId) ?? "—") : "—",
        calledAt: formatDisplayDateTime(call.calledAt, { timeZone }),
        callStatus: callOutcomeLabel(call.outcome),
        feedback: (call.remarks ?? "").trim() || "—",
        contactState: "Contacted",
      });
    }
  }
  return out;
}

function leadSummaryExportRows(
  rows: SourceLeadPreparedRow[],
  timeZone: string,
  staffNames: Map<string, string>,
): AdmissionsReportRow[] {
  return rows.map((row) => {
    const display = sourceLeadDisplayRow(row, timeZone, staffNames);
    return {
      ...display,
      mobile: spreadsheetMobileText(row.lead.mobile),
      email: row.lead.email ?? "",
    };
  });
}

export async function exportSourceLeadCsv(
  rawFilters: unknown,
  kind: "summary" | "history",
): Promise<{ filename: string; csv: string }> {
  const dataset = await loadSourceLeadDataset(rawFilters);
  if (kind === "history") {
    const rows = historyRows(dataset.rows, dataset.timeZone, dataset.staffNames);
    const csv =
      "\uFEFF" +
      toCsv(
        SOURCE_LEAD_HISTORY_COLUMNS.map((column) => column.label),
        rows.map((row) =>
          SOURCE_LEAD_HISTORY_COLUMNS.map((column) => csvSafe(row[column.key])),
        ),
      );
    return { filename: "admissions-source-wise-call-history.csv", csv };
  }

  const rows = leadSummaryExportRows(dataset.rows, dataset.timeZone, dataset.staffNames);
  const csv =
    "\uFEFF" +
    toCsv(
      SOURCE_LEAD_SUMMARY_COLUMNS.map((column) => column.label),
      rows.map((row) =>
        SOURCE_LEAD_SUMMARY_COLUMNS.map((column) =>
          column.key === "mobile" ? csvSafe(row.mobile) : csvSafe(row[column.key]),
        ),
      ),
    );
  return { filename: "admissions-source-wise-lead-summary.csv", csv };
}

function writeTextCell(cell: ExcelJS.Cell, value: unknown) {
  cell.value = sanitizeSpreadsheetText(value);
  cell.numFmt = "@";
}

function addSheetTable(
  workbook: ExcelJS.Workbook,
  name: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  textColumns: Set<number>,
) {
  const sheet = workbook.addWorksheet(name);
  const header = sheet.addRow(headers);
  header.font = { bold: true };
  for (const values of rows) {
    const row = sheet.addRow([]);
    values.forEach((value, index) => {
      const cell = row.getCell(index + 1);
      if (textColumns.has(index) || typeof value === "string") {
        writeTextCell(cell, value);
      } else {
        cell.value = sanitizeSpreadsheetCell(value);
      }
    });
  }
  sheet.columns = headers.map((headerLabel) => ({
    width: Math.min(42, Math.max(14, headerLabel.length + 4)),
  }));
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

export async function exportSourceLeadWorkbook(rawFilters: unknown): Promise<Buffer> {
  const dataset = await loadSourceLeadDataset(rawFilters);
  const summary = summarizeSourceLeads(summaryInputs(dataset.rows));
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ISSM Admissions";

  const sourceSheet = workbook.addWorksheet("Source Summary");
  sourceSheet.addRow(["ISSM Admissions"]);
  sourceSheet.addRow(["Source-wise Lead Report"]);
  sourceSheet.addRow(["Lead created", dataset.dateRange.label]);
  sourceSheet.addRow([
    "Call activity",
    dataset.callDateRange ? dataset.callDateRange.label : "All recorded calls",
  ]);
  sourceSheet.addRow(["Generated", formatDisplayDateTime(new Date(), { timeZone: dataset.timeZone })]);
  sourceSheet.addRow([]);
  sourceSheet.addRow(["Metric", "Value"]);
  for (const stat of sourceLeadSummaryStats(summary)) {
    sourceSheet.addRow([stat.label, stat.value]);
  }
  sourceSheet.addRow([]);
  const sourceHeader = sourceSheet.addRow(
    SOURCE_LEAD_SOURCE_SUMMARY_COLUMNS.map((column) => column.label),
  );
  sourceHeader.font = { bold: true };
  for (const row of sourceSummaryRows(dataset.rows)) {
    const excelRow = sourceSheet.addRow([]);
    SOURCE_LEAD_SOURCE_SUMMARY_COLUMNS.forEach((column, index) => {
      const value = row[column.key as keyof typeof row];
      const cell = excelRow.getCell(index + 1);
      if (typeof value === "number") cell.value = value;
      else writeTextCell(cell, value);
    });
  }

  const leadRows = leadSummaryExportRows(dataset.rows, dataset.timeZone, dataset.staffNames);
  addSheetTable(
    workbook,
    "Lead Details",
    SOURCE_LEAD_SUMMARY_COLUMNS.map((column) => column.label),
    leadRows.map((row) =>
      SOURCE_LEAD_SUMMARY_COLUMNS.map((column) =>
        column.key === "callAttempts" ? Number(row.callAttempts ?? 0) : String(row[column.key] ?? ""),
      ),
    ),
    new Set([1, 2]),
  );

  const calls = historyRows(dataset.rows, dataset.timeZone, dataset.staffNames);
  addSheetTable(
    workbook,
    "Call History",
    SOURCE_LEAD_HISTORY_COLUMNS.map((column) => column.label),
    calls.map((row) => SOURCE_LEAD_HISTORY_COLUMNS.map((column) => String(row[column.key] ?? ""))),
    new Set([1, 2]),
  );

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
