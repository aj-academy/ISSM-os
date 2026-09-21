import { AppError } from "@/lib/errors/app-error";
import {
  PLACEMENT_INTERVIEW_SESSION_STATUSES,
  type PlacementInterviewAppointmentStatus,
  type PlacementInterviewMode,
  type PlacementInterviewRecommendation,
  type PlacementInterviewSessionStatus,
  type PlacementSelectionDecisionValue,
  type PlacementSelectionStageStatus,
} from "@/types/placement";

export const ALLOWED_INTERVIEW_SESSION_TRANSITIONS: Record<
  PlacementInterviewSessionStatus,
  PlacementInterviewSessionStatus[]
> = {
  DRAFT: ["SCHEDULED", "CANCELLED"],
  SCHEDULED: ["CANCELLED"],
  CANCELLED: [],
};

export const INTERVIEW_WRITABLE_STAGE_STATUSES: PlacementSelectionStageStatus[] = [
  "OPEN",
  "RESULTS_DRAFT",
];

export const INTERVIEW_SCHEDULABLE_DECISIONS: Array<PlacementSelectionDecisionValue | null> = [
  null,
  "PENDING",
  "ON_HOLD",
];

export const INTERVIEW_BLOCKED_DECISIONS: PlacementSelectionDecisionValue[] = [
  "NOT_PROGRESSED",
  "WITHDRAWN",
  "PROGRESSED",
  "ABSENT",
];

export function isPlacementInterviewSessionStatus(
  value: string,
): value is PlacementInterviewSessionStatus {
  return (PLACEMENT_INTERVIEW_SESSION_STATUSES as readonly string[]).includes(value);
}

export function canTransitionInterviewSession(
  from: PlacementInterviewSessionStatus,
  to: PlacementInterviewSessionStatus,
) {
  return ALLOWED_INTERVIEW_SESSION_TRANSITIONS[from].includes(to);
}

export function assertCanTransitionInterviewSession(
  from: PlacementInterviewSessionStatus,
  to: PlacementInterviewSessionStatus,
) {
  if (!canTransitionInterviewSession(from, to)) {
    throw new AppError("VALIDATION_ERROR", `Cannot change a ${from} interview session to ${to}.`);
  }
}

export function assertInterviewSessionDraftEditable(status: PlacementInterviewSessionStatus) {
  if (status !== "DRAFT") {
    throw new AppError("VALIDATION_ERROR", "Only a DRAFT interview session can be edited.");
  }
}

export function canOperatePlacementInterviews(
  stageStatus: PlacementSelectionStageStatus,
  driveStatus: string,
) {
  if (driveStatus === "CANCELLED" || driveStatus === "COMPLETED") return false;
  return INTERVIEW_WRITABLE_STAGE_STATUSES.includes(stageStatus);
}

export function assertCanOperatePlacementInterviews(
  stageStatus: PlacementSelectionStageStatus,
  driveStatus: string,
) {
  if (!canOperatePlacementInterviews(stageStatus, driveStatus)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Interview operations are only allowed for Open or Results draft stages on an active drive.",
    );
  }
}

export function isInterviewCandidateSchedulable(
  decision: PlacementSelectionDecisionValue | null | undefined,
) {
  if (decision == null) return true;
  return INTERVIEW_SCHEDULABLE_DECISIONS.includes(decision);
}

export function assertInterviewCandidateSchedulable(
  decision: PlacementSelectionDecisionValue | null | undefined,
) {
  if (!isInterviewCandidateSchedulable(decision)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This candidate cannot be scheduled for interview in the current selection state.",
    );
  }
}

export function assertInterviewModeReady(
  mode: PlacementInterviewMode,
  venue: string | null | undefined,
  meetingUrl: string | null | undefined,
  joiningInstructions: string | null | undefined,
) {
  if (mode === "IN_PERSON" && !venue?.trim()) {
    throw new AppError("VALIDATION_ERROR", "Venue is required before scheduling an in-person session.");
  }
  if (mode === "ONLINE" && !meetingUrl?.trim()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Meeting URL is required before scheduling an online session.",
    );
  }
  if (mode === "PHONE" && !joiningInstructions?.trim()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Joining instructions are required before scheduling a phone session.",
    );
  }
}

export function canMarkInterviewAttendance(status: PlacementInterviewAppointmentStatus) {
  return status === "SCHEDULED";
}

export function canCorrectInterviewAttendance(status: PlacementInterviewAppointmentStatus) {
  return status === "COMPLETED" || status === "NO_SHOW";
}

export function assertRecommendationAllowed(
  recommendation: PlacementInterviewRecommendation,
  status: PlacementInterviewAppointmentStatus,
) {
  if (
    (recommendation === "RECOMMEND_PROGRESS" || recommendation === "RECOMMEND_NOT_PROGRESS") &&
    status !== "COMPLETED"
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Progress recommendations can only be recorded for a completed interview.",
    );
  }
}
