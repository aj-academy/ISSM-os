/**
 * Operational counselling queue classification.
 * Reuses authoritative business-journey rules. Does not invent DB statuses.
 */

import {
  deriveBusinessJourney,
  isBusinessQueuePending,
  type BusinessJourneySnapshot,
  type CounsellorDiscussionStatus,
} from "@/lib/admissions/business-journey";

/** Workspace filter / KPI buckets (Awaiting is derived). */
export const COUNSELLING_QUEUE_STATUSES = [
  "AWAITING",
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
] as const;

export type CounsellingQueueStatus = (typeof COUNSELLING_QUEUE_STATUSES)[number];

export const COUNSELLING_QUEUE_STATUS_LABELS: Record<CounsellingQueueStatus, string> = {
  AWAITING: "Awaiting Counselling",
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

/** Special filter value: applications with no awarding_university_id. */
export const COUNSELLING_UNIVERSITY_UNSET = "NONE";

function isConfirmedOrHandedOver(snapshot: BusinessJourneySnapshot): boolean {
  return (
    snapshot.confirmationStatus === "CONFIRMED" || snapshot.handoverStatus === "COMPLETED"
  );
}

/**
 * Classify an application into a counselling workspace bucket, or null when it
 * does not belong in any counselling operational list for the given filters.
 *
 * - AWAITING: current R3 workload, no SCHEDULED/COMPLETED/CANCELLED discussion
 *   (includes missing discussion rows and DRAFT).
 * - SCHEDULED / COMPLETED / CANCELLED: persisted discussion status.
 * - Confirmed / handed-over students are excluded from AWAITING and SCHEDULED
 *   (active workload only).
 */
export function classifyCounsellingQueueStatus(
  snapshot: BusinessJourneySnapshot,
  discussionStatus: CounsellorDiscussionStatus | null,
): CounsellingQueueStatus | null {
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

  // null or DRAFT — only when journey says R3 is the current queue work.
  if (isBusinessQueuePending(snapshot, "ROUND_3_COUNSELLING")) {
    return "AWAITING";
  }

  return null;
}

export function counsellingQueueNextAction(
  snapshot: BusinessJourneySnapshot,
  queueStatus: CounsellingQueueStatus,
): string {
  if (queueStatus === "AWAITING") {
    return "Schedule counsellor discussion";
  }
  if (queueStatus === "SCHEDULED") {
    return "Complete counsellor discussion";
  }
  if (queueStatus === "CANCELLED") {
    return "Re-open or reschedule counselling";
  }
  // COMPLETED — selection is a separate internal gate.
  const journey = deriveBusinessJourney(snapshot);
  return journey.nextAction.label;
}

export function counsellingQueueLastActivity(input: {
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
