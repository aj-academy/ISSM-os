import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20260922120100_academics_attendance_foundation.sql",
);
const policy = read("src/lib/attendance/policy.ts");
const types = read("src/types/attendance.ts");
const sessions = read("src/server/services/attendance/sessions.ts");
const entries = read("src/server/services/attendance/entries.ts");
const corrections = read("src/server/services/attendance/corrections.ts");
const authz = read("src/server/authz/attendance-access.ts");
const settings = read("src/server/services/attendance/settings.ts");
const docs = read("docs/PHASE_09A_ATTENDANCE_FOUNDATION.md");

describe("ATT-FOUND Academics Attendance foundation migration", () => {
  it("ATT-FOUND-01 creates valid TWICE_DAILY Morning session shape", () => {
    expect(migration).toContain("create table public.academic_attendance_sessions");
    expect(migration).toContain("mode in ('TWICE_DAILY', 'PERIOD_WISE')");
    expect(migration).toContain("daily_slot in ('MORNING', 'AFTERNOON')");
    expect(migration).toContain("academic_attendance_sessions_twice_daily_shape_check");
    expect(policy).toContain('MORNING: { label: "Morning", localTime: "09:00" }');
  });

  it("ATT-FOUND-02 creates valid TWICE_DAILY Afternoon session shape", () => {
    expect(policy).toContain('AFTERNOON: { label: "Afternoon", localTime: "13:30" }');
    expect(migration).toContain("MORNING ~ 09:00, AFTERNOON ~ 13:30");
    expect(sessions).toContain('mode: "TWICE_DAILY"');
    expect(sessions).toContain("daily_slot: parsed.data.dailySlot");
  });

  it("ATT-FOUND-03 blocks duplicate Morning sessions", () => {
    expect(migration).toContain("academic_attendance_sessions_twice_daily_uidx");
    expect(migration).toContain(
      "on public.academic_attendance_sessions (institution_id, section_id, attendance_date, daily_slot)",
    );
    expect(migration).toContain("where mode = 'TWICE_DAILY'");
    expect(sessions).toContain('dailySlot === "MORNING" ? "Morning" : "Afternoon"');
  });

  it("ATT-FOUND-04 blocks duplicate Afternoon sessions via same unique index", () => {
    expect(migration).toContain("academic_attendance_sessions_twice_daily_uidx");
    expect(sessions).toContain('error.code === "23505"');
  });

  it("ATT-FOUND-05 creates valid PERIOD_WISE session shape", () => {
    expect(migration).toContain("academic_attendance_sessions_period_wise_shape_check");
    expect(migration).toContain("timetable_entry_id is not null");
    expect(migration).toContain("references public.timetable_entries (id)");
    expect(sessions).toContain('mode: "PERIOD_WISE"');
    expect(sessions).toContain("timetable_entry_id: parsed.data.timetableEntryId");
  });

  it("ATT-FOUND-06 blocks duplicate period sessions", () => {
    expect(migration).toContain("academic_attendance_sessions_period_wise_uidx");
    expect(migration).toContain(
      "on public.academic_attendance_sessions (institution_id, timetable_entry_id, attendance_date)",
    );
    expect(sessions).toContain("Attendance for this timetable class occurrence already exists.");
  });

  it("ATT-FOUND-07 foundation allowed PRESENT ABSENT OD LEAVE; Phase 9D removes LEAVE", () => {
    // Historical 9A migration (immutable) included LEAVE.
    expect(migration).toContain("status in ('PRESENT', 'ABSENT', 'OD', 'LEAVE')");
    expect(migration).not.toContain("'LATE'");
    expect(migration).not.toContain("'HALF_DAY'");
    // Final policy types (9D) drop student-level LEAVE.
    expect(types).toContain('export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "OD"] as const');
    expect(types).not.toMatch(/ATTENDANCE_STATUSES = \[[^\]]*LEAVE/);
  });

  it("ATT-FOUND-13 locks submitted attendance from direct edit", () => {
    expect(migration).toContain("academic_attendance_entries_enforce_lock");
    expect(migration).toContain("ATTENDANCE_SESSION_LOCKED");
    expect(migration).toContain("app.academic_attendance_allow_correction");
    expect(entries).toContain("Submitted attendance cannot be edited directly");
    expect(entries).toContain('data.status !== "DRAFT"');
  });

  it("ATT-FOUND-14 correction reason is mandatory in DB and validation", () => {
    expect(migration).toContain("char_length(trim(reason)) >= 3");
    expect(corrections).toContain("requestAttendanceCorrectionSchema");
  });

  it("ATT-FOUND-15 faculty cannot approve own correction", () => {
    expect(migration).toContain("req.requested_by = actor and not public.is_academic_admin()");
    expect(migration).toContain("Faculty cannot approve their own correction request.");
    expect(corrections).toContain("You cannot approve your own attendance correction.");
  });

  it("ATT-FOUND-16 coordinator scope enforced on correction approve", () => {
    expect(migration).toContain("apply_academic_attendance_correction");
    expect(migration).toContain("is_faculty_coordinator()");
    expect(migration).toContain("coordinator_has_scope(");
    expect(authz).toContain("requireAttendanceCorrectionReviewer");
    expect(authz).toContain("FACULTY_COORDINATOR");
  });

  it("ATT-FOUND-17 correction approval applies status atomically", () => {
    expect(migration).toContain("perform set_config('app.academic_attendance_allow_correction', 'on', true)");
    expect(migration).toContain("status = req.requested_status");
    expect(migration).toContain("status = 'APPROVED'");
    expect(migration).toContain("for update");
    expect(migration).toContain("ATTENDANCE_CORRECTION_STALE");
  });

  it("ATT-FOUND-18 correction rejection does not alter attendance entry", () => {
    const rejectFn = migration.slice(
      migration.indexOf("create or replace function public.reject_academic_attendance_correction"),
      migration.indexOf("revoke all on function public.apply_academic_attendance_correction"),
    );
    expect(rejectFn).toContain("status = 'REJECTED'");
    expect(rejectFn).not.toContain("update public.academic_attendance_entries");
    expect(rejectFn).not.toContain("set_config('app.academic_attendance_allow_correction'");
  });

  it("ATT-FOUND-19 audit actions are wired in services", () => {
    expect(sessions).toContain("ATTENDANCE_SESSION_CREATED");
    expect(sessions).toContain("ATTENDANCE_SESSION_SUBMITTED");
    expect(entries).toContain("ATTENDANCE_MARKED");
    expect(corrections).toContain("ATTENDANCE_CORRECTION_REQUESTED");
    expect(corrections).toContain("ATTENDANCE_CORRECTION_APPROVED");
    expect(corrections).toContain("ATTENDANCE_CORRECTION_REJECTED");
    expect(corrections).toContain("ATTENDANCE_CORRECTED");
    expect(sessions).toContain("writeAuditLog");
  });

  it("ATT-FOUND-20 uses institution timezone for civil attendance dates", () => {
    expect(sessions).toContain("getInstitutionTimezone");
    expect(sessions).toContain("institutionCivilToday");
    expect(sessions).toContain("Institution timezone is required to resolve attendance dates.");
  });

  it("forces RLS on all attendance tables and scopes student to own entries", () => {
    expect(migration).toContain("alter table public.academic_attendance_sessions force row level security");
    expect(migration).toContain("alter table public.academic_attendance_entries force row level security");
    expect(migration).toContain(
      "alter table public.academic_attendance_correction_requests force row level security",
    );
    expect(migration).toContain("academic_attendance_entries_select_student");
    expect(migration).toContain("student_profile_id = public.current_student_profile_id()");
    expect(migration).toContain("academic_attendance_sessions_select_admin");
    expect(migration).toContain("academic_attendance_sessions_select_coordinator");
    expect(migration).toContain("academic_attendance_sessions_select_faculty");
  });

  it("ATT-FOUND RLS helpers break sessions/entries recursion", () => {
    const helpers = read(
      "supabase/migrations/20260922130100_academics_attendance_rls_helpers.sql",
    );
    expect(helpers).toContain("academic_attendance_student_has_entry");
    expect(helpers).toContain("academic_attendance_can_mark_draft_session");
    expect(helpers).toContain("security definer");
    expect(helpers).toContain("set search_path = public");
    expect(helpers).toContain("drop policy if exists academic_attendance_sessions_select_student");
  });

  it("does not use secret key for ordinary attendance CRUD", () => {
    expect(sessions).toContain("createAuthenticatedServerClient");
    expect(entries).toContain("createAuthenticatedServerClient");
    expect(corrections).toContain("createAuthenticatedServerClient");
    expect(settings).toContain("createAuthenticatedServerClient");
    expect(sessions).not.toMatch(/SUPABASE_SECRET|createServiceRole|serviceRole/i);
    expect(entries).not.toMatch(/SUPABASE_SECRET|createServiceRole|serviceRole/i);
    expect(corrections).not.toMatch(/SUPABASE_SECRET|createServiceRole|serviceRole/i);
  });

  it("documents historical LEAVE unresolved note; Phase 9D resolves via ABSENT", () => {
    expect(docs).toContain("LEAVE is not an active student status");
    expect(migration).toContain("LEAVE threshold treatment is product-unresolved");
    // Final policy no longer leaves LEAVE unresolved — personal leave is ABSENT.
    expect(policy).not.toContain("LEAVE_THRESHOLD_TREATMENT");
    expect(policy).toContain("(PRESENT + OD) / (PRESENT + OD + ABSENT)");
  });

  it("is additive and does not touch admissions or placement attendance", () => {
    expect(migration).toContain("Separate from Placement drive attendance");
    expect(migration).not.toMatch(/create table public\.placement_/i);
    expect(migration).not.toMatch(/alter table public\.placement_/i);
    expect(migration).not.toMatch(/create table public\.admissions/i);
    expect(migration).not.toMatch(/alter table public\.admission/i);
  });
});
