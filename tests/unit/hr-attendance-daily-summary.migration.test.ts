import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION =
  "supabase/migrations/20261111114500_hr_attendance_daily_summary_import.sql";
const MIGRATION_BLOCKED =
  "supabase/migrations/20261111143000_hr_attendance_blocked_mapping_state.sql";

const migration = read(MIGRATION);
const migrationBlocked = read(MIGRATION_BLOCKED);

describe("HR attendance daily-summary migration", () => {
  it("creates daily summary, source row, and company map tables", () => {
    expect(migration).toContain("create table if not exists public.hr_attendance_daily_summaries");
    expect(migration).toContain("create table if not exists public.hr_attendance_source_rows");
    expect(migration).toContain(
      "create table if not exists public.hr_attendance_vendor_company_maps",
    );
  });

  it("keeps append-only grants for source rows and daily summaries", () => {
    expect(migration).toContain(
      "grant select, insert on table public.hr_attendance_source_rows to authenticated",
    );
    expect(migration).toContain(
      "grant select, insert on table public.hr_attendance_daily_summaries to authenticated",
    );
    expect(migration).not.toMatch(
      /grant\s+select,\s*insert,\s*update,\s*delete\s+on\s+table\s+public\.hr_attendance_daily_summaries/i,
    );
  });

  it("enables institution-scoped RLS for GSA only", () => {
    for (const table of [
      "hr_attendance_daily_summaries",
      "hr_attendance_source_rows",
      "hr_attendance_vendor_company_maps",
    ]) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
      expect(migration).toContain("public.is_super_admin()");
      expect(migration).toContain("current_app_user_institution_id()");
    }
  });

  it("does not activate payroll or live eSSL API", () => {
    expect(migration).toMatch(/Does NOT activate payroll or live eSSL API/i);
    expect(migration).not.toMatch(/create table public\.hr_payroll/i);
    expect(migration).not.toMatch(/esslcloud\.com/i);
  });

  it("extends import batches with format and reporting period", () => {
    expect(migration).toContain("import_format");
    expect(migration).toContain("DAILY_SUMMARY");
    expect(migration).toContain("reporting_period_start");
    expect(migration).toContain("reporting_period_end");
  });

  it("adds BLOCKED_MAPPING validation state for mapping readiness", () => {
    expect(migrationBlocked).toContain("BLOCKED_MAPPING");
    expect(migrationBlocked).toContain(
      "hr_attendance_daily_summaries_validation_state_check",
    );
  });
});
