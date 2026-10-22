import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION_PATH =
  "supabase/migrations/20261023090000_academic_student_document_compliance.sql";

const migration = read(MIGRATION_PATH);

describe("academic student document compliance migration", () => {
  it("creates compliance tables", () => {
    expect(migration).toContain("create table public.academic_document_requirements");
    expect(migration).toContain("create table public.academic_document_submissions");
    expect(migration).toContain("create table public.academic_document_review_events");
  });

  it("enables FORCE RLS on compliance tables", () => {
    for (const table of [
      "academic_document_requirements",
      "academic_document_submissions",
      "academic_document_review_events",
    ]) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
      expect(migration).toContain(`alter table public.${table} force row level security`);
    }
  });

  it("uses submissions storage path shape", () => {
    expect(migration).toContain("'/submissions/'");
    expect(migration).toMatch(
      /v_inst::text \|\| '\/submissions\/' \|\| p_requirement_id::text \|\| '\/' \|\| v_student::text/,
    );
  });

  it("does not couple to admission-documents", () => {
    expect(migration).toContain(
      "Does NOT touch Admissions document tables or admission-documents bucket.",
    );
    // Comment may mention the bucket; body must not reference admissions docs schema/storage.
    expect(migration).not.toMatch(/create table public\.admission_/i);
    expect(migration).not.toMatch(/alter table public\.admission_/i);
    expect(migration).not.toMatch(/references public\.admission_/i);
    expect(migration).not.toMatch(/from public\.admission_/i);
    expect(migration).not.toMatch(/admission_application_documents/i);
    expect(migration).not.toMatch(/bucket_id\s*=\s*'admission-documents'/i);
    expect(migration).not.toMatch(/insert into storage\.buckets/i);
  });

  it("does not grant Class Teacher review", () => {
    expect(migration).toContain("Class Teacher review is intentionally NOT granted.");
    expect(migration).not.toMatch(/is_class_teacher/i);
    expect(migration).not.toMatch(/class_teacher/i);
    expect(migration).not.toMatch(/CLASS_TEACHER/);
  });

  it("ships required compliance RPCs", () => {
    for (const name of [
      "upsert_academic_document_requirement",
      "deactivate_academic_document_requirement",
      "register_academic_document_submission",
      "transition_academic_document_submission",
      "academic_compliance_can_review_student",
      "academic_document_requirement_matches_student",
    ]) {
      expect(migration).toContain(`create or replace function public.${name}`);
    }
  });
});
