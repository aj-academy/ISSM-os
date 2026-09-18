import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManagePlacementSelectionDecisions,
  assertCanManagePlacementSelectionStages,
  assertCanPublishPlacementSelectionResults,
  assertCanViewOwnPlacementSelectionStatus,
  canManagePlacementSelectionDecisions,
  canManagePlacementSelectionStages,
  canPublishPlacementSelectionResults,
  canViewOwnPlacementSelectionStatus,
} from "@/server/authz/placement";
import {
  selectionDecisionAuditSnapshot,
  selectionDecisionLabelForStage,
  selectionStageAuditSnapshot,
} from "@/types/placement";

describe("placement selection authorization", () => {
  it("allows operators to manage selection stages", () => {
    expect(canManagePlacementSelectionStages(["SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementSelectionStages(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementSelectionStages(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementSelectionStages(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementSelectionStages(["STUDENT"])).toBe(false);
    expect(() => assertCanManagePlacementSelectionStages(["STUDENT"])).toThrow(AppError);
  });

  it("allows operators to enter decisions", () => {
    expect(canManagePlacementSelectionDecisions(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementSelectionDecisions(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementSelectionDecisions(["STUDENT"])).toBe(false);
    expect(() => assertCanManagePlacementSelectionDecisions(["FACULTY"])).toThrow(AppError);
  });

  it("restricts publish to Head / GSA / module admin, not coordinator alone", () => {
    expect(canPublishPlacementSelectionResults(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canPublishPlacementSelectionResults(["MODULE_ADMIN"])).toBe(true);
    expect(
      canPublishPlacementSelectionResults([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(canPublishPlacementSelectionResults(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(() => assertCanPublishPlacementSelectionResults(["PLACEMENT_COORDINATOR"])).toThrow(
      AppError,
    );
  });

  it("allows students to view own selection status authz", () => {
    expect(canViewOwnPlacementSelectionStatus(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementSelectionStatus(["MODULE_ADMIN"])).toBe(false);
    expect(() => assertCanViewOwnPlacementSelectionStatus(["STUDENT"])).not.toThrow();
  });

  it("maps UI labels without inventing duplicate DB statuses", () => {
    expect(selectionDecisionLabelForStage("SHORTLIST", "PROGRESSED")).toBe("Shortlisted");
    expect(selectionDecisionLabelForStage("SHORTLIST", "NOT_PROGRESSED")).toBe("Not shortlisted");
    expect(selectionDecisionLabelForStage("GROUP_DISCUSSION", "PROGRESSED")).toBe("Qualified");
    expect(selectionDecisionLabelForStage("GROUP_DISCUSSION", "NOT_PROGRESSED")).toBe(
      "Not qualified",
    );
  });

  it("keeps student PII out of selection audit snapshots", () => {
    const stage = selectionStageAuditSnapshot({
      stage_id: "11111111-1111-4111-8111-111111111111",
      drive_id: "22222222-2222-4222-8222-222222222222",
      stage_type: "GROUP_DISCUSSION",
      display_name: "GD Round 1",
      sequence_no: 2,
      status: "DRAFT",
    });
    const decision = selectionDecisionAuditSnapshot({
      decision_id: "33333333-3333-4333-8333-333333333333",
      stage_id: "11111111-1111-4111-8111-111111111111",
      student_id: "44444444-4444-4444-8444-444444444444",
      candidate_id: "55555555-5555-4555-8555-555555555555",
      decision: "PROGRESSED",
    });
    expect(stage).not.toHaveProperty("register_number");
    expect(stage).not.toHaveProperty("full_name");
    expect(decision).not.toHaveProperty("register_number");
    expect(decision).not.toHaveProperty("full_name");
  });
});
