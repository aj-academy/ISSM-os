import { isSafeHttpsMeetingUrl } from "@/lib/admissions/meeting-url";
import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";

const UNSENT_INVITATION_STATUSES = new Set(["PENDING", "PROCESSING", "FAILED"]);

export type InterviewScheduleText = {
  interview_date: string;
  interview_time: string;
  interview_timezone: string;
};

/** Institution-local date and time. A missing or invalid timezone produces no text. */
export function formatInterviewSchedule(
  iso: string | null | undefined,
  timeZone: string | null | undefined,
): InterviewScheduleText | null {
  const zone = timeZone?.trim() ?? "";
  if (!iso || !zone || !isValidIanaTimeZone(zone)) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  const interviewDate = [part("day"), part("month"), part("year")].filter(Boolean).join(" ");
  const interviewTime = `${part("hour")}:${part("minute")}`;
  if (!interviewDate || part("hour") === "" || part("minute") === "") return null;
  return {
    interview_date: interviewDate,
    interview_time: interviewTime,
    interview_timezone: zone,
  };
}

export function interviewModeLabel(mode: string | null | undefined) {
  if (mode === "ONLINE") return "Online";
  if (mode === "OFFLINE") return "On Campus";
  return null;
}

function plainVenue(venue: string | null | undefined) {
  const value = String(venue ?? "").trim();
  if (!value || value.length > 200) return "";
  if (/^(javascript|data|file|vbscript|blob):/i.test(value)) return "";
  if (/\s/.test(value) && /^(javascript|data|file|vbscript|blob):/i.test(value.replace(/\s+/g, ""))) {
    return "";
  }
  return value;
}

/**
 * Online interviews include only a validated https link.
 * On-campus interviews get an arrival instruction and never a meeting URL.
 */
export function interviewAccessInstruction(input: {
  mode: string | null | undefined;
  meetingLink: string | null | undefined;
  venue: string | null | undefined;
}) {
  if (input.mode === "ONLINE") {
    const link = String(input.meetingLink ?? "").trim();
    if (isSafeHttpsMeetingUrl(link)) return link;
    return "The admissions team will share the meeting link separately.";
  }
  if (input.mode === "OFFLINE") {
    const venue = plainVenue(input.venue);
    if (venue) return `Please arrive on time for your on-campus interview. Venue: ${venue}.`;
    return "Please arrive on time for your on-campus interview.";
  }
  return null;
}

export function safePersistedMeetingLink(input: {
  mode: string | null | undefined;
  meetingLink: string | null | undefined;
}) {
  if (input.mode !== "ONLINE") return null;
  const link = String(input.meetingLink ?? "").trim();
  return isSafeHttpsMeetingUrl(link) ? link : null;
}

export function interviewInvitationKeyPrefix(interviewId: string) {
  return `interview-invitation:${interviewId}:`;
}

export function interviewInvitationIdempotencyKey(interviewId: string, scheduledAt: string) {
  return `${interviewInvitationKeyPrefix(interviewId)}${scheduledAt}`;
}

export function interviewIdFromInvitationKey(idempotencyKey: string | null | undefined) {
  const match = /^interview-invitation:([0-9a-f-]{36}):/i.exec(idempotencyKey ?? "");
  return match?.[1] ?? null;
}

export type InvitationJobSnapshot = {
  status: string;
  idempotency_key: string;
};

export type InvitationQueuePlan =
  | { action: "reuse-unsent" }
  | { action: "already-queued" }
  | { action: "queue"; idempotencyKey: string }
  | { action: "skip" };

/**
 * A still-queued invitation is left in place so delivery reads the saved row.
 * An already-sent invitation is not rewritten. A new schedule may queue one new job.
 */
export function planStudentInterviewInvitation(input: {
  jobs: readonly InvitationJobSnapshot[];
  interviewId: string;
  scheduledAt: string;
  createWhenNone: boolean;
}): InvitationQueuePlan {
  const prefix = interviewInvitationKeyPrefix(input.interviewId);
  const related = input.jobs.filter((job) => job.idempotency_key.startsWith(prefix));
  if (related.length === 0 && !input.createWhenNone) return { action: "skip" };
  if (related.some((job) => UNSENT_INVITATION_STATUSES.has(job.status))) {
    return { action: "reuse-unsent" };
  }
  const idempotencyKey = interviewInvitationIdempotencyKey(input.interviewId, input.scheduledAt);
  if (related.some((job) => job.idempotency_key === idempotencyKey)) {
    return { action: "already-queued" };
  }
  return { action: "queue", idempotencyKey };
}
