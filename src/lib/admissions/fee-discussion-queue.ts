/**
 * Operational fee-discussion queue classification (Round 4).
 * Reuses authoritative business-journey rules. Does not invent DB statuses.
 */

import {
  deriveBusinessJourney,
  isBusinessQueuePending,
  type BusinessJourneySnapshot,
  type FeeDiscussionStatus,
} from "@/lib/admissions/business-journey";

/** Workspace filter / KPI buckets (Awaiting is derived). */
export const FEE_DISCUSSION_QUEUE_STATUSES = [
  "AWAITING",
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
] as const;

export type FeeDiscussionQueueStatus = (typeof FEE_DISCUSSION_QUEUE_STATUSES)[number];

export const FEE_DISCUSSION_QUEUE_STATUS_LABELS: Record<FeeDiscussionQueueStatus, string> = {
  AWAITING: "Awaiting Discussion",
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

/** Special filter value: applications with no awarding_university_id. */
export const FEE_DISCUSSION_UNIVERSITY_UNSET = "NONE";

function isConfirmedOrHandedOver(snapshot: BusinessJourneySnapshot): boolean {
  return (
    snapshot.confirmationStatus === "CONFIRMED" || snapshot.handoverStatus === "COMPLETED"
  );
}

/**
 * Classify an application into a fee-discussion workspace bucket, or null when
 * it does not belong in any fee operational list for the given filters.
 *
 * - AWAITING: current R4 workload, no SCHEDULED/COMPLETED/CANCELLED discussion
 *   (includes missing discussion rows and DRAFT). Requires SELECTED selection
 *   via journey (`isBusinessQueuePending(ROUND_4_FEES)`).
 * - SCHEDULED / COMPLETED / CANCELLED: persisted discussion status.
 * - Confirmed / handed-over students are excluded from AWAITING and SCHEDULED
 *   (active workload only).
 */
export function classifyFeeDiscussionQueueStatus(
  snapshot: BusinessJourneySnapshot,
  discussionStatus: FeeDiscussionStatus | null,
): FeeDiscussionQueueStatus | null {
  if (snapshot.applicationStatus === "CANCELLED" || snapshot.applicationStatus === "DRAFT") {
    return null;
  }

  if (discussionStatus === "COMPLETED") return "COMPLETED";
  if (discussionStatus === "CANCELLED") return "CANCELLED";

  if (isConfirmedOrHandedOver(snapshot)) {
    return null;
  }

  if (discussionStatus === "SCHEDULED") {
    return "SCHEDULED";
  }

  // null or DRAFT — only when journey says R4 is the current queue work.
  if (isBusinessQueuePending(snapshot, "ROUND_4_FEES")) {
    return "AWAITING";
  }

  return null;
}

export function feeDiscussionQueueNextAction(
  snapshot: BusinessJourneySnapshot,
  queueStatus: FeeDiscussionQueueStatus,
): string {
  if (queueStatus === "AWAITING") {
    return "Schedule fee discussion";
  }
  if (queueStatus === "SCHEDULED") {
    return "Complete fee discussion";
  }
  if (queueStatus === "CANCELLED") {
    return "Re-open or reschedule fee discussion";
  }
  // COMPLETED — offer/confirmation are separate internal gates.
  const journey = deriveBusinessJourney(snapshot);
  return journey.nextAction.label;
}

export function feeDiscussionQueueLastActivity(input: {
  discussionUpdatedAt: string | null;
  discussedAt: string | null;
  scheduledAt: string | null;
  applicationUpdatedAt: string;
}): string {
  const candidates = [
    input.discussionUpdatedAt,
    input.discussedAt,
    input.scheduledAt,
    input.applicationUpdatedAt,
  ].filter((value): value is string => Boolean(value && Number.isFinite(Date.parse(value))));
  if (candidates.length === 0) return input.applicationUpdatedAt;
  return candidates.sort((a, b) => Date.parse(b) - Date.parse(a))[0]!;
}
