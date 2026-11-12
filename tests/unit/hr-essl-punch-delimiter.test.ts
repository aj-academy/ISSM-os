import { describe, expect, it } from "vitest";
import {
  parseVerifiedPunchRecords,
  previewDailySummaryImport,
  splitPunchTokens,
} from "@/lib/hr/essl-daily-summary-import";

describe("eSSL punch token delimiter", () => {
  it("splits space-separated vendor tokens only at ) + time boundaries", () => {
    expect(splitPunchTokens("09:03:in(ISSM C1) 18:00:out(ISSM C1)")).toEqual([
      "09:03:in(ISSM C1)",
      "18:00:out(ISSM C1)",
    ]);
    expect(splitPunchTokens("09:15:in,18:00:out")).toEqual(["09:15:in", "18:00:out"]);
    expect(splitPunchTokens("09:15:in|18:00:out")).toEqual(["09:15:in", "18:00:out"]);
    expect(splitPunchTokens("09:15:in;18:00:out")).toEqual(["09:15:in", "18:00:out"]);
    expect(splitPunchTokens("random words without times")).toEqual([
      "random words without times",
    ]);
  });

  it("extracts single and multiple verified punches", () => {
    const single = parseVerifiedPunchRecords({
      punchRecordsRaw: "09:03:in(ISSM C1)",
      attendanceDate: "2026-09-26",
      sourceSystem: "ESSL_CSV",
      vendorEmployeeCode: "X",
      deviceCode: null,
    });
    expect(single.extractable.map((row) => row.direction)).toEqual(["IN"]);

    const multi = parseVerifiedPunchRecords({
      punchRecordsRaw: "09:03:in(ISSM C1) 18:00:out(ISSM C1)",
      attendanceDate: "2026-09-26",
      sourceSystem: "ESSL_CSV",
      vendorEmployeeCode: "X",
      deviceCode: null,
    });
    expect(multi.extractable.map((row) => row.direction)).toEqual(["IN", "OUT"]);
    expect(multi.ambiguous).toHaveLength(0);
  });

  it("flags SE markers without inventing OUT semantics", () => {
    const parsed = parseVerifiedPunchRecords({
      punchRecordsRaw: "08:57:in(ISSM C1) 18:00:out(SE)",
      attendanceDate: "2026-09-26",
      sourceSystem: "ESSL_CSV",
      vendorEmployeeCode: "X",
      deviceCode: null,
    });
    expect(parsed.hasSeMarker).toBe(true);
    expect(parsed.extractable.map((row) => row.direction)).toEqual(["IN"]);
    expect(parsed.ambiguous.some((row) => /SE marker/i.test(row.reason))).toBe(true);
  });

  it("flags malformed timestamps and does not invent directions", () => {
    const parsed = parseVerifiedPunchRecords({
      punchRecordsRaw: "99:99:in(ISSM C1) mystery",
      attendanceDate: "2026-09-26",
      sourceSystem: "ESSL_CSV",
      vendorEmployeeCode: "X",
      deviceCode: null,
    });
    expect(parsed.extractable).toHaveLength(0);
    expect(parsed.ambiguous.length).toBeGreaterThan(0);
  });

  it("dedupes identical punch hashes within one parse pass via preview", () => {
    const csv = `Employee Code,Employee Name,Date,Department,Degination,Company,Shift,Status,In Time,Out Time,Duration,Late By,Early Going By,OT,Punch Records,Remark,Device,Branch
SYN-1,Ada,26-09-2026,Admin,Coord,ISSM C1,GS,Present,09:03,18:00,09:00,00:00,00:00,00:00,"09:03:in(ISSM C1),09:03:in(ISSM C1),18:00:out(ISSM C1)",ok,MB20,C1
`;
    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: csv,
      employeeCodeToId: new Map([["syn-1", "emp-1"]]),
      companyMaps: new Map([
        ["issm c1", { campusId: "c1", mappingStatus: "APPROVED" }],
      ]),
    });
    const row = preview.rows[0]!;
    expect(row.extractablePunches.map((p) => p.direction)).toEqual(["IN", "OUT"]);
    expect(row.ambiguousTokens.some((t) => /Duplicate punch/i.test(t.reason))).toBe(true);
  });

  it("does not extract punches for Absent/WeeklyOff even with residual text", () => {
    const csv = `Employee Code,Employee Name,Date,Department,Degination,Company,Shift,Status,In Time,Out Time,Duration,Late By,Early Going By,OT,Punch Records,Remark,Device,Branch
SYN-1,Ada,26-09-2026,Admin,Coord,ISSM C1,NS,Absent,,,,,,,"09:03:in(ISSM C1) 18:00:out(ISSM C1)",absent,MB20,C1
SYN-1,Ada,27-09-2026,Admin,Coord,ISSM C1,NS,WeeklyOff,,,,,,,"",weeklyoff,MB20,C1
`;
    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: csv,
      employeeCodeToId: new Map([["syn-1", "emp-1"]]),
      companyMaps: new Map([
        ["issm c1", { campusId: "c1", mappingStatus: "APPROVED" }],
      ]),
    });
    expect(preview.rows.every((row) => row.extractablePunches.length === 0)).toBe(true);
    expect(preview.rows.every((row) => row.reviewFlags.includes("NO_PUNCH_EXPECTED"))).toBe(true);
  });

  it("marks missing OUT for No OutPunch present rows", () => {
    const csv = `Employee Code,Employee Name,Date,Department,Degination,Company,Shift,Status,In Time,Out Time,Duration,Late By,Early Going By,OT,Punch Records,Remark,Device,Branch
SYN-1,Ada,26-09-2026,Admin,Coord,ISSM C1,GS,Present  (No OutPunch),09:10,,,00:10,,,"09:10:in(ISSM C1)",missing out,MB20,C1
`;
    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: csv,
      employeeCodeToId: new Map([["syn-1", "emp-1"]]),
      companyMaps: new Map([
        ["issm c1", { campusId: "c1", mappingStatus: "APPROVED" }],
      ]),
    });
    expect(preview.rows[0]?.extractablePunches.map((p) => p.direction)).toEqual(["IN"]);
    expect(preview.rows[0]?.reviewFlags).toContain("MISSING_OUT");
    expect(preview.rows[0]?.validationState).toBe("NEEDS_REVIEW");
  });
});
