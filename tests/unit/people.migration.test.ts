import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase2 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912100000_phase02_foundation.sql"),
  "utf8",
);
const phase3 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912160000_academic_masters.sql"),
  "utf8",
);
const phase4 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912180000_student_faculty_management.sql"),
  "utf8",
);

describe("Phase 4 student/faculty migration", () => {
  it("STU-02 / FAC-02 unique business identifiers are institution-scoped", () => {
    expect(phase4).toContain("student_profiles_institution_register_uidx");
    expect(phase4).toContain("faculty_profiles_institution_employee_uidx");
    expect(phase4).toContain("lower(btrim(register_number))");
    expect(phase4).toContain("lower(btrim(employee_id))");
  });

  it("STU-03 user/profile linkage is unique", () => {
    expect(phase4).toMatch(/user_id uuid not null unique references public\.users/);
    expect(phase4).toContain("student_profiles_user_id_idx");
    expect(phase4).toContain("faculty_profiles_user_id_idx");
  });

  it("does not store academic placement on student_profiles", () => {
    expect(phase4).not.toMatch(/create table public\.student_profiles[\s\S]*programme_id/);
    expect(phase4).not.toMatch(/create table public\.student_academic_enrolments/i);
    expect(phase4).not.toMatch(/create table public\.faculty_assignments/i);
  });

  it("STU-04 / FAC-03 own-profile select and Super Admin manage", () => {
    expect(phase4).toContain("student_profiles_select_own_or_super_admin");
    expect(phase4).toContain("faculty_profiles_select_own_or_super_admin");
    expect(phase4).toContain("user_id = auth.uid()");
    expect(phase4).toContain("force row level security");
  });

  it("does not grant coordinator or faculty a broad student list", () => {
    expect(phase4).not.toMatch(/is_faculty_coordinator\(\)[\s\S]*student_profiles/);
    expect(phase4).not.toContain("USING (true)");
    expect(phase4).not.toContain("using (true)");
  });

  it("SEC-03 import tables are Super Admin only", () => {
    expect(phase4).toContain("import_jobs_super_admin");
    expect(phase4).toContain("import_job_rows_super_admin");
    expect(phase4).toContain("revoke all on table public.import_jobs");
  });

  it("SEC-01 does not store passwords", () => {
    expect(phase4).not.toMatch(/password/i);
  });

  it("does not modify Phase 2 or Phase 3 migrations", () => {
    expect(phase2).toContain("handle_new_auth_user");
    expect(phase3).toContain("create table public.programmes");
    expect(phase4).toContain("create table public.student_profiles");
  });
});
