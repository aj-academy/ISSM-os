import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  classTeacherAssignmentAuthorizesDate,
  classTeacherCanAuthorizeMode,
} from "@/lib/attendance/class-teacher-access";
import { openPeriodWiseSessionSchema, openTwiceDailySessionSchema } from "@/lib/validation/attendance";

const zone = "Asia/Kolkata";

describe("class teacher twice-daily authorization", () => {
  it("allows an active class teacher only for TWICE_DAILY dates inside the window", () => {
    expect(classTeacherCanAuthorizeMode("TWICE_DAILY")).toBe(true);
    expect(classTeacherCanAuthorizeMode("PERIOD_WISE")).toBe(false);
    expect(
      classTeacherAssignmentAuthorizesDate({
        status: "ACTIVE",
        effectiveFrom: "2026-10-01T00:00:00.000Z",
        effectiveTo: null,
        attendanceDate: "2026-10-22",
        timeZone: zone,
      }),
    ).toBe(true);
  });

  it("rejects a closed class teacher even for a date inside the old window", () => {
    expect(
      classTeacherAssignmentAuthorizesDate({
        status: "CLOSED",
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        effectiveTo: "2026-12-31T00:00:00.000Z",
        attendanceDate: "2026-10-22",
        timeZone: zone,
      }),
    ).toBe(false);
  });

  it("rejects a future-dated class teacher assignment for an earlier attendance date", () => {
    expect(
      classTeacherAssignmentAuthorizesDate({
        status: "ACTIVE",
        effectiveFrom: "2026-11-01T00:00:00.000Z",
        effectiveTo: null,
        attendanceDate: "2026-10-22",
        timeZone: zone,
      }),
    ).toBe(false);
  });

  it("rejects an attendance date after the assignment ends", () => {
    expect(
      classTeacherAssignmentAuthorizesDate({
        status: "ACTIVE",
        effectiveFrom: "2026-10-01T00:00:00.000Z",
        effectiveTo: "2026-10-10T18:30:00.000Z",
        attendanceDate: "2026-10-22",
        timeZone: zone,
      }),
    ).toBe(false);
  });

  it("keeps period-wise tied to a subject faculty assignment id", () => {
    expect(
      openPeriodWiseSessionSchema.safeParse({
        attendanceDate: "2026-10-22",
        timetableEntryId: "11111111-1111-4111-8111-111111111111",
        facultyAssignmentId: "22222222-2222-4222-8222-222222222222",
      }).success,
    ).toBe(true);
    expect(
      openTwiceDailySessionSchema.safeParse({
        attendanceDate: "2026-10-22",
        dailySlot: "MORNING",
        facultyAssignmentId: "22222222-2222-4222-8222-222222222222",
        classTeacherAssignmentId: "33333333-3333-4333-8333-333333333333",
      }).success,
    ).toBe(false);
    expect(
      openTwiceDailySessionSchema.safeParse({
        attendanceDate: "2026-10-22",
        dailySlot: "AFTERNOON",
        classTeacherAssignmentId: "33333333-3333-4333-8333-333333333333",
      }).success,
    ).toBe(true);
  });

  it("keeps PERIOD_WISE on subject faculty assignment in the migration", () => {
    const sql = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261026120000_academic_attendance_class_teacher_twice_daily.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("when p_mode = 'PERIOD_WISE' then public.faculty_has_assignment");
    expect(sql).toContain("faculty_is_active_class_teacher_for_section");
    expect(sql).toContain("assignment.faculty_user_id = auth.uid()");
    expect(sql).toContain("assignment.institution_id = public.current_app_user_institution_id()");
    expect(sql).toContain("assignment.status = 'ACTIVE'");
    expect(sql).toContain("operational_row_campus_visible");
    expect(sql).toContain("class_teacher_assignment_id is null or mode = 'TWICE_DAILY'");
    expect(sql).toContain("owned.faculty_profile_id = public.current_faculty_profile_id()");
    expect(sql).toContain("owned.id = academic_attendance_sessions.faculty_assignment_id");
    expect(sql).toContain("faculty_assignment_id is null");
    expect(sql).toContain("student_academic_enrolments_select_class_teacher");
    expect(sql).toContain("and status = 'ACTIVE'");
    expect(sql).toContain("and enrolment.status = 'ACTIVE'");
    expect(sql).toContain("enrolment.institution_id = student_profiles.institution_id");
    expect(sql).toContain("institution_id = public.current_app_user_institution_id()");
    expect(sql).toContain("public.academic_attendance_sessions_protect_identity()");
    expect(sql).toContain("before update on public.academic_attendance_sessions");
    expect(sql).toContain("ATTENDANCE_SESSION_IDENTITY_IMMUTABLE");
    expect(sql).not.toContain("academic_attendance_allow_identity_maintenance");
    expect(sql).not.toContain("current_setting(");
    expect(sql).not.toContain("set_config(");
    for (const column of [
      "institution_id",
      "programme_id",
      "batch_id",
      "semester_id",
      "section_id",
      "attendance_date",
      "mode",
      "daily_slot",
      "timetable_entry_id",
      "faculty_assignment_id",
      "class_teacher_assignment_id",
      "subject_id",
    ]) {
      expect(sql).toContain(`new.${column} is distinct from old.${column}`);
    }
    expect(sql).not.toContain("new.status is distinct from old.status");
    expect(sql).not.toContain("new.submitted_by is distinct from old.submitted_by");
    expect(sql).not.toContain("new.conduct_status is distinct from old.conduct_status");
    expect(sql).not.toContain("create or replace function public.academic_attendance_sessions_protect_submitted");
    expect(sql).not.toContain("drop trigger if exists academic_attendance_entries_enforce_lock");
    expect(sql).not.toContain("create or replace function public.faculty_has_assignment");
    expect(sql).not.toContain("create or replace function public.faculty_can_access_student");
    const rosterFn = sql.slice(
      sql.indexOf("create or replace function public.list_academic_attendance_session_roster"),
    );
    expect(rosterFn).toContain("enrolment.effective_from <= session.attendance_date");
    expect(rosterFn).toContain("enrolment.effective_to is null or enrolment.effective_to >= session.attendance_date");
    expect(rosterFn).toContain("later.effective_from > enrolment.effective_from");
    expect(rosterFn).toContain("later.institution_id = enrolment.institution_id");
    expect(rosterFn).toContain("profile.institution_id = enrolment.institution_id");
    expect(rosterFn).toContain("session.institution_id = public.current_app_user_institution_id()");
    expect(rosterFn).toContain("academic_enrolment_section_campus_visible(session.section_id)");
    expect(rosterFn).toContain("public.academic_attendance_faculty_can_access(");
    expect(rosterFn).toContain("session.attendance_date");
    expect(rosterFn).not.toContain("faculty_is_current_class_teacher");
    expect(rosterFn).not.toContain("enrolment.status = 'ACTIVE'");
    expect(rosterFn).toContain("security definer");
    expect(rosterFn).toContain("set search_path = public");
    expect(sql).toContain(
      "revoke all on function public.list_academic_attendance_session_roster(uuid) from public, anon",
    );
    expect(sql).toContain(
      "grant execute on function public.list_academic_attendance_session_roster(uuid) to authenticated",
    );
    expect(sql).not.toContain("drop index");
    expect(sql).not.toMatch(/on public\.student_profiles[\s\S]*for insert/);
  });

  it("gives class-teacher-only faculty a SELECT path without subject faculty_assignments", () => {
    const sql = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261031120000_academic_attendance_class_teacher_select_scope.sql",
      ),
      "utf8",
    );
    const ctPolicy = sql.slice(
      sql.indexOf("create policy section_class_teacher_assignments_select"),
      sql.indexOf("comment on policy section_class_teacher_assignments_select"),
    );
    expect(ctPolicy).toContain("faculty_user_id = auth.uid()");
    expect(ctPolicy).toContain("academic_enrolment_section_campus_visible(section_id)");
    expect(ctPolicy).toContain("institution_id = public.current_app_user_institution_id()");
    expect(ctPolicy).toContain("public.is_academic_admin()");
    expect(ctPolicy).toContain("public.is_faculty_coordinator()");
    expect(ctPolicy).toContain("class_teacher_section_in_coordinator_scope(section_id)");
    expect(ctPolicy).not.toMatch(/role\.code in \('FACULTY'/);
    expect(ctPolicy).not.toContain("for insert");
    expect(ctPolicy).not.toContain("for update");
    expect(ctPolicy).not.toContain("for delete");
    expect(sql).toContain("create or replace function public.class_teacher_section_in_coordinator_scope");
    expect(sql).toContain("security definer");
    expect(sql).toContain("coordinator_has_scope(");
    expect(sql).toContain("drop policy if exists sections_select_linked on public.sections");
    expect(sql).toContain("assignment.status = 'ACTIVE'");
    expect(sql).toContain("assignment.faculty_user_id = auth.uid()");
    expect(sql).toContain("assignment.institution_id = sections.institution_id");
    expect(sql).toContain("PERIOD_WISE remains subject-assignment based");
    expect(sql).toContain("Ordinary campus FACULTY must not enumerate");
    expect(sql).not.toContain("disable row level security");
    const workspace = readFileSync(
      path.resolve(process.cwd(), "src/server/services/attendance/faculty-workspace.ts"),
      "utf8",
    );
    expect(workspace).toContain('accessSource: "CLASS_TEACHER"');
    expect(workspace).toContain("class-teacher:${sectionId}");
    expect(workspace).toContain("listOwnFacultyAssignmentsLabeled");
    expect(workspace).toContain(".eq(\"mode\", \"PERIOD_WISE\")");
  });
});

