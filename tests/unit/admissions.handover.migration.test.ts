import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925190000_admissions_student_handover.sql";
const migration = read(migrationPath);

describe("admissions student handover migration", () => {
  it("does not create admissions_students, academic_students, or placement_students", () => {
    expect(migration).not.toMatch(/create table public\.admissions_students/i);
    expect(migration).not.toMatch(/create table public\.academic_students/i);
    expect(migration).not.toMatch(/create table public\.placement_students/i);
    expect(migration).toMatch(/Does NOT create admissions_students/i);
  });

  it("adds applicant user_id and creates mapping + handover tables", () => {
    expect(migration).toContain("admission_applicants");
    expect(migration).toContain("add column if not exists user_id");
    expect(migration).toContain("create table public.admission_offering_academic_mappings");
    expect(migration).toContain("create table public.admission_student_handovers");
    expect(migration).toContain("create table public.admission_student_handover_events");
  });

  it("exposes finalize_admission_student_handover RPC and reuses academics tables", () => {
    expect(migration).toContain("finalize_admission_student_handover");
    expect(migration).toContain("student_profiles");
    expect(migration).toContain("student_academic_enrolments");
    expect(migration).toContain("batches");
    expect(migration).toContain("semesters");
    expect(migration).toContain("sections");
    expect(migration).not.toMatch(/insert into public\.placement_/i);
  });

  it("enforces FORCE RLS on new tables", () => {
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_admissions_confirmation_manager");
    expect(migration).toContain("is_admissions_setup_manager");
  });
});
