import { describe, expect, it } from "vitest";
import {
  assertCanEvaluateAdmissionsAssessments,
  assertCanReviewAdmissionsEligibility,
  assertCanScheduleAdmissionsAssessments,
  canEvaluateAdmissionsAssessments,
  canReviewAdmissionsEligibility,
  canScheduleAdmissionsAssessments,
} from "@/lib/admissions/access";
import {
  admissionAssessmentResultSchema,
  admissionAssessmentScheduleSchema,
  admissionEligibilityFinalizeSchema,
  admissionEligibilityRuleInputSchema,
} from "@/lib/validation/admissions";
import { AppError } from "@/lib/errors/app-error";
import {
  ADMISSION_ELIGIBILITY_REVIEW_TRANSITIONS,
  deriveAdmissionAssessmentResult,
  isEligibilityGateOpenForAssessment,
} from "@/types/admissions";

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("admissions eligibility + assessment authz and validation", () => {
  it("separates reviewer, scheduler and evaluator capabilities", () => {
    expect(canReviewAdmissionsEligibility(["STUDENT"], true, [], "COUNSELLOR")).toBe(false);
    expect(canReviewAdmissionsEligibility(["STUDENT"], true, [], "APPLICATION_REVIEWER")).toBe(
      true,
    );
    expect(canScheduleAdmissionsAssessments(["STUDENT"], true, [], "COUNSELLOR")).toBe(true);
    expect(canEvaluateAdmissionsAssessments(["STUDENT"], true, [], "COUNSELLOR")).toBe(false);
    expect(canEvaluateAdmissionsAssessments(["STUDENT"], true, [], "ADMISSIONS_MANAGER")).toBe(
      true,
    );
    expect(() => assertCanReviewAdmissionsEligibility(false)).toThrow(AppError);
    expect(() => assertCanScheduleAdmissionsAssessments(false)).toThrow(AppError);
    expect(() => assertCanEvaluateAdmissionsAssessments(false)).toThrow(AppError);
  });

  it("validates eligibility rules and decision reasons", () => {
    expect(
      admissionEligibilityRuleInputSchema.safeParse({
        admissionProgramOfferingId: UUID,
        code: "UG60",
        name: "Minimum 60%",
        category: "ACADEMIC",
        isMandatory: "true",
        displayOrder: 10,
        criteria: { minimum_percentage: 60 },
      }).success,
    ).toBe(true);
    expect(
      admissionEligibilityFinalizeSchema.safeParse({
        id: UUID,
        toStatus: "CONDITIONALLY_ELIGIBLE",
        conditions: "",
      }).success,
    ).toBe(false);
    expect(
      admissionEligibilityFinalizeSchema.safeParse({
        id: UUID,
        toStatus: "NOT_ELIGIBLE",
        decisionReason: "Below cut-off",
      }).success,
    ).toBe(true);
    expect(ADMISSION_ELIGIBILITY_REVIEW_TRANSITIONS.PENDING).toEqual(["IN_REVIEW"]);
    expect(ADMISSION_ELIGIBILITY_REVIEW_TRANSITIONS.IN_REVIEW).toContain("ELIGIBLE");
  });

  it("validates assessment scheduling and score bounds", () => {
    expect(
      admissionAssessmentScheduleSchema.safeParse({
        applicationId: UUID,
        programAssessmentId: UUID2,
        scheduledAt: "2026-10-01T10:00",
        mode: "OFFLINE",
      }).success,
    ).toBe(true);
    expect(
      admissionAssessmentResultSchema.safeParse({
        id: UUID,
        score: -1,
      }).success,
    ).toBe(false);
    expect(deriveAdmissionAssessmentResult(72, 50)).toBe("PASS");
    expect(deriveAdmissionAssessmentResult(49.9, 50)).toBe("FAIL");
    expect(isEligibilityGateOpenForAssessment("ELIGIBLE")).toBe(true);
    expect(isEligibilityGateOpenForAssessment("CONDITIONALLY_ELIGIBLE")).toBe(true);
    expect(isEligibilityGateOpenForAssessment("NOT_ELIGIBLE")).toBe(false);
    expect(isEligibilityGateOpenForAssessment("PENDING")).toBe(false);
  });
});
