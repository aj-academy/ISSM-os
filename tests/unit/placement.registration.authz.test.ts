import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanRespondToPlacementDrive,
  assertCanViewPlacementRegistrations,
  canRespondToPlacementDrive,
  canViewPlacementRegistrations,
} from "@/server/authz/placement";
import { registrationAuditSnapshot } from "@/types/placement";

describe("placement registration authorization", () => {
  it("allows students to respond", () => {
    expect(canRespondToPlacementDrive(["STUDENT"])).toBe(true);
    expect(() => assertCanRespondToPlacementDrive(["STUDENT"])).not.toThrow();
  });

  it("denies super admin registration responses", () => {
    expect(canRespondToPlacementDrive(["SUPER_ADMIN"])).toBe(false);
    expect(() => assertCanRespondToPlacementDrive(["SUPER_ADMIN"])).toThrow(AppError);
  });

  it("allows super admin registration reads", () => {
    expect(canViewPlacementRegistrations(["SUPER_ADMIN"])).toBe(true);
    expect(() => assertCanViewPlacementRegistrations(["SUPER_ADMIN"])).not.toThrow();
  });

  it("denies students from admin registration reads", () => {
    expect(canViewPlacementRegistrations(["STUDENT"])).toBe(false);
    expect(() => assertCanViewPlacementRegistrations(["STUDENT"])).toThrow(AppError);
  });

  it("keeps student PII out of registration audit snapshots", () => {
    const snapshot = registrationAuditSnapshot({
      drive_id: "11111111-1111-4111-8111-111111111111",
      student_id: "22222222-2222-4222-8222-222222222222",
      eligibility_generation_id: "33333333-3333-4333-8333-333333333333",
      status: "REGISTERED",
      responded_at: "2026-09-16T00:00:00.000Z",
    });
    expect(snapshot).not.toHaveProperty("register_number");
    expect(snapshot).not.toHaveProperty("full_name");
    expect(snapshot).not.toHaveProperty("official_email");
  });
});
