import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260921120000_placement_interview_management.sql";
const p7Migration = "supabase/migrations/20260918160000_placement_selection_stages.sql";
const p5Migration = "supabase/migrations/20260916150000_placement_drive_attendance.sql";
const roles = read("src/types/roles.ts");

describe("placement interview management migration", () => {
  it("is present as the Phase 8 interview migration file", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
  });

  it("creates only the frozen three tables with canonical FKs", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create table public.placement_interview_sessions");
    expect(migration).toContain("create table public.placement_interview_panelists");
    expect(migration).toContain("create table public.placement_interview_appointments");
    expect(migration).not.toContain("create table public.placement_interview_slots");
    expect(migration).not.toContain("create table public.placement_interviewers");
    expect(migration).not.toContain("create table public.placement_offers");
    expect(migration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(migration).toContain("placement_interview_appointments_candidate_consistency_fkey");
    expect(migration).toContain(
      "references public.placement_selection_candidates (id, stage_id, student_id, institution_id)",
    );
  });

  it("uses approved session, appointment, and recommendation statuses", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("status in ('DRAFT', 'SCHEDULED', 'CANCELLED')");
    expect(migration).toContain(
      "status in ('SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'SUPERSEDED')",
    );
    expect(migration).toContain(
      "recommendation in ('NONE', 'RECOMMEND_PROGRESS', 'RECOMMEND_NOT_PROGRESS', 'HOLD')",
    );
    expect(migration).toContain("mode in ('IN_PERSON', 'ONLINE', 'PHONE')");
    const sessionStatus = migration.slice(
      migration.indexOf("placement_interview_sessions_status_check"),
      migration.indexOf("placement_interview_sessions_window_check"),
    );
    expect(sessionStatus).toContain("'DRAFT', 'SCHEDULED', 'CANCELLED'");
    expect(sessionStatus).not.toContain("COMPLETED");
  });

  it("enforces one active SCHEDULED appointment per stage and student", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_interview_appointments_active_stage_student_uidx");
    expect(migration).toContain("on public.placement_interview_appointments (stage_id, student_id)");
    expect(migration).toContain("where status = 'SCHEDULED'");
  });

  it("creates security definer RPCs without a P7 publish or progress writer", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("create or replace function public.create_placement_interview_session");
    expect(migration).toContain("create or replace function public.schedule_placement_interview_appointment");
    expect(migration).toContain("create or replace function public.reschedule_placement_interview_appointment");
    expect(migration).toContain("create or replace function public.mark_placement_interview_attendance");
    expect(migration).toContain("create or replace function public.upsert_placement_interview_feedback");
    expect(migration).toContain("security definer");
    expect(migration).not.toContain("upsert_placement_selection_decision");
    expect(migration).not.toContain("transition_placement_selection_stage");
    expect(migration).not.toContain("PLACEMENT_SELECTION_FORBIDDEN_PUBLISH");
  });

  it("uses forced RLS without broad authenticated write access", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("force row level security");
    expect(migration).not.toMatch(/grant insert on table public\.placement_interview_/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_interview_/i);
    expect(migration).not.toMatch(/grant delete on table public\.placement_interview_/i);
  });

  it("does not invent PLACEMENT_HEAD / PLACEMENT_OFFICER, offers, or notifications", () => {
    const migration = read(migrationPath);
    expect(migration).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("PLACEMENT_OFFICER");
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(roles).not.toContain("PLACEMENT_OFFICER");
    expect(migration).not.toContain("FINAL_SELECTED");
    expect(migration).not.toContain("enqueueNotification");
  });

  it("does not mutate P5 attendance or P7 decision tables", () => {
    const migration = read(migrationPath);
    const p5 = read(p5Migration);
    const p7 = read(p7Migration);
    expect(p5).toContain("create table public.placement_drive_attendance");
    expect(p7).toContain("create table public.placement_selection_decisions");
    expect(migration).not.toMatch(/insert into public\.placement_drive_attendance/i);
    expect(migration).not.toMatch(/update public\.placement_drive_attendance/i);
    expect(migration).not.toMatch(/insert into public\.placement_selection_decisions/i);
    expect(migration).not.toMatch(/update public\.placement_selection_decisions/i);
    expect(migration).not.toContain("decision = 'ABSENT'");
    expect(migration).not.toContain("decision = 'PROGRESSED'");
  });
});
