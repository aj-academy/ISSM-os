import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  calculateAttendancePercentage,
  displayConductOrLifecycle,
  EXCLUDED_CONDUCT_STATUSES,
  isAttendedStatus,
  isAbsentStatus,
  isConductedForCalculation,
  isCountedStudentStatus,
  TWICE_DAILY_SLOT_DEFAULTS,
} from "@/lib/attendance/policy";
import {
  ATTENDANCE_REPORT_MAX_RANGE_DAYS,
  attendanceExportFilename,
  parseAttendanceReportFilters,
} from "@/lib/attendance/report-query";
import { escapeCsvCell, toCsv } from "@/lib/imports/csv";
import { summarizeStatusCounts } from "@/server/services/attendance/calculation";
import { ATTENDANCE_STATUSES, type AttendanceStatus } from "@/types/attendance";

const uuid = "11111111-1111-4111-8111-111111111111";

function readSource(relative: string) {
  return readFileSync(path.resolve(process.cwd(), relative), "utf8");
}

/** Mirrors PERIOD_WISE + CONDUCTED filtering in academic % (TWICE_DAILY excluded). */
function statusesForAcademicPercent(
  rows: Array<{
    mode: "PERIOD_WISE" | "TWICE_DAILY";
    conduct: Parameters<typeof isConductedForCalculation>[0];
    status: AttendanceStatus;
  }>,
): AttendanceStatus[] {
  return rows
    .filter((row) => row.mode === "PERIOD_WISE" && isConductedForCalculation(row.conduct))
    .map((row) => row.status);
}

const SHORTAGE_EXPORT_HEADERS = [
  "Register No.",
  "Student",
  "Programme",
  "Batch",
  "Semester",
  "Section",
  "Counted Periods",
  "Attended Periods",
  "Present",
  "OD",
  "Absent",
  "Attendance %",
  "Status",
];

describe("ATT-REPORT Phase 9E attendance reports (policy + query + CSV)", () => {
  it("ATT-REPORT-01 shortage uses strict <75% (74.99% is below threshold)", () => {
    const statuses = [
      ...Array(7499).fill("PRESENT" as const),
      ...Array(2501).fill("ABSENT" as const),
    ];
    const result = calculateAttendancePercentage(statuses, 75);
    expect(result.percentage).toBe(74.99);
    expect(result.meetsThreshold).toBe(false);
    expect(result.statusLabel).toBe("Below 75% Requirement");
  });

  it("ATT-REPORT-02 exactly 75% is not shortage (meetsThreshold true)", () => {
    const result = calculateAttendancePercentage(
      [...Array(75).fill("PRESENT" as const), ...Array(25).fill("ABSENT" as const)],
      75,
    );
    expect(result.percentage).toBe(75);
    expect(result.meetsThreshold).toBe(true);
    expect(result.statusLabel).toBe("Meets 75% Requirement");
  });

  it("ATT-REPORT-03 zero counted sessions — not 0% shortage (ok false, percentage null)", () => {
    const empty = calculateAttendancePercentage([]);
    expect(empty.ok).toBe(false);
    expect(empty.reason).toBe("NO_COUNTABLE_SESSIONS");
    expect(empty.percentage).toBeNull();
    expect(empty.meetsThreshold).toBeNull();
    expect(empty.statusLabel).toBe("No conducted classes recorded yet.");
  });

  it("ATT-REPORT-04 OD counts as attended", () => {
    expect(isAttendedStatus("OD")).toBe(true);
    expect(isCountedStudentStatus("OD")).toBe(true);
    const result = calculateAttendancePercentage(["OD", "ABSENT"], 75);
    expect(result.attendedCount).toBe(1);
    expect(result.countedSessions).toBe(2);
    expect(result.percentage).toBe(50);
  });

  it("ATT-REPORT-05 ABSENT counts as not attended", () => {
    expect(isAbsentStatus("ABSENT")).toBe(true);
    expect(isAttendedStatus("ABSENT")).toBe(false);
    const result = calculateAttendancePercentage(["PRESENT", "ABSENT"], 75);
    expect(result.attendedCount).toBe(1);
    expect(result.percentage).toBe(50);
  });

  it("ATT-REPORT-06/07 morning & afternoon (TWICE_DAILY) excluded from academic % formula", () => {
    expect(TWICE_DAILY_SLOT_DEFAULTS.MORNING.localTime).toBe("09:00");
    expect(TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON.localTime).toBe("13:30");

    const mixed = statusesForAcademicPercent([
      { mode: "TWICE_DAILY", conduct: "CONDUCTED", status: "PRESENT" },
      { mode: "TWICE_DAILY", conduct: "CONDUCTED", status: "ABSENT" },
      { mode: "PERIOD_WISE", conduct: "CONDUCTED", status: "PRESENT" },
      { mode: "PERIOD_WISE", conduct: "CONDUCTED", status: "ABSENT" },
    ]);
    expect(mixed).toEqual(["PRESENT", "ABSENT"]);
    const summary = summarizeStatusCounts(mixed);
    expect(summary.countedSessions).toBe(2);
    expect(summary.percentage).toBe(50);

    const periodOnly = statusesForAcademicPercent([
      { mode: "PERIOD_WISE", conduct: "CONDUCTED", status: "PRESENT" },
    ]);
    expect(periodOnly).toEqual(["PRESENT"]);
    expect(summarizeStatusCounts(periodOnly).percentage).toBe(100);
  });

  it("ATT-REPORT-08..11 non-conducted conduct statuses excluded from calculation", () => {
    expect(isConductedForCalculation("CONDUCTED")).toBe(true);
    for (const conduct of EXCLUDED_CONDUCT_STATUSES) {
      expect(isConductedForCalculation(conduct)).toBe(false);
      expect(
        statusesForAcademicPercent([
          { mode: "PERIOD_WISE", conduct, status: "PRESENT" },
          { mode: "PERIOD_WISE", conduct: "CONDUCTED", status: "ABSENT" },
        ]),
      ).toEqual(["ABSENT"]);
    }
    expect(EXCLUDED_CONDUCT_STATUSES).toEqual([
      "NO_CLASS",
      "FACULTY_LEAVE",
      "COLLEGE_LEAVE",
      "CANCELLED",
    ]);
  });

  it("ATT-REPORT-12 subject-wise percentage reference (60P + 15OD + 20A = 78.95%)", () => {
    const statuses = [
      ...Array(60).fill("PRESENT" as const),
      ...Array(15).fill("OD" as const),
      ...Array(20).fill("ABSENT" as const),
    ];
    const result = summarizeStatusCounts(statuses);
    expect(result.attendedCount).toBe(75);
    expect(result.countedSessions).toBe(95);
    expect(result.percentage).toBe(78.95);
    expect(result.displayPercentage).toBe("78.95%");
    expect(result.meetsThreshold).toBe(true);
  });

  it("ATT-REPORT-13 section scope filters — valid dates; sectionId optional UUID", () => {
    const parsed = parseAttendanceReportFilters(
      { from: "2026-09-01", to: "2026-09-24", sectionId: uuid },
      { fromDate: "2026-09-24", toDate: "2026-09-24" },
    );
    expect(parsed.fromDate).toBe("2026-09-01");
    expect(parsed.toDate).toBe("2026-09-24");
    expect(parsed.sectionId).toBe(uuid);

    const withoutSection = parseAttendanceReportFilters(
      { from: "2026-09-01", to: "2026-09-24" },
      { fromDate: "2026-09-24", toDate: "2026-09-24" },
    );
    expect(withoutSection.sectionId).toBeUndefined();

    expect(() =>
      parseAttendanceReportFilters(
        { from: "2026-09-01", to: "2026-09-24", sectionId: "not-a-uuid" },
        { fromDate: "2026-09-24", toDate: "2026-09-24" },
      ),
    ).toThrow();

    expect(() =>
      parseAttendanceReportFilters(
        { from: "not-a-date", to: "2026-09-24" },
        { fromDate: "2026-09-24", toDate: "2026-09-24" },
      ),
    ).toThrow(/YYYY-MM-DD/);
  });

  it("ATT-REPORT-14/15 pending display — Draft vs Submitted lifecycle labels", () => {
    expect(
      displayConductOrLifecycle({ lifecycleStatus: "DRAFT", conductStatus: "CONDUCTED" }),
    ).toBe("Draft");
    expect(
      displayConductOrLifecycle({ lifecycleStatus: "SUBMITTED", conductStatus: "CONDUCTED" }),
    ).toBe("Submitted");
    expect(
      displayConductOrLifecycle({ lifecycleStatus: "LOCKED", conductStatus: "CONDUCTED" }),
    ).toBe("Submitted");
    expect(displayConductOrLifecycle({ lifecycleStatus: null, conductStatus: null })).toBe(
      "Not Started",
    );
  });

  it("ATT-REPORT-16..19 auth matrix — report viewers vs student status surface", () => {
    expect(ATTENDANCE_STATUSES).toEqual(["PRESENT", "ABSENT", "OD"]);
    expect(ATTENDANCE_STATUSES as readonly string[]).not.toContain("LEAVE");

    const authz = readSource("src/server/authz/attendance-access.ts");
    expect(authz).toContain("requireAttendanceOversight");
    expect(authz).toContain("requireAttendanceCorrectionReviewer");
    expect(authz).toContain("FACULTY_COORDINATOR");
    expect(authz).toContain("Only Faculty Coordinators can review attendance corrections.");

    const reports = readSource("src/server/services/attendance/reports.ts");
    expect(reports).toContain("requireReportViewer");
    expect(reports).toContain("requireAttendanceOversight");
    expect(reports).toContain("You do not have access to this attendance data.");

    const route = readSource("src/app/api/attendance/export/route.ts");
    expect(route).toContain("requireReportViewer");
  });

  it("ATT-REPORT-20 CSV formula injection + shortage export header hygiene", () => {
    const escaped = escapeCsvCell("=1+1");
    expect(escaped.startsWith('"') || escaped.startsWith("'")).toBe(true);
    expect(escaped).not.toBe("=1+1");

    const csv = toCsv(["Name", "Note"], [["Alice", "=1+1"], ["Bob", "+cmd"]]);
    expect(csv).toContain("'=1+1");
    expect(csv.split("\r\n")[1]).not.toMatch(/^=1\+1/);

    expect(attendanceExportFilename("shortage", "2026-09-24")).toBe(
      "attendance-shortage-2026-09-24.csv",
    );

    const forbidden = ["email", "mobile", "phone", "address"];
    for (const header of SHORTAGE_EXPORT_HEADERS) {
      const normalized = header.toLowerCase();
      for (const field of forbidden) {
        expect(normalized).not.toContain(field);
      }
    }

    expect(toCsv(["A"], [["x"]])).not.toMatch(/^\uFEFF/);
  });

  it("rejects date range when from is after to", () => {
    expect(() =>
      parseAttendanceReportFilters(
        { from: "2026-09-25", to: "2026-09-01" },
        { fromDate: "2026-09-24", toDate: "2026-09-24" },
      ),
    ).toThrow(/valid date range/i);
  });

  it(`rejects date ranges longer than ${ATTENDANCE_REPORT_MAX_RANGE_DAYS} days`, () => {
    expect(ATTENDANCE_REPORT_MAX_RANGE_DAYS).toBe(120);
    expect(() =>
      parseAttendanceReportFilters(
        { from: "2026-01-01", to: "2026-06-01" },
        { fromDate: "2026-09-24", toDate: "2026-09-24" },
      ),
    ).toThrow(/120 days/);
  });
});
