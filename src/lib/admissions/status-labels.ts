/**
 * Frontend-only display labels for Admissions backend enums.
 * Does NOT change database values — operators see readable language.
 * Maps must match canonical types in src/types/admissions.ts.
 */

const LEAD_STATUS_LABELS: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  FOLLOW_UP: "Follow-up",
  QUALIFIED: "Qualified",
  CONVERTED: "Converted",
  NOT_INTERESTED: "Not Interested",
  CLOSED: "Closed",
};

const APPLICATION_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  CANCELLED: "Cancelled",
};

const OFFER_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  ISSUED: "Issued",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  WITHDRAWN: "Withdrawn",
  EXPIRED: "Expired",
};

const SELECTION_DECISION_LABELS: Record<string, string> = {
  PENDING: "Pending",
  SELECTED: "Selected",
  WAITLISTED: "Waitlisted",
  REJECTED: "Rejected",
  HOLD: "Hold",
};

const CONFIRMATION_STATUS_LABELS: Record<string, string> = {
  CONFIRMED: "Confirmed",
  CANCELLED: "Cancelled",
  READY: "Ready",
};

const HANDOVER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  COMPLETED: "Completed",
  FAILED: "Failed",
  NEEDS_RETRY: "Needs retry",
  NEEDS_REVIEW: "Needs review",
};

const DOCUMENT_STATUS_LABELS: Record<string, string> = {
  UPLOADED: "Uploaded",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  REJECTED: "Rejected — resubmission required",
};

const INTERVIEW_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
};

function humanizeFallback(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function labelAdmissionStatus(
  domain:
    | "lead"
    | "application"
    | "offer"
    | "selection"
    | "confirmation"
    | "handover"
    | "document"
    | "interview",
  value: string | null | undefined,
): string {
  if (!value) return "—";
  const maps: Record<string, Record<string, string>> = {
    lead: LEAD_STATUS_LABELS,
    application: APPLICATION_STATUS_LABELS,
    offer: OFFER_STATUS_LABELS,
    selection: SELECTION_DECISION_LABELS,
    confirmation: CONFIRMATION_STATUS_LABELS,
    handover: HANDOVER_STATUS_LABELS,
    document: DOCUMENT_STATUS_LABELS,
    interview: INTERVIEW_STATUS_LABELS,
  };
  return maps[domain]?.[value] ?? humanizeFallback(value);
}
