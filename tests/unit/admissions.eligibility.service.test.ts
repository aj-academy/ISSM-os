import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const rules = read("src/server/services/admissions/eligibility-rules.ts");
const reviews = read("src/server/services/admissions/eligibility-reviews.ts");
const assessments = read("src/server/services/admissions/assessments.ts");
const attempts = read("src/server/services/admissions/assessment-attempts.ts");
const actions = read("src/server/actions/admissions-phase5.ts");
const authz = read("src/server/authz/admissions.ts");

describe("admissions eligibility + assessment service contracts", () => {
  it("requires reviewer/scheduler/evaluator authz and institution resolution", () => {
    expect(rules).toContain("requireAdmissionsSetupManager");
    expect(reviews).toContain("requireAdmissionsEligibilityReviewer");
    expect(attempts).toContain("requireAdmissionsAssessmentScheduler");
    expect(attempts).toContain("requireAdmissionsAssessmentEvaluator");
    expect(authz).toContain("canReviewEligibility");
    expect(authz).toContain("canScheduleAssessments");
    expect(authz).toContain("canEvaluateAssessments");
    expect(rules).toContain("resolveInstitutionId");
    expect(attempts).toContain("resolveInstitutionId");
  });

  it("reuses Phase 4 document completeness without recreating verification", () => {
    expect(reviews).toContain("getApplicationDocumentChecklist");
    expect(reviews).toContain("documentCompleteness");
    expect(reviews).not.toContain("uploadApplicationDocument");
    expect(reviews).not.toContain("transition_admission_application_document");
  });

  it("finalizes eligibility through RPC and preserves reopen/history semantics", () => {
    expect(reviews).toContain('rpc("transition_admission_eligibility_review"');
    expect(reviews).toContain("startEligibilityReview");
    expect(reviews).toContain("updateEligibilityRuleResult");
    expect(reviews).toContain("finalizeEligibilityReview");
    expect(reviews).toContain("reopenEligibilityReview");
    expect(actions).toContain("finalizeEligibilityReviewAction");
  });

  it("schedules attempts via RPC with eligibility gate and derived PASS/FAIL", () => {
    expect(attempts).toContain('rpc("schedule_admission_assessment_attempt"');
    expect(attempts).toContain('rpc("record_admission_assessment_result"');
    expect(attempts).toContain("isEligibilityGateOpenForAssessment");
    expect(attempts).toContain("ASSESSMENT_RESCHEDULED");
    expect(attempts).toContain("ASSESSMENT_CANCELLED");
    expect(attempts).toContain("ASSESSMENT_NO_SHOW");
    expect(assessments).toContain("createProgramAssessment");
    expect(assessments).toContain("ASSESSMENT_MAPPED");
  });

  it("does not hard-delete config or invent interview/exam engines", () => {
    expect(rules).not.toMatch(/\.delete\(/);
    expect(reviews).not.toMatch(/\.delete\(/);
    expect(assessments).not.toMatch(/\.delete\(/);
    expect(attempts).not.toMatch(/\.delete\(/);
    expect(attempts).not.toMatch(/question bank|proctor|mcq/i);
    expect(actions).not.toMatch(/interview|offer letter/i);
  });
});
