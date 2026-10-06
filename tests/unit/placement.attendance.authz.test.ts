import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManagePlacementAttendance,
  assertCanViewOwnPlacementAttendance,
  assertCanViewPlacementAttendance,
  canManagePlacementAttendance,
  canViewOwnPlacementAttendance,
  canViewPlacementAttendance,
} from "@/server/authz/placement";
import { attendanceAuditSnapshot } from "@/types/placement";

describe("placement drive attendance authorization", () => {
  it("allows placement head, coordinator, and super admin to mark attendance", () => {
    expect(canManagePlacementAttendance(["SUPER_ADMIN"])).toBe(true);
    expect(() => assertCanManagePlacementAttendance(["SUPER_ADMIN"])).not.toThrow();
    expect(canManagePlacementAttendance(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementAttendance(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementAttendance(["STUDENT"])).toBe(false);
    expect(canManagePlacementAttendance(["FACULTY"])).toBe(false);
    expect(canManagePlacementAttendance(["FACULTY_COORDINATOR"])).toBe(false);
    expect(() => assertCanManagePlacementAttendance(["STUDENT"])).toThrow(AppError);
    expect(() => assertCanManagePlacementAttendance(["FACULTY"])).toThrow(AppError);
    expect(() => assertCanManagePlacementAttendance(["FACULTY_COORDINATOR"])).toThrow(AppError);
  });

  it("allows placement head, coordinator, and super admin to view management attendance lists", () => {
    expect(canViewPlacementAttendance(["SUPER_ADMIN"])).toBe(true);
    expect(canViewPlacementAttendance(["MODULE_ADMIN"])).toBe(true);
    expect(canViewPlacementAttendance(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(() => assertCanViewPlacementAttendance(["SUPER_ADMIN"])).not.toThrow();
    expect(canViewPlacementAttendance(["STUDENT"])).toBe(false);
    expect(canViewPlacementAttendance(["FACULTY"])).toBe(false);
    expect(() => assertCanViewPlacementAttendance(["STUDENT"])).toThrow(AppError);
  });

  it("allows students to view their own attendance reads only", () => {
    expect(canViewOwnPlacementAttendance(["STUDENT"])).toBe(true);
    expect(() => assertCanViewOwnPlacementAttendance(["STUDENT"])).not.toThrow();
    expect(canViewOwnPlacementAttendance(["SUPER_ADMIN"])).toBe(false);
    expect(() => assertCanViewOwnPlacementAttendance(["SUPER_ADMIN"])).toThrow(AppError);
  });

  it("keeps student PII out of attendance audit snapshots", () => {
    const snapshot = attendanceAuditSnapshot({
      attendance_id: "11111111-1111-4111-8111-111111111111",
      drive_id: "22222222-2222-4222-8222-222222222222",
      student_id: "33333333-3333-4333-8333-333333333333",
      registration_id: "44444444-4444-4444-8444-444444444444",
      status: "PRESENT",
      marked_at: "2026-09-16T00:00:00.000Z",
      marked_by_user_id: "55555555-5555-4555-8555-555555555555",
      remarks: null,
    });
    expect(snapshot).not.toHaveProperty("register_number");
    expect(snapshot).not.toHaveProperty("full_name");
    expect(snapshot).not.toHaveProperty("official_email");
    expect(snapshot.status).toBe("PRESENT");
  });
});
