import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260925130000_admissions_lead_enquiry_crm.sql";
const migration = read(migrationPath);
const phase3a = read(
  "supabase/migrations/20260925120000_admissions_applicant_application_foundation.sql",
);

describe("admissions lead enquiry CRM migration", () => {
  it("creates lead and follow-up tables without parallel student identity", () => {
    expect(migration).toContain("create table public.admission_leads");
    expect(migration).toContain("create table public.admission_lead_followups");
    expect(migration).toContain("create table public.admission_lead_number_counters");
    expect(migration).not.toMatch(/create table public\.admissions_students/i);
    expect(migration).not.toMatch(/create table public\.lead_students/i);
    expect(migration).not.toMatch(/alter table public\.student_profiles/i);
    expect(migration).not.toMatch(/alter table public\.programmes/i);
    expect(phase3a).toContain("admission_applicants");
    expect(phase3a).toContain("admission_applications");
  });

  it("allocates concurrency-safe immutable lead numbers", () => {
    expect(migration).toContain("admissions_next_lead_number");
    expect(migration).toContain("ISSM-LEAD-%s-%s");
    expect(migration).toContain("last_value = last_value + 1");
    expect(migration).toContain("lead number is immutable");
    expect(migration).not.toContain("count(*) + 1");
  });

  it("enforces institution FKs, assignment integrity and conversion consistency", () => {
    expect(migration).toContain("admission_leads_institution_number_uidx");
    expect(migration).toContain("admission_lead_followups_lead_institution_fkey");
    expect(migration).toContain("admission_leads_assert_integrity");
    expect(migration).toContain("assigned staff must be an active Admissions counsellor/admin");
    expect(migration).toContain("admission_leads_converted_consistency_check");
    expect(migration).toContain("converted_applicant_id");
    expect(migration).toContain("converted_application_id");
  });

  it("enables forced RLS with lead reader/writer helpers and no delete/anon access", () => {
    expect(migration).toContain("is_admissions_leads_reader()");
    expect(migration).toContain("is_admissions_leads_writer()");
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/create policy[\s\S]*for delete/i);
  });

  it("provides atomic create and convert RPCs that reuse Phase 3A application creation", () => {
    expect(migration).toContain("create_admission_lead");
    expect(migration).toContain("convert_admission_lead");
    expect(migration).toContain("create_admission_application");
    expect(migration).toContain("LEAD_CREATED");
    expect(migration).toContain("LEAD_CONVERTED");
    expect(migration).toContain("already converted returns existing row");
  });
});
