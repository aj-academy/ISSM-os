import { NextResponse } from "next/server";
import { isAppError } from "@/lib/errors/app-error";
import {
  exportAcademicReportDataset,
  type AcademicReportCategoryKey,
} from "@/server/services/academics/reports-hub";

const VALID_CATEGORIES = new Set<AcademicReportCategoryKey>([
  "students",
  "faculty",
  "attendance",
  "assessments",
  "marks",
  "timetable",
  "documents",
  "houses-mentors",
]);

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? "" : String(value);
  // Guard spreadsheet formula injection on CSV/Excel cells.
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function escapeXml(value: string | number | null | undefined): string {
  const raw = value == null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return safe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildCsv(columns: string[], rows: Array<Array<string | number | null>>): string {
  const lines = [
    columns.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

function buildExcelXml(
  title: string,
  columns: string[],
  rows: Array<Array<string | number | null>>,
): string {
  const headerXml = `<Row>${columns
    .map((col) => `<Cell><Data ss:Type="String">${escapeXml(col)}</Data></Cell>`)
    .join("")}</Row>`;
  const bodyXml = rows
    .map(
      (row) =>
        `<Row>${row
          .map((cell) => {
            const isNumber = typeof cell === "number" && Number.isFinite(cell);
            return `<Cell><Data ss:Type="${isNumber ? "Number" : "String"}">${escapeXml(cell)}</Data></Cell>`;
          })
          .join("")}</Row>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${escapeXml(title.slice(0, 31))}">
    <Table>${headerXml}${bodyXml}</Table>
  </Worksheet>
</Workbook>`;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const category = url.searchParams.get("category") as AcademicReportCategoryKey | null;
    const format = (url.searchParams.get("format") ?? "csv").toLowerCase();

    if (!category || !VALID_CATEGORIES.has(category)) {
      return NextResponse.json({ error: "Invalid report category." }, { status: 400 });
    }
    if (format !== "csv" && format !== "excel") {
      return NextResponse.json({ error: "Invalid export format. Use csv or excel." }, { status: 400 });
    }

    const dataset = await exportAcademicReportDataset({
      category,
      filters: {
        programmeId: url.searchParams.get("programmeId") || undefined,
        academicYearId: url.searchParams.get("academicYearId") || undefined,
        batchId: url.searchParams.get("batchId") || undefined,
        semesterId: url.searchParams.get("semesterId") || undefined,
        sectionId: url.searchParams.get("sectionId") || undefined,
        dateFrom: url.searchParams.get("dateFrom") || undefined,
        dateTo: url.searchParams.get("dateTo") || undefined,
      },
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    if (format === "excel") {
      const xml = buildExcelXml(dataset.title, dataset.columns, dataset.rows);
      return new NextResponse(xml, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.ms-excel; charset=utf-8",
          "Content-Disposition": `attachment; filename="${dataset.filenameBase}-${dateStamp}.xls"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const csv = buildCsv(dataset.columns, dataset.rows);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${dataset.filenameBase}-${dateStamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (isAppError(error)) {
      const status =
        error.code === "UNAUTHENTICATED"
          ? 401
          : error.code === "FORBIDDEN"
            ? 403
            : error.code === "VALIDATION_ERROR"
              ? 400
              : 500;
      return NextResponse.json({ error: error.safeMessage }, { status });
    }
    return NextResponse.json({ error: "Report export failed." }, { status: 500 });
  }
}
