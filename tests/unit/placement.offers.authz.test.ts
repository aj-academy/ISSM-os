import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanCorrectPlacementOffer,
  assertCanDecideOwnPlacementOffer,
  assertCanManagePlacementOffer,
  assertCanPublishPlacementOffer,
  assertCanViewOwnPlacementOffer,
  assertCanWithdrawPlacementOffer,
  canCorrectPlacementOffer,
  canDecideOwnPlacementOffer,
  canManagePlacementOffer,
  canPublishPlacementOffer,
  canViewOwnPlacementOffer,
  canWithdrawPlacementOffer,
} from "@/server/authz/placement";
import { offerAuditSnapshot } from "@/types/placement";

describe("placement offer authorization", () => {
  it("allows operators (GSA, MODULE_ADMIN, SUPER_ADMIN, coordinator) to manage offers", () => {
    expect(canManagePlacementOffer(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementOffer(["SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementOffer(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementOffer(["STUDENT"])).toBe(false);
    expect(canManagePlacementOffer(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementOffer(["SUPER_ADMIN"])).not.toThrow();
    expect(() => assertCanManagePlacementOffer(["STUDENT"])).toThrow(AppError);
    expect(() => assertCanManagePlacementOffer(["FACULTY"])).toThrow(AppError);
  });

  it("restricts publish to Placement Head / GSA / module admin, not coordinator alone", () => {
    expect(canPublishPlacementOffer(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canPublishPlacementOffer(["SUPER_ADMIN"])).toBe(true);
    expect(canPublishPlacementOffer(["MODULE_ADMIN"])).toBe(true);
    expect(
      canPublishPlacementOffer([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(canPublishPlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(
      canPublishPlacementOffer(["PLACEMENT_COORDINATOR"], [
        { module: "PLACEMENTS", role: "PLACEMENT_COORDINATOR" },
      ]),
    ).toBe(false);
    expect(() => assertCanPublishPlacementOffer(["PLACEMENT_COORDINATOR"])).toThrow(AppError);
    expect(() => assertCanPublishPlacementOffer(["MODULE_ADMIN"])).not.toThrow();
  });

  it("restricts correct to same Head / GSA / module admin gate as publish", () => {
    expect(canCorrectPlacementOffer(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canCorrectPlacementOffer(["MODULE_ADMIN"])).toBe(true);
    expect(canCorrectPlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(
      canCorrectPlacementOffer([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(() => assertCanCorrectPlacementOffer(["PLACEMENT_COORDINATOR"])).toThrow(AppError);
    expect(() => assertCanCorrectPlacementOffer(["SUPER_ADMIN"])).not.toThrow();
  });

  it("restricts withdraw to same Head / GSA / module admin gate as publish", () => {
    expect(canWithdrawPlacementOffer(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canWithdrawPlacementOffer(["MODULE_ADMIN"])).toBe(true);
    expect(canWithdrawPlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(() => assertCanWithdrawPlacementOffer(["PLACEMENT_COORDINATOR"])).toThrow(AppError);
    expect(() => assertCanWithdrawPlacementOffer(["SUPER_ADMIN"])).not.toThrow();
  });

  it("allows only students to view and decide on own offers", () => {
    expect(canViewOwnPlacementOffer(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementOffer(["SUPER_ADMIN"])).toBe(false);
    expect(canDecideOwnPlacementOffer(["STUDENT"])).toBe(true);
    expect(canDecideOwnPlacementOffer(["MODULE_ADMIN"])).toBe(false);
    expect(() => assertCanViewOwnPlacementOffer(["STUDENT"])).not.toThrow();
    expect(() => assertCanViewOwnPlacementOffer(["MODULE_ADMIN"])).toThrow(AppError);
    expect(() => assertCanDecideOwnPlacementOffer(["STUDENT"])).not.toThrow();
    expect(() => assertCanDecideOwnPlacementOffer(["FACULTY"])).toThrow(AppError);
  });

  it("keeps student PII out of offer audit snapshot", () => {
    const snapshot = offerAuditSnapshot({
      offer_id: "11111111-1111-4111-8111-111111111111",
      drive_id: "22222222-2222-4222-8222-222222222222",
      student_id: "33333333-3333-4333-8333-333333333333",
      status: "DRAFT",
      final_selection_result_id: "44444444-4444-4444-8444-444444444444",
    });
    expect(snapshot).not.toHaveProperty("register_number");
    expect(snapshot).not.toHaveProperty("full_name");
    expect(snapshot).not.toHaveProperty("staff_remarks");
    expect(snapshot.offer_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(snapshot.status).toBe("DRAFT");
  });
});
