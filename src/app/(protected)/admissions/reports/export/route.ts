import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { toSafeClientError } from "@/lib/errors/app-error";
import { guardAdmissionsReportsRoute } from "@/server/authz/admissions";
import {
  ADMISSIONS_REPORT_LABELS,
  exportAdmissionsReportCsv,
  getAdmissionsReport,
  isAdmissionsReportId,
} from "@/server/services/admissions/reporting";

export const dynamic = "force-dynamic";

/**
 * Report export. Respects the exact same auth + filters as the on-screen
 * report — this route calls the same reporting service functions, never a
 * separate/looser query, so an export can never contain data the requester
 * could not already see in the UI.
 */
export async function GET(request: Request) {
  // guardAdmissionsReportsRoute redirects unauthenticated/unauthorized requests itself.
  await guardAdmissionsReportsRoute();

  const url = new URL(request.url);
  const reportIdRaw = url.searchParams.get("report") ?? "FUNNEL";
  if (!isAdmissionsReportId(reportIdRaw)) {
    return NextResponse.json({ message: "Unknown report." }, { status: 400 });
  }
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase();

  try {
    if (format === "xlsx") {
      const report = await getAdmissionsReport(reportIdRaw, url.searchParams);
      const headers = report.columns.map((c) => c.label);
      const rows = report.rows.map((row) =>
        report.columns.map((c) => {
          const value = row[c.key];
          return value === null || value === undefined ? "" : value;
        }),
      );
      const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Report");
      const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
      const body = new Uint8Array(buffer);
      const slug = ADMISSIONS_REPORT_LABELS[reportIdRaw]
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      return new NextResponse(body, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="admissions-${slug}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const { filename, csv } = await exportAdmissionsReportCsv(reportIdRaw, url.searchParams);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
