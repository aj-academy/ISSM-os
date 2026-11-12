import { describe, expect, it } from "vitest";
import { escapeCsvCell, toCsv } from "@/lib/imports/csv";
import {
  applyExistingHashDuplicates,
  buildAttendanceRawEventInserts,
  previewAttendanceImport,
  summarizeAttendanceImportPreview,
} from "@/lib/hr/attendance-import";
import {
  attendanceDateInKolkata,
  buildAttendanceDayRows,
  filterAttendanceDayRows,
  paginateRows,
} from "@/lib/hr/attendance-dashboard";

const SAMPLE = `Employee Code,Punch Time,Device,Direction
E1001,2026-11-10 09:01:00,MB20-01,IN
E1001,2026-11-10 18:05:00,MB20-01,OUT
E1001,2026-11-10 09:01:00,MB20-01,IN
E9999,2026-11-10 10:00:00,MB20-01,IN
E1002,not-a-date,MB20-01,IN
`;

describe("HR attendance dashboard helpers", () => {
  it("summarizes preview counts for confirmation UI", () => {
    const preview = previewAttendanceImport({
      sourceSystem: "ESSL_CSV",
      csvText: SAMPLE,
      employeeCodeToId: new Map([
        ["e1001", "emp-1"],
        ["e1002", "emp-2"],
      ]),
    });
    const summary = summarizeAttendanceImportPreview(preview);
    expect(summary.totalRecords).toBe(5);
    expect(summary.validRecords).toBe(2);
    expect(summary.importableRecords).toBe(2);
    expect(summary.duplicateRecords).toBe(1);
    expect(summary.unmatchedEmployeeCodes).toBe(1);
    expect(summary.invalidTimestamps).toBeGreaterThanOrEqual(1);
  });

  it("marks stored content hashes as duplicates before insert", () => {
    const preview = previewAttendanceImport({
      sourceSystem: "ESSL_CSV",
      csvText: SAMPLE,
      employeeCodeToId: new Map([["e1001", "emp-1"]]),
    });
    const accepted = preview.rows.find((row) => row.validationState === "ACCEPTED");
    expect(accepted?.contentHash).toBeTruthy();
    const next = applyExistingHashDuplicates(preview, new Set([accepted!.contentHash]));
    expect(next.acceptedCount).toBe(preview.acceptedCount - 1);
    expect(next.duplicateCount).toBe(preview.duplicateCount + 1);
  });

  it("builds insert payloads only for accepted rows and preserves raw timestamps", () => {
    const preview = previewAttendanceImport({
      sourceSystem: "ESSL_CSV",
      csvText: SAMPLE,
      employeeCodeToId: new Map([["e1001", "emp-1"]]),
    });
    const inserts = buildAttendanceRawEventInserts({
      institutionId: "inst-1",
      importBatchId: "batch-1",
      sourceSystem: "ESSL_CSV",
      rows: preview.rows,
    });
    expect(inserts.length).toBe(preview.acceptedCount);
    expect(inserts.every((row) => row.validation_state === "ACCEPTED")).toBe(true);
    expect(inserts[0]?.punched_at_raw).toMatch(/2026-11-10/);
    expect(inserts.every((row) => row.institution_id === "inst-1")).toBe(true);
  });

  it("groups punches by employee and Asia/Kolkata date without inventing status", () => {
    const date = attendanceDateInKolkata("2026-11-10T03:31:00.000Z");
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const rows = buildAttendanceDayRows([
      {
        id: "1",
        hrEmployeeId: "emp-1",
        vendorEmployeeCode: "E1001",
        punchedAt: "2026-11-10T03:31:00.000Z",
        punchedAtRaw: "2026-11-10 09:01:00",
        sourceSystem: "ESSL_CSV",
        ingestedAt: "2026-11-10T12:00:00.000Z",
        employeeCode: "EMP-001",
        employeeName: "Ada",
        departmentName: "Admin",
        campusName: "Main",
      },
      {
        id: "2",
        hrEmployeeId: "emp-1",
        vendorEmployeeCode: "E1001",
        punchedAt: "2026-11-10T12:35:00.000Z",
        punchedAtRaw: "2026-11-10 18:05:00",
        sourceSystem: "ESSL_CSV",
        ingestedAt: "2026-11-10T12:05:00.000Z",
        employeeCode: "EMP-001",
        employeeName: "Ada",
        departmentName: "Admin",
        campusName: "Main",
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.totalPunches).toBe(2);
    expect(rows[0]?.employeeName).toBe("Ada");
    expect(rows[0]?.importSources).toEqual(["ESSL_CSV"]);
  });

  it("filters and paginates dashboard rows", () => {
    const rows = buildAttendanceDayRows([
      {
        id: "1",
        hrEmployeeId: "emp-1",
        vendorEmployeeCode: "E1001",
        punchedAt: "2026-11-10T03:31:00.000Z",
        punchedAtRaw: "2026-11-10 09:01:00",
        sourceSystem: "ESSL_CSV",
        ingestedAt: "2026-11-10T12:00:00.000Z",
        employeeCode: "EMP-001",
        employeeName: "Ada",
        departmentName: "Admin",
        campusName: "Main",
      },
      {
        id: "2",
        hrEmployeeId: "emp-2",
        vendorEmployeeCode: "E2001",
        punchedAt: "2026-11-11T03:31:00.000Z",
        punchedAtRaw: "2026-11-11 09:01:00",
        sourceSystem: "ESSL_CSV",
        ingestedAt: "2026-11-11T12:00:00.000Z",
        employeeCode: "EMP-002",
        employeeName: "Bob",
        departmentName: "Finance",
        campusName: "Main",
      },
    ]);
    const filtered = filterAttendanceDayRows(rows, { department: "admin", q: "ada" });
    expect(filtered).toHaveLength(1);
    const page = paginateRows(rows, 1, 1);
    expect(page.rows).toHaveLength(1);
    expect(page.totalPages).toBe(2);
  });

  it("prevents CSV formula injection on export cells", () => {
    const csv = toCsv(
      ["Employee Name", "Note"],
      [["=CMD", "+hack"], ["Ada", "ok"]],
    );
    expect(csv).toContain(escapeCsvCell("=CMD"));
    expect(csv).toContain("'=CMD");
    expect(csv).toContain("'+hack");
  });
});
