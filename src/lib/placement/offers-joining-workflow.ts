import {
  isDraftClearedRosterRow,
  rosterRowCategory,
  type PlacementDriveOutcomeRosterRow,
} from "@/types/placement";

export type PlacementWorkflowStepId = "offer" | "letter" | "decision" | "joining";
export type PlacementWorkflowVisual = "completed" | "current" | "upcoming" | "blocked";

export type PlacementWorkflowPermissions = {
  canPublish: boolean;
  canRecordDecision: boolean;
  canFinalizeJoining: boolean;
};

export type PlacementWorkflowStep = {
  id: PlacementWorkflowStepId;
  label: string;
  visual: PlacementWorkflowVisual;
  blockedReason: string | null;
};

const STEP_LABELS: Record<PlacementWorkflowStepId, string> = {
  offer: "Offer Details",
  letter: "Offer Letter",
  decision: "Student Decision",
  joining: "Joining",
};

const ISSUED = new Set(["PUBLISHED", "ACCEPTED", "DECLINED", "WITHDRAWN", "EXPIRED"]);

function lockedReason(row: PlacementDriveOutcomeRosterRow) {
  if (isDraftClearedRosterRow(row)) {
    return "Draft Cleared is view only until Final Selection is published.";
  }
  if (rosterRowCategory(row) === "Not Cleared") {
    return "Student did not clear final selection. No offer actions available.";
  }
  return "No final result yet. No offer actions available.";
}

/** Next action from the stored offer and joining state, not from the open step. */
export function placementNextActionMessage(
  row: PlacementDriveOutcomeRosterRow,
  permissions: PlacementWorkflowPermissions,
) {
  if (!row.is_actionable) {
    if (isDraftClearedRosterRow(row)) return "View only until Final Selection is published.";
    if (rosterRowCategory(row) === "Not Cleared") {
      return "No offer actions. The student did not clear final selection.";
    }
    return "No offer actions until a final result is published.";
  }
  if (!row.offer_id) return "Create an employment offer.";
  if (row.offer_status === "DRAFT") return "Complete the offer details.";
  if (row.offer_status === "READY_TO_PUBLISH") {
    return permissions.canPublish
      ? "Complete the existing issuance action."
      : "Offer is ready. Placement Admin must complete issuance.";
  }
  if (row.offer_status === "PUBLISHED") {
    return permissions.canRecordDecision
      ? "Record the student's response."
      : "Issued offer. Placement Admin records the student's response.";
  }
  if (row.offer_status === "ACCEPTED") {
    if (row.joining_status === "JOINED") return "Placement completed.";
    if (row.joining_status === "NOT_JOINED") return "Joining recorded as not joined.";
    return permissions.canFinalizeJoining || !row.joining_id
      ? "Confirm joining status."
      : "Awaiting joining. Placement Admin confirms the joining status.";
  }
  if (row.offer_status === "DECLINED") return "Student declined the offer.";
  if (row.offer_status === "WITHDRAWN") return "Offer withdrawn.";
  if (row.offer_status === "EXPIRED") return "Offer expired.";
  return "Review the placement record.";
}

export function placementCurrentStage(row: PlacementDriveOutcomeRosterRow) {
  if (!row.is_actionable) {
    return isDraftClearedRosterRow(row) ? "Draft Cleared" : rosterRowCategory(row);
  }
  if (row.joining_status === "JOINED") return "Joined";
  if (row.joining_status === "NOT_JOINED") return "Not Joined";
  if (row.offer_status === "ACCEPTED") return "Joining";
  if (row.offer_status === "DECLINED") return "Declined";
  if (row.offer_status === "WITHDRAWN") return "Withdrawn";
  if (row.offer_status === "EXPIRED") return "Expired";
  if (row.offer_status === "PUBLISHED") return "Student Decision";
  return "Offer Details";
}

export function placementRecommendedStep(row: PlacementDriveOutcomeRosterRow): PlacementWorkflowStepId {
  if (!row.is_actionable || !row.offer_id) return "offer";
  if (row.offer_status === "DRAFT" || row.offer_status === "READY_TO_PUBLISH") return "offer";
  if (row.offer_status === "PUBLISHED" || row.offer_status === "DECLINED") return "decision";
  if (row.offer_status === "ACCEPTED" || row.joining_status === "JOINED" || row.joining_status === "NOT_JOINED") {
    return "joining";
  }
  return "offer";
}

export function buildPlacementWorkflow(
  row: PlacementDriveOutcomeRosterRow,
  permissions: PlacementWorkflowPermissions,
) {
  const recommended = placementRecommendedStep(row);
  const status = row.offer_status;
  const letterReceived = Boolean(row.offer_letter_received_at);
  const joiningDone = row.joining_status === "JOINED" || row.joining_status === "NOT_JOINED";

  const steps = (["offer", "letter", "decision", "joining"] as const).map((id) => {
    let visual: PlacementWorkflowVisual = "upcoming";
    let blockedReason: string | null = null;

    if (id === "offer") {
      if (!row.is_actionable) {
        visual = "blocked";
        blockedReason = lockedReason(row);
      } else if (status && ISSUED.has(status)) {
        visual = "completed";
      } else if (recommended === "offer") {
        visual = "current";
      }
    }

    if (id === "letter") {
      if (!row.offer_id || !row.is_actionable) {
        visual = "blocked";
        blockedReason = row.is_actionable
          ? "Create an employment offer before managing the letter."
          : lockedReason(row);
      } else if (letterReceived) {
        visual = "completed";
      } else if (recommended === "letter") {
        visual = "current";
      }
    }

    if (id === "decision") {
      if (status === "ACCEPTED" || status === "DECLINED") {
        visual = "completed";
      } else if (status !== "PUBLISHED") {
        visual = "blocked";
        blockedReason = "Publish the offer before recording a student decision.";
      } else if (recommended === "decision") {
        visual = "current";
      }
    }

    if (id === "joining") {
      if (joiningDone) {
        visual = "completed";
      } else if (status !== "ACCEPTED") {
        visual = "blocked";
        blockedReason = "Joining is available only after the offer is accepted.";
      } else if (recommended === "joining") {
        visual = "current";
      }
    }

    return {
      id,
      label: STEP_LABELS[id],
      visual,
      blockedReason,
    } satisfies PlacementWorkflowStep;
  });

  return {
    nextAction: placementNextActionMessage(row, permissions),
    stage: placementCurrentStage(row),
    recommendedStep: recommended,
    steps,
  };
}
