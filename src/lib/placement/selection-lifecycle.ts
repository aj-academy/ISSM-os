import { AppError } from "@/lib/errors/app-error";
import {
  PLACEMENT_SELECTION_STAGE_STATUSES,
  type PlacementSelectionStageStatus,
} from "@/types/placement";

export const ALLOWED_SELECTION_STAGE_TRANSITIONS: Record<
  PlacementSelectionStageStatus,
  PlacementSelectionStageStatus[]
> = {
  DRAFT: ["OPEN", "CANCELLED"],
  OPEN: ["RESULTS_DRAFT", "CANCELLED"],
  RESULTS_DRAFT: ["RESULTS_PUBLISHED", "CANCELLED"],
  RESULTS_PUBLISHED: ["CLOSED", "CANCELLED"],
  CLOSED: [],
  CANCELLED: [],
};

export const SELECTION_STAGE_AUDIT_ACTION: Record<
  Exclude<PlacementSelectionStageStatus, "DRAFT">,
  | "PLACEMENT_SELECTION_STAGE_OPENED"
  | "PLACEMENT_SELECTION_STAGE_RESULTS_DRAFT"
  | "PLACEMENT_SELECTION_STAGE_RESULTS_PUBLISHED"
  | "PLACEMENT_SELECTION_STAGE_CLOSED"
  | "PLACEMENT_SELECTION_STAGE_CANCELLED"
> = {
  OPEN: "PLACEMENT_SELECTION_STAGE_OPENED",
  RESULTS_DRAFT: "PLACEMENT_SELECTION_STAGE_RESULTS_DRAFT",
  RESULTS_PUBLISHED: "PLACEMENT_SELECTION_STAGE_RESULTS_PUBLISHED",
  CLOSED: "PLACEMENT_SELECTION_STAGE_CLOSED",
  CANCELLED: "PLACEMENT_SELECTION_STAGE_CANCELLED",
};

export function isPlacementSelectionStageStatus(
  value: string,
): value is PlacementSelectionStageStatus {
  return (PLACEMENT_SELECTION_STAGE_STATUSES as readonly string[]).includes(value);
}

export function canTransitionSelectionStage(
  from: PlacementSelectionStageStatus,
  to: PlacementSelectionStageStatus,
) {
  return ALLOWED_SELECTION_STAGE_TRANSITIONS[from].includes(to);
}

export function assertCanTransitionSelectionStage(
  from: PlacementSelectionStageStatus,
  to: PlacementSelectionStageStatus,
) {
  if (!canTransitionSelectionStage(from, to)) {
    throw new AppError("VALIDATION_ERROR", `Cannot change a ${from} selection stage to ${to}.`);
  }
}

export function assertSelectionStageDraftEditable(status: PlacementSelectionStageStatus) {
  if (status !== "DRAFT") {
    throw new AppError("VALIDATION_ERROR", "Only a DRAFT selection stage can be edited.");
  }
}

export function canEnterSelectionDecisions(status: PlacementSelectionStageStatus) {
  return status === "OPEN" || status === "RESULTS_DRAFT";
}

export function assertCanEnterSelectionDecisions(status: PlacementSelectionStageStatus) {
  if (!canEnterSelectionDecisions(status)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Decisions can only be entered while the stage is Open or Results draft.",
    );
  }
}

export function canGenerateSelectionCandidates(status: PlacementSelectionStageStatus) {
  return status === "OPEN" || status === "RESULTS_DRAFT";
}

export function assertCanGenerateSelectionCandidates(status: PlacementSelectionStageStatus) {
  if (!canGenerateSelectionCandidates(status)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Candidates can only be generated for Open or Results draft stages.",
    );
  }
}
