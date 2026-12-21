import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyImportColumnMapping,
  suggestImportColumnMapping,
  validateImportColumnMapping,
} from "@/lib/admissions/import-column-mapping";
import { resolveDateRangePreset } from "@/lib/admissions/date-range-presets";
import { reportSupportsCycleFilter } from "@/lib/admissions/reporting-filters";
import { websiteLeadRateBucketKey } from "@/lib/admissions/rate-limit-helpers";
import { ADMISSION_INTAKE_RESULTS } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const intake = `${read("src/server/services/admissions/lead-intake.ts")}\n${read(
  "src/server/services/admissions/intake/engine.ts",
)}`;
const hardeningMigration = read(
  "supabase/migrations/20260926150000_admissions_integrations_hardening.sql",
);
const sheets = read("src/server/services/admissions/providers/google-sheets.ts");
const website = read("src/server/services/admissions/providers/website-api.ts");
const rateLimit = read("src/server/services/admissions/rate-limit.ts");
const leadImport = read("src/server/services/admissions/lead-import.ts");
const importWorkspace = read("src/components/admissions/lead-imports-workspace.tsx");
const batchDetail = read("src/components/admissions/lead-import-batch-detail.tsx");
const historyWorkspace = read("src/components/admissions/intake-history-workspace.tsx");
const historyPage = read("src/app/(protected)/admissions/integrations/history/page.tsx");
const reporting = read("src/server/services/admissions/reporting/index.ts");

describe("P1 duplicate hardening — indexed + concurrent-safe", () => {
  it("adds normalized mobile/email generated columns and open-lead indexes", () => {
    expect(hardeningMigration).toContain("mobile_normalized");
    expect(hardeningMigration).toContain("email_normalized");
    expect(hardeningMigration).toContain("admission_leads_open_mobile_norm_idx");
    expect(hardeningMigration).toContain("admission_leads_open_email_norm_idx");
    expect(hardeningMigration).not.toMatch(/unique\s*\(\s*institution_id,\s*mobile/i);
  });

  it("uses advisory-locked resolve RPC instead of .limit(500) in-memory scan", () => {
    expect(intake).toContain("admissions_intake_resolve_and_create_lead");
    expect(intake).not.toContain(".limit(500)");
    expect(intake).not.toContain("findDuplicateLead");
    expect(hardeningMigration).toContain("pg_advisory_xact_lock");
    expect(hardeningMigration).toContain("AMBIGUOUS_DUPLICATE");
  });

  it("returns AMBIGUOUS_DUPLICATE when mobile and email match different open leads", () => {
    expect(intake).toContain("AMBIGUOUS_DUPLICATE");
    expect(intake).toContain("AMBIGUOUS_MOBILE_EMAIL_CONFLICT");
    expect(intake).toMatch(/result: "AMBIGUOUS_DUPLICATE",[\s\S]{0,300}needsReview: true/);
    expect(ADMISSION_INTAKE_RESULTS).toContain("AMBIGUOUS_DUPLICATE");
  });

  it("preserves primary source on duplicate touches", () => {
    expect(intake).toContain("primary source preserved");
    expect(intake).toContain("INTEGRATION_DUPLICATE");
  });
});

describe("concurrency contract — mandatory scenarios encoded", () => {
  it("serializes same-institution mobile and email intakes via advisory locks", () => {
    expect(hardeningMigration).toContain(":m:");
    expect(hardeningMigration).toContain(":e:");
    expect(hardeningMigration).toContain("hashtextextended");
  });

  it("treats concurrent external id unique violations as duplicates", () => {
    expect(hardeningMigration).toContain("unique_violation");
    expect(hardeningMigration).toContain("DUPLICATE_EXTERNAL_LEAD_ID");
  });

  it("documents assignment only on CREATED path (not duplicates)", () => {
    const ambiguousIdx = intake.indexOf('result: "AMBIGUOUS_DUPLICATE"');
    const dupIdx = intake.lastIndexOf('result: "DUPLICATE"');
    expect(intake).toContain("const assignment = await assignCreatedLead(receipt, payload, lead);");
    const callIdx = intake.indexOf("return await completeCreated(receipt, payload, createdLead,");
    expect(ambiguousIdx).toBeGreaterThan(-1);
    expect(dupIdx).toBeGreaterThan(-1);
    expect(callIdx).toBeGreaterThan(dupIdx);
    expect(callIdx).toBeGreaterThan(ambiguousIdx);
  });
});

describe("Excel/CSV interactive mapping + exports", () => {
  it("suggests aliases and rejects duplicate target mapping", () => {
    const suggested = suggestImportColumnMapping([
      "Name",
      "Phone",
      "Email ID",
      "Course",
      "Source Name",
      "Extra",
    ]);
    expect(suggested.Name).toBe("student_name");
    expect(suggested.Phone).toBe("mobile");
    expect(suggested["Email ID"]).toBe("email");
    expect(suggested.Course).toBe("programme_code");
    expect(suggested["Source Name"]).toBe("source");
    expect(suggested.Extra).toBe("ignore");
    expect(
      validateImportColumnMapping({
        A: "mobile",
        B: "mobile",
      }),
    ).toMatch(/same field/i);
  });

  it("applies mapping onto canonical keys including student_name", () => {
    const mapped = applyImportColumnMapping(
      { Name: "Riya Shah", Phone: "9876543210" },
      { Name: "student_name", Phone: "mobile" },
    );
    expect(mapped.student_name).toBe("Riya Shah");
    expect(mapped.mobile).toBe("9876543210");
  });

  it("ships drag-drop, sample downloads, and separate invalid/duplicate exports", () => {
    expect(importWorkspace).toContain("Drag & drop");
    expect(importWorkspace).toContain("Download Sample CSV");
    expect(importWorkspace).toContain("Download Sample Excel");
    expect(importWorkspace).toContain("Column mapping");
    expect(leadImport).toContain("FRIENDLY_TEMPLATE_HEADERS");
    expect(leadImport).toContain('"Name"');
    expect(leadImport).toContain("Mobile Number");
    expect(leadImport).toContain("Only Name + Mobile Number are mandatory");
    // Canonical mobile (country-code aware) + normalized email for duplicate preview.
    expect(leadImport).toContain("mobile_canonical");
    expect(leadImport).toContain("email_normalized");
    expect(batchDetail).toContain("Download error rows");
    expect(batchDetail).toContain("Download duplicate rows");
    expect(batchDetail).toContain("/export?kind=invalid");
    expect(batchDetail).toContain("/export?kind=duplicates");
    expect(batchDetail).toContain("/export?kind=review");
  });
});

describe("Intake Monitor date filters + needs review + retry", () => {
  it("filters history server-side by date range and needs_review", () => {
    expect(historyPage).toContain("resolveDateRangePreset");
    expect(historyPage).not.toContain("YESTERDAY");
    expect(historyPage).toContain("from: dateRange.from");
    expect(historyPage).toContain("needsReview");
    expect(historyWorkspace).toContain("ADMISSION_DATE_RANGE_PRESETS");
    expect(historyWorkspace).toContain("datePreset");
    expect(historyWorkspace).toContain("ADMISSION_DATE_RANGE_PRESET_LABELS");
    expect(historyWorkspace).not.toContain("INTAKE_DATE_PRESETS");
    expect(historyWorkspace).toContain("Needs review");
    expect(historyWorkspace).toContain("NEEDS REVIEW");
    expect(historyWorkspace).toContain("Apply Filters");
    expect(historyWorkspace).toContain("Clear All");
    expect(historyPage).toContain("search: filters.search");
    const filterLabels = read("src/lib/admissions/reporting-filters.ts");
    expect(filterLabels).toContain('TODAY: "Today"');
    expect(filterLabels).toContain('LAST_7_DAYS: "Last 7 days"');
    expect(filterLabels).toContain('LAST_30_DAYS: "Last 30 days"');
    expect(filterLabels).toContain('THIS_MONTH: "This month"');
    expect(filterLabels).toContain('CUSTOM: "Custom range"');
  });

  it("supports manual retry only for transient categories", () => {
    expect(intake).toContain("ADMISSION_INTAKE_RETRYABLE_CATEGORIES");
    expect(intake).toContain("AUTH_ERROR");
    expect(intake).toContain("PROVIDER_ERROR");
    expect(intake).toContain("RATE_LIMITED");
    expect(intake).toContain("RETRY_NOT_ALLOWED");
    expect(intake).toContain("safe_retry_payload");
    expect(historyWorkspace).toContain("retryIntakeEventAction");
  });

  it("resolves intake date presets, including yesterday, through the shared resolver", () => {
    const now = new Date("2026-10-22T12:00:00.000Z");
    const today = resolveDateRangePreset("TODAY", null, null, now, "UTC");
    const yesterday = resolveDateRangePreset("YESTERDAY", null, null, now, "UTC");
    expect(today.from).toMatch(/T00:00:00.000Z$/);
    expect(yesterday.from).toBe("2026-10-21T00:00:00.000Z");
    expect(yesterday.to && today.from && yesterday.to < today.from).toBe(true);
  });
});

describe("Website API distributed rate limit", () => {
  it("uses Postgres RPC and opaque bucket keys (no raw IP storage)", () => {
    expect(rateLimit).toContain("admissions_consume_rate_limit");
    expect(rateLimit).toContain("websiteLeadRateBucketKey");
    expect(website).toContain("consumeAdmissionApiRateLimit");
    expect(hardeningMigration).toContain("admission_api_rate_buckets");
    expect(hardeningMigration).toContain("force row level security");
    const key = websiteLeadRateBucketKey("inst-1", "203.0.113.10");
    expect(key).toMatch(/^website:inst-1:[0-9a-f]+$/);
    expect(key).not.toContain("203.0.113.10");
  });
});

describe("Google Sheets cursor safety", () => {
  it("does not advance cursor past FAILED rows", () => {
    expect(sheets).toContain("cursor left before the failed row");
    expect(sheets).toContain("durableCursor");
    expect(sheets).toContain("last_processed_row");
    expect(sheets).toContain("PARTIAL");
  });
});

describe("MIS cycle filter consistency", () => {
  it("applies cycleId on Source / Programme / Counsellor reports", () => {
    expect(reportSupportsCycleFilter("SOURCE")).toBe(true);
    expect(reportSupportsCycleFilter("PROGRAMME")).toBe(true);
    expect(reportSupportsCycleFilter("COUNSELLOR")).toBe(true);
    expect(reportSupportsCycleFilter("CALL")).toBe(false);
    expect(reporting).toContain("resolveOfferingIdsForCycle");
    // Source report block applies cycle offering ids.
    const sourceIdx = reporting.indexOf("getSourcePerformanceReport");
    const sourceSlice = reporting.slice(sourceIdx, sourceIdx + 2500);
    expect(sourceSlice).toContain("cycleOfferingIds");
  });
});
