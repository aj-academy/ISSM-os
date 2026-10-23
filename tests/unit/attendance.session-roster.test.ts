import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classTeacherCanAccessHistoricalSession } from "@/lib/attendance/class-teacher-access";
import {
  enrolmentEligibleForAttendanceSession,
  type SessionRosterEnrolment,
} from "@/lib/attendance/session-roster";

const zone = "Asia/Kolkata";
const institutionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherInstitutionId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const programmeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const batchId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const semesterId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const sectionA = "11111111-1111-4111-8111-111111111111";
const sectionB = "22222222-2222-4222-8222-222222222222";
const studentId = "33333333-3333-4333-8333-333333333333";

const session = {
  institutionId,
  programmeId,
  batchId,
  semesterId,
  sectionId: sectionA,
  attendanceDate: "2026-10-01",
};

function enrolment(overrides: Partial<SessionRosterEnrolment> = {}): SessionRosterEnrolment {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    studentProfileId: studentId,
    institutionId,
    programmeId,
    batchId,
    semesterId,
    sectionId: sectionA,
    effectiveFrom: "2026-06-01",
    effectiveTo: null,
    ...overrides,
  };
}

describe("session-date attendance roster", () => {
  it("excludes a student who joined after the attendance date", () => {
    const joinedLater = enrolment({ effectiveFrom: "2026-10-15", effectiveTo: null });
    expect(
      enrolmentEligibleForAttendanceSession({
        session,
        enrolment: joinedLater,
        studentEnrolments: [joinedLater],
      }),
    ).toBe(false);
  });

  it("includes a student who exited after the attendance date and excludes a later session", () => {
    const exitedLater = enrolment({
      effectiveFrom: "2026-06-01",
      effectiveTo: "2026-10-20",
    });
    expect(
      enrolmentEligibleForAttendanceSession({
        session,
        enrolment: exitedLater,
        studentEnrolments: [exitedLater],
      }),
    ).toBe(true);
    expect(
      enrolmentEligibleForAttendanceSession({
        session: { ...session, attendanceDate: "2026-10-21" },
        enrolment: exitedLater,
        studentEnrolments: [exitedLater],
      }),
    ).toBe(false);
  });

  it("places a transferred student in the section that owned each date", () => {
    const oldSection = enrolment({
      id: "55555555-5555-4555-8555-555555555555",
      sectionId: sectionA,
      effectiveFrom: "2026-06-01",
      effectiveTo: "2026-10-10",
    });
    const newSection = enrolment({
      id: "66666666-6666-4666-8666-666666666666",
      sectionId: sectionB,
      effectiveFrom: "2026-10-10",
      effectiveTo: null,
    });
    const both = [oldSection, newSection];

    expect(
      enrolmentEligibleForAttendanceSession({
        session: { ...session, attendanceDate: "2026-10-09", sectionId: sectionA },
        enrolment: oldSection,
        studentEnrolments: both,
      }),
    ).toBe(true);
    expect(
      enrolmentEligibleForAttendanceSession({
        session: { ...session, attendanceDate: "2026-10-09", sectionId: sectionB },
        enrolment: newSection,
        studentEnrolments: both,
      }),
    ).toBe(false);
    expect(
      enrolmentEligibleForAttendanceSession({
        session: { ...session, attendanceDate: "2026-10-10", sectionId: sectionA },
        enrolment: oldSection,
        studentEnrolments: both,
      }),
    ).toBe(false);
    expect(
      enrolmentEligibleForAttendanceSession({
        session: { ...session, attendanceDate: "2026-10-10", sectionId: sectionB },
        enrolment: newSection,
        studentEnrolments: both,
      }),
    ).toBe(true);
  });

  it("does not let another institution suppress or reveal the enrolment", () => {
    const local = enrolment();
    const otherInstitution = enrolment({
      id: "77777777-7777-4777-8777-777777777777",
      institutionId: otherInstitutionId,
      effectiveFrom: "2026-10-01",
    });
    expect(
      enrolmentEligibleForAttendanceSession({
        session,
        enrolment: local,
        studentEnrolments: [local, otherInstitution],
      }),
    ).toBe(true);
    expect(
      enrolmentEligibleForAttendanceSession({
        session,
        enrolment: otherInstitution,
        studentEnrolments: [local, otherInstitution],
      }),
    ).toBe(false);
  });

  it("allows a historical class teacher only for the assigned section and date", () => {
    expect(
      classTeacherCanAccessHistoricalSession({
        mode: "TWICE_DAILY",
        assignmentSectionId: sectionA,
        sessionSectionId: sectionA,
        status: "ACTIVE",
        effectiveFrom: "2026-09-01T00:00:00.000Z",
        effectiveTo: null,
        attendanceDate: "2026-10-01",
        timeZone: zone,
      }),
    ).toBe(true);
    expect(
      classTeacherCanAccessHistoricalSession({
        mode: "TWICE_DAILY",
        assignmentSectionId: sectionA,
        sessionSectionId: sectionA,
        status: "ACTIVE",
        effectiveFrom: "2026-10-15T00:00:00.000Z",
        effectiveTo: null,
        attendanceDate: "2026-10-01",
        timeZone: zone,
      }),
    ).toBe(false);
    expect(
      classTeacherCanAccessHistoricalSession({
        mode: "TWICE_DAILY",
        assignmentSectionId: sectionB,
        sessionSectionId: sectionA,
        status: "ACTIVE",
        effectiveFrom: "2026-06-01T00:00:00.000Z",
        effectiveTo: null,
        attendanceDate: "2026-10-01",
        timeZone: zone,
      }),
    ).toBe(false);
    expect(
      classTeacherCanAccessHistoricalSession({
        mode: "PERIOD_WISE",
        assignmentSectionId: sectionA,
        sessionSectionId: sectionA,
        status: "ACTIVE",
        effectiveFrom: "2026-06-01T00:00:00.000Z",
        effectiveTo: null,
        attendanceDate: "2026-10-01",
        timeZone: zone,
      }),
    ).toBe(false);
    expect(
      classTeacherCanAccessHistoricalSession({
        mode: "TWICE_DAILY",
        assignmentSectionId: sectionA,
        sessionSectionId: sectionA,
        status: "CLOSED",
        effectiveFrom: "2026-06-01T00:00:00.000Z",
        effectiveTo: "2026-12-31T00:00:00.000Z",
        attendanceDate: "2026-10-01",
        timeZone: zone,
      }),
    ).toBe(false);
  });

  it("keeps the generic class-teacher select policy on current active enrolments", () => {
    const sql = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261026120000_academic_attendance_class_teacher_twice_daily.sql",
      ),
      "utf8",
    );
    const genericPolicy = sql.slice(
      sql.indexOf("create policy student_academic_enrolments_select_class_teacher"),
      sql.indexOf("create or replace function public.list_academic_attendance_session_roster"),
    );
    expect(genericPolicy).toContain("and status = 'ACTIVE'");
    expect(genericPolicy).toContain("faculty_is_current_class_teacher");
    expect(genericPolicy).not.toContain("effective_from");
  });
});
