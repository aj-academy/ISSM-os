import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deriveBusinessJourney, resolveBatchAssessmentState } from "@/lib/admissions/business-journey";
import {
  buildR1CompleteDraft,
  buildR1WaiverDraft,
  evaluateR1Progression,
  r1ProgressionUi,
  resolveR1AssessmentState,
  type R1LegacyAttemptInput,
  type R1MetAttemptInput,
  type R1ProgressionEvaluation,
} from "@/lib/admissions/r1-progression";
import type { BusinessJourneySnapshot } from "@/lib/admissions/business-journey";

const MET = "11111111-1111-4111-8111-111111111111";
const MAP = "22222222-2222-4222-8222-222222222222";

function met(overrides: Partial<R1MetAttemptInput> = {}): R1MetAttemptInput {
  return {
    id: MET,
    status: "SUBMITTED",
    result: "PASS",
    score: 18,
    maxScore: 20,
    percentage: 90,
    submittedAt: "2026-10-22T08:00:00.000Z",
    passMark: 40,
    ...overrides,
  };
}

function legacy(overrides: Partial<R1LegacyAttemptInput> = {}): R1LegacyAttemptInput {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    programAssessmentId: MAP,
    attemptNumber: 1,
    attemptStatus: "COMPLETED",
    result: "PASS",
    score: 70,
    evaluatedAt: "2026-10-21T08:00:00.000Z",
    passMarks: 40,
    ...overrides,
  };
}

function ready(overrides: Partial<Parameters<typeof evaluateR1Progression>[0]> = {}) {
  return evaluateR1Progression({
    applicationStatus: "SUBMITTED",
    documentsComplete: true,
    eligibilityStatus: "ELIGIBLE",
    requiredAssessmentIds: [],
    legacyAttempts: [],
    metAttempts: [met()],
    decision: null,
    ...overrides,
  });
}

function snapshot(assessment: R1ProgressionEvaluation["round"]): BusinessJourneySnapshot {
  return {
    applicationStatus: "SUBMITTED",
    documentsState: "COMPLETE",
    eligibilityStatus: "ELIGIBLE",
    assessmentState: assessment.state,
    assessmentDetail: assessment.detail,
    interviewState: "pending",
    counsellorDiscussionStatus: null,
    selectionDecision: null,
    feeDiscussionStatus: null,
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
  };
}

describe("R1 MET progression", () => {
  it("offers Complete R1 when a stored MET pass meets the pass mark", () => {
    const evaluation = ready();
    expect(evaluation.canComplete).toBe(true);
    expect(evaluation.requiresAdditionalApproval).toBe(false);
    expect(evaluation.round).toMatchObject({ state: "pending", detail: "MET passed — confirm R1" });
    const draft = buildR1CompleteDraft(evaluation);
    expect(draft).toMatchObject({
      decision: "COMPLETED",
      basis: "MET_PASS",
      metAttemptId: MET,
      evidenceScore: null,
      evidenceResult: null,
      evidenceSubmittedAt: null,
    });
  });

  it("moves R2 to current only after the recorded decision, without inventing a score", () => {
    const before = deriveBusinessJourney(snapshot(ready().round));
    expect(before.currentRound?.id).toBe("ROUND_1_MET");
    expect(before.nextAction.label).toBe("Complete R1 & Move to R2");

    const afterDecision = evaluateR1Progression({
      applicationStatus: "SUBMITTED",
      documentsComplete: true,
      eligibilityStatus: "ELIGIBLE",
      requiredAssessmentIds: [],
      legacyAttempts: [],
      metAttempts: [met()],
      decision: "COMPLETED",
    });
    expect(buildR1CompleteDraft(afterDecision)).toBeNull();
    const after = deriveBusinessJourney(snapshot(afterDecision.round));
    expect(after.rounds.find((round) => round.id === "ROUND_1_MET")?.state).toBe("completed");
    expect(after.currentRound?.id).toBe("ROUND_2_INTERVIEW");
  });

  it("blocks a failed MET and does not create a pass", () => {
    const evaluation = ready({
      metAttempts: [met({ result: "FAIL", score: 8, percentage: 40, passMark: 50 })],
    });
    expect(evaluation.canComplete).toBe(false);
    expect(evaluation.metPass).toBeNull();
    expect(evaluation.round.state).toBe("blocked");
    expect(buildR1CompleteDraft(evaluation)).toBeNull();
    expect(evaluation.canWaive).toBe(true);
  });

  it("keeps a skipped offering not required when no MET attempt exists", () => {
    const evaluation = ready({ metAttempts: [] });
    expect(evaluation.round).toMatchObject({ state: "not_required" });
    expect(evaluation.canComplete).toBe(false);
    expect(evaluation.canWaive).toBe(false);
    expect(buildR1WaiverDraft("not used")).toBeNull();
  });

  it("does not treat a scheduled MET as not required and blocks both actions", () => {
    const evaluation = ready({
      metAttempts: [met({ status: "SCHEDULED", result: null, score: null, percentage: null, submittedAt: null })],
    });
    expect(evaluation.round).toMatchObject({ state: "pending", detail: "MET scheduled" });
    expect(evaluation.canComplete).toBe(false);
    expect(evaluation.canWaive).toBe(false);
    expect(resolveR1AssessmentState({
      hasRequiredMapping: false,
      attempts: [],
      metAttempts: [{ status: "SCHEDULED", result: null }],
    }).state).not.toBe("not_required");
  });

  it("preserves automatic completion from a required programme assessment pass", () => {
    const evaluation = ready({
      metAttempts: [],
      requiredAssessmentIds: [MAP],
      legacyAttempts: [legacy()],
    });
    expect(evaluation.legacyAutoCompleted).toBe(true);
    expect(evaluation.round.state).toBe("completed");
    expect(evaluation.canComplete).toBe(false);
    expect(buildR1CompleteDraft(evaluation)).toBeNull();
  });

  it("requires additional approval when MET is pending review and stores no score", () => {
    const evaluation = ready({
      metAttempts: [
        met({
          status: "PENDING_REVIEW",
          result: null,
          score: null,
          percentage: null,
          submittedAt: "2026-10-22T08:00:00.000Z",
        }),
      ],
    });
    expect(evaluation.requiresAdditionalApproval).toBe(true);
    expect(evaluation.canComplete).toBe(false);
    expect(evaluation.metPass).toBeNull();
    expect(evaluation.round.detail).toBe("Awaiting MET review");
  });

  it("rejects a PASS row that no longer meets the configured pass mark", () => {
    const evaluation = ready({
      metAttempts: [met({ percentage: 39, passMark: 40 })],
    });
    expect(evaluation.metPassMismatch).toBe(true);
    expect(evaluation.metPass).toBeNull();
    expect(evaluation.canComplete).toBe(false);
    expect(buildR1CompleteDraft(evaluation)).toBeNull();
  });

  it("lets an admin waive R1 with a reason and then shows R2 as current", () => {
    const evaluation = ready({
      metAttempts: [met({ status: "EXPIRED", result: null, score: null, percentage: null, submittedAt: null })],
    });
    expect(evaluation.canWaive).toBe(true);
    expect(buildR1WaiverDraft("short")).toBeNull();
    const draft = buildR1WaiverDraft("  Applicant is exempt under the published policy.  ");
    expect(draft).toMatchObject({
      decision: "NOT_REQUIRED",
      basis: "ADMIN_WAIVER",
      evidenceScore: null,
      evidenceResult: null,
      metAttemptId: null,
      reason: "Applicant is exempt under the published policy.",
    });
    const waived = evaluateR1Progression({
      applicationStatus: "SUBMITTED",
      documentsComplete: true,
      eligibilityStatus: "ELIGIBLE",
      requiredAssessmentIds: [],
      legacyAttempts: [],
      metAttempts: evaluation.round.state === "pending" ? [
        met({ status: "EXPIRED", result: null, score: null, percentage: null, submittedAt: null }),
      ] : [],
      decision: "NOT_REQUIRED",
    });
    const journey = deriveBusinessJourney(snapshot(waived.round));
    expect(journey.rounds.find((round) => round.id === "ROUND_1_MET")?.state).toBe("not_required");
    expect(journey.currentRound?.id).toBe("ROUND_2_INTERVIEW");
  });

  it("hides the action from staff who are not allowed to complete or waive R1", () => {
    const evaluation = ready();
    const officer = r1ProgressionUi({
      evaluation,
      canCompleteR1: true,
      canWaiveR1: false,
    });
    expect(officer.showComplete).toBe(true);
    expect(officer.showWaive).toBe(false);

    const counsellor = r1ProgressionUi({
      evaluation,
      canCompleteR1: false,
      canWaiveR1: false,
    });
    expect(counsellor.showComplete).toBe(false);
    expect(counsellor.completeDenied).toBe(true);
    expect(counsellor.showWaive).toBe(false);

    const waiveCase = ready({
      metAttempts: [met({ result: "FAIL", score: 1, percentage: 5 })],
    });
    const manager = r1ProgressionUi({
      evaluation: waiveCase,
      canCompleteR1: true,
      canWaiveR1: false,
    });
    expect(manager.showWaive).toBe(false);
    expect(manager.waiveDenied).toBe(true);
  });

  it("does not insert a MET score from the progression service", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/server/services/admissions/r1-progression.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/from\("admission_met_attempts"\)[\s\S]{0,200}\.insert/);
    expect(source).not.toMatch(/from\("admission_assessment_attempts"\)[\s\S]{0,200}\.insert/);
    expect(source).not.toMatch(/evidence_score:\s*\d/);
  });

  it("keeps R1 open when a MET pass leaves another required assessment unmet", () => {
    const other = "44444444-4444-4444-8444-444444444444";
    const evaluation = ready({
      requiredAssessmentIds: [MAP, other],
      legacyAttempts: [legacy()],
    });
    expect(evaluation.canComplete).toBe(false);
    expect(evaluation.unmetRequiredAssessment).toBe(true);
    expect(evaluation.round.detail).toBe("Required assessments outstanding");
    expect(deriveBusinessJourney(snapshot(evaluation.round)).nextAction.label).toBe(
      "Complete remaining required assessments.",
    );
    const listed = resolveBatchAssessmentState({
      requiredAssessmentIds: [MAP, other],
      attempts: [legacy()],
      metAttempts: [met()],
    });
    expect(listed).toMatchObject(evaluation.round);
  });

  it("does not treat an earlier PASS as current when a later attempt failed", () => {
    const evaluation = ready({
      metAttempts: [],
      requiredAssessmentIds: [MAP],
      legacyAttempts: [
        legacy({ attemptNumber: 1, result: "PASS", score: 80 }),
        legacy({
          id: "55555555-5555-4555-8555-555555555555",
          attemptNumber: 2,
          result: "FAIL",
          score: 10,
        }),
      ],
    });
    expect(evaluation.legacyAutoCompleted).toBe(false);
    expect(evaluation.round).toMatchObject({ state: "blocked", detail: "Failed attempt" });
    expect(deriveBusinessJourney(snapshot(evaluation.round)).nextAction.label).toBe(
      "Required assessment result is a fail.",
    );
  });

  it("names the blocked MET outcome instead of offering completion", () => {
    const failed = ready({
      metAttempts: [met({ result: "FAIL", score: 8, percentage: 30, passMark: 40 })],
    });
    expect(deriveBusinessJourney(snapshot(failed.round)).nextAction.label).toBe(
      "MET result is a fail.",
    );
    const review = ready({
      metAttempts: [
        met({
          status: "PENDING_REVIEW",
          result: null,
          score: null,
          percentage: null,
          submittedAt: "2026-10-22T08:00:00.000Z",
        }),
      ],
    });
    expect(deriveBusinessJourney(snapshot(review.round)).nextAction.label).toBe(
      "Assessment pending review.",
    );
    const scheduled = ready({
      metAttempts: [
        met({ status: "SCHEDULED", result: null, score: null, percentage: null, submittedAt: null }),
      ],
    });
    expect(deriveBusinessJourney(snapshot(scheduled.round)).nextAction.label).toBe(
      "Awaiting MET completion.",
    );
  });
});
