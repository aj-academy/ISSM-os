import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanCorrectPlacementFinalSelection,
  assertCanManagePlacementFinalSelection,
  assertCanPublishPlacementFinalSelection,
  assertCanViewOwnPlacementFinalSelection,
  canCorrectPlacementFinalSelection,
  canManagePlacementFinalSelection,
  canPublishPlacementFinalSelection,
  canViewOwnPlacementFinalSelection,
} from "@/server/authz/placement";
import {
  finalSelectionAuditSnapshot,
  finalSelectionResultAuditSnapshot,
} from "@/types/placement";

describe("placement final selection authorization", () => {
  it("allows Head, Coordinator, and GSA to manage final selection ops", () => {
    expect(canManagePlacementFinalSelection(["SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementFinalSelection(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementFinalSelection(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementFinalSelection(["STUDENT"])).toBe(false);
    expect(canManagePlacementFinalSelection(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementFinalSelection(["STUDENT"])).toThrow(AppError);
  });

  it("restricts publish and post-publish correction to Head / GSA", () => {
    expect(canPublishPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(() => assertCanPublishPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toThrow(
      AppError,
    );
    expect(canPublishPlacementFinalSelection(["MODULE_ADMIN"])).toBe(true);
    expect(canPublishPlacementFinalSelection(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canCorrectPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(() => assertCanCorrectPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toThrow(
      AppError,
    );
    expect(canCorrectPlacementFinalSelection(["MODULE_ADMIN"])).toBe(true);
  });

  it("allows students to view own published final selection only", () => {
    expect(canViewOwnPlacementFinalSelection(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementFinalSelection(["MODULE_ADMIN"])).toBe(false);
    expect(() => assertCanViewOwnPlacementFinalSelection(["STUDENT"])).not.toThrow();
    expect(() => assertCanViewOwnPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toThrow(
      AppError,
    );
  });

  it("keeps student PII and remarks out of audit snapshots", () => {
    const header = finalSelectionAuditSnapshot({
      final_selection_id: "11111111-1111-4111-8111-111111111111",
      drive_id: "22222222-2222-4222-8222-222222222222",
      status: "PUBLISHED",
    });
    expect(header).not.toHaveProperty("remarks");
    expect(header).not.toHaveProperty("register_number");
    const result = finalSelectionResultAuditSnapshot({
      result_id: "33333333-3333-4333-8333-333333333333",
      final_selection_id: "11111111-1111-4111-8111-111111111111",
      drive_id: "22222222-2222-4222-8222-222222222222",
      student_id: "44444444-4444-4444-8444-444444444444",
      source_candidate_id: "55555555-5555-4555-8555-555555555555",
      status: "SELECTED",
    });
    expect(result).not.toHaveProperty("remarks");
    expect(result).not.toHaveProperty("full_name");
    expect(result).not.toHaveProperty("register_number");
  });
});
