import { describe, expect, it } from "vitest";
import {
  buildAttendanceContentHash,
  previewAttendanceImport,
  parsePunchTimestamp,
} from "@/lib/hr/attendance-import";

const SAMPLE = `Employee Code,Punch Time,Device,Direction
E1001,2026-11-10 09:01:00,MB20-01,IN
E1001,2026-11-10 09:01:00,MB20-01,IN
E1002,2026-11-10 18:05:00,MB20-01,OUT
E9999,not-a-date,MB20-01,IN
`;

describe("HR attendance CSV import", () => {
  it("parses, dedupes, and flags unmatched/invalid rows without inventing direction", () => {
    const preview = previewAttendanceImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: SAMPLE,
      employeeCodeToId: new Map([["e1001", "emp-1"]]),
    });

    expect(preview.acceptedCount).toBe(1);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.unmatchedCount).toBe(1);
    expect(preview.invalidCount).toBe(1);
    expect(preview.rows.find((row) => row.vendorEmployeeCode === "E1001" && row.validationState === "ACCEPTED")?.punchDirection).toBe(
      "IN",
    );
  });

  it("builds stable content hashes for idempotent re-import", () => {
    const punchedAt = parsePunchTimestamp("2026-11-10 09:01:00");
    expect(punchedAt).not.toBeNull();
    const hashA = buildAttendanceContentHash({
      sourceSystem: "ESSL_CSV",
      vendorEmployeeCode: "E1001",
      punchedAtIso: punchedAt!.toISOString(),
      deviceCode: "MB20-01",
      punchDirection: "IN",
      sourceRecordId: null,
    });
    const hashB = buildAttendanceContentHash({
      sourceSystem: "ESSL_CSV",
      vendorEmployeeCode: "e1001",
      punchedAtIso: punchedAt!.toISOString(),
      deviceCode: "MB20-01",
      punchDirection: "IN",
      sourceRecordId: null,
    });
    expect(hashA).toBe(hashB);
  });

  it("fails closed when required headers are missing", () => {
    const preview = previewAttendanceImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: "Name,Amount\nAda,10\n",
    });
    expect(preview.invalidCount).toBe(1);
    expect(preview.rows[0]?.validationState).toBe("INVALID");
  });
});
