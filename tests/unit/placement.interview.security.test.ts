import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20260921120000_placement_interview_management.sql");
const service = read("src/server/services/placement/interviews.ts");
const authz = read("src/server/authz/placement.ts");

function fn(name: string) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  expect(start).toBeGreaterThan(-1);
  const next = migration.indexOf("create or replace function public.", start + 10);
  return migration.slice(start, next === -1 ? undefined : next);
}

describe("placement interview security and integrity contracts", () => {
  it("1-2. scopes session creation to the authenticated operator institution", () => {
    const create = fn("create_placement_interview_session");
    const lock = fn("placement_interview_lock_writable_stage");
    expect(lock).toContain("s.institution_id = v_inst");
    expect(lock).toContain("PLACEMENT_INTERVIEW_NOT_FOUND");
    expect(create).toContain("placement_interview_lock_writable_stage");
    expect(service).toContain('.eq("institution_id", session.user.institution_id)');
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("3-5. blocks invalid, cancelled, closed, published stages and frozen drives", () => {
    const lock = fn("placement_interview_lock_writable_stage");
    expect(lock).toContain("v_stage.status not in ('OPEN', 'RESULTS_DRAFT')");
    expect(lock).toContain("PLACEMENT_INTERVIEW_STAGE_FROZEN");
    expect(lock).toContain("v_drive.status in ('CANCELLED', 'COMPLETED')");
    expect(lock).toContain("PLACEMENT_INTERVIEW_DRIVE_FROZEN");
  });

  it("6-8. schedules only the P7 candidate of the same stage and rejects arbitrary students", () => {
    const schedule = fn("schedule_placement_interview_appointment");
    const assertCandidate = fn("placement_interview_assert_candidate_schedulable");
    expect(assertCandidate).toContain("from public.placement_selection_candidates c");
    expect(assertCandidate).toContain("c.stage_id = p_stage_id");
    expect(assertCandidate).toContain("c.student_id = p_student_id");
    expect(assertCandidate).toContain("c.institution_id = p_institution_id");
    expect(assertCandidate).toContain("PLACEMENT_INTERVIEW_CANDIDATE_NOT_FOUND");
    expect(migration).toContain("placement_interview_appointments_candidate_consistency_fkey");
    expect(schedule).toContain("v_candidate.id");
    expect(schedule).toContain("v_candidate.student_id");
    expect(service).not.toContain("p_candidate_id");
  });

  it("9. blocks duplicate active appointments for the same stage and student", () => {
    expect(migration).toContain("placement_interview_appointments_active_stage_student_uidx");
    expect(fn("schedule_placement_interview_appointment")).toContain(
      "PLACEMENT_INTERVIEW_DUPLICATE_ACTIVE",
    );
  });

  it("10-14. blocks terminal P7 decisions and permits ON_HOLD / PENDING / none", () => {
    const assertCandidate = fn("placement_interview_assert_candidate_schedulable");
    expect(assertCandidate).toContain("'NOT_PROGRESSED', 'WITHDRAWN', 'PROGRESSED', 'ABSENT'");
    expect(assertCandidate).toContain("PLACEMENT_INTERVIEW_CANDIDATE_BLOCKED");
    const bulk = fn("bulk_schedule_placement_interview_appointments");
    expect(bulk).toContain("d.decision is null or d.decision in ('PENDING', 'ON_HOLD')");
  });

  it("15-16. reschedules by superseding the old row and leaving one active appointment", () => {
    const reschedule = fn("reschedule_placement_interview_appointment");
    expect(reschedule).toContain("status = 'SUPERSEDED'");
    expect(reschedule).toContain("superseded_by_appointment_id = v_new.id");
    expect(reschedule).toContain("PLACEMENT_INTERVIEW_REASON_REQUIRED");
    expect(reschedule).toContain("'SCHEDULED'");
    expect(reschedule).toContain("Release the one-active-SCHEDULED unique index");
  });

  it("17. cancels active appointments atomically with the session", () => {
    const transition = fn("transition_placement_interview_session");
    expect(transition).toContain("p_next_status = 'CANCELLED'");
    expect(transition).toContain("status = 'CANCELLED'");
    expect(transition).toContain("and status = 'SCHEDULED'");
  });

  it("18-20. does not write P5 attendance or P7 decisions from NO_SHOW or recommendation", () => {
    expect(migration).not.toMatch(/placement_drive_attendance/i);
    expect(fn("mark_placement_interview_attendance")).not.toContain("placement_selection_decisions");
    expect(fn("upsert_placement_interview_feedback")).not.toContain("placement_selection_decisions");
    expect(fn("upsert_placement_interview_feedback")).toContain("recommendation = v_recommendation");
    expect(migration).not.toContain("upsert_placement_selection_decision");
  });

  it("21. Coordinator cannot publish P7 through P8", () => {
    expect(migration).not.toContain("create or replace function public.publish_placement");
    expect(migration).not.toContain("RESULTS_PUBLISHED");
    expect(service).not.toContain("assertCanPublishPlacementSelectionResults");
    expect(authz).toContain("canPublishPlacementSelectionResults");
    expect(service).not.toContain("transition_placement_selection_stage");
  });

  it("22-25. students cannot mutate P8, read other appointments, feedback, or panel contacts", () => {
    expect(migration).not.toMatch(
      /create policy\s+\w+\s+on public\.placement_interview_\w+\s+for (insert|update|delete)/i,
    );
    expect(migration).not.toContain("placement_interview_appointments_select_own_student");
    expect(migration).toContain("placement_interview_panelists_select_operator");
    expect(migration).not.toContain("placement_interview_panelists_select_own");
    const studentSchedule = fn("list_own_placement_interview_schedule");
    expect(studentSchedule).toContain("sp.user_id = auth.uid()");
    expect(studentSchedule).not.toContain("overall_rating");
    expect(studentSchedule).not.toContain("recommendation");
    expect(studentSchedule).not.toContain("operational_notes");
    expect(studentSchedule).not.toContain("email");
    expect(studentSchedule).not.toContain("phone");
    expect(service).toContain("requirePlacementOperator");
    expect(service).not.toMatch(/requireRole\(\["STUDENT"\]\)[\s\S]{0,400}supabase\.rpc\("upsert_placement_interview/);
  });

  it("26-28. requires reasons for feedback correction, attendance correction, and cancellation", () => {
    expect(fn("upsert_placement_interview_feedback")).toContain("PLACEMENT_INTERVIEW_REASON_REQUIRED");
    expect(fn("correct_placement_interview_attendance")).toContain(
      "PLACEMENT_INTERVIEW_REASON_REQUIRED",
    );
    expect(fn("transition_placement_interview_session")).toContain(
      "PLACEMENT_INTERVIEW_REASON_REQUIRED",
    );
    expect(fn("cancel_placement_interview_appointment")).toContain(
      "PLACEMENT_INTERVIEW_REASON_REQUIRED",
    );
    expect(fn("reschedule_placement_interview_appointment")).toContain(
      "PLACEMENT_INTERVIEW_REASON_REQUIRED",
    );
  });

  it("29-30. blocks appointment times outside the session and overlapping active interviews", () => {
    const schedule = fn("schedule_placement_interview_appointment");
    expect(schedule).toContain("PLACEMENT_INTERVIEW_WINDOW");
    expect(schedule).toContain("v_start < v_session.starts_at or v_end > v_session.ends_at");
    expect(schedule).toContain("placement_interview_assert_no_overlap");
    const overlap = fn("placement_interview_assert_no_overlap");
    expect(overlap).toContain("a.status = 'SCHEDULED'");
    expect(overlap).toContain("PLACEMENT_INTERVIEW_OVERLAP");
  });

  it("revokes public/anon execute and keeps helper RPCs private", () => {
    expect(migration).toMatch(
      /revoke all on function public\.create_placement_interview_session[\s\S]*from public, anon/,
    );
    expect(migration).toContain("grant execute on function public.create_placement_interview_session");
    expect(migration).toContain(
      "revoke all on function public.placement_interview_require_operator() from public, anon, authenticated",
    );
  });
});
