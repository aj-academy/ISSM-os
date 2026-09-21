import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManagePlacementInterviews,
  assertCanPublishPlacementSelectionResults,
  assertCanViewOwnPlacementInterviewSchedule,
  canManagePlacementInterviews,
  canPublishPlacementSelectionResults,
  canViewOwnPlacementInterviewSchedule,
} from "@/server/authz/placement";
import {
  interviewAppointmentAuditSnapshot,
  interviewSessionAuditSnapshot,
} from "@/types/placement";

describe("placement interview authorization", () => {
  it("allows Head, Coordinator, and GSA to manage interviews", () => {
    expect(canManagePlacementInterviews(["SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementInterviews(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementInterviews(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementInterviews(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementInterviews(["STUDENT"])).toBe(false);
    expect(canManagePlacementInterviews(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementInterviews(["STUDENT"])).toThrow(AppError);
  });

  it("does not grant P7 publication through interview authz", () => {
    expect(canPublishPlacementSelectionResults(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(() => assertCanPublishPlacementSelectionResults(["PLACEMENT_COORDINATOR"])).toThrow(
      AppError,
    );
    expect(canPublishPlacementSelectionResults(["MODULE_ADMIN"])).toBe(true);
    expect(canPublishPlacementSelectionResults(["GLOBAL_SUPER_ADMIN"])).toBe(true);
  });

  it("allows students to view own interview schedule only", () => {
    expect(canViewOwnPlacementInterviewSchedule(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementInterviewSchedule(["MODULE_ADMIN"])).toBe(false);
    expect(() => assertCanViewOwnPlacementInterviewSchedule(["STUDENT"])).not.toThrow();
    expect(() => assertCanViewOwnPlacementInterviewSchedule(["PLACEMENT_COORDINATOR"])).toThrow(
      AppError,
    );
  });

  it("keeps student PII out of interview audit snapshots", () => {
    const session = interviewSessionAuditSnapshot({
      session_id: "11111111-1111-4111-8111-111111111111",
      drive_id: "22222222-2222-4222-8222-222222222222",
      stage_id: "33333333-3333-4333-8333-333333333333",
      status: "DRAFT",
      mode: "ONLINE",
      starts_at: "2026-09-21T10:00:00.000Z",
      ends_at: "2026-09-21T12:00:00.000Z",
    });
    const appointment = interviewAppointmentAuditSnapshot({
      appointment_id: "44444444-4444-4444-8444-444444444444",
      session_id: "11111111-1111-4111-8111-111111111111",
      stage_id: "33333333-3333-4333-8333-333333333333",
      student_id: "55555555-5555-4555-8555-555555555555",
      candidate_id: "66666666-6666-4666-8666-666666666666",
      status: "SCHEDULED",
    });
    expect(session).not.toHaveProperty("register_number");
    expect(session).not.toHaveProperty("full_name");
    expect(appointment).not.toHaveProperty("register_number");
    expect(appointment).not.toHaveProperty("email");
    expect(appointment).not.toHaveProperty("phone");
  });
});
