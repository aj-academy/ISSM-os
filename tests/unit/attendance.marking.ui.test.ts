import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { facultyNavLinks, studentNavLinks } from "@/components/layout/app-nav-links";
import { TWICE_DAILY_SLOT_DEFAULTS } from "@/lib/attendance/policy";
import {
  openTwiceDailySessionSchema,
  openPeriodWiseSessionSchema,
  saveAttendanceDraftSchema,
  submitAttendanceSessionSchema,
  markAttendanceEntrySchema,
} from "@/lib/validation/attendance";
import { ATTENDANCE_STATUS_LABELS, ATTENDANCE_STATUSES } from "@/types/attendance";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const uuid = "11111111-1111-4111-8111-111111111111";
const landing = read("src/components/attendance/faculty-attendance-landing.tsx");
const workspace = read("src/components/attendance/faculty-attendance-marking-workspace.tsx");
const page = read("src/app/(protected)/faculty/attendance/page.tsx");
const sessionPage = read("src/app/(protected)/faculty/attendance/session/[sessionId]/page.tsx");
const facultyWorkspace = read("src/server/services/attendance/faculty-workspace.ts");
const actions = read("src/server/actions/attendance.ts");
const authz = read("src/server/authz/attendance-access.ts");
const nav = read("src/components/layout/app-nav-links.ts");
const sidebarScroll = read("src/components/layout/academics-sidebar-scroll.tsx");

describe("ATT-MARK Faculty Attendance marking", () => {
  it("ATT-MARK-01 Faculty sees My Attendance navigation", () => {
    expect(facultyNavLinks.some((link) => link.key === "attendance" && link.label === "Attendance")).toBe(
      true,
    );
    expect(nav).toContain('label: "Attendance"');
    expect(nav).toContain("/academics/faculty/attendance");
  });

  it("ATT-MARK-02 Faculty Attendance page uses approved Academics shell", () => {
    const facultyLayout = read("src/app/(protected)/faculty/layout.tsx");
    expect(facultyLayout).toContain("DashboardShell");
    expect(facultyLayout).toContain('roleLabel="Faculty"');
    expect(page).not.toContain("DashboardShell");
    expect(sessionPage).not.toContain("DashboardShell");
    expect(sessionPage).toContain("AcademicBackLink");
  });

  it("ATT-MARK-03 Institution-local today is used", () => {
    expect(page).toContain("resolveFacultyAttendanceToday");
    expect(facultyWorkspace).toContain("institutionCivilToday");
    expect(facultyWorkspace).toContain("Future attendance dates are not allowed.");
    expect(landing).toContain("Institution-local today");
  });

  it("ATT-MARK-04/05 Morning 09:00 and Afternoon 13:30", () => {
    expect(TWICE_DAILY_SLOT_DEFAULTS.MORNING.localTime).toBe("09:00");
    expect(TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON.localTime).toBe("13:30");
    expect(landing).toContain("TWICE_DAILY_SLOT_DEFAULTS.MORNING");
    expect(landing).toContain("TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON");
    expect(landing).toContain("Morning");
    expect(landing).toContain("Afternoon");
  });

  it("ATT-MARK-06 Period-wise loads Faculty timetable classes", () => {
    expect(facultyWorkspace).toContain("resolveOwnFacultyWeek");
    expect(facultyWorkspace).toContain("listFacultyPeriodClassesForDate");
    expect(landing).toContain("Period-wise");
    expect(landing).toContain("No classes are scheduled for this date");
    expect(landing).toContain('data-empty-state="no-classes"');
  });

  it("ATT-MARK-07/08 Faculty cannot select unrelated section or class", () => {
    expect(facultyWorkspace).toContain("assertFacultyAssignmentAccess");
    expect(facultyWorkspace).toContain("listOwnFacultyAssignmentsLabeled");
    expect(facultyWorkspace).toContain("assignmentIds.has(row.assignmentId)");
    expect(authz).toContain("Faculty must mark attendance through an assigned class.");
    expect(
      openTwiceDailySessionSchema.safeParse({
        attendanceDate: "2099-10-03",
        dailySlot: "MORNING",
        facultyAssignmentId: "not-a-uuid",
      }).success,
    ).toBe(false);
  });

  it("ATT-MARK-09 Roster uses the session-date enrolment window", () => {
    expect(facultyWorkspace).toContain("listSectionRosterForAttendance");
    expect(facultyWorkspace).toContain("assertStudentsEligibleForSession");
    const entries = read("src/server/services/attendance/entries.ts");
    expect(entries).toContain("list_academic_attendance_session_roster");
    expect(entries).not.toContain('.eq("status", "ACTIVE")');
  });

  it("ATT-MARK-10 Statuses limited to Present / Absent / OD via Present + Not Present", () => {
    expect(ATTENDANCE_STATUSES).toEqual(["PRESENT", "ABSENT", "OD"]);
    expect(ATTENDANCE_STATUS_LABELS.PRESENT).toBe("Present");
    expect(workspace).toContain("Present");
    expect(workspace).toContain("Not Present");
    expect(workspace).toContain("ATTENDANCE_ABSENT_HELPER");
    expect(workspace).toContain("ATTENDANCE_OD_HELPER");
    expect(workspace).not.toContain('"LEAVE"');
    expect(workspace).not.toContain("status === \"LEAVE\"");
    expect(workspace).not.toContain("UNMARKED");
    expect(
      markAttendanceEntrySchema.safeParse({
        sessionId: uuid,
        studentProfileId: uuid,
        studentEnrolmentId: uuid,
        status: "LATE",
      }).success,
    ).toBe(false);
  });

  it("ATT-MARK-11/12 Mark All Present and individual exceptions", () => {
    expect(workspace).toContain("Mark All Present");
    expect(workspace).toContain("markAllPresent");
    expect(workspace).toContain("setStatus");
  });

  it("ATT-MARK-13/14 Save Draft and reopen", () => {
    expect(workspace).toContain("Save Draft");
    expect(workspace).toContain("saveAttendanceDraftAction");
    expect(actions).toContain("saveAttendanceDraftAction");
    expect(facultyWorkspace).toContain("saveAttendanceDraftMarks");
    expect(sessionPage).toContain("getAttendanceWorkspace");
    expect(workspace).toContain("initialRoster");
  });

  it("ATT-MARK-15/16/17 Duplicate sessions open existing", () => {
    expect(facultyWorkspace).toContain("openOrCreateTwiceDailySession");
    expect(facultyWorkspace).toContain("openOrCreatePeriodWiseSession");
    expect(facultyWorkspace).toContain("findTwiceDailySession");
    expect(facultyWorkspace).toContain("findPeriodWiseSession");
    expect(facultyWorkspace).toContain('error.code === "CONFLICT"');
  });

  it("ATT-MARK-18 Submission blocked if unmarked", () => {
    expect(facultyWorkspace).toContain("still need an attendance status");
    expect(workspace).toContain("still need an attendance status");
    expect(submitAttendanceSessionSchema.safeParse({ sessionId: uuid }).success).toBe(true);
  });

  it("ATT-MARK-19 Submit confirmation appears", () => {
    expect(workspace).toContain("Submit attendance?");
    expect(workspace).toContain("AcademicDialog");
    expect(workspace).toContain("direct editing will be locked");
  });

  it("ATT-MARK-20/21/22 Submit locks and read-only", () => {
    expect(facultyWorkspace).toContain("submitAttendanceSessionComplete");
    expect(workspace).toContain("readOnly");
    expect(sessionPage).toContain("Submitted & Locked");
    expect(workspace).toContain("allowCorrections");
  });

  it("ATT-MARK-23 Faculty cannot approve correction", () => {
    // Shared actions expose coordinator review; Faculty UI must not use them.
    expect(workspace).not.toContain("approveAttendanceCorrectionAction");
    expect(workspace).not.toContain("Approve");
    expect(workspace).toContain('data-action="REQUEST_CORRECTION"');
    expect(workspace).toContain("Request correction for");
    expect(actions).toContain("requestAttendanceCorrectionAction");
    expect(authz).toContain("Only Faculty Coordinators can review attendance corrections.");
  });

  it("ATT-MARK-24 Status totals calculate without percentage", () => {
    expect(workspace).toContain("Present {totals.present}");
    expect(workspace).toContain("Absent {totals.absent}");
    expect(workspace).toContain("OD {totals.od}");
    expect(workspace).not.toContain("Leave {totals.leave}");
    expect(workspace).not.toContain("calculateAttendancePercentage");
    expect(workspace).not.toContain("75%");
    expect(page).not.toContain("calculateAttendancePercentage");
  });

  it("ATT-MARK-25 Faculty marking UI does not show academic percentage", () => {
    expect(workspace).not.toMatch(/attendance percentage|meetsThreshold/i);
  });

  it("ATT-MARK-26 Faculty attendance route remains Faculty-guarded", () => {
    expect(page).toContain('guardRoleRoute(["FACULTY"])');
    expect(sessionPage).toContain('guardRoleRoute(["FACULTY"])');
    expect(studentNavLinks.some((link) => link.key === "attendance" && link.label === "Attendance")).toBe(
      true,
    );
  });

  it("ATT-MARK-27 Attendance writes retain audit integration", () => {
    expect(facultyWorkspace).toContain("ATTENDANCE_DRAFT_SAVED");
    expect(facultyWorkspace).toContain("writeAuditLog");
    const sessions = read("src/server/services/attendance/sessions.ts");
    expect(sessions).toContain("ATTENDANCE_SESSION_SUBMITTED");
  });

  it("ATT-MARK-28 Sidebar scroll behavior does not regress", () => {
    expect(sidebarScroll).toContain("issm:academics:sidebar-scroll");
    expect(sidebarScroll).toContain("scrollbar-hidden");
  });

  it("validates open/save schemas", () => {
    expect(
      openTwiceDailySessionSchema.safeParse({
        attendanceDate: "2026-09-22",
        dailySlot: "MORNING",
        facultyAssignmentId: uuid,
      }).success,
    ).toBe(true);
    expect(
      openPeriodWiseSessionSchema.safeParse({
        attendanceDate: "2026-09-22",
        timetableEntryId: uuid,
        facultyAssignmentId: uuid,
      }).success,
    ).toBe(true);
    expect(
      saveAttendanceDraftSchema.safeParse({
        sessionId: uuid,
        marks: [],
      }).success,
    ).toBe(false);
  });
});
