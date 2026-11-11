import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyExistingHashDuplicates,
  previewAttendanceImport,
} from "@/lib/hr/attendance-import";
import {
  applyExistingDailySummaryHashDuplicates,
  detectAttendanceImportFormat,
  parseEsslDateDDMMYYYY,
  parseVerifiedPunchRecords,
  previewDailySummaryImport,
  summarizeDailySummaryImportPreview,
} from "@/lib/hr/essl-daily-summary-import";
import { filterAttendanceDayRows } from "@/lib/hr/attendance-dashboard";

const FIXTURE = readFileSync(
  path.resolve(process.cwd(), "fixtures/hr/synthetic-essl-daily-summary-sample.csv"),
  "utf8",
);

const RAW_PUNCH = `Employee Code,Punch Time,Device,Direction
SYN-1001,2026-11-10 09:02:11,MB20-DEMO-1,IN
`;

describe("eSSL daily-summary CSV import", () => {
  it("detects daily-summary vs raw-punch formats without breaking raw punch", () => {
    expect(detectAttendanceImportFormat(FIXTURE)).toBe("DAILY_SUMMARY");
    expect(detectAttendanceImportFormat(RAW_PUNCH)).toBe("RAW_PUNCH");
    const rawPreview = previewAttendanceImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: RAW_PUNCH,
      employeeCodeToId: new Map([["syn-1001", "emp-1"]]),
    });
    expect(rawPreview.acceptedCount).toBe(1);
    expect(rawPreview.format).toBe("RAW_PUNCH");
  });

  it("parses Degination header and DD-MM-YYYY dates explicitly", () => {
    expect(parseEsslDateDDMMYYYY("26-09-2026")).toBe("2026-09-26");
    expect(parseEsslDateDDMMYYYY("25/10/2026")).toBe("2026-10-25");
    expect(parseEsslDateDDMMYYYY("2026-09-26")).toBeNull();
    expect(parseEsslDateDDMMYYYY("13-13-2026")).toBeNull();

    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: FIXTURE,
      employeeCodeToId: new Map([
        ["syn-1001", "emp-1"],
        ["syn-1002", "emp-2"],
        ["syn-1003", "emp-3"],
      ]),
    });
    expect(preview.rows.some((row) => row.vendorDesignation === "Coordinator")).toBe(true);
    expect(preview.dateRange).toEqual({ from: "2026-09-26", to: "2026-10-25" });
  });

  it("preserves vendor statuses and does not extract punches for Absent/WeeklyOff", () => {
    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: FIXTURE,
      employeeCodeToId: new Map([
        ["syn-1001", "emp-1"],
        ["syn-1002", "emp-2"],
        ["syn-1003", "emp-3"],
      ]),
      companyMaps: new Map([
        ["issm c1", { campusId: "c1", mappingStatus: "APPROVED" }],
        ["issm- c2", { campusId: "c2", mappingStatus: "APPROVED" }],
        ["default", { campusId: "c0", mappingStatus: "APPROVED" }],
      ]),
    });
    const weeklyOff = preview.rows.find(
      (row) => row.vendorStatus === "WeeklyOff" && row.vendorEmployeeCode === "SYN-1001",
    );
    const absent = preview.rows.find((row) => row.vendorStatus === "Absent");
    expect(weeklyOff?.extractablePunches).toEqual([]);
    expect(absent?.extractablePunches).toEqual([]);
    expect(weeklyOff?.reviewFlags).toContain("NO_PUNCH_EXPECTED");
    expect(preview.rows.map((row) => row.vendorStatus)).toEqual(
      expect.arrayContaining(["Present", "WeeklyOff", "Absent", "No OutPunch", "HalfDay"]),
    );
  });

  it("uses BLOCKED_MAPPING when company maps are unapproved, separate from punch review", () => {
    const blocked = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: FIXTURE,
      employeeCodeToId: new Map([
        ["syn-1001", "emp-1"],
        ["syn-1002", "emp-2"],
        ["syn-1003", "emp-3"],
      ]),
    });
    expect(blocked.blockedMappingCount).toBeGreaterThan(0);
    expect(blocked.acceptedCount).toBe(0);
    expect(blocked.rows.every((row) => row.validationState !== "ACCEPTED")).toBe(true);

    const approved = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: FIXTURE,
      employeeCodeToId: new Map([
        ["syn-1001", "emp-1"],
        ["syn-1002", "emp-2"],
        ["syn-1003", "emp-3"],
      ]),
      companyMaps: new Map([
        ["issm c1", { campusId: "c1", mappingStatus: "APPROVED" }],
        ["issm- c2", { campusId: "c2", mappingStatus: "APPROVED" }],
        ["default", { campusId: "c0", mappingStatus: "APPROVED" }],
      ]),
    });
    expect(approved.blockedMappingCount).toBe(0);
    expect(approved.extractablePunchCount).toBeGreaterThan(0);
    expect(approved.acceptedCount + approved.needsReviewCount).toBeGreaterThan(0);
  });

  it("extracts only verified IN/OUT punch tokens and flags SE / missing OUT / unmatched", () => {
    const parsed = parseVerifiedPunchRecords({
      punchRecordsRaw: "09:05:in(MB20),13:00:SE,14:00:in(MB20),18:00:out(MB20)",
      attendanceDate: "2026-09-26",
      sourceSystem: "SYNTHETIC_TEST",
      vendorEmployeeCode: "SYN-1003",
      deviceCode: "MB20",
    });
    expect(parsed.hasSeMarker).toBe(true);
    expect(parsed.extractable.map((row) => row.direction)).toEqual(["IN", "IN", "OUT"]);
    expect(parsed.ambiguous.some((row) => /SE marker/i.test(row.reason))).toBe(true);

    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: FIXTURE,
      employeeCodeToId: new Map([
        ["syn-1001", "emp-1"],
        ["syn-1002", "emp-2"],
        ["syn-1003", "emp-3"],
      ]),
      companyMaps: new Map([
        ["issm c1", { campusId: "c1", mappingStatus: "APPROVED" }],
        ["issm- c2", { campusId: "c2", mappingStatus: "APPROVED" }],
        ["default", { campusId: "c0", mappingStatus: "APPROVED" }],
      ]),
    });
    const summary = summarizeDailySummaryImportPreview(preview);
    expect(summary.format).toBe("DAILY_SUMMARY");
    expect(summary.totalRecords).toBe(9);
    expect(summary.unmatchedEmployeeCodes).toBe(1);
    expect(summary.missingOutRecords).toBeGreaterThanOrEqual(1);
    expect(summary.extractablePunches).toBeGreaterThan(0);
    expect(summary.ambiguousEvents).toBeGreaterThan(0);
    expect(summary.companyLabels).toEqual(
      expect.arrayContaining(["Default", "ISSM C1", "ISSM- C2"]),
    );
    expect(preview.rows.find((row) => row.vendorEmployeeCode === "SYN-UNKNOWN")?.validationState).toBe(
      "UNMATCHED",
    );
  });

  it("is idempotent on content-hash for repeated daily-summary preview", () => {
    const first = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: FIXTURE,
      employeeCodeToId: new Map([
        ["syn-1001", "emp-1"],
        ["syn-1002", "emp-2"],
        ["syn-1003", "emp-3"],
      ]),
    });
    const hashes = new Set(
      first.rows
        .filter(
          (row) =>
            row.validationState === "ACCEPTED" ||
            row.validationState === "NEEDS_REVIEW" ||
            row.validationState === "BLOCKED_MAPPING",
        )
        .map((row) => row.summaryContentHash),
    );
    const second = applyExistingDailySummaryHashDuplicates(first, hashes);
    expect(second.acceptedCount).toBe(0);
    expect(second.needsReviewCount).toBe(0);
    expect(second.blockedMappingCount).toBe(0);
    expect(second.duplicateCount).toBeGreaterThan(0);

    const punchPreview = previewAttendanceImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: RAW_PUNCH,
      employeeCodeToId: new Map([["syn-1001", "emp-1"]]),
    });
    const punchDup = applyExistingHashDuplicates(
      punchPreview,
      new Set([punchPreview.rows[0]!.contentHash]),
    );
    expect(punchDup.acceptedCount).toBe(0);
    expect(punchDup.duplicateCount).toBe(1);
  });

  it("supports campus and employee dashboard filters", () => {
    const filtered = filterAttendanceDayRows(
      [
        {
          key: "1",
          employeeId: "emp-1",
          employeeName: "Ada",
          employeeCode: "E1",
          departmentName: "Admin",
          campusName: "ISSM C1",
          attendanceDate: "2026-09-26",
          punchTimestamps: ["09:15"],
          punchTimestampsRaw: ["09:15"],
          totalPunches: 1,
          importSources: ["ESSL_CSV"],
          lastImportedAt: "2026-09-26T12:00:00.000Z",
        },
        {
          key: "2",
          employeeId: "emp-2",
          employeeName: "Beau",
          employeeCode: "E2",
          departmentName: "Finance",
          campusName: "ISSM C2",
          attendanceDate: "2026-09-26",
          punchTimestamps: ["21:00"],
          punchTimestampsRaw: ["21:00"],
          totalPunches: 1,
          importSources: ["ESSL_CSV"],
          lastImportedAt: "2026-09-26T12:00:00.000Z",
        },
      ],
      { campus: "issm c1", employeeId: "emp-1", department: "admin" },
    );
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.employeeCode).toBe("E1");
  });
});
