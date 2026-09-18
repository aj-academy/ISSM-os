import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManagePlacementAssessmentResults,
  assertCanManagePlacementAssessments,
  assertCanPublishPlacementAssessmentResults,
  assertCanViewOwnPlacementAssessments,
  canManagePlacementAssessmentResults,
  canManagePlacementAssessments,
  canPublishPlacementAssessmentResults,
  canViewOwnPlacementAssessments,
} from "@/server/authz/placement";
import { assessmentAuditSnapshot, assessmentResultAuditSnapshot } from "@/types/placement";

describe("placement assessment authorization", () => {
  it("allows operators to manage assessments", () => {
    expect(canManagePlacementAssessments(["SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementAssessments(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canManagePlacementAssessments(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementAssessments(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementAssessments(["STUDENT"])).toBe(false);
    expect(canManagePlacementAssessments(["FACULTY"])).toBe(false);
    expect(() => assertCanManagePlacementAssessments(["SUPER_ADMIN"])).not.toThrow();
    expect(() => assertCanManagePlacementAssessments(["STUDENT"])).toThrow(AppError);
  });

  it("allows operators to enter results", () => {
    expect(canManagePlacementAssessmentResults(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementAssessmentResults(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementAssessmentResults(["STUDENT"])).toBe(false);
    expect(() => assertCanManagePlacementAssessmentResults(["FACULTY"])).toThrow(AppError);
  });

  it("restricts publish to Head / GSA / module admin, not coordinator alone", () => {
    expect(canPublishPlacementAssessmentResults(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canPublishPlacementAssessmentResults(["SUPER_ADMIN"])).toBe(true);
    expect(canPublishPlacementAssessmentResults(["MODULE_ADMIN"])).toBe(true);
    expect(
      canPublishPlacementAssessmentResults([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
    expect(canPublishPlacementAssessmentResults(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(
      canPublishPlacementAssessmentResults(["PLACEMENT_COORDINATOR"], [
        { module: "PLACEMENTS", role: "PLACEMENT_COORDINATOR" },
      ]),
    ).toBe(false);
    expect(() => assertCanPublishPlacementAssessmentResults(["PLACEMENT_COORDINATOR"])).toThrow(
      AppError,
    );
    expect(() => assertCanPublishPlacementAssessmentResults(["MODULE_ADMIN"])).not.toThrow();
  });

  it("allows students to view their own published assessments only via student authz", () => {
    expect(canViewOwnPlacementAssessments(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementAssessments(["SUPER_ADMIN"])).toBe(false);
    expect(() => assertCanViewOwnPlacementAssessments(["STUDENT"])).not.toThrow();
    expect(() => assertCanViewOwnPlacementAssessments(["MODULE_ADMIN"])).toThrow(AppError);
  });

  it("keeps student PII out of assessment audit snapshots", () => {
    const assessment = assessmentAuditSnapshot({
      assessment_id: "11111111-1111-4111-8111-111111111111",
      drive_id: "22222222-2222-4222-8222-222222222222",
      name: "Aptitude round 1",
      assessment_type: "APTITUDE",
      assessment_mode: "OFFLINE",
      scoring_mode: "NUMERIC",
      status: "DRAFT",
    });
    const result = assessmentResultAuditSnapshot({
      result_id: "33333333-3333-4333-8333-333333333333",
      assessment_id: "11111111-1111-4111-8111-111111111111",
      student_id: "44444444-4444-4444-8444-444444444444",
      participant_id: "55555555-5555-4555-8555-555555555555",
      score: 80,
      outcome: "QUALIFIED",
    });
    expect(assessment).not.toHaveProperty("register_number");
    expect(assessment).not.toHaveProperty("full_name");
    expect(result).not.toHaveProperty("register_number");
    expect(result).not.toHaveProperty("full_name");
    expect(result.outcome).toBe("QUALIFIED");
  });
});
