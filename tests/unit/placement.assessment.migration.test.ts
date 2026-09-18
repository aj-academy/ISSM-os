import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260918140000_placement_assessments.sql";
const roles = read("src/types/roles.ts");

describe("placement assessment migration", () => {
  it("is present as the Phase 6 assessment migration file", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
  });

  it("creates assessment, participant, and result tables with canonical FKs", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create table public.placement_assessments");
    expect(migration).toContain("create table public.placement_assessment_participants");
    expect(migration).toContain("create table public.placement_assessment_results");
    expect(migration).toContain("drive_id uuid not null references public.placement_drives (id)");
    expect(migration).toContain("student_id uuid not null references public.student_profiles (id)");
    expect(migration).toContain("scoring_mode");
    expect(migration).toContain("NUMERIC");
    expect(migration).toContain("OUTCOME_ONLY");
    expect(migration).toMatch(/status in \('DRAFT',\s*'SCHEDULED',\s*'COMPLETED',\s*'RESULTS_DRAFT',\s*'RESULTS_PUBLISHED',\s*'CANCELLED'\)/);
  });

  it("creates security definer RPCs for assessment operations", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create or replace function public.create_placement_assessment");
    expect(migration).toContain("create or replace function public.update_placement_assessment_draft");
    expect(migration).toContain("create or replace function public.transition_placement_assessment");
    expect(migration).toContain(
      "create or replace function public.generate_placement_assessment_participants",
    );
    expect(migration).toContain("create or replace function public.upsert_placement_assessment_result");
    expect(migration).toContain("security definer");
  });

  it("uses forced RLS without broad authenticated write access", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/grant insert on table public\.placement_assessments/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_assessment_results/i);
    expect(migration).not.toMatch(/grant delete on table public\.placement_assessment_participants/i);
  });

  it("does not invent PLACEMENT_HEAD / PLACEMENT_OFFICER roles or notifications", () => {
    const migration = read(migrationPath);
    expect(migration).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("PLACEMENT_OFFICER");
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(roles).not.toContain("PLACEMENT_OFFICER");
    expect(migration).not.toContain("enqueueNotification");
  });
});
