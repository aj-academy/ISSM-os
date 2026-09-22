import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260922120000_placement_final_selection.sql";
const roles = read("src/types/roles.ts");
const p7 = read("supabase/migrations/20260918160000_placement_selection_stages.sql");
const p8 = read("supabase/migrations/20260921120000_placement_interview_management.sql");

describe("placement final selection migration", () => {
  it("is present as the Phase 9 final selection migration file", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
  });

  it("creates exactly the frozen header and result tables with canonical FKs", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create table public.placement_final_selections");
    expect(migration).toContain("create table public.placement_final_selection_results");
    expect(migration).not.toContain("create table public.placement_offers");
    expect(migration).not.toContain("create table public.placement_offer");
    expect(migration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(migration).toContain("placement_final_selection_results_candidate_consistency_fkey");
    expect(migration).toContain(
      "references public.placement_selection_candidates (id, stage_id, student_id, institution_id)",
    );
    expect(migration).toContain("placement_final_selections_drive_uidx");
    expect(migration).toContain("placement_final_selection_results_drive_student_uidx");
  });

  it("uses approved header lifecycle and result statuses only", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("status in ('DRAFT', 'RESULTS_DRAFT', 'PUBLISHED', 'CLOSED')");
    expect(migration).toContain(
      "status in ('SELECTED', 'NOT_SELECTED', 'WAITLISTED', 'WITHDRAWN')",
    );
    const headerStatus = migration.slice(
      migration.indexOf("placement_final_selections_status_check"),
      migration.indexOf("placement_final_selections_published_fields_check"),
    );
    expect(headerStatus).toContain("'DRAFT', 'RESULTS_DRAFT', 'PUBLISHED', 'CLOSED'");
    expect(headerStatus).not.toContain("CANCELLED");
    const resultStatus = migration.slice(
      migration.indexOf("placement_final_selection_results_status_check"),
      migration.indexOf("placement_final_selection_results_role_len_check"),
    );
    expect(resultStatus).toContain("'SELECTED', 'NOT_SELECTED', 'WAITLISTED', 'WITHDRAWN'");
    expect(resultStatus).not.toContain("PENDING");
  });

  it("does not add package, CTC, or offer fields", () => {
    const migration = read(migrationPath);
    expect(migration).not.toMatch(/\boffered_ctc\b/i);
    expect(migration).not.toMatch(/\bpackage\b/i);
    expect(migration).not.toMatch(/\bctc\b/i);
    expect(migration).not.toContain("offer_letter");
    expect(migration).not.toContain("acceptance");
  });

  it("creates security definer RPCs with Head-only publish and no P7/P8 writers", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create or replace function public.create_or_get_placement_final_selection");
    expect(migration).toContain("create or replace function public.transition_placement_final_selection");
    expect(migration).toContain("create or replace function public.upsert_placement_final_selection_result");
    expect(migration).toContain("create or replace function public.delete_placement_final_selection_result");
    expect(migration).toContain("create or replace function public.correct_placement_final_selection_result");
    expect(migration).toContain("create or replace function public.list_own_placement_final_selection");
    expect(migration).toContain("security definer");
    expect(migration).toContain("PLACEMENT_FINAL_SELECTION_FORBIDDEN_PUBLISH");
    expect(migration).toContain("is_placements_admin()");
    expect(migration).not.toContain("upsert_placement_selection_decision");
    expect(migration).not.toContain("transition_placement_selection_stage");
    expect(migration).not.toContain("RECOMMEND_PROGRESS");
  });

  it("uses forced RLS without broad authenticated write access", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/grant insert on table public\.placement_final_selection/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_final_selection/i);
    expect(migration).not.toMatch(/grant delete on table public\.placement_final_selection/i);
  });

  it("does not invent PLACEMENT_HEAD / FINAL_SELECTION_ADMIN or broaden student_profiles RLS", () => {
    const migration = read(migrationPath);
    expect(migration).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("PLACEMENT_OFFICER");
    expect(migration).not.toContain("FINAL_SELECTION_ADMIN");
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(roles).not.toContain("FINAL_SELECTION_ADMIN");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.student_profiles/i,
    );
    expect(migration).not.toMatch(
      /alter table public\.student_profiles/i,
    );
  });

  it("does not mutate drive completion, P7 decisions, or P8 appointments", () => {
    const migration = read(migrationPath);
    expect(migration).not.toMatch(/update public\.placement_drives/i);
    expect(migration).not.toMatch(/status = 'COMPLETED'/);
    expect(migration).not.toMatch(/insert into public\.placement_selection_decisions/i);
    expect(migration).not.toMatch(/update public\.placement_selection_decisions/i);
    expect(migration).not.toMatch(/placement_interview_appointments/i);
    expect(p7).toContain("create table public.placement_selection_decisions");
    expect(p8).toContain("create table public.placement_interview_appointments");
  });
});
