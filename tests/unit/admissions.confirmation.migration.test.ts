import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925180000_admissions_confirmation.sql";
const migration = read(migrationPath);

describe("admissions confirmation migration", () => {
  it("creates confirmation tables with admission number counters", () => {
    expect(migration).toContain("create table public.admission_confirmations");
    expect(migration).toContain("create table public.admission_confirmation_events");
    expect(migration).toContain("create table public.admission_number_counters");
  });

  it("enforces FORCE RLS and confirmation manager helpers", () => {
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_admissions_confirmation_manager");
    expect(migration).toContain("is_admissions_confirmation_reader");
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });

  it("exposes confirm/cancel RPCs with ISSM-ADMNO numbering", () => {
    expect(migration).toContain("confirm_admission");
    expect(migration).toContain("cancel_admission_confirmation");
    expect(migration).toContain("admissions_next_admission_number");
    expect(migration).toContain("ISSM-ADMNO");
    expect(migration).toMatch(/ISSM-ADMNO-%s-%s/);
  });

  it("defines required documents complete helper used by confirmation", () => {
    expect(migration).toContain(
      "admission_application_required_documents_complete",
    );
    expect(migration).toContain("admission_application_confirmation_gate_ok");
  });

  it("does not create student_profiles or student tables", () => {
    expect(migration).not.toMatch(/create table public\.student_profiles/i);
    expect(migration).not.toMatch(/create table public\.admissions_students/i);
    expect(migration).not.toMatch(/insert into public\.student_profiles/i);
    expect(migration).toMatch(
      /Does NOT create student_profiles|Not student creation|Student Creation \(Phase 9\)/i,
    );
  });

  it("hardens selection gate to call required documents complete", () => {
    expect(migration).toContain(
      "create or replace function public.admission_application_selection_gate_ok",
    );
    const selectionFn = migration.slice(
      migration.indexOf(
        "create or replace function public.admission_application_selection_gate_ok",
      ),
    );
    expect(selectionFn).toContain(
      "admission_application_required_documents_complete",
    );
  });
});
