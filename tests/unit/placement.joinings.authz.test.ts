import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanCorrectPlacementJoining,
  assertCanFinalizePlacementJoining,
  assertCanManagePlacementJoining,
  assertCanViewOwnPlacementJoining,
  canCorrectPlacementJoining,
  canFinalizePlacementJoining,
  canManagePlacementJoining,
  canViewOwnPlacementJoining,
} from "@/server/authz/placement";
import { joiningAuditSnapshot } from "@/types/placement";

describe("placement joining authorization", () => {
  it("allows operators (GSA, MODULE_ADMIN, SUPER_ADMIN, coordinator) to manage joinings", () => {
    expect(canManagePlacementJoining(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementJoining(["SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementJoining(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementJoining(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementJoining(["STUDENT"])).toBe(false);
    expect(canManagePlacementJoining(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementJoining(["SUPER_ADMIN"])).not.toThrow();
    expect(() => assertCanManagePlacementJoining(["STUDENT"])).toThrow(AppError);
    expect(() => assertCanManagePlacementJoining(["FACULTY"])).toThrow(AppError);
  });

  it("restricts finalize to Placement Head / GSA / module admin, not coordinator alone", () => {
    expect(canFinalizePlacementJoining(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canFinalizePlacementJoining(["SUPER_ADMIN"])).toBe(true);
    expect(canFinalizePlacementJoining(["MODULE_ADMIN"])).toBe(true);
    expect(
      canFinalizePlacementJoining([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(canFinalizePlacementJoining(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(
      canFinalizePlacementJoining(["PLACEMENT_COORDINATOR"], [
        { module: "PLACEMENTS", role: "PLACEMENT_COORDINATOR" },
      ]),
    ).toBe(false);
    expect(() => assertCanFinalizePlacementJoining(["PLACEMENT_COORDINATOR"])).toThrow(AppError);
    expect(() => assertCanFinalizePlacementJoining(["MODULE_ADMIN"])).not.toThrow();
  });

  it("restricts correct to same Head / GSA / module admin gate as finalize", () => {
    expect(canCorrectPlacementJoining(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canCorrectPlacementJoining(["MODULE_ADMIN"])).toBe(true);
    expect(canCorrectPlacementJoining(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(
      canCorrectPlacementJoining([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(() => assertCanCorrectPlacementJoining(["PLACEMENT_COORDINATOR"])).toThrow(AppError);
    expect(() => assertCanCorrectPlacementJoining(["SUPER_ADMIN"])).not.toThrow();
  });

  it("allows only students to view own joinings", () => {
    expect(canViewOwnPlacementJoining(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementJoining(["SUPER_ADMIN"])).toBe(false);
    expect(() => assertCanViewOwnPlacementJoining(["STUDENT"])).not.toThrow();
    expect(() => assertCanViewOwnPlacementJoining(["MODULE_ADMIN"])).toThrow(AppError);
  });

  it("keeps student PII out of joining audit snapshot", () => {
    const snapshot = joiningAuditSnapshot({
      joining_id: "11111111-1111-4111-8111-111111111111",
      offer_id: "22222222-2222-4222-8222-222222222222",
      drive_id: "33333333-3333-4333-8333-333333333333",
      student_id: "44444444-4444-4444-8444-444444444444",
      status: "AWAITING_JOINING",
    });
    expect(snapshot).not.toHaveProperty("register_number");
    expect(snapshot).not.toHaveProperty("full_name");
    expect(snapshot).not.toHaveProperty("remarks");
    expect(snapshot.joining_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(snapshot.status).toBe("AWAITING_JOINING");
  });
});
