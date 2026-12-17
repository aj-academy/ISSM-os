/**
 * College-facing business journey projection.
 * Does not replace the authoritative internal lifecycle
 * (APPLICATION → DOCUMENTS → ELIGIBILITY → ASSESSMENT_MET → INTERVIEW →
 * SELECTION → OFFER → CONFIRMATION → HANDOVER).
 */

import type { LifecycleStage, LifecycleStageState } from "@/components/admissions/ui/lifecycle-stepper";
import {
  currentStageFromStages,
  type ApplicationNextAction,
} from "@/lib/admissions/application-next-action";
import {
  R1_CONFIRM_DETAIL,
  R1_FAILED_DETAIL,
  R1_IN_PROGRESS_DETAIL,
  R1_MET_FAILED_DETAIL,
  R1_NEXT_ASSESSMENT_FAILED,
  R1_NEXT_AWAITING_MET,
  R1_NEXT_COMPLETE,
  R1_NEXT_MET_FAILED,
  R1_NEXT_PENDING_REVIEW,
  R1_NEXT_REMAINING_ASSESSMENTS,
  R1_REMAINING_ASSESSMENTS_DETAIL,
  R1_REVIEW_DETAIL,
  R1_SCHEDULED_DETAIL,
  projectRequiredAssessmentRound,
  resolveR1AssessmentState,
  type R1DecisionValue,
  type R1LegacyAttemptInput,
  type R1MetAttemptInput,
} from "@/lib/admissions/r1-progression";
import type {
  AdmissionApplicationAssessmentPanel,
  AdmissionApplicationConfirmationPanel,
  AdmissionApplicationDetail,
  AdmissionApplicationHandoverPanel,
  AdmissionApplicationInterviewPanel,
  AdmissionApplicationOfferPanel,
  AdmissionApplicationSelectionPanel,
  AdmissionApplicationStatus,
  AdmissionDocumentCompleteness,
  AdmissionEligibilityReviewDetail,
} from "@/types/admissions";

export const ADMISSION_BUSINESS_ROUNDS = [
  "APPLICATION",
  "PRE_SCREENING",
  "ROUND_1_MET",
  "ROUND_2_INTERVIEW",
  "ROUND_3_COUNSELLING",
  "ROUND_4_FEES",
  "ROUND_5_CONFIRMATION",
  "CONFIRMED",
  "HANDOVER",
] as const;

export type AdmissionBusinessRoundId = (typeof ADMISSION_BUSINESS_ROUNDS)[number];

/**
 * Document gate for an application that has no uploaded document rows.
 * Zero configured required documents is complete, matching the detail checklist.
 * A positive required count with no uploads stays incomplete.
 */
export function documentCompletenessWithoutUploads(requiredCount: number): {
  state: "COMPLETE" | "INCOMPLETE";
  summary: string;
} {
  if (requiredCount <= 0) {
    return { state: "COMPLETE", summary: "No documents required" };
  }
  return {
    state: "INCOMPLETE",
    summary: `0 / ${requiredCount} required verified`,
  };
}

export const ADMISSION_BUSINESS_ROUND_LABELS: Record<AdmissionBusinessRoundId, string> = {
  APPLICATION: "Application",
  PRE_SCREENING: "Pre-Screening",
  ROUND_1_MET: "R1 MET",
  ROUND_2_INTERVIEW: "R2 Personal Interview",
  ROUND_3_COUNSELLING: "R3 Counsellor Discussion",
  ROUND_4_FEES: "R4 Fee Discussion",
  ROUND_5_CONFIRMATION: "R5 Confirmation",
  CONFIRMED: "Confirmed",
  HANDOVER: "Handover",
};

export type CounsellorDiscussionStatus = "DRAFT" | "SCHEDULED" | "COMPLETED" | "CANCELLED";
export type FeeDiscussionStatus = "DRAFT" | "SCHEDULED" | "COMPLETED" | "CANCELLED";

/** Compact snapshot usable by list/report batch paths and full detail panels. */
export type BusinessJourneySnapshot = {
  applicationStatus: AdmissionApplicationStatus;
  documentsState: AdmissionDocumentCompleteness["state"] | null;
  documentsSummary?: string | null;
  eligibilityStatus: string | null;
  assessmentState: Extract<LifecycleStageState, "not_required" | "completed" | "pending" | "blocked">;
  assessmentDetail?: string | null;
  interviewState: Extract<LifecycleStageState, "not_required" | "completed" | "pending" | "blocked">;
  interviewDetail?: string | null;
  counsellorDiscussionStatus: CounsellorDiscussionStatus | null;
  selectionDecision: string | null;
  feeDiscussionStatus: FeeDiscussionStatus | null;
  /** Best-effort offer status for gating (prefer ACCEPTED, then ISSUED, else latest). */
  offerStatus: string | null;
  confirmationStatus: string | null;
  handoverStatus: string | null;
  /**
   * Administrative waivers for process stages. A waiver never overrides a
   * completed, blocked, or already not-required stage, and it never creates
   * assessment, interview, payment, offer, confirmation, or handover evidence.
   */
  stageWaivers?: readonly AdmissionBusinessRoundId[];
};

export type BusinessJourneyResult = {
  rounds: LifecycleStage[];
  currentRound: LifecycleStage | null;
  nextAction: ApplicationNextAction;
  internalGates: {
    selectionDecision: string | null;
    selectionReadyForFees: boolean;
    offerStatus: string | null;
    offerAccepted: boolean;
    counsellingCompleted: boolean;
    feesCompleted: boolean;
    admissionConfirmed: boolean;
    handoverCompleted: boolean;
  };
};

const ROUND_TAB: Record<AdmissionBusinessRoundId, string> = {
  APPLICATION: "overview",
  PRE_SCREENING: "documents",
  ROUND_1_MET: "assessment",
  ROUND_2_INTERVIEW: "interview",
  ROUND_3_COUNSELLING: "counselling",
  ROUND_4_FEES: "fees",
  ROUND_5_CONFIRMATION: "confirmation",
  CONFIRMED: "confirmation",
  HANDOVER: "handover",
};

const NEXT_LABEL: Record<AdmissionBusinessRoundId, string> = {
  APPLICATION: "Complete application",
  PRE_SCREENING: "Complete documents & eligibility",
  ROUND_1_MET: "Complete MET / assessment",
  ROUND_2_INTERVIEW: "Complete personal interview",
  ROUND_3_COUNSELLING: "Complete counsellor discussion",
  ROUND_4_FEES: "Complete fee discussion",
  ROUND_5_CONFIRMATION: "Confirm admission",
  CONFIRMED: "Admission confirmed",
  HANDOVER: "Complete Academics handover",
};

/**
 * Mark the single current open stage.
 *
 * Search starts after the rightmost *completed* stage so later terminal
 * progress (e.g. Confirmed / Handover) cannot leave an earlier incomplete
 * Pre-Screen/R3 stage as the operational current round.
 * Optional `not_required` stages are skipped when finding the open pointer.
 * Pending stages before that completed frontier are treated as completed
 * (superseded) so currentStageFromStages cannot fall back into them.
 */
function markCurrent(stages: LifecycleStage[]): LifecycleStage[] {
  let lastCompleted = -1;
  for (let i = 0; i < stages.length; i++) {
    if (stages[i]!.state === "completed") lastCompleted = i;
  }

  let firstOpen = -1;
  for (let i = lastCompleted + 1; i < stages.length; i++) {
    const state = stages[i]!.state;
    if (state === "pending" || state === "current" || state === "blocked") {
      firstOpen = i;
      break;
    }
  }

  return stages.map((stage, index) => {
    if (stage.state === "completed" || stage.state === "not_required" || stage.state === "blocked") {
      return stage;
    }
    if (lastCompleted >= 0 && index < lastCompleted && stage.state === "pending") {
      return { ...stage, state: "completed" as const };
    }
    if (firstOpen === -1) return stage;
    if (index === firstOpen) return { ...stage, state: "current" };
    return { ...stage, state: "pending" };
  });
}

function waiveProcessStage(
  stage: LifecycleStage,
  stageId: AdmissionBusinessRoundId,
  waivers: readonly AdmissionBusinessRoundId[] | undefined,
  allowed: boolean,
): LifecycleStage {
  if (!allowed || !waivers?.includes(stageId)) return stage;
  if (stage.state !== "pending" && stage.state !== "current") return stage;
  return round(stageId, "not_required", "Waived by admissions administration");
}

function round(
  id: AdmissionBusinessRoundId,
  state: LifecycleStageState,
  detail?: string | null,
): LifecycleStage {
  return {
    id,
    label: ADMISSION_BUSINESS_ROUND_LABELS[id],
    state,
    detail: detail ?? undefined,
  };
}

/**
 * Batch-safe MET state from offering requirement flag + attempt rows.
 * Do not treat empty attempts alone as not_required — requirement comes from offering config.
 */
export function resolveBatchAssessmentState(input: {
  requiredAssessmentIds: string[];
  hasPublishedMetTests?: boolean;
  attempts: R1LegacyAttemptInput[];
  metAttempts?: Array<{
    status: string;
    result: string | null;
    score?: number | null;
    percentage?: number | null;
    submittedAt?: string | null;
    passMark?: number | null;
  }>;
  r1Decision?: R1DecisionValue | null;
  r1WaiverReason?: string | null;
}): {
  state: BusinessJourneySnapshot["assessmentState"];
  detail?: string | null;
} {
  const legacyState = projectRequiredAssessmentRound({
    requiredAssessmentIds: input.requiredAssessmentIds,
    attempts: input.attempts,
  });
  return resolveR1AssessmentState({
    hasRequiredMapping: input.requiredAssessmentIds.length > 0,
    hasPublishedMetTests: input.hasPublishedMetTests,
    attempts: input.attempts,
    metAttempts: input.metAttempts,
    r1Decision: input.r1Decision,
    r1WaiverReason: input.r1WaiverReason,
    legacyState,
  });
}

/**
 * Batch-safe interview state from offering required-round flag + interview statuses.
 */
export function resolveBatchInterviewState(input: {
  hasRequiredRound: boolean;
  interviewStatuses: string[];
}): {
  state: BusinessJourneySnapshot["interviewState"];
  detail?: string | null;
} {
  const statuses = input.interviewStatuses;
  if (!input.hasRequiredRound && statuses.length === 0) {
    return { state: "not_required", detail: "Not required" };
  }
  if (statuses.some((st) => st === "COMPLETED")) return { state: "completed" };
  if (statuses.some((st) => st === "NO_SHOW" || st === "CANCELLED")) {
    return { state: "blocked", detail: "Interview not completed" };
  }
  if (statuses.some((st) => st === "IN_PROGRESS" || st === "SCHEDULED")) {
    return { state: "pending", detail: "Scheduled" };
  }
  return { state: "pending" };
}

function deriveAssessmentState(
  panel: AdmissionApplicationAssessmentPanel,
  signals?: {
    hasPublishedMetTests?: boolean;
    metAttempts?: R1MetAttemptInput[];
    r1Decision?: R1DecisionValue | null;
    r1WaiverReason?: string | null;
  },
): {
  state: BusinessJourneySnapshot["assessmentState"];
  detail?: string | null;
} {
  const requiredAssessmentIds = panel.mappings
    .filter((mapping) => mapping.requirement_level === "REQUIRED" && mapping.status === "ACTIVE")
    .map((mapping) => mapping.id);
  const attempts: R1LegacyAttemptInput[] = panel.attempts.map((attempt) => ({
    id: attempt.id,
    programAssessmentId: attempt.program_assessment_id,
    attemptNumber: attempt.attempt_number,
    attemptStatus: attempt.attempt_status,
    result: attempt.result,
    score: attempt.score,
    evaluatedAt: attempt.evaluated_at,
    passMarks: attempt.pass_marks,
  }));
  const legacy = projectRequiredAssessmentRound({ requiredAssessmentIds, attempts });
  if (!signals?.metAttempts && signals?.r1Decision == null && !signals?.hasPublishedMetTests) {
    return legacy;
  }
  return resolveR1AssessmentState({
    hasRequiredMapping: requiredAssessmentIds.length > 0,
    hasPublishedMetTests: signals?.hasPublishedMetTests,
    attempts,
    metAttempts: signals?.metAttempts,
    r1Decision: signals?.r1Decision,
    r1WaiverReason: signals?.r1WaiverReason,
    legacyState: legacy,
  });
}

function deriveInterviewState(panel: AdmissionApplicationInterviewPanel): {
  state: BusinessJourneySnapshot["interviewState"];
  detail?: string | null;
} {
  const requiredRounds = panel.rounds.filter((r) => r.is_required && r.status === "ACTIVE");
  if (requiredRounds.length === 0 && panel.interviews.length === 0) {
    return { state: "not_required", detail: "Not required" };
  }
  const completedRequired = requiredRounds.every((item) =>
    panel.interviews.some(
      (interview) =>
        interview.interview_round_id === item.id && interview.status === "COMPLETED",
    ),
  );
  if (completedRequired && requiredRounds.length > 0) return { state: "completed" };
  if (panel.interviews.some((i) => i.status === "NO_SHOW" || i.status === "CANCELLED")) {
    return { state: "blocked", detail: "Interview not completed" };
  }
  if (panel.interviews.some((i) => i.status === "IN_PROGRESS" || i.status === "SCHEDULED")) {
    return { state: "pending", detail: "Scheduled" };
  }
  return { state: "pending" };
}

function bestOfferStatus(offers: AdmissionApplicationOfferPanel["offers"]): string | null {
  if (!offers.length) return null;
  const accepted = offers.find((o) => o.status === "ACCEPTED");
  if (accepted) return "ACCEPTED";
  const issued = offers.find((o) => o.status === "ISSUED");
  if (issued) return "ISSUED";
  return offers[0]?.status ?? null;
}

export function businessJourneySnapshotFromPanels(input: {
  application: Pick<AdmissionApplicationDetail, "status">;
  documentCompleteness: AdmissionDocumentCompleteness;
  eligibilityDetail: Pick<AdmissionEligibilityReviewDetail, "review">;
  assessmentPanel: AdmissionApplicationAssessmentPanel;
  interviewPanel: AdmissionApplicationInterviewPanel;
  selectionPanel: Pick<AdmissionApplicationSelectionPanel, "decision">;
  offerPanel: AdmissionApplicationOfferPanel;
  confirmationPanel: AdmissionApplicationConfirmationPanel;
  handoverPanel: AdmissionApplicationHandoverPanel;
  counsellorDiscussionStatus?: CounsellorDiscussionStatus | null;
  feeDiscussionStatus?: FeeDiscussionStatus | null;
  hasPublishedMetTests?: boolean;
  metAttempts?: R1MetAttemptInput[];
  r1Decision?: R1DecisionValue | null;
  r1WaiverReason?: string | null;
  stageWaivers?: readonly AdmissionBusinessRoundId[];
}): BusinessJourneySnapshot {
  const assessment = deriveAssessmentState(input.assessmentPanel, {
    hasPublishedMetTests: input.hasPublishedMetTests,
    metAttempts: input.metAttempts,
    r1Decision: input.r1Decision,
    r1WaiverReason: input.r1WaiverReason,
  });
  const interview = deriveInterviewState(input.interviewPanel);
  return {
    applicationStatus: input.application.status,
    documentsState: input.documentCompleteness.state,
    documentsSummary: input.documentCompleteness.summary,
    eligibilityStatus: input.eligibilityDetail.review?.status ?? null,
    assessmentState: assessment.state,
    assessmentDetail: assessment.detail,
    interviewState: interview.state,
    interviewDetail: interview.detail,
    counsellorDiscussionStatus: input.counsellorDiscussionStatus ?? null,
    selectionDecision: input.selectionPanel.decision?.decision ?? null,
    feeDiscussionStatus: input.feeDiscussionStatus ?? null,
    offerStatus: bestOfferStatus(input.offerPanel.offers),
    confirmationStatus: input.confirmationPanel.confirmation?.status ?? null,
    handoverStatus: input.handoverPanel.handover?.status ?? null,
    stageWaivers: input.stageWaivers,
  };
}

export function deriveBusinessJourney(snapshot: BusinessJourneySnapshot): BusinessJourneyResult {
  const cancelled = snapshot.applicationStatus === "CANCELLED";
  const counsellingCompleted = snapshot.counsellorDiscussionStatus === "COMPLETED";
  const feesCompleted = snapshot.feeDiscussionStatus === "COMPLETED";
  const selectionDecision = snapshot.selectionDecision;
  const selectionReadyForFees = selectionDecision === "SELECTED";
  const offerAccepted = snapshot.offerStatus === "ACCEPTED";
  const admissionConfirmed = snapshot.confirmationStatus === "CONFIRMED";
  const handoverCompleted = snapshot.handoverStatus === "COMPLETED";

  const applicationRound =
    cancelled
      ? round("APPLICATION", "blocked", "Cancelled")
      : snapshot.applicationStatus === "DRAFT"
        ? round("APPLICATION", "current", "Not submitted")
        : round("APPLICATION", "completed", snapshot.applicationStatus);

  // Documents are optional and non-blocking in the approved admission journey.
  // Eligibility is auto-established on submission while preserving authorized NOT_ELIGIBLE exceptions.
  const eligibilityOk =
    snapshot.eligibilityStatus === "ELIGIBLE" ||
    snapshot.eligibilityStatus === "CONDITIONALLY_ELIGIBLE";
  const eligibilityBlocked = snapshot.eligibilityStatus === "NOT_ELIGIBLE";

  let preScreening: LifecycleStage;
  if (eligibilityOk) {
    preScreening = round(
      "PRE_SCREENING",
      "completed",
      snapshot.documentsSummary
        ? `Eligible · Docs (optional): ${snapshot.documentsSummary}`
        : "Eligible",
    );
  } else if (eligibilityBlocked) {
    preScreening = round("PRE_SCREENING", "blocked", "Eligibility not eligible");
  } else {
    preScreening = round(
      "PRE_SCREENING",
      "pending",
      snapshot.eligibilityStatus ? `Eligibility: ${snapshot.eligibilityStatus}` : "Eligibility pending",
    );
  }

  const met =
    snapshot.assessmentState === "not_required"
      ? round("ROUND_1_MET", "not_required", snapshot.assessmentDetail)
      : round("ROUND_1_MET", snapshot.assessmentState, snapshot.assessmentDetail);

  const interview =
    snapshot.interviewState === "not_required"
      ? round("ROUND_2_INTERVIEW", "not_required", snapshot.interviewDetail)
      : round("ROUND_2_INTERVIEW", snapshot.interviewState, snapshot.interviewDetail);

  const counselling = !counsellingCompleted
    ? round(
        "ROUND_3_COUNSELLING",
        snapshot.counsellorDiscussionStatus === "DRAFT" ? "pending" : "pending",
        snapshot.counsellorDiscussionStatus === "DRAFT" ? "Draft" : undefined,
      )
    : selectionReadyForFees
      ? round("ROUND_3_COUNSELLING", "completed")
      : selectionDecision === "REJECTED"
        ? round("ROUND_3_COUNSELLING", "blocked", "Selection REJECTED")
        : selectionDecision === "HOLD" || selectionDecision === "WAITLISTED"
          ? round("ROUND_3_COUNSELLING", "blocked", `Selection ${selectionDecision}`)
          : round("ROUND_3_COUNSELLING", "blocked", "Awaiting selection decision");

  let fees: LifecycleStage;
  if (!selectionReadyForFees) {
    // Selection is an internal gate — do not open R4 until SELECTED.
    fees = round(
      "ROUND_4_FEES",
      "pending",
      counsellingCompleted
        ? selectionDecision === "REJECTED"
          ? "Blocked by selection REJECTED"
          : selectionDecision
            ? `Requires SELECTED (currently ${selectionDecision})`
            : "Requires SELECTED"
        : undefined,
    );
  } else if (feesCompleted && !offerAccepted) {
    // Offer is an internal gate — do not open R5 until offer accepted.
    const offerStopped =
      snapshot.offerStatus === "DECLINED" ||
      snapshot.offerStatus === "WITHDRAWN" ||
      snapshot.offerStatus === "EXPIRED";
    fees = round(
      "ROUND_4_FEES",
      "blocked",
      offerStopped
        ? `Offer ${snapshot.offerStatus}`
        : snapshot.offerStatus
          ? `Fee agreed — awaiting offer acceptance (${snapshot.offerStatus})`
          : "Fee agreed — awaiting formal offer",
    );
  } else if (feesCompleted) {
    fees = round("ROUND_4_FEES", "completed");
  } else {
    fees = round(
      "ROUND_4_FEES",
      "pending",
      snapshot.feeDiscussionStatus === "DRAFT" ? "Draft" : undefined,
    );
  }

  let confirmationRound: LifecycleStage;
  if (snapshot.confirmationStatus === "CANCELLED") {
    confirmationRound = round("ROUND_5_CONFIRMATION", "blocked", "Cancelled");
  } else if (admissionConfirmed) {
    confirmationRound = round("ROUND_5_CONFIRMATION", "completed");
  } else if (offerAccepted) {
    confirmationRound = round("ROUND_5_CONFIRMATION", "pending");
  } else {
    // Not opened until offer accepted (internal gate).
    confirmationRound = round(
      "ROUND_5_CONFIRMATION",
      "pending",
      feesCompleted
        ? snapshot.offerStatus
          ? `Requires accepted offer (currently ${snapshot.offerStatus})`
          : "Requires accepted offer"
        : undefined,
    );
  }

  const confirmed = admissionConfirmed
    ? round("CONFIRMED", "completed")
    : round("CONFIRMED", "pending");

  let handover: LifecycleStage;
  if (handoverCompleted) {
    handover = round("HANDOVER", "completed");
  } else if (
    snapshot.handoverStatus === "FAILED" ||
    snapshot.handoverStatus === "NEEDS_RETRY" ||
    snapshot.handoverStatus === "NEEDS_REVIEW"
  ) {
    handover = round("HANDOVER", "blocked", snapshot.handoverStatus);
  } else if (snapshot.handoverStatus) {
    handover = round("HANDOVER", "pending", snapshot.handoverStatus);
  } else {
    handover = round("HANDOVER", "pending");
  }

  const interviewStage = waiveProcessStage(
    interview,
    "ROUND_2_INTERVIEW",
    snapshot.stageWaivers,
    true,
  );
  const counsellingStage = waiveProcessStage(
    counselling,
    "ROUND_3_COUNSELLING",
    snapshot.stageWaivers,
    true,
  );
  const feesStage = waiveProcessStage(
    fees,
    "ROUND_4_FEES",
    snapshot.stageWaivers,
    selectionReadyForFees,
  );

  let rounds: LifecycleStage[] = [
    applicationRound,
    preScreening,
    met,
    interviewStage,
    counsellingStage,
    feesStage,
    confirmationRound,
    confirmed,
    handover,
  ];

  if (cancelled) {
    rounds = rounds.map((stage, index) =>
      index === 0 ? stage : stage.state === "completed" ? stage : { ...stage, state: "pending" as const },
    );
  } else if (snapshot.applicationStatus === "DRAFT") {
    rounds = rounds.map((stage, index) =>
      index === 0 ? stage : { ...stage, state: "pending" as const },
    );
  } else {
    rounds = markCurrent(rounds);
  }

  const currentRound = currentStageFromStages(rounds);

  let nextAction: ApplicationNextAction;
  if (cancelled) {
    nextAction = { label: "Application cancelled", tabId: "overview", tone: "neutral" };
  } else if (counsellingCompleted && !selectionReadyForFees && selectionDecision !== "REJECTED") {
    nextAction = {
      label: "Record selection decision",
      tabId: "selection",
      tone: selectionDecision === "WAITLISTED" || selectionDecision === "HOLD" ? "warning" : "info",
    };
  } else if (feesCompleted && !offerAccepted && snapshot.offerStatus !== "DECLINED") {
    nextAction = {
      label: snapshot.offerStatus === "ISSUED" ? "Secure offer acceptance" : "Progress formal offer",
      tabId: "offer",
      tone: "info",
    };
  } else if (
    currentRound?.id === "PRE_SCREENING" &&
    snapshot.documentsState === "COMPLETE" &&
    !eligibilityOk &&
    !eligibilityBlocked
  ) {
    nextAction = {
      label: "Complete eligibility review",
      tabId: "eligibility",
      tone: "info",
    };
  } else if (currentRound?.id === "ROUND_1_MET" && currentRound.detail === R1_CONFIRM_DETAIL) {
    nextAction = { label: R1_NEXT_COMPLETE, tabId: "assessment", tone: "info" };
  } else if (
    currentRound?.id === "ROUND_1_MET" &&
    currentRound.detail === R1_REMAINING_ASSESSMENTS_DETAIL
  ) {
    nextAction = {
      label: R1_NEXT_REMAINING_ASSESSMENTS,
      tabId: "assessment",
      tone: "warning",
    };
  } else if (currentRound?.id === "ROUND_1_MET" && currentRound.detail === R1_REVIEW_DETAIL) {
    nextAction = { label: R1_NEXT_PENDING_REVIEW, tabId: "assessment", tone: "warning" };
  } else if (
    currentRound?.id === "ROUND_1_MET" &&
    (currentRound.detail === R1_SCHEDULED_DETAIL || currentRound.detail === R1_IN_PROGRESS_DETAIL)
  ) {
    nextAction = { label: R1_NEXT_AWAITING_MET, tabId: "assessment", tone: "info" };
  } else if (currentRound?.id === "ROUND_1_MET" && currentRound.detail === R1_MET_FAILED_DETAIL) {
    nextAction = { label: R1_NEXT_MET_FAILED, tabId: "assessment", tone: "danger" };
  } else if (currentRound?.id === "ROUND_1_MET" && currentRound.detail === R1_FAILED_DETAIL) {
    nextAction = { label: R1_NEXT_ASSESSMENT_FAILED, tabId: "assessment", tone: "danger" };
  } else if (currentRound) {
    const id = currentRound.id as AdmissionBusinessRoundId;
    const tone =
      currentRound.state === "blocked"
        ? "danger"
        : currentRound.state === "current"
          ? "info"
          : "warning";
    nextAction = {
      label:
        currentRound.state === "blocked"
          ? `Resolve: ${currentRound.label}${currentRound.detail ? ` — ${currentRound.detail}` : ""}`
          : (NEXT_LABEL[id] ?? `Continue: ${currentRound.label}`),
      tabId: ROUND_TAB[id] ?? "overview",
      tone,
    };
  } else {
    nextAction = { label: "Completed", tabId: "handover", tone: "success" };
  }

  return {
    rounds,
    currentRound,
    nextAction,
    internalGates: {
      selectionDecision,
      selectionReadyForFees,
      offerStatus: snapshot.offerStatus,
      offerAccepted,
      counsellingCompleted,
      feesCompleted,
      admissionConfirmed,
      handoverCompleted,
    },
  };
}

export function businessRoundPresentation(snapshot: BusinessJourneySnapshot): {
  currentStage: string;
  nextAction: string;
  roundId: AdmissionBusinessRoundId | null;
  roundStatus: string;
} {
  if (snapshot.applicationStatus === "CANCELLED") {
    return {
      currentStage: "Cancelled",
      nextAction: "—",
      roundId: null,
      roundStatus: "Cancelled",
    };
  }
  const journey = deriveBusinessJourney(snapshot);
  const current = journey.currentRound;
  return {
    currentStage: current?.label ?? "—",
    nextAction: journey.nextAction.label,
    roundId: (current?.id as AdmissionBusinessRoundId | undefined) ?? null,
    roundStatus: businessRoundStatusLabel(snapshot),
  };
}

/** Current college-facing round id (null when cancelled / empty). */
export function getCurrentBusinessRound(
  snapshot: BusinessJourneySnapshot,
): AdmissionBusinessRoundId | null {
  return businessRoundPresentation(snapshot).roundId;
}

/**
 * Reached-stage rule for funnel analytics.
 *
 * A student has REACHED a round when the derived journey shows that round as
 * completed, current, or blocked — or when a later round is already
 * completed/current/blocked (progression continued past it).
 *
 * `not_required` alone does NOT mean reached. An optional/skipped round counts
 * as reached only once journey progression has actually reached or passed that
 * point (a later stage is completed/current/blocked).
 *
 * Cancelled / draft applications only "reach" APPLICATION.
 * Rejected-before / never-progressed pending rounds are NOT reached.
 */
export function hasReachedBusinessRound(
  snapshot: BusinessJourneySnapshot,
  roundId: AdmissionBusinessRoundId,
): boolean {
  if (snapshot.applicationStatus === "DRAFT") {
    return roundId === "APPLICATION";
  }
  if (snapshot.applicationStatus === "CANCELLED") {
    return roundId === "APPLICATION";
  }

  const { rounds } = deriveBusinessJourney(snapshot);
  const index = rounds.findIndex((r) => r.id === roundId);
  if (index < 0) return false;
  const target = rounds[index]!;
  if (target.state === "completed" || target.state === "current" || target.state === "blocked") {
    return true;
  }
  // pending / not_required: reached only if progression has moved past this round
  return rounds
    .slice(index + 1)
    .some((r) => r.state === "completed" || r.state === "current" || r.state === "blocked");
}

/**
 * Current-workload queue membership: the application's current business round
 * equals the queue round and still needs operator work (not completed terminal).
 */
export function isBusinessQueuePending(
  snapshot: BusinessJourneySnapshot,
  roundId: AdmissionBusinessRoundId,
): boolean {
  if (snapshot.applicationStatus === "CANCELLED") return false;
  // Completed round work that is waiting on an internal gate is not queue work.
  if (roundId === "ROUND_3_COUNSELLING" && snapshot.counsellorDiscussionStatus === "COMPLETED") {
    return false;
  }
  if (roundId === "ROUND_4_FEES" && snapshot.feeDiscussionStatus === "COMPLETED") {
    return false;
  }
  const journey = deriveBusinessJourney(snapshot);
  const current = journey.currentRound;
  if (!current || current.id !== roundId) return false;
  if (current.state === "completed" || current.state === "not_required") return false;
  return true;
}

export function businessRoundStatusLabel(snapshot: BusinessJourneySnapshot): string {
  if (snapshot.applicationStatus === "CANCELLED") return "Cancelled";
  if (snapshot.applicationStatus === "DRAFT") return "Not submitted";
  const journey = deriveBusinessJourney(snapshot);
  const current = journey.currentRound;
  if (!current) return "Completed";
  if (current.state === "blocked") {
    if (snapshot.selectionDecision === "REJECTED") return "Rejected";
    if (snapshot.selectionDecision === "HOLD" || snapshot.selectionDecision === "WAITLISTED") {
      return snapshot.selectionDecision === "HOLD" ? "Hold" : "Waitlisted";
    }
    if (snapshot.eligibilityStatus === "NOT_ELIGIBLE") return "Not eligible";
    if (snapshot.assessmentState === "blocked") return "Failed";
    if (snapshot.offerStatus === "DECLINED" || snapshot.offerStatus === "WITHDRAWN") {
      return "Declined";
    }
    return "Blocked";
  }
  if (current.state === "not_required") return "Not required";
  if (current.state === "completed") return "Completed";
  if (current.detail?.toLowerCase().includes("scheduled")) return "Scheduled";
  if (current.detail?.toLowerCase().includes("draft")) return "In progress";
  if (current.detail?.toLowerCase().includes("progress")) return "In progress";
  return "Pending";
}

/** Filter values for Applications Round Status (mapped from authoritative stage state). */
export const BUSINESS_ROUND_STATUS_FILTERS = [
  "Pending",
  "Scheduled",
  "In progress",
  "Completed",
  "Hold",
  "Waitlisted",
  "Rejected",
  "Cancelled",
  "Not required",
  "Not eligible",
  "Failed",
  "Declined",
  "Blocked",
] as const;

export type BusinessRoundStatusFilter = (typeof BUSINESS_ROUND_STATUS_FILTERS)[number];

/** Funnel stages shown on college dashboard / Applications (reached-stage counts). */
export const BUSINESS_FUNNEL_STAGE_ORDER = [
  { key: "applications" as const, label: "Applications", roundId: null },
  { key: "ROUND_1_MET" as const, label: "R1 MET", roundId: "ROUND_1_MET" as const },
  {
    key: "ROUND_2_INTERVIEW" as const,
    label: "R2 Personal Interview",
    roundId: "ROUND_2_INTERVIEW" as const,
  },
  {
    key: "ROUND_3_COUNSELLING" as const,
    label: "R3 Counselling",
    roundId: "ROUND_3_COUNSELLING" as const,
  },
  { key: "ROUND_4_FEES" as const, label: "R4 Fee Discussion", roundId: "ROUND_4_FEES" as const },
  {
    key: "ROUND_5_CONFIRMATION" as const,
    label: "R5 Confirmation",
    roundId: "ROUND_5_CONFIRMATION" as const,
  },
  { key: "CONFIRMED" as const, label: "Confirmed", roundId: "CONFIRMED" as const },
];

export type BusinessFunnelStageKey = (typeof BUSINESS_FUNNEL_STAGE_ORDER)[number]["key"];

export type BusinessFunnelCounts = Record<BusinessFunnelStageKey, number>;

export type BusinessFunnelStage = {
  key: BusinessFunnelStageKey;
  label: string;
  count: number;
  conversionFromPrevious: number | null;
  conversionFromFirst: number | null;
  /** previousReached − thisReached (null for Applications root). */
  dropOffFromPrevious: number | null;
  href: string;
};

export type AdmissionsPopulationScope = {
  cycleId?: string;
  programmeId?: string;
  intakeId?: string;
  offeringId?: string;
  /** Application awarding university. "NONE" means the column is null. */
  awardingUniversityId?: string;
};

export type SeatCapacityHealth = {
  mode: "single" | "aggregated" | "unavailable";
  seatCapacity: number | null;
  confirmed: number;
  remaining: number | null;
  fillRatePercent: number | null;
  overCapacity: boolean;
  label: string;
};

/** Submitted/non-cancelled applications still in the journey (not confirmed/handover/stopped). */
export function isActiveInJourney(snapshot: BusinessJourneySnapshot): boolean {
  if (snapshot.applicationStatus === "DRAFT" || snapshot.applicationStatus === "CANCELLED") {
    return false;
  }
  if (
    snapshot.confirmationStatus === "CONFIRMED" ||
    snapshot.handoverStatus === "COMPLETED"
  ) {
    return false;
  }
  const current = getCurrentBusinessRound(snapshot);
  if (current === "CONFIRMED" || current === "HANDOVER") return false;
  const status = businessRoundStatusLabel(snapshot);
  if (
    status === "Rejected" ||
    status === "Cancelled" ||
    status === "Not eligible" ||
    status === "Failed" ||
    status === "Declined"
  ) {
    return false;
  }
  return true;
}

export function computeSeatCapacityHealth(input: {
  capacities: Array<number | null | undefined>;
  confirmed: number;
}): SeatCapacityHealth {
  const confirmed = Math.max(0, Math.floor(input.confirmed));
  const numeric = input.capacities
    .map((value) => (value == null ? null : Number(value)))
    .filter((value): value is number => value != null && Number.isFinite(value) && value >= 0);

  if (numeric.length === 0) {
    return {
      mode: "unavailable",
      seatCapacity: null,
      confirmed,
      remaining: null,
      fillRatePercent: null,
      overCapacity: false,
      label: "Capacity not set",
    };
  }

  if (input.capacities.length > 1 && numeric.length !== input.capacities.length) {
    return {
      mode: "unavailable",
      seatCapacity: null,
      confirmed,
      remaining: null,
      fillRatePercent: null,
      overCapacity: false,
      label: "Multiple offerings",
    };
  }

  const seatCapacity = numeric.reduce((sum, value) => sum + value, 0);
  const remaining = seatCapacity - confirmed;
  const overCapacity = remaining < 0;
  const fillRatePercent =
    seatCapacity === 0 ? null : Math.round((confirmed / seatCapacity) * 1000) / 10;

  return {
    mode: input.capacities.length === 1 ? "single" : "aggregated",
    seatCapacity,
    confirmed,
    remaining: Math.max(0, remaining),
    fillRatePercent,
    overCapacity,
    label: input.capacities.length === 1 ? "Seat capacity" : "Combined seat capacity",
  };
}

export function appendScopeToHref(
  baseHref: string,
  scope?: AdmissionsPopulationScope | null,
): string {
  if (!scope) return baseHref;
  const url = new URL(baseHref, "https://issm.local");
  if (scope.cycleId) url.searchParams.set("cycleId", scope.cycleId);
  if (scope.programmeId) url.searchParams.set("programmeId", scope.programmeId);
  if (scope.intakeId) url.searchParams.set("intakeId", scope.intakeId);
  if (scope.offeringId) url.searchParams.set("offeringId", scope.offeringId);
  if (scope.awardingUniversityId) {
    url.searchParams.set("awardingUniversityId", scope.awardingUniversityId);
  }
  return `${url.pathname}${url.search}`;
}

/** Process-queue rounds (current workload, not reached-stage). */
export const BUSINESS_QUEUE_STAGE_ORDER = [
  {
    key: "PRE_SCREENING" as const,
    label: "Pre-Screening Pending",
    roundId: "PRE_SCREENING" as const,
  },
  { key: "ROUND_1_MET" as const, label: "MET Pending", roundId: "ROUND_1_MET" as const },
  {
    key: "ROUND_2_INTERVIEW" as const,
    label: "Personal Interviews Pending",
    roundId: "ROUND_2_INTERVIEW" as const,
  },
  {
    key: "ROUND_3_COUNSELLING" as const,
    label: "Counsellor Discussions Pending",
    roundId: "ROUND_3_COUNSELLING" as const,
  },
  {
    key: "ROUND_4_FEES" as const,
    label: "Fee Discussions Pending",
    roundId: "ROUND_4_FEES" as const,
  },
  {
    key: "ROUND_5_CONFIRMATION" as const,
    label: "Confirmation Pending",
    roundId: "ROUND_5_CONFIRMATION" as const,
  },
  { key: "HANDOVER" as const, label: "Handover Pending", roundId: "HANDOVER" as const },
];

export type BusinessQueueStageKey = (typeof BUSINESS_QUEUE_STAGE_ORDER)[number]["key"];

export function applicationsHrefForBusinessRound(
  roundId: AdmissionBusinessRoundId | "ALL" = "ALL",
  scope?: AdmissionsPopulationScope | null,
): string {
  if (roundId === "ALL") return appendScopeToHref("/admissions/applications", scope);
  return appendScopeToHref(
    `/admissions/applications?businessRound=${encodeURIComponent(roundId)}`,
    scope,
  );
}

/** Reached-stage funnel drill-down (distinct from current-round businessRound). */
export function applicationsHrefForReachedRound(
  roundId: AdmissionBusinessRoundId,
  scope?: AdmissionsPopulationScope | null,
): string {
  return appendScopeToHref(
    `/admissions/applications?reachedRound=${encodeURIComponent(roundId)}`,
    scope,
  );
}

function toConversionPercent(numerator: number, denominator: number | null | undefined): number | null {
  if (denominator === null || denominator === undefined) return null;
  if (!Number.isFinite(denominator) || denominator === 0) return null;
  if (!Number.isFinite(numerator)) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function buildBusinessFunnelStages(
  counts: BusinessFunnelCounts,
  scope?: AdmissionsPopulationScope | null,
): BusinessFunnelStage[] {
  return BUSINESS_FUNNEL_STAGE_ORDER.map((stage, index) => {
    const count = counts[stage.key] ?? 0;
    const previousKey =
      index === 0 ? null : BUSINESS_FUNNEL_STAGE_ORDER[index - 1]!.key;
    const previousCount = previousKey ? counts[previousKey] : null;
    const firstCount = counts.applications;
    const dropOffFromPrevious =
      previousCount == null ? null : Math.max(0, previousCount - count);
    return {
      key: stage.key,
      label: stage.label,
      count,
      conversionFromPrevious:
        index === 0 ? null : toConversionPercent(count, previousCount),
      conversionFromFirst:
        stage.key === "applications" ? null : toConversionPercent(count, firstCount),
      dropOffFromPrevious,
      href: stage.roundId
        ? applicationsHrefForReachedRound(stage.roundId, scope)
        : appendScopeToHref("/admissions/applications", scope),
    };
  });
}

export function countBusinessFunnelFromSnapshots(
  snapshots: Iterable<BusinessJourneySnapshot>,
): BusinessFunnelCounts {
  const counts: BusinessFunnelCounts = {
    applications: 0,
    ROUND_1_MET: 0,
    ROUND_2_INTERVIEW: 0,
    ROUND_3_COUNSELLING: 0,
    ROUND_4_FEES: 0,
    ROUND_5_CONFIRMATION: 0,
    CONFIRMED: 0,
  };
  for (const snap of snapshots) {
    if (snap.applicationStatus === "CANCELLED" || snap.applicationStatus === "DRAFT") continue;
    counts.applications += 1;
    for (const stage of BUSINESS_FUNNEL_STAGE_ORDER) {
      if (!stage.roundId) continue;
      if (hasReachedBusinessRound(snap, stage.roundId)) {
        counts[stage.key] += 1;
      }
    }
  }
  return counts;
}

export function countBusinessQueueFromSnapshots(
  snapshots: Iterable<BusinessJourneySnapshot>,
): Record<BusinessQueueStageKey, number> {
  const counts = Object.fromEntries(
    BUSINESS_QUEUE_STAGE_ORDER.map((s) => [s.key, 0]),
  ) as Record<BusinessQueueStageKey, number>;
  for (const snap of snapshots) {
    for (const stage of BUSINESS_QUEUE_STAGE_ORDER) {
      if (isBusinessQueuePending(snap, stage.roundId)) {
        counts[stage.key] += 1;
      }
    }
  }
  return counts;
}

export function countBusinessOverviewFromSnapshots(
  snapshots: Iterable<BusinessJourneySnapshot>,
): {
  applications: number;
  inAdmissionRounds: number;
  activeInJourney: number;
  readyToConfirm: number;
  confirmed: number;
  conversionPercent: number | null;
} {
  let applications = 0;
  let inAdmissionRounds = 0;
  let activeInJourney = 0;
  let readyToConfirm = 0;
  let confirmed = 0;
  const activeRounds = new Set<AdmissionBusinessRoundId>([
    "PRE_SCREENING",
    "ROUND_1_MET",
    "ROUND_2_INTERVIEW",
    "ROUND_3_COUNSELLING",
    "ROUND_4_FEES",
    "ROUND_5_CONFIRMATION",
  ]);
  for (const snap of snapshots) {
    if (snap.applicationStatus === "CANCELLED" || snap.applicationStatus === "DRAFT") continue;
    applications += 1;
    const current = getCurrentBusinessRound(snap);
    if (current && activeRounds.has(current)) inAdmissionRounds += 1;
    if (isActiveInJourney(snap)) activeInJourney += 1;
    if (current === "ROUND_5_CONFIRMATION") readyToConfirm += 1;
    if (snap.confirmationStatus === "CONFIRMED" || current === "CONFIRMED" || current === "HANDOVER") {
      confirmed += 1;
    }
  }
  return {
    applications,
    inAdmissionRounds,
    activeInJourney,
    readyToConfirm,
    confirmed,
    conversionPercent: toConversionPercent(confirmed, applications),
  };
}
