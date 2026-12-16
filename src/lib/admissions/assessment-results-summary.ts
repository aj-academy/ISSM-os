/**
 * Read-only assessment results for the application workspace.
 * Built from rows the page already loaded. Does not score, waive, or write.
 */

import { isCounselorOfficialScore } from "@/lib/admissions/assessment-evaluation";
import type { R1DecisionValue } from "@/lib/admissions/r1-progression";
import type { MetAttemptStaffRow } from "@/lib/admissions/met-runner";
import type { AdmissionApplicationAssessmentPanel } from "@/types/admissions";

export const ASSESSMENT_RESULT_OUTCOMES = [
  "PASS",
  "FAIL",
  "PENDING_REVIEW",
  "NOT_ATTEMPTED",
  "NOT_REQUIRED",
  "SKIPPED_WITH_REASON",
  "IN_PROGRESS",
  "SCHEDULED",
  "EXPIRED",
  "SCORE_NOT_RECORDED",
  "NO_SHOW",
  "PENDING",
] as const;

export type AssessmentResultOutcome = (typeof ASSESSMENT_RESULT_OUTCOMES)[number];

export const ASSESSMENT_RESULT_OUTCOME_LABELS: Record<AssessmentResultOutcome, string> = {
  PASS: "Pass",
  FAIL: "Fail",
  PENDING_REVIEW: "Pending review",
  NOT_ATTEMPTED: "Not attempted",
  NOT_REQUIRED: "MET not required",
  SKIPPED_WITH_REASON: "Skipped with reason",
  IN_PROGRESS: "In progress",
  SCHEDULED: "Scheduled",
  EXPIRED: "Expired",
  SCORE_NOT_RECORDED: "Score not recorded",
  NO_SHOW: "No show",
  PENDING: "Pending",
};

export type AssessmentMarkDisplay =
  | {
      kind: "marks";
      obtained: number;
      maximum: number | null;
      percentage: number | null;
    }
  | { kind: "withheld" }
  | { kind: "none" };

export type AssessmentResultEntry = {
  key: string;
  title: string;
  code: string | null;
  outcome: AssessmentResultOutcome;
  marks: AssessmentMarkDisplay;
  recordedAt: string | null;
  recordedLabel: "Submitted" | "Evaluated" | null;
  attemptNumber: number | null;
  historyCount: number;
};

export type AssessmentResultsSummary = {
  visible: boolean;
  met: AssessmentResultEntry | null;
  /** Best official MET score when it differs from the latest attempt. */
  metBest: AssessmentResultEntry | null;
  programmes: AssessmentResultEntry[];
  requiredCount: number;
  r1Waiver: { reason: string | null } | null;
  /** True when the latest MET attempt has an official server score. */
  metOfficialReady: boolean;
};

export type AssessmentResultsMetAttempt = {
  id: string;
  attemptNumber: number;
  status: string;
  result: "PASS" | "FAIL" | null;
  score: number | null;
  maxScore: number | null;
  percentage: number | null;
  submittedAt: string | null;
  scoreVerification: "SERVER" | "PENDING_REVIEW" | "UNVERIFIED" | null;
  testTitle: string | null;
  createdAt: string;
};

export type AssessmentResultsProgrammeMapping = {
  id: string;
  name: string;
  code: string | null;
  requirementLevel: string;
  status: string;
  maximumMarks: number | null;
};

export type AssessmentResultsProgrammeAttempt = {
  id: string;
  programAssessmentId: string;
  attemptNumber: number;
  attemptStatus: string;
  result: string | null;
  score: number | null;
  maximumMarks: number | null;
  evaluatedAt: string | null;
};

function hiddenSummary(): AssessmentResultsSummary {
  return {
    visible: false,
    met: null,
    metBest: null,
    programmes: [],
    requiredCount: 0,
    r1Waiver: null,
    metOfficialReady: false,
  };
}

/**
 * Same staff who can already schedule or evaluate assessments.
 * Panel, marketing, vendor, auditor, and student sessions do not receive those flags.
 */
export function canViewAdmissionAssessmentResults(input: {
  canScheduleAssessments: boolean;
  canEvaluateAssessments: boolean;
}) {
  return input.canScheduleAssessments || input.canEvaluateAssessments;
}

function finiteNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function withheld(): AssessmentMarkDisplay {
  return { kind: "withheld" };
}

function none(): AssessmentMarkDisplay {
  return { kind: "none" };
}

function officialMarks(input: {
  score: number | null;
  maximum: number | null;
  percentage: number | null;
}): AssessmentMarkDisplay {
  const obtained = finiteNumber(input.score);
  if (obtained == null) return withheld();
  return {
    kind: "marks",
    obtained,
    maximum: finiteNumber(input.maximum),
    percentage: finiteNumber(input.percentage),
  };
}

function isPendingMet(attempt: AssessmentResultsMetAttempt) {
  return (
    attempt.status === "PENDING_REVIEW" ||
    attempt.scoreVerification === "PENDING_REVIEW" ||
    attempt.scoreVerification === "UNVERIFIED"
  );
}

function latestMet(attempts: AssessmentResultsMetAttempt[]) {
  return [...attempts]
    .filter((attempt) => attempt.status !== "CANCELLED")
    .sort((left, right) => {
      if (right.attemptNumber !== left.attemptNumber) {
        return right.attemptNumber - left.attemptNumber;
      }
      return right.createdAt.localeCompare(left.createdAt);
    })[0] ?? null;
}

function summarizeMet(attempts: AssessmentResultsMetAttempt[]): AssessmentResultEntry {
  const current = latestMet(attempts);
  const base = {
    key: "met",
    title: current?.testTitle?.trim() || "Online MET",
    code: null,
    attemptNumber: current?.attemptNumber ?? null,
    historyCount: attempts.length,
  };
  if (!current) {
    return {
      ...base,
      title: "Online MET",
      outcome: "NOT_ATTEMPTED",
      marks: none(),
      recordedAt: null,
      recordedLabel: null,
    };
  }
  if (isPendingMet(current)) {
    return {
      ...base,
      outcome: "PENDING_REVIEW",
      marks: withheld(),
      recordedAt: current.submittedAt,
      recordedLabel: current.submittedAt ? "Submitted" : null,
    };
  }
  if (
    isCounselorOfficialScore({
      status: current.status,
      score_verification: current.scoreVerification,
      result: current.result,
    })
  ) {
    const marks = officialMarks({
      score: current.score,
      maximum: current.maxScore,
      percentage: current.percentage,
    });
    return {
      ...base,
      outcome: marks.kind === "marks" && current.result ? current.result : "SCORE_NOT_RECORDED",
      marks,
      recordedAt: current.submittedAt,
      recordedLabel: current.submittedAt ? "Submitted" : null,
    };
  }
  if (current.status === "IN_PROGRESS" || current.status === "SCHEDULED" || current.status === "EXPIRED") {
    return {
      ...base,
      outcome: current.status,
      marks: none(),
      recordedAt: null,
      recordedLabel: null,
    };
  }
  return {
    ...base,
    outcome: "SCORE_NOT_RECORDED",
    marks: withheld(),
    recordedAt: current.submittedAt,
    recordedLabel: current.submittedAt ? "Submitted" : null,
  };
}

function latestProgrammeAttempt(
  mappingId: string,
  attempts: AssessmentResultsProgrammeAttempt[],
) {
  return attempts
    .filter(
      (attempt) =>
        attempt.programAssessmentId === mappingId && attempt.attemptStatus !== "CANCELLED",
    )
    .sort((left, right) => right.attemptNumber - left.attemptNumber)[0] ?? null;
}

function summarizeProgramme(
  mapping: AssessmentResultsProgrammeMapping,
  attempts: AssessmentResultsProgrammeAttempt[],
): AssessmentResultEntry {
  const related = attempts.filter((attempt) => attempt.programAssessmentId === mapping.id);
  const current = latestProgrammeAttempt(mapping.id, attempts);
  const base = {
    key: mapping.id,
    title: mapping.name.trim() || "Programme assessment",
    code: mapping.code,
    attemptNumber: current?.attemptNumber ?? null,
    historyCount: related.length,
  };
  if (!current) {
    return {
      ...base,
      outcome: "NOT_ATTEMPTED",
      marks: none(),
      recordedAt: null,
      recordedLabel: null,
    };
  }
  if (current.attemptStatus === "SCHEDULED") {
    return {
      ...base,
      outcome: "SCHEDULED",
      marks: none(),
      recordedAt: null,
      recordedLabel: null,
    };
  }
  if (current.attemptStatus === "NO_SHOW") {
    return {
      ...base,
      outcome: "NO_SHOW",
      marks: none(),
      recordedAt: null,
      recordedLabel: null,
    };
  }
  if (current.result === "PASS" || current.result === "FAIL") {
    const marks = officialMarks({
      score: current.score,
      maximum: current.maximumMarks ?? mapping.maximumMarks,
      percentage: null,
    });
    return {
      ...base,
      outcome: marks.kind === "marks" ? current.result : "SCORE_NOT_RECORDED",
      marks,
      recordedAt: current.evaluatedAt,
      recordedLabel: current.evaluatedAt ? "Evaluated" : null,
    };
  }
  return {
    ...base,
    outcome: "PENDING",
    marks: withheld(),
    recordedAt: current.evaluatedAt,
    recordedLabel: current.evaluatedAt ? "Evaluated" : null,
  };
}

export function buildAssessmentResultsSummary(input: {
  canView: boolean;
  metAttempts: AssessmentResultsMetAttempt[];
  mappings: AssessmentResultsProgrammeMapping[];
  programmeAttempts: AssessmentResultsProgrammeAttempt[];
  r1Decision: R1DecisionValue | null;
  r1WaiverReason?: string | null;
  metRequired?: boolean;
}): AssessmentResultsSummary {
  if (!input.canView) return hiddenSummary();
  const required = input.mappings.filter(
    (mapping) => mapping.requirementLevel === "REQUIRED" && mapping.status === "ACTIVE",
  );
  let met = summarizeMet(input.metAttempts);
  if (met.outcome === "NOT_ATTEMPTED") {
    if (input.r1Decision === "NOT_REQUIRED") {
      met = {
        ...met,
        outcome: input.r1WaiverReason?.trim() ? "SKIPPED_WITH_REASON" : "NOT_REQUIRED",
      };
    } else if (input.metRequired === false && required.length === 0) {
      met = { ...met, outcome: "NOT_REQUIRED" };
    }
  }
  const metBest = summarizeBestMet(input.metAttempts);
  const metOfficialReady = Boolean(
    met &&
      (met.outcome === "PASS" || met.outcome === "FAIL") &&
      met.marks.kind === "marks",
  );
  return {
    visible: true,
    met,
    metBest:
      metBest && met && metBest.attemptNumber !== met.attemptNumber ? metBest : null,
    programmes: required.map((mapping) => summarizeProgramme(mapping, input.programmeAttempts)),
    requiredCount: required.length,
    r1Waiver:
      input.r1Decision === "NOT_REQUIRED"
        ? { reason: input.r1WaiverReason?.trim() || null }
        : null,
    metOfficialReady,
  };
}

function summarizeBestMet(attempts: AssessmentResultsMetAttempt[]): AssessmentResultEntry | null {
  const scored = attempts.filter(
    (attempt) =>
      attempt.status === "SUBMITTED" &&
      attempt.scoreVerification === "SERVER" &&
      attempt.score != null &&
      Number.isFinite(attempt.score) &&
      attempt.result != null,
  );
  if (scored.length === 0) return null;
  const best = [...scored].sort((left, right) => {
    const pctL = left.percentage ?? -1;
    const pctR = right.percentage ?? -1;
    if (pctR !== pctL) return pctR - pctL;
    const scoreL = left.score ?? -1;
    const scoreR = right.score ?? -1;
    if (scoreR !== scoreL) return scoreR - scoreL;
    return right.attemptNumber - left.attemptNumber;
  })[0];
  const marks = officialMarks({
    score: best.score,
    maximum: best.maxScore,
    percentage: best.percentage,
  });
  return {
    key: "met-best",
    title: best.testTitle?.trim() || "Online MET (best)",
    code: null,
    outcome: marks.kind === "marks" && best.result ? best.result : "SCORE_NOT_RECORDED",
    marks,
    recordedAt: best.submittedAt,
    recordedLabel: best.submittedAt ? "Submitted" : null,
    attemptNumber: best.attemptNumber,
    historyCount: attempts.length,
  };
}

export function assessmentResultsFromApplication(input: {
  canScheduleAssessments: boolean;
  canEvaluateAssessments: boolean;
  metAttempts: MetAttemptStaffRow[];
  panel: Pick<AdmissionApplicationAssessmentPanel, "mappings" | "attempts">;
  r1Decision: R1DecisionValue | null;
  r1WaiverReason?: string | null;
  metRequired?: boolean;
}) {
  return buildAssessmentResultsSummary({
    canView: canViewAdmissionAssessmentResults({
      canScheduleAssessments: input.canScheduleAssessments,
      canEvaluateAssessments: input.canEvaluateAssessments,
    }),
    metAttempts: input.metAttempts.map((attempt) => ({
      id: attempt.id,
      attemptNumber: attempt.attempt_number,
      status: attempt.status,
      result: attempt.result,
      score: attempt.score,
      maxScore: attempt.max_score,
      percentage: attempt.percentage,
      submittedAt: attempt.submitted_at,
      scoreVerification: attempt.score_verification,
      testTitle: attempt.test_title,
      createdAt: attempt.created_at,
    })),
    mappings: input.panel.mappings.map((mapping) => ({
      id: mapping.id,
      name: mapping.assessment_name ?? "Programme assessment",
      code: mapping.assessment_code ?? null,
      requirementLevel: mapping.requirement_level,
      status: mapping.status,
      maximumMarks: mapping.maximum_marks ?? null,
    })),
    programmeAttempts: input.panel.attempts.map((attempt) => ({
      id: attempt.id,
      programAssessmentId: attempt.program_assessment_id,
      attemptNumber: attempt.attempt_number,
      attemptStatus: attempt.attempt_status,
      result: attempt.result,
      score: attempt.score,
      maximumMarks: attempt.maximum_marks,
      evaluatedAt: attempt.evaluated_at,
    })),
    r1Decision: input.r1Decision,
    r1WaiverReason: input.r1WaiverReason,
    metRequired: input.metRequired,
  });
}
