import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { coordinatorNavLinks, facultyNavLinks, studentNavLinks } from "@/components/layout/app-nav-links";
import {
  requestAttendanceCorrectionSchema,
  reviewAttendanceCorrectionSchema,
} from "@/lib/validation/attendance";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const uuid = "11111111-1111-4111-8111-111111111111";
const corrections = read("src/server/services/attendance/corrections.ts");
const correctionWorkspace = read("src/server/services/attendance/correction-workspace.ts");
const actions = read("src/server/actions/attendance.ts");
const facultyDialog = read("src/components/attendance/faculty-attendance-correction-dialog.tsx");
const coordQueue = read("src/components/attendance/coordinator-attendance-corrections-queue.tsx");
const facultyWorkspace = read("src/components/attendance/faculty-attendance-marking-workspace.tsx");
const sessionPage = read("src/app/(protected)/faculty/attendance/session/[sessionId]/page.tsx");
const coordPage = read("src/app/(protected)/coordinator/attendance/page.tsx");
const authz = read("src/server/authz/attendance-access.ts");
const migration = read("supabase/migrations/20260922120100_academics_attendance_foundation.sql");

describe("ATT-CORR Attendance correction workflow", () => {
  it("ATT-CORR-01 reuses Phase 9A correction table and RPCs", () => {
    expect(corrections).toContain("requestAttendanceCorrection");
    expect(corrections).toContain("apply_academic_attendance_correction");
    expect(corrections).toContain("reject_academic_attendance_correction");
    expect(migration).toContain("academic_attendance_correction_requests");
    expect(actions).toContain("requestAttendanceCorrectionAction");
    expect(actions).toContain("approveAttendanceCorrectionAction");
    expect(actions).toContain("rejectAttendanceCorrectionAction");
  });

  it("ATT-CORR-02 Faculty can request correction only after submit", () => {
    expect(corrections).toContain("Corrections are only required after attendance is submitted");
    expect(facultyWorkspace).toContain('data-action="REQUEST_CORRECTION"');
    expect(facultyWorkspace).toContain("Request correction for");
    expect(facultyWorkspace).toContain("readOnly");
    expect(sessionPage).toContain("listAttendanceCorrectionsForSession");
  });

  it("ATT-CORR-03 Correction requires mandatory reason", () => {
    expect(
      requestAttendanceCorrectionSchema.safeParse({
        entryId: uuid,
        requestedStatus: "ABSENT",
        reason: "ab",
      }).success,
    ).toBe(false);
    expect(
      requestAttendanceCorrectionSchema.safeParse({
        entryId: uuid,
        requestedStatus: "ABSENT",
        reason: "Marked wrong student by mistake",
      }).success,
    ).toBe(true);
    expect(facultyDialog).toContain("Correction reason is required");
    expect(migration).toContain("char_length(trim(reason)) >= 3");
  });

  it("ATT-CORR-04 Pending correction blocks duplicate request", () => {
    expect(corrections).toContain("A pending correction already exists for this entry.");
    expect(facultyDialog).toContain("pendingRequest");
    expect(facultyWorkspace).toContain("Pending");
  });

  it("ATT-CORR-05 Coordinator nav and review queue", () => {
    expect(coordinatorNavLinks.some((l) => l.key === "attendance" && l.label === "Attendance")).toBe(
      true,
    );
    expect(coordPage).toContain("Attendance");
    expect(coordPage).toContain("CoordinatorAttendanceWorkspace");
    expect(coordPage).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
    const deskTables = read("src/components/attendance/attendance-desk-data-tables.tsx");
    expect(coordQueue).toContain("CoordinatorAttendanceCorrectionsDeskTable");
    expect(deskTables).toContain('data-action="APPROVE"');
    expect(deskTables).toContain('data-action="REJECT"');
    expect(deskTables).toContain("Approve correction");
    expect(deskTables).toContain("Reject correction");
    expect(correctionWorkspace).toContain("listAttendanceCorrectionsForReview");
  });

  it("ATT-CORR-06 Faculty cannot approve own correction", () => {
    expect(corrections).toContain("You cannot approve your own attendance correction.");
    expect(authz).toContain("Only Faculty Coordinators can review attendance corrections.");
    expect(facultyNavLinks.every((l) => !l.href.includes("coordinator/attendance"))).toBe(true);
  });

  it("ATT-CORR-07 Approve uses atomic RPC; reject leaves entry unchanged", () => {
    expect(corrections).toContain("apply_academic_attendance_correction");
    expect(corrections).toContain("ATTENDANCE_CORRECTED");
    expect(corrections).toContain("reject_academic_attendance_correction");
    expect(coordQueue).toContain("leaves the attendance entry unchanged");
    expect(coordQueue).toContain("update the locked attendance entry immediately");
  });

  it("ATT-CORR-08 Audit actions preserved", () => {
    expect(corrections).toContain("ATTENDANCE_CORRECTION_REQUESTED");
    expect(corrections).toContain("ATTENDANCE_CORRECTION_APPROVED");
    expect(corrections).toContain("ATTENDANCE_CORRECTION_REJECTED");
    expect(corrections).toContain("ATTENDANCE_CORRECTED");
  });

  it("ATT-CORR-09 Student has no correction approval route", () => {
    expect(studentNavLinks.some((l) => l.href.includes("coordinator/attendance"))).toBe(false);
    expect(coordPage).not.toContain("STUDENT");
    expect(studentNavLinks.some((l) => l.key === "attendance" && l.label === "Attendance")).toBe(
      true,
    );
  });

  it("ATT-CORR-10 No new migration required for Phase 9C", () => {
    // Phase 9C only adds UI/services over existing 9A schema.
    expect(corrections).toContain("academic_attendance_correction_requests");
    expect(reviewAttendanceCorrectionSchema.safeParse({ requestId: uuid }).success).toBe(true);
  });

  it("ATT-CORR-11 Requested status must differ from original", () => {
    expect(corrections).toContain("Requested status must differ from the current status.");
    expect(facultyDialog).toContain("Select a different attendance status.");
  });
});
