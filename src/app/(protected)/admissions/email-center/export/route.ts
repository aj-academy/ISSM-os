import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { parseEmailCenterFilters } from "@/lib/admissions/email-center/filters";
import { toSafeClientError } from "@/lib/errors/app-error";
import { toCsv } from "@/lib/imports/csv";
import { getEmailCenterReport } from "@/server/services/admissions/communications/email-center";

export const dynamic = "force-dynamic";

function stampIst(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}`;
}

/** Neutralize CSV/Excel formula injection on string cells. */
function safeCell(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = String(value);
  if (/^[=+\-@]/.test(text)) return `'${text}`;
  return text;
}

function slugify(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Email Center export. Same auth (requireAdmissionsLeadOpsManager via service)
 * and filters as the on-screen Reports tab.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const filters = parseEmailCenterFilters(url.searchParams);
  // Force reports tab semantics for export payload.
  filters.tab = "reports";
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
  const fileStamp = stampIst();

  try {
    const report = await getEmailCenterReport(filters);
    const slug = slugify(report.title);

    if (format === "xlsx") {
      const workbook = XLSX.utils.book_new();
      const summaryRows: Array<Array<string | number | boolean>> = [
        ["ISSM Admissions — Email Center"],
        [report.title],
        ["Period", report.dateRangeLabel],
        ["Generated (IST)", report.generatedAtLabel],
        ["Timezone", report.timeZone],
        [],
        ["Metric", "Value"],
        ...report.summary.map((stat) => [stat.label, safeCell(stat.value)]),
      ];
      const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
      summarySheet["!cols"] = [{ wch: 28 }, { wch: 40 }];
      XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary");

      const headers = report.columns.map((c) => c.label);
      const detailRows = report.rows.map((row) => report.columns.map((c) => safeCell(row[c.key])));
      const detailSheet = XLSX.utils.aoa_to_sheet([headers, ...detailRows]);
      detailSheet["!cols"] = report.columns.map((column) => ({
        wch: Math.min(36, Math.max(12, column.label.length + 4)),
      }));
      XLSX.utils.book_append_sheet(workbook, detailSheet, "Details");

      const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="email-center-${slug}-${fileStamp}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const headers = report.columns.map((c) => c.label);
    const rows = report.rows.map((row) =>
      report.columns.map((c) => String(safeCell(row[c.key]))),
    );
    const csv = `\uFEFF${toCsv(headers, rows)}`;
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="email-center-${slug}-${fileStamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
