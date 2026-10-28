export const ADMISSION_DISCUSSION_INTEREST_LEVELS = ["HIGH", "MEDIUM", "LOW"] as const;
export type AdmissionDiscussionInterestLevel = (typeof ADMISSION_DISCUSSION_INTEREST_LEVELS)[number];

export const ADMISSION_DISCUSSION_INTEREST_LABELS: Record<
  AdmissionDiscussionInterestLevel,
  string
> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

export type DiscussionLifecycleStatus = "DRAFT" | "SCHEDULED" | "COMPLETED" | "CANCELLED";

/** Stores High / Medium / Low canonically. Any other saved text is left unchanged. */
export function canonicalDiscussionInterest(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (upper === "HIGH" || upper === "MEDIUM" || upper === "LOW") {
    return upper as AdmissionDiscussionInterestLevel;
  }
  return trimmed;
}

export function isCanonicalDiscussionInterest(
  value: string | null | undefined,
): value is AdmissionDiscussionInterestLevel {
  return value === "HIGH" || value === "MEDIUM" || value === "LOW";
}

export function discussionInterestLabel(value: string | null | undefined) {
  const canonical = canonicalDiscussionInterest(value);
  if (!canonical) return "—";
  if (isCanonicalDiscussionInterest(canonical)) return ADMISSION_DISCUSSION_INTEREST_LABELS[canonical];
  return canonical;
}

function blankToNull(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed : null;
}

/**
 * Omitted keys stay off the patch so a notes save does not erase stored history.
 * An explicit empty value clears only that field.
 */
export function counsellorDiscussionNotePatch(input: {
  interestLevel?: string | null;
  concerns?: string | null;
  recommendation?: string | null;
  nextActionNotes?: string | null;
  remarks?: string | null;
}) {
  const patch: Record<string, string | null> = {};
  if (input.interestLevel !== undefined) {
    patch.interest_level = canonicalDiscussionInterest(input.interestLevel);
  }
  if (input.concerns !== undefined) patch.concerns = blankToNull(input.concerns);
  if (input.recommendation !== undefined) patch.recommendation = blankToNull(input.recommendation);
  if (input.nextActionNotes !== undefined) {
    patch.next_action_notes = blankToNull(input.nextActionNotes);
  }
  if (input.remarks !== undefined) patch.remarks = blankToNull(input.remarks);
  return patch;
}

/** Fee interest accepts only the dropdown values. Remarks stay a note, never an amount. */
export function feeDiscussionNotePatch(input: {
  interestLevel?: string | null;
  remarks?: string | null;
}) {
  const patch: Record<string, string | null> = {};
  if (input.interestLevel !== undefined) {
    const canonical = canonicalDiscussionInterest(input.interestLevel);
    patch.interest_level = isCanonicalDiscussionInterest(canonical) ? canonical : null;
  }
  if (input.remarks !== undefined) patch.remarks = blankToNull(input.remarks);
  return patch;
}

export function discussionMeetingPatch(input: {
  meetingMode?: string | null;
  meetingLink?: string | null;
  meetingVenue?: string | null;
}) {
  const patch: Record<string, string | null> = {};
  if (input.meetingMode !== undefined) patch.meeting_mode = input.meetingMode ?? null;
  if (input.meetingLink !== undefined) patch.meeting_link = blankToNull(input.meetingLink);
  if (input.meetingVenue !== undefined) patch.meeting_venue = blankToNull(input.meetingVenue);
  return patch;
}

/**
 * A notes form that does not post a schedule keeps the saved schedule and status.
 * Completing still records completion without clearing a previously saved time.
 */
export function discussionScheduleTransition(input: {
  existingStatus: DiscussionLifecycleStatus | null;
  existingScheduledAt: string | null;
  scheduledAtProvided: boolean;
  scheduledAt: string | null;
  complete: boolean;
  cancel: boolean;
}): { status: DiscussionLifecycleStatus; scheduledAt: string | null } {
  const preservedAt = input.scheduledAtProvided ? input.scheduledAt : input.existingScheduledAt;
  if (input.cancel) return { status: "CANCELLED", scheduledAt: preservedAt };
  if (input.complete) return { status: "COMPLETED", scheduledAt: preservedAt };
  if (!input.scheduledAtProvided) {
    return {
      status: input.existingStatus ?? "DRAFT",
      scheduledAt: input.existingScheduledAt,
    };
  }
  if (input.scheduledAt) return { status: "SCHEDULED", scheduledAt: input.scheduledAt };
  if (input.existingStatus === "SCHEDULED") return { status: "DRAFT", scheduledAt: null };
  if (
    input.existingStatus === "CANCELLED" ||
    input.existingStatus === "COMPLETED" ||
    input.existingStatus == null
  ) {
    return { status: "DRAFT", scheduledAt: null };
  }
  return { status: input.existingStatus, scheduledAt: null };
}
