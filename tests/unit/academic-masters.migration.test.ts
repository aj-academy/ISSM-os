import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912160000_academic_masters.sql"),
  "utf8",
);
const phase2 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912100000_phase02_foundation.sql"),
  "utf8",
);

describe("academic masters migration", () => {
  it("does not rewrite the completed Phase 2 migration", () => {
    expect(phase2).toContain("Phase 2 foundation");
    expect(phase2).not.toContain("create table public.programmes");
  });

  it("MASTER-06 archives with status and does not grant deletes", () => {
    expect(migration).toContain("status in ('ACTIVE', 'ARCHIVED')");
    expect(migration).not.toMatch(/grant delete on table public\.(programmes|batches)/i);
    expect(migration).toContain("on delete restrict");
  });

  it("MASTER-08 / MASTER-09 / MASTER-11 add uniqueness constraints", () => {
    expect(migration).toContain("batches_programme_name_uidx");
    expect(migration).toContain("semesters_programme_sequence_uidx");
    expect(migration).toContain("subjects_programme_code_uidx");
    expect(migration).toContain("sections_batch_semester_name_uidx");
  });

  it("connects user_role_scopes to real academic masters", () => {
    expect(migration).toContain("user_role_scopes_programme_id_fkey");
    expect(migration).toContain("user_role_scopes_batch_id_fkey");
    expect(migration).toContain("user_role_scopes_semester_id_fkey");
    expect(migration).toContain("user_role_scopes_section_id_fkey");
  });

  it("does not seed invented ISSM business names", () => {
    expect(migration).not.toMatch(/\bMBA\b/);
    expect(migration).not.toMatch(/\bBBA\b/);
    expect(migration).not.toMatch(/\bPGDM\b/);
    expect(migration).not.toMatch(/Semester 1/);
    expect(migration).not.toMatch(/Section A/);
  });

  it("enables forced RLS and keeps faculty/students off unrestricted reads", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_super_admin()");
    expect(migration).toContain("is_faculty_coordinator()");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.programmes[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });
});
