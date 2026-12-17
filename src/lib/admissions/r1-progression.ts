/**
 * R1 MET progression policy.
 *
 * Submitting an online MET already stores score, percentage, result and
 * submitted_at. That write does not move the college journey to R2.
 * A required programme-assessment PASS still completes R1 automatically.
 * A stored MET PASS stays on "confirm R1" until an authorized officer records
 * the decision. Nothing here invents a score, result, or completed test.
 */

import { z } from "zod";

export const R1_DECISIONS = ["COMPLETED", "NOT_REQUIRED"] as const;
export type R1DecisionValue = (typeof R1_DECISIONS)[number];

export const R1_DECISION_BASES = [
  "MET_PASS",
  "LEGACY_ASSESSMENT_PASS",
  "ADMIN_WAIVER",
] as const;
export type R1DecisionBasis = (typeof R1_DECISION_BASES)[number];

export const R1_WAIVER_REASON_MIN = 10;
export const R1_WAIVER_REASON_MAX = 1000;

export const R1_CONFIRM_DETAIL = "MET passed — confirm R1";
export const R1_REMAINING_ASSESSMENTS_DETAIL = "Required assessments outstanding";
export const R1_SCHEDULED_DETAIL = "MET scheduled";
export const R1_IN_PROGRESS_DETAIL = "MET in progress";
export const R1_REVIEW_DETAIL = "Awaiting MET review";
export const R1_EXPIRED_DETAIL = "MET expired";
export const R1_FAILED_DETAIL = "Failed attempt";
export const R1_MET_FAILED_DETAIL = "MET failed";
export const R1_NOT_REQUIRED_DETAIL = "MET not required";
export const R1_MET_NOT_ATTEMPTED_DETAIL = "MET not attempted";
export const R1_SKIPPED_WITH_REASON_PREFIX = "Skipped with reason";
export const R1_NEXT_COMPLETE = "Complete R1 & Move to R2";
export const R1_NEXT_REMAINING_ASSESSMENTS = "Complete remaining required assessments.";
export const R1_NEXT_PENDING_REVIEW = "Assessment pending review.";
export const R1_NEXT_AWAITING_MET = "Awaiting MET completion.";
export const R1_NEXT_MET_FAILED = "MET result is a fail.";
export const R1_NEXT_ASSESSMENT_FAILED = "Required assessment result is a fail.";
export const R1_SCORE_MISSING_DETAIL = "MET result not recorded";
export const R1_PASS_MARK_DETAIL = "MET result does not meet the pass mark";

export type R1RoundStateName = "not_required" | "completed" | "pending" | "blocked";

export type R1RoundProjection = {
  state: R1RoundStateName;
  detail?: string | null;
};

export type R1MetAttemptInput = {
  id: string;
  status: string;
  result: "PASS" | "FAIL" | null;
  score: number | null;
  maxScore?: number | null;
  percentage: number | null;
  submittedAt: string | null;
  /** Current test pass mark. Null when the caller has not loaded it. */
  passMark: number | null;
  /** Malpractice status from 3-strike tab-switch auto-submission or review. */
  malpracticeStatus?: string | null;
};

export type R1LegacyAttemptInput = {
  id: string;
  programAssessmentId: string;
  attemptNumber: number;
  attemptStatus: string;
  result: string | null;
  score: number | null;
  evaluatedAt: string | null;
  passMarks: number | null;
};

export type MetPassEvidence = {
  attemptId: string;
  score: number;
  maxScore: number | null;
  percentage: number;
  result: "PASS";
  submittedAt: string;
  passMark: number;
};

const ACTIVE_MET = new Set(["SCHEDULED", "IN_PROGRESS"]);

export function r1WaiverReasonError(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < R1_WAIVER_REASON_MIN) {
    return `Enter a reason of at least ${R1_WAIVER_REASON_MIN} characters.`;
  }
  if (trimmed.length > R1_WAIVER_REASON_MAX) {
    return `Reason must be ${R1_WAIVER_REASON_MAX} characters or fewer.`;
  }
  return null;
}

function finiteNumber(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

/**
 * A MET pass counts only when the stored row already has a score, percentage,
 * PASS result and completion timestamp, and that percentage still meets the
 * configured pass mark.
 */
export function qualifyMetPass(attempt: R1MetAttemptInput): MetPassEvidence | null {
  if (attempt.status !== "SUBMITTED" || attempt.result !== "PASS") return null;
  if (
    attempt.malpracticeStatus === "FLAGGED_AUTO_SUBMITTED" ||
    attempt.malpracticeStatus === "UNDER_REVIEW" ||
    attempt.malpracticeStatus === "CONFIRMED_MALPRACTICE"
  ) {
    return null;
  }
  const score = finiteNumber(attempt.score);
  const percentage = finiteNumber(attempt.percentage);
  const passMark = finiteNumber(attempt.passMark);
  const submittedAt = attempt.submittedAt?.trim() ?? "";
  if (score == null || percentage == null || passMark == null || !submittedAt) return null;
  if (percentage < passMark) return null;
  return {
    attemptId: attempt.id,
    score,
    maxScore: finiteNumber(attempt.maxScore ?? null),
    percentage,
    result: "PASS",
    submittedAt,
    passMark,
  };
}

export function findMetPassEvidence(attempts: R1MetAttemptInput[]): {
  evidence: MetPassEvidence | null;
  /** A row says PASS but score, timestamp, or the current pass mark does not support it. */
  mismatch: boolean;
} {
  const claimed = attempts.filter(
    (attempt) => attempt.status === "SUBMITTED" && attempt.result === "PASS",
  );
  const qualified = claimed
    .map((attempt) => qualifyMetPass(attempt))
    .filter((row): row is MetPassEvidence => row !== null)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  return {
    evidence: qualified[0] ?? null,
    mismatch: claimed.length > 0 && qualified.length === 0,
  };
}

/**
 * Latest COMPLETED attempt for one mapping. Mirrors
 * admission_required_assessments_satisfied: highest attempt_number,
 * attempt_status COMPLETED, same mapping. CANCELLED, NO_SHOW, and SCHEDULED
 * rows are ignored.
 */
export function latestCompletedAssessmentAttempt(
  attempts: R1LegacyAttemptInput[],
  programAssessmentId: string,
): R1LegacyAttemptInput | null {
  const completed = attempts
    .filter(
      (attempt) =>
        attempt.programAssessmentId === programAssessmentId &&
        attempt.attemptStatus === "COMPLETED",
    )
    .sort((a, b) => b.attemptNumber - a.attemptNumber);
  return completed[0] ?? null;
}

/** A stored PASS counts only when score, timestamp, and the attempt pass mark agree. */
export function requiredAssessmentPassValid(attempt: R1LegacyAttemptInput | null): boolean {
  if (!attempt || attempt.result !== "PASS" || attempt.attemptStatus !== "COMPLETED") return false;
  const score = finiteNumber(attempt.score);
  const passMarks = finiteNumber(attempt.passMarks);
  if (score == null || passMarks == null || !(attempt.evaluatedAt?.trim())) return false;
  return score >= passMarks;
}

export function everyRequiredAssessmentPassed(
  requiredAssessmentIds: string[],
  attempts: R1LegacyAttemptInput[],
) {
  return requiredAssessmentIds.every((id) =>
    requiredAssessmentPassValid(latestCompletedAssessmentAttempt(attempts, id)),
  );
}

export function legacyRequiredAssessmentsPassed(
  requiredAssessmentIds: string[],
  attempts: R1LegacyAttemptInput[],
) {
  if (requiredAssessmentIds.length === 0) return false;
  return everyRequiredAssessmentPassed(requiredAssessmentIds, attempts);
}

/**
 * Programme-assessment projection shared by the application detail page and
 * the list snapshot. One PASS does not complete R1 while another required
 * mapping is missing, failed, pending, or superseded by a later attempt.
 */
export function projectRequiredAssessmentRound(input: {
  requiredAssessmentIds: string[];
  attempts: R1LegacyAttemptInput[];
}): R1RoundProjection {
  const { requiredAssessmentIds, attempts } = input;
  if (requiredAssessmentIds.length === 0 && attempts.length === 0) {
    return { state: "not_required", detail: R1_NOT_REQUIRED_DETAIL };
  }
  if (requiredAssessmentIds.length > 0 && everyRequiredAssessmentPassed(requiredAssessmentIds, attempts)) {
    return { state: "completed" };
  }
  const latest = requiredAssessmentIds.map((id) =>
    latestCompletedAssessmentAttempt(attempts, id),
  );
  if (latest.some((attempt) => attempt?.result === "FAIL")) {
    return { state: "blocked", detail: R1_FAILED_DETAIL };
  }
  if (requiredAssessmentIds.length > 0) {
    return {
      state: "pending",
      detail: attempts.length > 0 ? R1_REMAINING_ASSESSMENTS_DETAIL : undefined,
    };
  }
  if (attempts.some((attempt) => attempt.attemptStatus === "COMPLETED" && attempt.result === "FAIL")) {
    return { state: "blocked", detail: R1_FAILED_DETAIL };
  }
  if (attempts.length > 0) return { state: "pending", detail: "In progress" };
  return { state: "pending" };
}

/** Kept for callers that have not loaded per-mapping attempt identity. Never completes R1 from a single result. */
export function legacyAssessmentProjection(
  hasRequiredMapping: boolean,
  attempts: Array<{ result: string | null }>,
): R1RoundProjection {
  if (!hasRequiredMapping && attempts.length === 0) {
    return { state: "not_required", detail: R1_NOT_REQUIRED_DETAIL };
  }
  if (attempts.some((attempt) => attempt.result === "FAIL")) {
    return { state: "blocked", detail: R1_FAILED_DETAIL };
  }
  if (hasRequiredMapping) {
    return {
      state: "pending",
      detail: attempts.length > 0 ? R1_REMAINING_ASSESSMENTS_DETAIL : undefined,
    };
  }
  if (attempts.length > 0) return { state: "pending", detail: "In progress" };
  return { state: "pending" };
}

type MetSignal = {
  status: string;
  result: string | null;
  score?: number | null;
  percentage?: number | null;
  submittedAt?: string | null;
  passMark?: number | null;
};

function asMetInput(attempt: MetSignal, index: number): R1MetAttemptInput {
  const result = attempt.result === "PASS" || attempt.result === "FAIL" ? attempt.result : null;
  return {
    id: `met-${index}`,
    status: attempt.status,
    result,
    score: attempt.score ?? null,
    percentage: attempt.percentage ?? null,
    submittedAt: attempt.submittedAt ?? null,
    passMark: attempt.passMark ?? null,
  };
}

function projectionPass(attempt: R1MetAttemptInput) {
  if (attempt.status !== "SUBMITTED" || attempt.result !== "PASS") return false;
  if (finiteNumber(attempt.score) == null || !(attempt.submittedAt?.trim())) return false;
  const passMark = finiteNumber(attempt.passMark);
  if (passMark == null) return true;
  const percentage = finiteNumber(attempt.percentage);
  if (percentage == null) return false;
  return percentage >= passMark;
}

/**
 * MET rows that should replace "not required" / idle assessment state.
 * Returns null when MET does not change the round (no attempts, or only cancelled).
 * A qualifying PASS does not auto-complete R1.
 */
export function metRoundOverlay(attempts: R1MetAttemptInput[]): R1RoundProjection | null {
  if (attempts.length === 0) return null;
  const active = attempts.filter((attempt) => ACTIVE_MET.has(attempt.status));
  if (active.length > 0) {
    return {
      state: "pending",
      detail: active.some((attempt) => attempt.status === "IN_PROGRESS")
        ? R1_IN_PROGRESS_DETAIL
        : R1_SCHEDULED_DETAIL,
    };
  }
  if (attempts.some((attempt) => attempt.status === "PENDING_REVIEW")) {
    return { state: "pending", detail: R1_REVIEW_DETAIL };
  }
  if (attempts.some((attempt) => projectionPass(attempt))) {
    return { state: "pending", detail: R1_CONFIRM_DETAIL };
  }
  const pass = findMetPassEvidence(attempts);
  if (pass.mismatch) return { state: "pending", detail: R1_PASS_MARK_DETAIL };
  if (attempts.some((attempt) => attempt.status === "SUBMITTED" && attempt.result === "FAIL")) {
    return { state: "blocked", detail: R1_MET_FAILED_DETAIL };
  }
  if (attempts.some((attempt) => attempt.status === "EXPIRED")) {
    return { state: "pending", detail: R1_EXPIRED_DETAIL };
  }
  if (
    attempts.some(
      (attempt) =>
        attempt.status === "SUBMITTED" && attempt.result !== "PASS" && attempt.result !== "FAIL",
    )
  ) {
    return { state: "pending", detail: R1_SCORE_MISSING_DETAIL };
  }
  return null;
}

/**
 * When `metAttempts` is omitted and there is no decision, behaviour matches the
 * historical programme-assessment projection (including automatic PASS).
 */
export function resolveR1AssessmentState(input: {
  hasRequiredMapping: boolean;
  hasPublishedMetTests?: boolean;
  attempts: Array<{ result: string | null }>;
  metAttempts?: MetSignal[];
  r1Decision?: R1DecisionValue | null;
  r1WaiverReason?: string | null;
  /** Detail pages pass the stricter every-mapping result. List pages use any PASS. */
  legacyState?: R1RoundProjection;
}): R1RoundProjection {
  if (
    input.metAttempts === undefined &&
    input.r1Decision == null &&
    !input.legacyState &&
    !input.hasPublishedMetTests
  ) {
    return legacyAssessmentProjection(input.hasRequiredMapping, input.attempts);
  }
  if (input.r1Decision === "NOT_REQUIRED") {
    const trimmedReason = input.r1WaiverReason?.trim();
    return {
      state: "not_required",
      detail: trimmedReason
        ? `${R1_SKIPPED_WITH_REASON_PREFIX}: ${trimmedReason}`
        : R1_NOT_REQUIRED_DETAIL,
    };
  }
  if (input.r1Decision === "COMPLETED") {
    return { state: "completed", detail: "R1 completed" };
  }
  const legacy =
    input.legacyState ?? legacyAssessmentProjection(input.hasRequiredMapping, input.attempts);
  if (legacy.state === "completed" || legacy.state === "blocked") return legacy;
  const overlay = metRoundOverlay((input.metAttempts ?? []).map(asMetInput));
  if (
    overlay?.detail === R1_CONFIRM_DETAIL &&
    input.hasRequiredMapping
  ) {
    return { state: "pending", detail: R1_REMAINING_ASSESSMENTS_DETAIL };
  }
  if (overlay) return overlay;
  if (legacy.state === "not_required" && input.hasPublishedMetTests) {
    return { state: "pending", detail: R1_MET_NOT_ATTEMPTED_DETAIL };
  }
  return legacy;
}

export type R1ProgressionEvaluation = {
  round: R1RoundProjection;
  applicationOpen: boolean;
  prescreeningReady: boolean;
  activeAttemptIds: string[];
  pendingReviewAttemptIds: string[];
  metPass: MetPassEvidence | null;
  metPassMismatch: boolean;
  legacyAutoCompleted: boolean;
  unmetRequiredAssessment: boolean;
  requiresAdditionalApproval: boolean;
  canComplete: boolean;
  canWaive: boolean;
  completeBlockers: string[];
  waiveBlockers: string[];
};

export function evaluateR1Progression(input: {
  applicationStatus: string;
  documentsComplete: boolean;
  eligibilityStatus: string | null;
  requiredAssessmentIds: string[];
  hasPublishedMetTests?: boolean;
  legacyAttempts: R1LegacyAttemptInput[];
  metAttempts: R1MetAttemptInput[];
  decision: R1DecisionValue | null;
  waiverReason?: string | null;
}): R1ProgressionEvaluation {
  const applicationOpen =
    input.applicationStatus !== "DRAFT" && input.applicationStatus !== "CANCELLED";
  // Documents are optional and non-blocking in the approved admission journey.
  // Eligibility remains enforced so authorized NOT_ELIGIBLE exceptions still block R1→R2.
  const prescreeningReady =
    input.eligibilityStatus === "ELIGIBLE" ||
    input.eligibilityStatus === "CONDITIONALLY_ELIGIBLE";
  const activeAttemptIds = input.metAttempts
    .filter((attempt) => ACTIVE_MET.has(attempt.status))
    .map((attempt) => attempt.id);
  const pendingReviewAttemptIds = input.metAttempts
    .filter((attempt) => attempt.status === "PENDING_REVIEW")
    .map((attempt) => attempt.id);
  const pass = findMetPassEvidence(input.metAttempts);
  const legacyState = projectRequiredAssessmentRound({
    requiredAssessmentIds: input.requiredAssessmentIds,
    attempts: input.legacyAttempts,
  });
  const legacyAutoCompleted = input.decision == null && legacyState.state === "completed";
  const unmetRequiredAssessment =
    input.requiredAssessmentIds.length > 0 && !legacyAutoCompleted && input.decision == null;

  const round = resolveR1AssessmentState({
    hasRequiredMapping: input.requiredAssessmentIds.length > 0,
    hasPublishedMetTests: input.hasPublishedMetTests,
    attempts: input.legacyAttempts,
    metAttempts: input.metAttempts,
    r1Decision: input.decision,
    r1WaiverReason: input.waiverReason,
    legacyState,
  });

  const alreadyNotRequired = round.state === "not_required" && input.decision == null;

  const completeBlockers: string[] = [];
  const waiveBlockers: string[] = [];
  if (!applicationOpen) {
    completeBlockers.push("R1 can only be completed for a submitted application.");
    waiveBlockers.push("R1 can only be waived for a submitted application.");
  }
  if (input.decision === "COMPLETED" || legacyAutoCompleted) {
    completeBlockers.push("R1 is already completed.");
    waiveBlockers.push("R1 is already completed.");
  }
  if (input.decision === "NOT_REQUIRED") {
    completeBlockers.push("R1 is already marked not required.");
    waiveBlockers.push("R1 is already marked not required.");
  }
  if (!prescreeningReady) {
    completeBlockers.push("Eligibility must be ELIGIBLE or CONDITIONALLY_ELIGIBLE before moving to R2.");
  }
  if (activeAttemptIds.length > 0) {
    completeBlockers.push("Cancel the active MET link before completing R1.");
    waiveBlockers.push("Cancel the active MET link before marking R1 not required.");
  }
  if (pendingReviewAttemptIds.length > 0) {
    completeBlockers.push(
      "MET is awaiting manual review. R1 cannot be completed until a real score and result are saved.",
    );
  }
  if (pass.mismatch) {
    completeBlockers.push(
      "The stored MET result does not meet the current pass mark. No new score was recorded.",
    );
    waiveBlockers.push(
      "A MET row is marked PASS but does not meet the current pass mark. Resolve that attempt before waiving R1.",
    );
  }
  if (unmetRequiredAssessment) {
    completeBlockers.push("Required programme assessments are not all passed.");
  }
  if (!pass.evidence) {
    completeBlockers.push("No completed MET pass is on record.");
  }
  if (alreadyNotRequired) waiveBlockers.push("R1 is already not required.");
  if (pass.evidence) {
    waiveBlockers.push("A MET pass is already on record. Complete R1 instead of waiving it.");
  }

  const canComplete =
    applicationOpen &&
    prescreeningReady &&
    input.decision == null &&
    !legacyAutoCompleted &&
    activeAttemptIds.length === 0 &&
    pendingReviewAttemptIds.length === 0 &&
    !pass.mismatch &&
    !unmetRequiredAssessment &&
    pass.evidence !== null;

  const canWaive =
    applicationOpen &&
    input.decision == null &&
    !legacyAutoCompleted &&
    activeAttemptIds.length === 0 &&
    !pass.mismatch &&
    pass.evidence == null &&
    !alreadyNotRequired;

  return {
    round,
    applicationOpen,
    prescreeningReady,
    activeAttemptIds,
    pendingReviewAttemptIds,
    metPass: pass.evidence,
    metPassMismatch: pass.mismatch,
    legacyAutoCompleted,
    unmetRequiredAssessment,
    requiresAdditionalApproval: pendingReviewAttemptIds.length > 0 && pass.evidence == null,
    canComplete,
    canWaive,
    completeBlockers: canComplete ? [] : completeBlockers,
    waiveBlockers: canWaive ? [] : waiveBlockers,
  };
}

export function r1ProgressionUi(input: {
  evaluation: R1ProgressionEvaluation;
  canCompleteR1: boolean;
  canWaiveR1: boolean;
}) {
  return {
    showComplete: input.canCompleteR1 && input.evaluation.canComplete,
    showWaive: input.canWaiveR1 && input.evaluation.canWaive,
    completeDenied: !input.canCompleteR1 && input.evaluation.canComplete,
    waiveDenied: !input.canWaiveR1 && input.evaluation.canWaive,
  };
}

/**
 * Draft written by the application. Evidence columns stay empty so a score
 * cannot be supplied by the caller. The database trigger copies them from
 * the referenced MET attempt.
 */
export function buildR1CompleteDraft(evaluation: R1ProgressionEvaluation): {
  decision: "COMPLETED";
  basis: "MET_PASS";
  metAttemptId: string;
  assessmentAttemptId: null;
  reason: null;
  evidenceScore: null;
  evidenceResult: null;
  evidenceSubmittedAt: null;
} | null {
  if (!evaluation.canComplete || !evaluation.metPass) return null;
  return {
    decision: "COMPLETED",
    basis: "MET_PASS",
    metAttemptId: evaluation.metPass.attemptId,
    assessmentAttemptId: null,
    reason: null,
    evidenceScore: null,
    evidenceResult: null,
    evidenceSubmittedAt: null,
  };
}

export function buildR1WaiverDraft(reason: string): {
  decision: "NOT_REQUIRED";
  basis: "ADMIN_WAIVER";
  metAttemptId: null;
  assessmentAttemptId: null;
  reason: string;
  evidenceScore: null;
  evidenceResult: null;
  evidenceSubmittedAt: null;
} | null {
  if (r1WaiverReasonError(reason)) return null;
  return {
    decision: "NOT_REQUIRED",
    basis: "ADMIN_WAIVER",
    metAttemptId: null,
    assessmentAttemptId: null,
    reason: reason.trim(),
    evidenceScore: null,
    evidenceResult: null,
    evidenceSubmittedAt: null,
  };
}

export const r1CompleteSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
  })
  .strict();

export const r1WaiveSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    reason: z
      .string()
      .trim()
      .min(R1_WAIVER_REASON_MIN, `Enter a reason of at least ${R1_WAIVER_REASON_MIN} characters.`)
      .max(R1_WAIVER_REASON_MAX),
  })
  .strict();
