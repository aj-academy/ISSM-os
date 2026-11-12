import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  attachRawPunchExtractionMethod,
  buildImportBatchInsertPayload,
  isHrColumnMissing,
  isHrSchemaCapabilityMissing,
  probeHrAttendanceSchemaCapability,
} from "@/server/services/hr/attendance-schema-compat";
import { isHrRelationMissing } from "@/server/services/hr/schema";

function mockSupabase(handlers: Record<string, (cols: string) => { data: unknown; error: unknown }>) {
  return {
    from(table: string) {
      return {
        select(cols: string) {
          return {
            limit() {
              const handler = handlers[table];
              if (!handler) return { data: [], error: null };
              return handler(cols);
            },
          };
        },
      };
    },
  };
}

describe("HR attendance schema compatibility (synthetic)", () => {
  it("A: treats missing foundation tables as relation soft-fail", () => {
    const err = {
      code: "PGRST205",
      message: 'Could not find the table "public.hr_attendance_import_batches"',
    };
    expect(isHrRelationMissing(err)).toBe(true);
    expect(isHrSchemaCapabilityMissing(err)).toBe(true);
  });

  it("C: detects missing import_format as column soft-fail (not INTERNAL)", () => {
    const err = {
      code: "PGRST204",
      message:
        "Could not find the 'import_format' column of 'hr_attendance_import_batches' in the schema cache",
    };
    expect(isHrColumnMissing(err)).toBe(true);
    expect(isHrRelationMissing(err)).toBe(false);
    expect(isHrSchemaCapabilityMissing(err)).toBe(true);
  });

  it("does not treat unrelated PGRST204 column errors as schema-missing", () => {
    const err = {
      code: "PGRST204",
      message: "Could not find the 'totally_unrelated_column' column of 'hr_attendance_import_batches'",
    };
    expect(isHrColumnMissing(err)).toBe(false);
    expect(isHrSchemaCapabilityMissing(err)).toBe(false);
  });

  it("B: foundation-only batch payload omits eSSL columns without changing punch fields", () => {
    const payload = buildImportBatchInsertPayload("FOUNDATION_ONLY", {
      institutionId: "inst-1",
      sourceSystem: "ESSL_CSV",
      importFormat: "RAW_PUNCH",
      originalFilename: "punches.csv",
      rowCount: 2,
      acceptedCount: 2,
      duplicateCount: 0,
      unmatchedCount: 0,
      invalidCount: 0,
      reportingPeriodStart: "2026-11-01",
      reportingPeriodEnd: "2026-11-01",
      previewMetrics: { format: "RAW_PUNCH" },
      notes: "GSA CSV attendance import",
    });
    expect(payload.institution_id).toBe("inst-1");
    expect(payload.source_system).toBe("ESSL_CSV");
    expect(payload).not.toHaveProperty("import_format");
    expect(payload).not.toHaveProperty("preview_metrics");
    expect(payload).not.toHaveProperty("reporting_period_start");
    expect(payload).not.toHaveProperty("reporting_period_end");
  });

  it("D: full schema batch payload includes eSSL metadata columns", () => {
    const payload = buildImportBatchInsertPayload("ESSL_DAILY_SUMMARY", {
      institutionId: "inst-1",
      sourceSystem: "ESSL_CSV",
      importFormat: "DAILY_SUMMARY",
      originalFilename: "muster.csv",
      rowCount: 1,
      acceptedCount: 1,
      duplicateCount: 0,
      unmatchedCount: 0,
      invalidCount: 0,
      reportingPeriodStart: "2026-11-01",
      reportingPeriodEnd: "2026-11-07",
      previewMetrics: { format: "DAILY_SUMMARY" },
      notes: "daily",
    });
    expect(payload.import_format).toBe("DAILY_SUMMARY");
    expect(payload.preview_metrics).toEqual({ format: "DAILY_SUMMARY" });
    expect(payload.reporting_period_start).toBe("2026-11-01");
  });

  it("raw-punch extraction_method is omitted on foundation-only (avoids PGRST204)", () => {
    const rows = [{ content_hash: "abc", vendor_employee_code: "1" }];
    const foundation = attachRawPunchExtractionMethod("FOUNDATION_ONLY", rows);
    expect(foundation[0]).not.toHaveProperty("extraction_method");
    const full = attachRawPunchExtractionMethod("ESSL_DAILY_SUMMARY", rows);
    expect(full[0]?.extraction_method).toBe("VENDOR_RAW_PUNCH");
  });

  it("probe: ABSENT when import batches table missing", async () => {
    const level = await probeHrAttendanceSchemaCapability(
      mockSupabase({
        hr_attendance_import_batches: () => ({
          data: null,
          error: { code: "PGRST205", message: "Could not find the table" },
        }),
      }),
    );
    expect(level).toBe("ABSENT");
  });

  it("probe: FOUNDATION_ONLY when import_format column missing", async () => {
    const level = await probeHrAttendanceSchemaCapability(
      mockSupabase({
        hr_attendance_import_batches: (cols) => {
          if (cols.includes("import_format")) {
            return {
              data: null,
              error: {
                code: "PGRST204",
                message: "Could not find the 'import_format' column",
              },
            };
          }
          return { data: [{ id: "1" }], error: null };
        },
        hr_attendance_raw_events: () => ({ data: [{ id: "1" }], error: null }),
      }),
    );
    expect(level).toBe("FOUNDATION_ONLY");
  });

  it("probe: ESSL_DAILY_SUMMARY when batches, extraction cols, and daily tables exist", async () => {
    const level = await probeHrAttendanceSchemaCapability(
      mockSupabase({
        hr_attendance_import_batches: () => ({ data: [{ id: "1" }], error: null }),
        hr_attendance_raw_events: () => ({ data: [{ id: "1" }], error: null }),
        hr_attendance_source_rows: () => ({ data: [], error: null }),
        hr_attendance_daily_summaries: () => ({ data: [], error: null }),
        hr_attendance_vendor_company_maps: () => ({ data: [], error: null }),
      }),
    );
    expect(level).toBe("ESSL_DAILY_SUMMARY");
  });
});
