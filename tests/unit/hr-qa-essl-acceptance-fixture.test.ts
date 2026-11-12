import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildExtractedPunchInserts,
  previewDailySummaryImport,
  summarizeDailySummaryImportPreview,
} from "@/lib/hr/essl-daily-summary-import";
import { previewAttendanceImport } from "@/lib/hr/attendance-import";

const QA = readFileSync(
  path.resolve(process.cwd(), "fixtures/hr/qa-essl-daily-summary-acceptance.csv"),
  "utf8",
);

const RAW = `Employee Code,Punch Time,Device,Direction
SYN-1001,2026-11-10 09:02:11,MB20-DEMO-1,IN
`;

describe("QA eSSL daily-summary acceptance fixture", () => {
  // Owner intention: map C1/C2 only. Default stays unmapped (no campusId hardcoded).
  const companyMaps = new Map([
    ["issm c1", { campusId: "campus-alagappa-placeholder", mappingStatus: "APPROVED" as const }],
    ["issm- c2", { campusId: "campus-malaysian-placeholder", mappingStatus: "APPROVED" as const }],
  ]);
  const employees = new Map([
    ["qa-1001", "emp-1"],
    ["qa-1002", "emp-2"],
    ["qa-1003", "emp-3"],
    ["qa-1004", "emp-4"],
    ["qa-1005", "emp-5"],
  ]);

  it("covers accepted, ambiguous, missing OUT, SE, duplicate, unmatched, Default-blocked", () => {
    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: QA,
      employeeCodeToId: employees,
      companyMaps,
    });
    const summary = summarizeDailySummaryImportPreview(preview);
    expect(summary.totalRecords).toBe(10);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.unmatchedCount).toBe(1);
    expect(preview.seMarkerCount).toBeGreaterThanOrEqual(1);
    expect(preview.missingOutCount).toBeGreaterThanOrEqual(1);
    expect(preview.rows.some((r) => r.reviewFlags.includes("AMBIGUOUS_PUNCH_TOKEN"))).toBe(
      true,
    );
    expect(preview.acceptedCount).toBeGreaterThan(0);
    expect(preview.needsReviewCount).toBeGreaterThan(0);

    const defaultRows = preview.rows.filter(
      (row) => (row.vendorCompany ?? "").trim().toLowerCase() === "default",
    );
    expect(defaultRows.length).toBeGreaterThan(0);
    expect(defaultRows.every((row) => row.validationState === "BLOCKED_MAPPING")).toBe(true);
    expect(preview.blockedMappingCount).toBe(defaultRows.length);

    const inserts = buildExtractedPunchInserts({
      institutionId: "inst",
      importBatchId: "batch",
      sourceSystem: "SYNTHETIC_TEST",
      rows: preview.rows,
      summaryIdByHash: new Map(
        preview.rows.map((row) => [row.summaryContentHash, `s-${row.lineNumber}`]),
      ),
    });
    expect(inserts.every((row) => row.hr_employee_id)).toBe(true);
    expect(inserts.every((row) => row.extraction_method === "VERIFIED_PUNCH_RECORDS")).toBe(
      true,
    );
    // Default-blocked punches must never commit
    const blockedHashes = new Set(defaultRows.map((row) => row.summaryContentHash));
    expect(
      inserts.every((row) => !blockedHashes.has(String(row.source_record_id).split(":")[1])),
    ).toBe(true);

    // SE OUT token must not become a fabricated OUT punch
    const seRow = preview.rows.find((row) => row.reviewFlags.includes("SE_MARKER"));
    expect(seRow?.validationState).toBe("NEEDS_REVIEW");
    expect(seRow?.ambiguousTokens.some((t) => /SE marker/i.test(t.reason))).toBe(true);
    expect(seRow?.extractablePunches.every((p) => p.direction === "IN")).toBe(true);
  });

  it("blocks import when company maps are missing", () => {
    const preview = previewDailySummaryImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: QA,
      employeeCodeToId: employees,
    });
    expect(preview.blockedMappingCount).toBeGreaterThan(0);
    expect(preview.acceptedCount).toBe(0);
    const inserts = buildExtractedPunchInserts({
      institutionId: "inst",
      importBatchId: "batch",
      sourceSystem: "SYNTHETIC_TEST",
      rows: preview.rows,
      summaryIdByHash: new Map(),
    });
    expect(inserts).toHaveLength(0);
  });

  it("leaves raw-punch importer behavior unchanged", () => {
    const preview = previewAttendanceImport({
      sourceSystem: "SYNTHETIC_TEST",
      csvText: RAW,
      employeeCodeToId: new Map([["syn-1001", "emp-1"]]),
    });
    expect(preview.format).toBe("RAW_PUNCH");
    expect(preview.acceptedCount).toBe(1);
  });
});
