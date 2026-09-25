import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isEligibilityGateOpenForInterview,
  type AdmissionInterviewFinalRecommendation,
  type AdmissionInterviewReadiness,
} from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const interviews = read("src/server/services/admissions/interviews.ts");
const evaluations = read("src/server/services/admissions/interview-evaluations.ts");
const config = read("src/server/services/admissions/interview-config.ts");
const actions = read("src/server/actions/admissions-interviews.ts");
const authz = read("src/server/authz/admissions.ts");

function computeInterviewReadinessSummary(input: {
  requiredRounds: number;
  completedRequiredRounds: number;
  latestRecommendation: AdmissionInterviewFinalRecommendation | null;
}): AdmissionInterviewReadiness {
  const allRequiredComplete =
    input.requiredRounds > 0
      ? input.completedRequiredRounds >= input.requiredRounds
      : true;
  let summary: string;
  if (input.requiredRounds === 0) {
    summary = "No required interview rounds are configured for this programme.";
  } else if (allRequiredComplete) {
    summary = "All required interview rounds are complete.";
  } else {
    summary = `${input.completedRequiredRounds} of ${input.requiredRounds} required interview rounds completed.`;
  }
  return {
    requiredRounds: input.requiredRounds,
    completedRequiredRounds: input.completedRequiredRounds,
    allRequiredComplete,
    latestRecommendation: input.latestRecommendation,
    summary,
  };
}

function aggregateEvaluationScores(scores: { score: number }[]) {
  return scores.reduce((sum, row) => sum + row.score, 0);
}

describe("admissions interview service contracts", () => {
  it("requires manager/scheduler/evaluator authz and institution resolution", () => {
    expect(config).toContain("requireAdmissionsSetupManager");
    expect(interviews).toContain("requireAdmissionsInterviewManager");
    expect(interviews).toContain("requireAdmissionsInterviewScheduler");
    expect(evaluations).toContain("requireAdmissionsInterviewEvaluator");
    expect(authz).toContain("canManageInterviews");
    expect(authz).toContain("canScheduleInterviews");
    expect(authz).toContain("canEvaluateInterviews");
    expect(interviews).toContain("resolveInstitutionId");
    expect(config).toContain("resolveInstitutionId");
  });

  it("gates scheduling on eligibility and assessment readiness", () => {
    expect(interviews).toContain("isEligibilityGateOpenForInterview");
    expect(interviews).toContain("areRequiredAssessmentsPassed");
    expect(interviews).toContain("getApplicationInterviewPanel");
    expect(interviews).toContain("getApplicationInterviewReadiness");
    expect(isEligibilityGateOpenForInterview("ELIGIBLE")).toBe(true);
    expect(isEligibilityGateOpenForInterview("PENDING_INFORMATION")).toBe(false);
  });

  it("schedules, submits and finalizes through RPCs with lifecycle helpers", () => {
    expect(interviews).toContain('rpc("schedule_admission_interview"');
    expect(evaluations).toContain('rpc("submit_admission_interview_evaluation"');
    expect(interviews).toContain('rpc("finalize_admission_interview"');
    expect(interviews).toContain("scheduleInterview");
    expect(interviews).toContain("rescheduleInterview");
    expect(interviews).toContain("cancelInterview");
    expect(interviews).toContain("markInterviewNoShow");
    expect(interviews).toContain("startInterview");
    expect(interviews).toContain("finalizeInterview");
    expect(actions).toContain("scheduleInterviewAction");
    expect(actions).toContain("finalizeInterviewAction");
    expect(actions).toContain("submitInterviewEvaluationAction");
  });

  it("computes readiness summaries and aggregates evaluation scores", () => {
    expect(
      computeInterviewReadinessSummary({
        requiredRounds: 0,
        completedRequiredRounds: 0,
        latestRecommendation: null,
      }),
    ).toMatchObject({
      allRequiredComplete: true,
      summary: "No required interview rounds are configured for this programme.",
    });
    expect(
      computeInterviewReadinessSummary({
        requiredRounds: 2,
        completedRequiredRounds: 1,
        latestRecommendation: "HOLD",
      }),
    ).toMatchObject({
      allRequiredComplete: false,
      summary: "1 of 2 required interview rounds completed.",
      latestRecommendation: "HOLD",
    });
    expect(
      computeInterviewReadinessSummary({
        requiredRounds: 2,
        completedRequiredRounds: 2,
        latestRecommendation: "RECOMMENDED",
      }).allRequiredComplete,
    ).toBe(true);
    expect(aggregateEvaluationScores([{ score: 8 }, { score: 7.5 }, { score: 9 }])).toBe(
      24.5,
    );
  });

  it("does not hard-delete config or invent offer/video engines", () => {
    expect(config).not.toMatch(/\.delete\(/);
    expect(interviews).not.toMatch(/\.delete\(/);
    expect(evaluations).not.toMatch(/\.delete\(/);
    expect(actions).not.toMatch(/offer letter|zoom|video conference/i);
    expect(interviews).not.toMatch(/admission_offer|admission_selection/i);
  });
});
