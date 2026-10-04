import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { escapeCsvCell, toCsv } from "@/lib/imports/csv";
import {
  expandStudentJourneyRowsForCsv,
  formatPlacementCompanyReportCsv,
  formatPlacementDriveReportCsv,
  formatPlacementStudentJourneyReportCsv,
  placementReportCsvDate,
  placementReportCsvFilename,
  placementReportExportHref,
  PLACEMENT_REPORT_CSV_LIMIT_MESSAGE,
  PLACEMENT_REPORT_CSV_MAX_ROWS,
  PLACEMENT_REPORT_EXPORT_PATH,
  PLACEMENT_STUDENT_JOURNEY_CSV_GRAIN,
} from "@/lib/placement/reports-export";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import { canViewPlacementReports } from "@/server/authz/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function parseCsvLines(csv: string) {
  const text = csv.replace(/^\uFEFF/, "");
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}

const companyRow = (overrides: Partial<PlacementCompanyReportRow> = {}): PlacementCompanyReportRow => ({
  company_id: "11111111-1111-4111-8111-111111111111",
  company_name: "Acme Corp",
  company_status: "ACTIVE",
  drive_count: 2,
  eligible_students: 10,
  registered_students: 8,
  present_students: 7,
  final_selected_students: 3,
  offers_issued: 4,
  offers_accepted: 2,
  awaiting_joining: 1,
  joined: 1,
  not_joined: 0,
  ...overrides,
});

const driveRow = (overrides: Partial<PlacementDriveReportRow> = {}): PlacementDriveReportRow => ({
  drive_id: "33333333-3333-4333-8333-333333333333",
  drive_code: "D1",
  drive_title: "Campus Hiring",
  company_id: "11111111-1111-4111-8111-111111111111",
  company_name: "Acme Corp",
  job_role: "SDE",
  location: "Chennai",
  drive_status: "OPEN",
  drive_start_at: "2026-03-10T18:30:00.000Z",
  eligible_students: 5,
  registered_students: 4,
  present_students: 3,
  final_selected_students: 2,
  offers_issued: 2,
  offers_accepted: 1,
  awaiting_joining: 0,
  joined: 1,
  not_joined: 0,
  ...overrides,
});

const journeyRow = (
  overrides: Partial<PlacementStudentJourneyRow> = {},
): PlacementStudentJourneyRow => ({
  student_id: "66666666-6666-4666-8666-666666666666",
  full_name: "Alice Student",
  register_number: "REG001",
  drive_id: "33333333-3333-4333-8333-333333333333",
  drive_code: "D1",
  drive_title: "Campus Hiring",
  company_id: "11111111-1111-4111-8111-111111111111",
  company_name: "Acme Corp",
  eligibility: "ELIGIBLE",
  registration: "REGISTERED",
  attendance: "PRESENT",
  assessment: "NO_ASSESSMENT",
  selection_summary: null,
  final_selection: "SELECTED",
  offer_count: 0,
  offers: [],
  ...overrides,
});

describe("placement report CSV formatters", () => {
  it("documents Student × Drive × Offer grain and preserves multiple offers", () => {
    expect(PLACEMENT_STUDENT_JOURNEY_CSV_GRAIN).toBe("student_drive_offer");
    const row = journeyRow({
      offer_count: 2,
      offers: [
        {
          offer_id: "aaaa1111-1111-4111-8111-111111111111",
          status: "ACCEPTED",
          published_at: "2026-03-20T00:00:00Z",
          offer_date: "2026-03-19",
          expected_joining_date: "2026-06-01",
          joining: {
            joining_id: "bbbb1111-1111-4111-8111-111111111111",
            status: "JOINED",
            actual_joining_date: "2026-06-02",
            finalized_at: "2026-06-02T10:00:00Z",
          },
        },
        {
          offer_id: "aaaa2222-2222-4222-8222-222222222222",
          status: "DECLINED",
          published_at: "2026-03-21T00:00:00Z",
          offer_date: "2026-03-20",
          expected_joining_date: null,
          joining: null,
        },
      ],
    });
    const expanded = expandStudentJourneyRowsForCsv([row]);
    expect(expanded).toHaveLength(2);
    expect(expanded[0]).toContain("Accepted");
    expect(expanded[0]).toContain("Joined");
    expect(expanded[0]).toContain("2026-06-02");
    expect(expanded[1]).toContain("Declined");
    const csv = formatPlacementStudentJourneyReportCsv([row]);
    expect(csv).not.toMatch(/winning|best offer|placed students/i);
    expect(parseCsvLines(csv)).toHaveLength(3); // header + 2
  });

  it("emits one blank-offer row when a journey has no offers", () => {
    const expanded = expandStudentJourneyRowsForCsv([journeyRow()]);
    expect(expanded).toHaveLength(1);
    expect(expanded[0]!.slice(-5)).toEqual(["", "", "", "", ""]);
  });

  it("uses finalized_at for NOT_JOINED and actual_joining_date for JOINED", () => {
    const row = journeyRow({
      offer_count: 1,
      offers: [
        {
          offer_id: "aaaa1111-1111-4111-8111-111111111111",
          status: "ACCEPTED",
          published_at: "2026-03-20T00:00:00Z",
          offer_date: "2026-03-19",
          expected_joining_date: "2026-06-01",
          joining: {
            joining_id: "bbbb1111-1111-4111-8111-111111111111",
            status: "NOT_JOINED",
            actual_joining_date: null,
            finalized_at: "2026-07-15T10:00:00Z",
          },
        },
      ],
    });
    const line = expandStudentJourneyRowsForCsv([row])[0]!;
    expect(line).toContain("Not Joined");
    expect(line).toContain("2026-07-15");
    expect(line).not.toContain("undefined");
  });

  it("formats company and drive grains with deterministic headers and dates", () => {
    const companyCsv = formatPlacementCompanyReportCsv([
      companyRow({ company_name: 'ABC "Global" Ltd' }),
      companyRow({ company_id: "22222222-2222-4222-8222-222222222222", company_name: "ACME, India" }),
    ]);
    const companyLines = parseCsvLines(companyCsv);
    expect(companyLines[0]).toContain("Company");
    expect(companyLines[0]).toContain("Offers Issued");
    expect(companyLines[0]).not.toMatch(/Placed|Placement Rate/i);
    expect(companyLines).toHaveLength(3);
    expect(companyCsv).toContain('"ABC ""Global"" Ltd"');
    expect(companyCsv).toContain('"ACME, India"');

    const driveCsv = formatPlacementDriveReportCsv([driveRow()]);
    expect(driveCsv).toContain("Drive Date");
    expect(driveCsv).toContain("2026-03-10");
    expect(placementReportCsvDate("2026-04-01")).toBe("2026-04-01");
    expect(placementReportCsvDate(null)).toBe("");
  });

  it("returns headers-only CSV for zero rows", () => {
    expect(parseCsvLines(formatPlacementCompanyReportCsv([]))).toHaveLength(1);
    expect(parseCsvLines(formatPlacementDriveReportCsv([]))).toHaveLength(1);
    expect(parseCsvLines(formatPlacementStudentJourneyReportCsv([]))).toHaveLength(1);
  });

  it("escapes Unicode, quotes, commas, and formula prefixes via shared CSV helpers", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell("+123")).toBe("'+123");
    expect(escapeCsvCell("-10+20")).toBe("'-10+20");
    expect(escapeCsvCell("@cmd")).toBe("'@cmd");
    expect(escapeCsvCell("42")).toBe("42");
    const csv = toCsv(["Name"], [["O'Connor"], ["தமிழ்"], ["José"], ['Say "Hi"\nplease']]);
    expect(csv).toContain("O'Connor");
    expect(csv).toContain("தமிழ்");
    expect(csv).toContain("José");
    expect(csv).toContain('"Say ""Hi""\nplease"');
  });

  it("rejects exports above the row limit without silent truncation", () => {
    const rows = Array.from({ length: PLACEMENT_REPORT_CSV_MAX_ROWS + 1 }, (_, i) =>
      companyRow({
        company_id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
        company_name: `Co ${i}`,
      }),
    );
    expect(() => formatPlacementCompanyReportCsv(rows)).toThrow("PLACEMENT_REPORT_CSV_LIMIT_EXCEEDED");
    expect(PLACEMENT_REPORT_CSV_LIMIT_MESSAGE).toContain("10,000");
  });

  it("builds export filenames and filter hrefs without page/institutionId", () => {
    expect(placementReportCsvFilename("companies", "2026-09-26")).toBe(
      "placement-company-report-2026-09-26.csv",
    );
    expect(placementReportCsvFilename("drives", "2026-09-26")).toBe(
      "placement-drive-report-2026-09-26.csv",
    );
    expect(placementReportCsvFilename("students", "2026-09-26")).toBe(
      "placement-student-journey-report-2026-09-26.csv",
    );
    const href = placementReportExportHref({
      report: "drives",
      search: "sde",
      companyId: "11111111-1111-4111-8111-111111111111",
      driveStatus: "OPEN",
      dateFrom: "2026-03-01",
      dateTo: "2026-03-31",
    });
    expect(href.startsWith(PLACEMENT_REPORT_EXPORT_PATH)).toBe(true);
    expect(href).toContain("report=drives");
    expect(href).toContain("search=sde");
    expect(href).toContain("driveStatus=OPEN");
    expect(href).not.toContain("page=");
    expect(href).not.toContain("pageSize=");
    expect(href).not.toContain("institutionId");
  });
});

describe("placement report CSV authz and wiring", () => {
  const route = read("src/app/api/placements/reports/export/route.ts");
  const exportService = read("src/server/services/placement/reports-export.ts");
  const reportsService = read("src/server/services/placement/reports.ts");
  const workspace = read("src/components/placement/reports-workspace.tsx");
  const formatter = read("src/lib/placement/reports-export.ts");
  const page = read("src/app/(protected)/placements/reports/page.tsx");

  it("gates export through Placement reports authz (not UI-only)", () => {
    expect(canViewPlacementReports(["MODULE_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canViewPlacementReports(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["STUDENT"])).toBe(false);
    expect(canViewPlacementReports(["FACULTY"])).toBe(false);
    expect(canViewPlacementReports([])).toBe(false);
    expect(exportService).toContain("collectPlacementCompanyReportRows");
    expect(exportService).toContain("collectPlacementDriveReportRows");
    expect(exportService).toContain("collectPlacementStudentJourneyReportRows");
    expect(reportsService).toContain("requireReporter");
    expect(reportsService).toContain("assertCanViewPlacementReports");
    expect(route).toContain("exportPlacementReportCsv");
    expect(route).toContain("UNAUTHENTICATED");
    expect(route).toContain("MODULE_LOGIN.PLACEMENTS");
  });

  it("rejects client institutionId and ignores page/pageSize for export scope", () => {
    expect(exportService).toContain("institutionId");
    expect(exportService).toContain("FORBIDDEN");
    expect(exportService).toContain('key === "page"');
    expect(exportService).toContain('key === "pageSize"');
    expect(exportService).toContain("PLACEMENT_REPORT_CSV_MAX_ROWS");
    expect(exportService).toContain("PLACEMENT_REPORT_CSV_LIMIT_MESSAGE");
  });

  it("wires Download Report in the reports workspace without PDF or dashboard edits", () => {
    expect(workspace).toContain("Download Report");
    expect(workspace).toContain("Excel (.xlsx)");
    expect(workspace).toContain("CSV (.csv)");
    expect(workspace).toContain("placementReportExportHref");
    expect(workspace).not.toContain("Export PDF");
    expect(page).not.toContain("Export CSV");
    expect(formatter).toContain("toCsv");
    expect(formatter).toContain("\\uFEFF");
    expect(formatter).not.toMatch(/\bemail\b|\bphone\b|\baddress\b|\bdob\b/i);
    expect(reportsService).not.toContain('.insert(');
    expect(exportService).not.toContain("writeAuditLog");
  });

  it("reuses canonical collectors rather than recalculating metrics in the formatter", () => {
    expect(formatter).not.toContain("from(\"placement_");
    expect(formatter).not.toContain("published_at IS NOT NULL");
    expect(formatter).toContain("row.offers_issued");
    expect(formatter).toContain("row.offers_accepted");
    expect(exportService).toContain("formatPlacementCompanyReportCsv");
  });
});
