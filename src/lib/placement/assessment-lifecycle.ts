import { AppError } from "@/lib/errors/app-error";
import {
  PLACEMENT_ASSESSMENT_STATUSES,
  type PlacementAssessmentStatus,
} from "@/types/placement";

export const ALLOWED_ASSESSMENT_TRANSITIONS: Record<
  PlacementAssessmentStatus,
  PlacementAssessmentStatus[]
> = {
  DRAFT: ["SCHEDULED", "CANCELLED"],
  SCHEDULED: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["RESULTS_DRAFT", "CANCELLED"],
  RESULTS_DRAFT: ["RESULTS_PUBLISHED", "CANCELLED"],
  RESULTS_PUBLISHED: [],
  CANCELLED: [],
};

export const ASSESSMENT_AUDIT_ACTION: Record<
  Exclude<PlacementAssessmentStatus, "DRAFT">,
  | "PLACEMENT_ASSESSMENT_SCHEDULED"
  | "PLACEMENT_ASSESSMENT_COMPLETED"
  | "PLACEMENT_ASSESSMENT_RESULTS_DRAFT"
  | "PLACEMENT_ASSESSMENT_RESULTS_PUBLISHED"
  | "PLACEMENT_ASSESSMENT_CANCELLED"
> = {
  SCHEDULED: "PLACEMENT_ASSESSMENT_SCHEDULED",
  COMPLETED: "PLACEMENT_ASSESSMENT_COMPLETED",
  RESULTS_DRAFT: "PLACEMENT_ASSESSMENT_RESULTS_DRAFT",
  RESULTS_PUBLISHED: "PLACEMENT_ASSESSMENT_RESULTS_PUBLISHED",
  CANCELLED: "PLACEMENT_ASSESSMENT_CANCELLED",
};

export function isPlacementAssessmentStatus(value: string): value is PlacementAssessmentStatus {
  return (PLACEMENT_ASSESSMENT_STATUSES as readonly string[]).includes(value);
}

export function canTransitionAssessment(
  from: PlacementAssessmentStatus,
  to: PlacementAssessmentStatus,
) {
  return ALLOWED_ASSESSMENT_TRANSITIONS[from].includes(to);
}

export function assertCanTransitionAssessment(
  from: PlacementAssessmentStatus,
  to: PlacementAssessmentStatus,
) {
  if (!canTransitionAssessment(from, to)) {
    throw new AppError("VALIDATION_ERROR", `Cannot change a ${from} assessment to ${to}.`);
  }
}

export function assertAssessmentDraftEditable(status: PlacementAssessmentStatus) {
  if (status !== "DRAFT") {
    throw new AppError("VALIDATION_ERROR", "Only a DRAFT assessment can be edited.");
  }
}

export function canEnterAssessmentResults(status: PlacementAssessmentStatus) {
  return status === "COMPLETED" || status === "RESULTS_DRAFT";
}

export function assertCanEnterAssessmentResults(status: PlacementAssessmentStatus) {
  if (!canEnterAssessmentResults(status)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Results can only be entered while the assessment is Completed or Results draft.",
    );
  }
}

export function canGenerateAssessmentParticipants(status: PlacementAssessmentStatus) {
  return status === "SCHEDULED" || status === "COMPLETED" || status === "RESULTS_DRAFT";
}

export function assertCanGenerateAssessmentParticipants(status: PlacementAssessmentStatus) {
  if (!canGenerateAssessmentParticipants(status)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Participants can only be generated for Scheduled, Completed, or Results draft assessments.",
    );
  }
}
