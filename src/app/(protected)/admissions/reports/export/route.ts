import { NextResponse } from "next/server";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import * as XLSX from "xlsx";
import { toSafeClientError } from "@/lib/errors/app-error";
import { reportingFiltersToParams, parseReportingFilters } from "@/lib/admissions/reporting-filters";
import { guardAdmissionsReportsRoute } from "@/server/authz/admissions";
import {
  ADMISSIONS_REPORT_LABELS,
  exportAdmissionsReportCsv,
  getAdmissionsReport,
  isAdmissionsReportId,
} from "@/server/services/admissions/reporting";
import { buildAdmissionsReportPdf } from "@/server/services/admissions/reporting/export-pdf";
import {
  exportSourceLeadCsv,
  exportSourceLeadWorkbook,
} from "@/server/services/admissions/reporting/source-lead-export";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function slugify(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function stamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}`;
}

/** Neutralize CSV/Excel formula injection on string cells. */
function safeCell(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = String(value);
  if (/^[=+\-@]/.test(text)) return `'${text}`;
  return text;
}

function filterSummary(searchParams: URLSearchParams): string {
  const filters = parseReportingFilters(searchParams);
  const params = reportingFiltersToParams(filters);
  return Object.entries(params)
    .filter(([key]) => key !== "datePreset")
    .map(([key, value]) => `${key}=${value}`)
    .join("; ");
}

/**
 * Report export. Same auth + filters as the on-screen report.
 */
export async function GET(request: Request) {
  await guardAdmissionsReportsRoute();

  const url = new URL(request.url);
  const reportIdRaw = url.searchParams.get("report") ?? "FUNNEL";
  if (!isAdmissionsReportId(reportIdRaw)) {
    return NextResponse.json({ message: "Unknown report." }, { status: 400 });
  }
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
  const generatedLabel = formatDisplayDateTime(new Date(), { timeZone: "Asia/Kolkata" });
  const fileStamp = stamp();
  const slug = slugify(ADMISSIONS_REPORT_LABELS[reportIdRaw]);

  try {
    if (format === "pdf") {
      const report =
        reportIdRaw === "SOURCE_LEAD"
          ? await (
              await import("@/server/services/admissions/reporting/source-lead")
            ).getSourceLeadReport(url.searchParams, { exportAll: true })
          : await getAdmissionsReport(reportIdRaw, url.searchParams);
      const bytes = await buildAdmissionsReportPdf({
        report,
        generatedAtLabel: `${generatedLabel} IST`,
        filterSummary: filterSummary(url.searchParams),
      });
      return new NextResponse(Buffer.from(bytes), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="admissions-${slug}-${fileStamp}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (reportIdRaw === "SOURCE_LEAD" && format === "xlsx") {
      const buffer = await exportSourceLeadWorkbook(url.searchParams);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="admissions-${slug}-${fileStamp}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (reportIdRaw === "SOURCE_LEAD" && (format === "csv" || format === "csv-history" || format === "csv-summary")) {
      const kind = format === "csv-history" || url.searchParams.get("exportKind") === "history"
        ? "history"
        : "summary";
      const { filename, csv } = await exportSourceLeadCsv(url.searchParams, kind);
      const stampedCsvName = filename.replace(/\.csv$/i, `-${fileStamp}.csv`);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${stampedCsvName}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (format === "xlsx") {
      const report = await getAdmissionsReport(reportIdRaw, url.searchParams);
      const workbook = XLSX.utils.book_new();

      const summaryRows: Array<Array<string | number | boolean>> = [
        ["ISSM Admissions"],
        [report.title],
        ["Period", report.dateRangeLabel],
        ["Generated (IST)", generatedLabel],
        ["Filters", filterSummary(url.searchParams) || "None"],
        [
          "Detail rows",
          report.truncated
            ? "First 2,000 rows shown (summary metrics use the full filtered dataset)"
            : report.rows.length,
        ],
        [],
        ["Metric", "Value"],
        ...report.summary.map((stat) => [stat.label, safeCell(stat.value)]),
      ];
      const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
      summarySheet["!cols"] = [{ wch: 28 }, { wch: 40 }];
      XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary");

      const headers = report.columns.map((c) => c.label);
      const detailRows = report.rows.map((row) =>
        report.columns.map((c) => safeCell(row[c.key])),
      );
      const detailSheet = XLSX.utils.aoa_to_sheet([headers, ...detailRows]);
      detailSheet["!cols"] = report.columns.map((column) => ({
        wch: Math.min(36, Math.max(12, column.label.length + 4)),
      }));
      detailSheet["!autofilter"] = {
        ref: `A1:${String.fromCharCode(65 + Math.max(0, report.columns.length - 1))}${Math.max(1, detailRows.length + 1)}`,
      };
      if (typeof XLSX.utils.sheet_add_aoa === "function") {
        // Freeze header row via workbook view when supported by consumers.
        detailSheet["!freeze"] = { xSplit: 0, ySplit: 1 };
      }
      XLSX.utils.book_append_sheet(workbook, detailSheet, "Details");

      const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="admissions-${slug}-${fileStamp}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { filename, csv } = await exportAdmissionsReportCsv(reportIdRaw, url.searchParams);
    const stampedCsvName = filename.replace(/\.csv$/i, `-${fileStamp}.csv`);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${stampedCsvName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
