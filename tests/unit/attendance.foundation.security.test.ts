import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20260922120100_academics_attendance_foundation.sql",
);
const authz = read("src/server/authz/attendance-access.ts");
const entries = read("src/server/services/attendance/entries.ts");
const corrections = read("src/server/services/attendance/corrections.ts");
const sessions = read("src/server/services/attendance/sessions.ts");
const roles = read("src/types/roles.ts");

describe("ATT-FOUND Academics Attendance security contracts", () => {
  it("ATT-FOUND-10 student can only select own attendance entries", () => {
    expect(migration).toContain("academic_attendance_entries_select_student");
    expect(migration).toContain("student_profile_id = public.current_student_profile_id()");
    expect(migration).not.toMatch(
      /create policy academic_attendance_entries_insert_student/i,
    );
    expect(migration).not.toMatch(
      /create policy academic_attendance_entries_update_student/i,
    );
    const helpers = read(
      "supabase/migrations/20260922130100_academics_attendance_rls_helpers.sql",
    );
    expect(helpers).toContain("academic_attendance_student_has_entry");
  });

  it("ATT-FOUND-11 faculty marking requires assignment mapping", () => {
    expect(migration).toContain("faculty_has_assignment(");
    expect(authz).toContain("assertFacultyAssignmentAccess");
    expect(authz).toContain("Faculty must mark attendance through an assigned class.");
    expect(entries).toContain("assertAttendanceSectionScope");
    expect(sessions).toContain("assertFacultyAssignmentAccess");
  });

  it("ATT-FOUND-12 coordinator scope enforced", () => {
    expect(migration).toContain("coordinator_has_scope(programme_id, batch_id, semester_id, section_id)");
    expect(authz).toContain("assertCoordinatorAcademicScope");
    expect(authz).toContain("FACULTY_COORDINATOR");
  });

  it("ATT-FOUND-13 submitted attendance cannot be directly edited", () => {
    expect(migration).toContain("ATTENDANCE_SESSION_LOCKED");
    expect(entries).toContain(
      "Submitted attendance cannot be edited directly. Request a correction instead.",
    );
    expect(entries).toContain('data.status !== "DRAFT"');
  });

  it("ATT-FOUND-14/15/16 correction authority and reason", () => {
    expect(authz).toContain("Only Faculty Coordinators can review attendance corrections.");
    expect(corrections).toContain("You cannot approve your own attendance correction.");
    expect(migration).toContain("is_faculty_coordinator()");
    expect(migration).toContain("is_academic_admin()");
    expect(roles).toContain("FACULTY_COORDINATOR");
    expect(roles).toContain("MODULE_ADMIN");
    expect(roles).not.toContain("ATTENDANCE_ADMIN");
  });

  it("admin RLS uses is_academic_admin without inventing new roles", () => {
    expect(migration).toContain("academic_attendance_sessions_select_admin");
    expect(migration).toContain("public.is_academic_admin()");
    expect(authz).toContain('hasModuleAdminFor(session.moduleRoles, "ACADEMICS")');
    expect(migration).not.toMatch(/insert into public\.roles/i);
  });

  it("roster follows the session date instead of current active enrolment", () => {
    expect(entries).toContain("list_academic_attendance_session_roster");
    expect(entries).toContain("Student was not enrolled in this section on the attendance date.");
    expect(entries).not.toContain("Student enrolment is not active.");
    expect(entries).not.toContain('.eq("status", "ACTIVE")');
    expect(entries).not.toMatch(/free.?text student name/i);
  });

  it("correction RPCs are invoker-scoped and granted only to authenticated", () => {
    expect(migration).toContain("security invoker");
    expect(migration).toContain(
      "revoke all on function public.apply_academic_attendance_correction(uuid, text) from public, anon",
    );
    expect(migration).toContain(
      "grant execute on function public.apply_academic_attendance_correction(uuid, text) to authenticated",
    );
    expect(migration).toContain(
      "grant execute on function public.reject_academic_attendance_correction(uuid, text) to authenticated",
    );
  });
});
