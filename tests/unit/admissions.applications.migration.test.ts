import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925120000_admissions_applicant_application_foundation.sql";
const migration = read(migrationPath);
const phase2b = read("supabase/migrations/20260918210000_admissions_core_masters.sql");
const academic = read("supabase/migrations/20260912160000_academic_masters.sql");

describe("admissions applicant/application foundation migration", () => {
  it("creates applicant and application tables without parallel student identity", () => {
    expect(migration).toContain("create table public.admission_applicants");
    expect(migration).toContain("create table public.admission_applications");
    expect(migration).toContain("create table public.admission_application_number_counters");
    expect(migration).not.toMatch(/create table public\.admissions_students/i);
    expect(migration).not.toMatch(/create table public\.admission_students/i);
    expect(migration).not.toMatch(/create table public\.student_profiles/i);
    expect(migration).not.toMatch(/alter table public\.student_profiles/i);
    expect(migration).not.toMatch(/alter table public\.programmes/i);
    expect(phase2b).toContain("admission_program_offerings");
    expect(academic).toContain("create table public.programmes");
  });

  it("enforces institution FKs, unique constraints and active duplicate rules", () => {
    expect(migration).toContain("admission_applicants_id_institution_uidx");
    expect(migration).toContain("admission_applicants_active_email_mobile_uidx");
    expect(migration).toContain("admission_applications_institution_number_uidx");
    expect(migration).toContain("admission_applications_active_applicant_offering_uidx");
    expect(migration).toContain("admission_applications_applicant_institution_fkey");
    expect(migration).toContain("admission_applications_offering_institution_fkey");
    expect(migration).toContain("admission_program_offerings_id_institution_uidx");
    expect(migration).toContain("where status = 'ACTIVE'");
    expect(migration).toContain("where status in ('DRAFT', 'SUBMITTED')");
  });

  it("allocates concurrency-safe application numbers and immutable numbers", () => {
    expect(migration).toContain("admissions_next_application_number");
    expect(migration).toContain("ISSM-ADM-%s-%s");
    expect(migration).toContain("last_value = last_value + 1");
    expect(migration).toContain("application number is immutable");
    expect(migration).not.toContain("count(*) + 1");
    expect(migration).not.toContain("array_length");
  });

  it("enables forced RLS with reader/writer helpers and no anon or delete access", () => {
    expect(migration).toContain("is_admissions_applications_reader()");
    expect(migration).toContain("is_admissions_applications_writer()");
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/create policy[\s\S]*for delete/i);
    expect(migration).not.toMatch(/grant delete on table public\.admission_applicants/i);
    expect(migration).not.toMatch(/grant delete on table public\.admission_applications/i);
  });

  it("provides atomic create/submit/cancel RPCs with required audit", () => {
    expect(migration).toContain("create_admission_application");
    expect(migration).toContain("submit_admission_application");
    expect(migration).toContain("cancel_admission_application");
    expect(migration).toContain("admissions_crm_write_required_audit");
    expect(migration).toContain("APPLICATION_CREATED");
    expect(migration).toContain("APPLICATION_SUBMITTED");
    expect(migration).toContain("APPLICATION_CANCELLED");
    expect(migration).toContain("applications can only be created against OPEN programme offerings");
  });
});
