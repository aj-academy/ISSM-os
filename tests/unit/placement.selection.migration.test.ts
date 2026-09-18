import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260918160000_placement_selection_stages.sql";
const roles = read("src/types/roles.ts");

describe("placement selection stage migration", () => {
  it("is present as the Phase 7 selection migration file", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
  });

  it("creates stage, candidate, and decision tables with canonical FKs", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create table public.placement_selection_stages");
    expect(migration).toContain("create table public.placement_selection_candidates");
    expect(migration).toContain("create table public.placement_selection_decisions");
    expect(migration).toContain("student_id uuid not null references public.student_profiles (id)");
    expect(migration).toContain("GROUP_DISCUSSION");
    expect(migration).toContain("SHORTLIST");
    expect(migration).toContain("PREVIOUS_STAGE");
    expect(migration).toContain("ASSESSMENT_QUALIFIED");
    expect(migration).toContain("PROGRESSED");
    expect(migration).toContain("gd_group_code");
  });

  it("creates security definer RPCs for selection operations", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create or replace function public.create_placement_selection_stage");
    expect(migration).toContain(
      "create or replace function public.update_placement_selection_stage_draft",
    );
    expect(migration).toContain(
      "create or replace function public.transition_placement_selection_stage",
    );
    expect(migration).toContain(
      "create or replace function public.generate_placement_selection_candidates",
    );
    expect(migration).toContain(
      "create or replace function public.upsert_placement_selection_decision",
    );
    expect(migration).toContain("security definer");
    expect(migration).toContain("is_placements_admin()");
    expect(migration).toContain("PLACEMENT_SELECTION_FORBIDDEN_PUBLISH");
  });

  it("uses forced RLS without broad authenticated write access", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/grant insert on table public\.placement_selection_stages/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_selection_decisions/i);
    expect(migration).toContain("RESULTS_PUBLISHED");
    expect(migration).toContain("placement_selection_decisions_select_own_published_student");
  });

  it("does not invent PLACEMENT_HEAD / PLACEMENT_OFFICER or Phase 8 interview engine", () => {
    const migration = read(migrationPath);
    expect(migration).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("PLACEMENT_OFFICER");
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(roles).not.toContain("PLACEMENT_OFFICER");
    expect(migration).not.toContain("interview_slots");
    expect(migration).not.toContain("FINAL_SELECTED");
    expect(migration).not.toContain("enqueueNotification");
  });

  it("uses established is_student() for student RLS like Phase 6 assessments", () => {
    const selection = read(migrationPath);
    const assessments = read("supabase/migrations/20260918140000_placement_assessments.sql");
    const isStudentHelper = read("supabase/migrations/20260916140000_placement_registrations.sql");

    expect(isStudentHelper).toMatch(/create or replace function public\.is_student\s*\(/);
    expect(assessments).toContain("public.is_student()");
    expect(assessments).not.toContain("current_app_user_has_role");

    expect(selection).toContain("public.is_student()");
    expect(selection).not.toContain("current_app_user_has_role");
    expect(selection).toContain("placement_selection_stages_select_own_student");
    expect(selection).toContain("placement_selection_candidates_select_own_student");
    expect(selection).toContain("placement_selection_decisions_select_own_published_student");

    const studentPolicyBlocks = selection.match(
      /create policy placement_selection_\w+_select_own(?:_published)?_student[\s\S]*?using \([\s\S]*?\);/g,
    );
    expect(studentPolicyBlocks?.length).toBe(3);
    for (const block of studentPolicyBlocks ?? []) {
      expect(block).toContain("public.is_student()");
      expect(block).not.toContain("current_app_user_has_role");
    }
  });
});
