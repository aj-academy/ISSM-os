import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/attendance.ts");
const actions = read("src/server/actions/placement.ts");
const studentDashboard = read("src/app/(protected)/student/page.tsx");
const query = read("src/lib/placement/attendance-query.ts");

describe("placement drive attendance service contracts", () => {
  it("uses super admin session auth and rejects service-role shortcuts", () => {
    expect(service).toContain("requireModuleAdmin(\"PLACEMENTS\")");
    expect(service).toContain("assertCanManagePlacementAttendance");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("calls the attendance RPC without browser-controlled actor or institution", () => {
    expect(service).toContain('rpc("mark_placement_drive_attendance"');
    expect(service).toContain("p_drive_id: parsed.data.driveId");
    expect(service).toContain("p_student_id: parsed.data.studentId");
    expect(service).toContain("p_status: parsed.data.status");
    expect(service).toContain("p_reason: parsed.data.reason");
    expect(service).toContain("p_remarks: parsed.data.remarks");
    expect(service).not.toContain("p_institution_id");
    expect(service).not.toContain("p_actor_user_id");
    expect(service).not.toContain("p_marked_by_user_id");
    expect(actions).toContain("markPlacementDriveAttendanceAction");
  });

  it("provides roster from REGISTERED registrations only", () => {
    expect(service).toContain("listPlacementDriveAttendanceRoster");
    expect(service).toContain('.eq("status", "REGISTERED")');
    expect(service).toContain("placement_registrations");
    expect(service).not.toContain("NOT_INTERESTED");
    expect(query).toContain("parseAttendanceRosterQuery");
  });

  it("provides admin list pagination and student own reads without UI wiring", () => {
    expect(service).toContain("listPlacementDriveAttendance");
    expect(service).toContain("attendanceListOffset");
    expect(service).toContain('.eq("institution_id", session.user.institution_id)');
    expect(service).toContain("getStudentPlacementAttendance");
    expect(service).toContain("listStudentPlacementAttendance");
    expect(service).toContain('requireRole(["STUDENT"])');
    expect(studentDashboard).not.toContain("placement_drive_attendance");
    expect(studentDashboard).not.toContain("markPlacementDriveAttendance");
  });

  it("maps attendance domain errors safely", () => {
    expect(service).toContain("PLACEMENT_ATTENDANCE_DRIVE_NOT_IN_PROGRESS");
    expect(service).toContain("PLACEMENT_ATTENDANCE_STUDENT_NOT_REGISTERED");
    expect(service).toContain("PLACEMENT_ATTENDANCE_ALREADY_MARKED");
    expect(service).toContain("PLACEMENT_ATTENDANCE_CORRECTION_REASON_REQUIRED");
    expect(service).toContain("PLACEMENT_ATTENDANCE_FORBIDDEN");
  });
});
