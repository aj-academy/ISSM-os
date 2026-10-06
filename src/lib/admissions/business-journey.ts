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

export type CounsellorDiscussionStatus = "DRAFT" | "COMPLETED";
export type FeeDiscussionStatus = "DRAFT" | "COMPLETED";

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

function markCurrent(stages: LifecycleStage[]): LifecycleStage[] {
  const firstOpen = stages.findIndex(
    (s) => s.state === "pending" || s.state === "current" || s.state === "blocked",
  );
  return stages.map((stage, index) => {
    if (stage.state === "completed" || stage.state === "not_required" || stage.state === "blocked") {
      return stage;
    }
    if (firstOpen === -1) return stage;
    if (index === firstOpen) return { ...stage, state: "current" };
    return { ...stage, state: "pending" };
  });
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

function deriveAssessmentState(panel: AdmissionApplicationAssessmentPanel): {
  state: BusinessJourneySnapshot["assessmentState"];
  detail?: string | null;
} {
  const requiredAssessments = panel.mappings.filter(
    (m) => m.requirement_level === "REQUIRED" && m.status === "ACTIVE",
  );
  const attempts = panel.attempts;
  if (requiredAssessments.length === 0 && attempts.length === 0) {
    return { state: "not_required", detail: "Not required" };
  }
  const passedRequired = requiredAssessments.every((mapping) =>
    attempts.some(
      (attempt) =>
        attempt.program_assessment_id === mapping.id && attempt.result === "PASS",
    ),
  );
  const anyFail = attempts.some((attempt) => attempt.result === "FAIL");
  if (passedRequired && requiredAssessments.length > 0) return { state: "completed" };
  if (anyFail) return { state: "blocked", detail: "Failed attempt" };
  if (attempts.length > 0) return { state: "pending", detail: "In progress" };
  return { state: "pending" };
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
}): BusinessJourneySnapshot {
  const assessment = deriveAssessmentState(input.assessmentPanel);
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

  const docsComplete = snapshot.documentsState === "COMPLETE";
  const eligibilityOk =
    snapshot.eligibilityStatus === "ELIGIBLE" ||
    snapshot.eligibilityStatus === "CONDITIONALLY_ELIGIBLE";
  const eligibilityBlocked = snapshot.eligibilityStatus === "NOT_ELIGIBLE";
  const docsBlocked = snapshot.documentsState === "ACTION_REQUIRED";

  let preScreening: LifecycleStage;
  if (docsComplete && eligibilityOk) {
    preScreening = round("PRE_SCREENING", "completed", "Documents & eligibility complete");
  } else if (docsBlocked || eligibilityBlocked) {
    preScreening = round(
      "PRE_SCREENING",
      "blocked",
      eligibilityBlocked
        ? "Eligibility not eligible"
        : (snapshot.documentsSummary ?? "Documents action required"),
    );
  } else {
    preScreening = round(
      "PRE_SCREENING",
      "pending",
      snapshot.documentsSummary ??
        (snapshot.eligibilityStatus ? `Eligibility: ${snapshot.eligibilityStatus}` : "Incomplete"),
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

  const counselling = counsellingCompleted
    ? round("ROUND_3_COUNSELLING", "completed")
    : round(
        "ROUND_3_COUNSELLING",
        snapshot.counsellorDiscussionStatus === "DRAFT" ? "pending" : "pending",
        snapshot.counsellorDiscussionStatus === "DRAFT" ? "Draft" : undefined,
      );

  let fees: LifecycleStage;
  if (!selectionReadyForFees && counsellingCompleted) {
    if (selectionDecision === "REJECTED") {
      fees = round("ROUND_4_FEES", "blocked", "Selection REJECTED");
    } else {
      fees = round(
        "ROUND_4_FEES",
        "pending",
        selectionDecision ? `Awaiting SELECTED (currently ${selectionDecision})` : "Awaiting selection",
      );
    }
  } else if (feesCompleted) {
    fees = round("ROUND_4_FEES", "completed");
  } else if (selectionReadyForFees) {
    fees = round(
      "ROUND_4_FEES",
      "pending",
      snapshot.feeDiscussionStatus === "DRAFT" ? "Draft" : undefined,
    );
  } else {
    fees = round("ROUND_4_FEES", "pending");
  }

  let confirmationRound: LifecycleStage;
  if (snapshot.confirmationStatus === "CANCELLED") {
    confirmationRound = round("ROUND_5_CONFIRMATION", "blocked", "Cancelled");
  } else if (admissionConfirmed) {
    confirmationRound = round("ROUND_5_CONFIRMATION", "completed");
  } else if (!offerAccepted && feesCompleted) {
    confirmationRound = round(
      "ROUND_5_CONFIRMATION",
      "pending",
      snapshot.offerStatus ? `Awaiting offer acceptance (${snapshot.offerStatus})` : "Awaiting accepted offer",
    );
  } else if (offerAccepted) {
    confirmationRound = round("ROUND_5_CONFIRMATION", "pending");
  } else {
    confirmationRound = round("ROUND_5_CONFIRMATION", "pending");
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

  let rounds: LifecycleStage[] = [
    applicationRound,
    preScreening,
    met,
    interview,
    counselling,
    fees,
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
} {
  if (snapshot.applicationStatus === "CANCELLED") {
    return { currentStage: "Cancelled", nextAction: "—", roundId: null };
  }
  const journey = deriveBusinessJourney(snapshot);
  const current = journey.currentRound;
  return {
    currentStage: current?.label ?? "—",
    nextAction: journey.nextAction.label,
    roundId: (current?.id as AdmissionBusinessRoundId | undefined) ?? null,
  };
}
