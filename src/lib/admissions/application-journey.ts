/**
 * Pure derived Application Journey — no fake application.status values.
 * Stages come from satellite tables / completeness only.
 */

import {
  blockersFromStages,
  currentStageFromStages,
  nextActionFromStages,
} from "@/lib/admissions/application-next-action";
import {
  businessJourneySnapshotFromPanels,
  deriveBusinessJourney,
  type AdmissionBusinessRoundId,
  type BusinessJourneyResult,
  type CounsellorDiscussionStatus,
  type FeeDiscussionStatus,
} from "@/lib/admissions/business-journey";
import type { R1DecisionValue, R1MetAttemptInput } from "@/lib/admissions/r1-progression";
import { deriveApplicationLifecycleStages } from "@/lib/admissions/lifecycle-stages";
import type { LifecycleStage } from "@/components/admissions/ui/lifecycle-stepper";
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

export const ADMISSION_JOURNEY_STAGES = [
  "APPLICATION",
  "DOCUMENTS",
  "ELIGIBILITY",
  "ASSESSMENT_MET",
  "INTERVIEW",
  "SELECTION",
  "OFFER",
  "CONFIRMATION",
  "HANDOVER",
] as const;
export type AdmissionJourneyStageId = (typeof ADMISSION_JOURNEY_STAGES)[number];

export type AdmissionJourneyBlocker = {
  type: string;
  stage: AdmissionJourneyStageId;
  reason: string;
  documentType?: string;
};

export type AdmissionApplicationJourney = {
  applicationStatus: AdmissionApplicationStatus;
  currentStage: AdmissionJourneyStageId | null;
  completedStages: AdmissionJourneyStageId[];
  pendingStages: AdmissionJourneyStageId[];
  blockers: AdmissionJourneyBlocker[];
  nextAction: string;
  offerAccepted: boolean;
  admissionConfirmed: boolean;
  linkedRecords: {
    applicationId: string;
    applicantId: string;
    selectionDecision: string | null;
    acceptedOfferId: string | null;
    confirmationId: string | null;
    handoverId: string | null;
    handoverStatus: string | null;
  };
  /** Authoritative internal lifecycle stages (unchanged). */
  stages: LifecycleStage[];
  /** College-facing business-round projection. */
  businessJourney: BusinessJourneyResult;
};

const STAGE_MAP: Record<string, AdmissionJourneyStageId> = {
  application: "APPLICATION",
  documents: "DOCUMENTS",
  eligibility: "ELIGIBILITY",
  assessment: "ASSESSMENT_MET",
  interview: "INTERVIEW",
  selection: "SELECTION",
  offer: "OFFER",
  confirmation: "CONFIRMATION",
  handover: "HANDOVER",
};

export function buildApplicationJourney(input: {
  application: AdmissionApplicationDetail;
  documentCompleteness: AdmissionDocumentCompleteness;
  eligibilityDetail: AdmissionEligibilityReviewDetail;
  assessmentPanel: AdmissionApplicationAssessmentPanel;
  interviewPanel: AdmissionApplicationInterviewPanel;
  selectionPanel: AdmissionApplicationSelectionPanel;
  offerPanel: AdmissionApplicationOfferPanel;
  confirmationPanel: AdmissionApplicationConfirmationPanel;
  handoverPanel: AdmissionApplicationHandoverPanel;
  counsellorDiscussionStatus?: CounsellorDiscussionStatus | null;
  feeDiscussionStatus?: FeeDiscussionStatus | null;
  metAttempts?: R1MetAttemptInput[];
  r1Decision?: R1DecisionValue | null;
  stageWaivers?: readonly AdmissionBusinessRoundId[];
}): AdmissionApplicationJourney {
  const stages = deriveApplicationLifecycleStages(input);
  const current = currentStageFromStages(stages);
  const next = nextActionFromStages(stages);
  const businessJourney = deriveBusinessJourney(
    businessJourneySnapshotFromPanels({
      application: input.application,
      documentCompleteness: input.documentCompleteness,
      eligibilityDetail: input.eligibilityDetail,
      assessmentPanel: input.assessmentPanel,
      interviewPanel: input.interviewPanel,
      selectionPanel: input.selectionPanel,
      offerPanel: input.offerPanel,
      confirmationPanel: input.confirmationPanel,
      handoverPanel: input.handoverPanel,
      counsellorDiscussionStatus: input.counsellorDiscussionStatus ?? null,
      feeDiscussionStatus: input.feeDiscussionStatus ?? null,
      metAttempts: input.metAttempts,
      r1Decision: input.r1Decision,
      stageWaivers: input.stageWaivers,
    }),
  );
  const completedStages = stages
    .filter((s) => s.state === "completed")
    .map((s) => STAGE_MAP[s.id])
    .filter(Boolean) as AdmissionJourneyStageId[];
  const pendingStages = stages
    .filter((s) => s.state === "pending" || s.state === "current")
    .map((s) => STAGE_MAP[s.id])
    .filter(Boolean) as AdmissionJourneyStageId[];

  const blockers: AdmissionJourneyBlocker[] = stages
    .filter((s) => s.state === "blocked")
    .map((s) => ({
      type:
        s.id === "documents"
          ? "DOCUMENT_REQUIRED"
          : s.id === "eligibility"
            ? "ELIGIBILITY_BLOCKED"
            : s.id === "assessment"
              ? "ASSESSMENT_BLOCKED"
              : "STAGE_BLOCKED",
      stage: STAGE_MAP[s.id] ?? "APPLICATION",
      reason: s.detail ?? blockersFromStages([s])[0] ?? s.label,
      documentType: s.id === "documents" ? s.detail : undefined,
    }));

  const acceptedOffer = input.offerPanel.offers.find((o) => o.status === "ACCEPTED") ?? null;
  const confirmation = input.confirmationPanel.confirmation;
  const handover = input.handoverPanel.handover;

  return {
    applicationStatus: input.application.status,
    currentStage: current ? (STAGE_MAP[current.id] ?? null) : null,
    completedStages,
    pendingStages,
    blockers,
    nextAction: next.label,
    offerAccepted: Boolean(acceptedOffer),
    admissionConfirmed: confirmation?.status === "CONFIRMED",
    linkedRecords: {
      applicationId: input.application.id,
      applicantId: input.application.applicant_id,
      selectionDecision: input.selectionPanel.decision?.decision ?? null,
      acceptedOfferId: acceptedOffer?.id ?? null,
      confirmationId: confirmation?.id ?? null,
      handoverId: handover?.id ?? null,
      handoverStatus: handover?.status ?? null,
    },
    stages,
    businessJourney,
  };
}
