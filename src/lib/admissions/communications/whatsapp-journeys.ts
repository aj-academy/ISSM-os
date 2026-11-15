/**
 * WhatsApp admissions journey catalog (W5) — pure policy data.
 * All journeys default DISABLED in institution config. No live Meta send here.
 */
import type { AdmissionDomainEventType } from "@/lib/admissions/domain-event-policy";
import type { AdmissionCommunicationRecipientType } from "@/types/admissions";

export const WHATSAPP_JOURNEY_KEYS = [
  "NEW_LEAD_ACK",
  "NEW_LEAD_COUNSELLOR_ASSIGNED",
  "COUNSELLOR_FOLLOW_UP_REMINDER",
  "NO_RESPONSE_FOLLOW_UP",
  "APPLICATION_STARTED_REMINDER",
  "INCOMPLETE_APPLICATION_REMINDER",
  "MISSING_DOCUMENT_REMINDER",
  "INTERVIEW_INVITATION",
  "INTERVIEW_REMINDER",
  "APPLICATION_STATUS_UPDATE",
  "ADMISSION_CONFIRMATION",
  "FINAL_NO_RESPONSE_ESCALATION",
] as const;
export type WhatsAppJourneyKey = (typeof WHATSAPP_JOURNEY_KEYS)[number];

export type WhatsAppJourneyAudience = "STUDENT" | "COUNSELLOR_INTERNAL";
export type WhatsAppJourneyMessageCategory =
  | "UTILITY"
  | "TRANSACTIONAL"
  | "REMINDER"
  | "INTERNAL_ALERT";

export type WhatsAppJourneyDefinition = {
  key: WhatsAppJourneyKey;
  name: string;
  description: string;
  audience: WhatsAppJourneyAudience;
  /** Student journeys use WHATSAPP templates; internal escalations use EMAIL. */
  channel: "WHATSAPP" | "EMAIL";
  eventType: AdmissionDomainEventType;
  recipientType: AdmissionCommunicationRecipientType;
  messageCategory: WhatsAppJourneyMessageCategory;
  defaultDelaySeconds: number;
  defaultMaxFollowUps: number;
  cancelOnInboundReply: boolean;
  /** When these domain events fire for the same lead/application, cancel pending journey jobs. */
  cancelOnEvents: readonly AdmissionDomainEventType[];
  /** Placeholder Meta template name — must be replaced with an approved name before enable. */
  placeholderTemplateName: string;
  templateCode: string;
};

export const WHATSAPP_JOURNEY_CATALOG: readonly WhatsAppJourneyDefinition[] = [
  {
    key: "NEW_LEAD_ACK",
    name: "New-lead acknowledgement",
    description: "Thank the student after a new lead is captured. Requires an approved utility/transactional template.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "LEAD_CREATED",
    recipientType: "LEAD",
    messageCategory: "UTILITY",
    defaultDelaySeconds: 0,
    defaultMaxFollowUps: 1,
    cancelOnInboundReply: false,
    cancelOnEvents: ["LEAD_CONVERTED", "ADMISSION_CANCELLED"],
    placeholderTemplateName: "issm_lead_ack_utility",
    templateCode: "WA_JOURNEY_NEW_LEAD_ACK",
  },
  {
    key: "NEW_LEAD_COUNSELLOR_ASSIGNED",
    name: "Counsellor assignment notice (internal)",
    description: "Email the assigned counsellor when a lead is assigned. Not a student WhatsApp message.",
    audience: "COUNSELLOR_INTERNAL",
    channel: "EMAIL",
    eventType: "LEAD_ASSIGNED",
    recipientType: "ASSIGNED_COUNSELLOR",
    messageCategory: "INTERNAL_ALERT",
    defaultDelaySeconds: 0,
    defaultMaxFollowUps: 1,
    cancelOnInboundReply: false,
    cancelOnEvents: ["LEAD_REASSIGNED"],
    placeholderTemplateName: "",
    templateCode: "WA_JOURNEY_COUNSELLOR_ASSIGNED_EMAIL",
  },
  {
    key: "COUNSELLOR_FOLLOW_UP_REMINDER",
    name: "Counsellor follow-up reminder (internal)",
    description: "Internal email when a lead follow-up reminder is due.",
    audience: "COUNSELLOR_INTERNAL",
    channel: "EMAIL",
    eventType: "REMINDER_DUE",
    recipientType: "ASSIGNED_COUNSELLOR",
    messageCategory: "INTERNAL_ALERT",
    defaultDelaySeconds: 0,
    defaultMaxFollowUps: 5,
    cancelOnInboundReply: false,
    cancelOnEvents: ["LEAD_CONVERTED"],
    placeholderTemplateName: "",
    templateCode: "WA_JOURNEY_COUNSELLOR_FOLLOW_UP_EMAIL",
  },
  {
    key: "NO_RESPONSE_FOLLOW_UP",
    name: "No-response follow-up",
    description: "Student WhatsApp reminder when there is no reply after lead creation. Cancelled on inbound reply.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "LEAD_CREATED",
    recipientType: "LEAD",
    messageCategory: "REMINDER",
    defaultDelaySeconds: 24 * 3600,
    defaultMaxFollowUps: 2,
    cancelOnInboundReply: true,
    cancelOnEvents: ["LEAD_CONVERTED", "APPLICATION_STARTED", "APPLICATION_SUBMITTED"],
    placeholderTemplateName: "issm_no_response_followup_utility",
    templateCode: "WA_JOURNEY_NO_RESPONSE_FOLLOW_UP",
  },
  {
    key: "APPLICATION_STARTED_REMINDER",
    name: "Application-started reminder",
    description: "Remind the applicant after application start if progress stalls.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "APPLICATION_STARTED",
    recipientType: "APPLICANT",
    messageCategory: "REMINDER",
    defaultDelaySeconds: 48 * 3600,
    defaultMaxFollowUps: 2,
    cancelOnInboundReply: true,
    cancelOnEvents: ["APPLICATION_SUBMITTED", "ADMISSION_CANCELLED", "OFFER_WITHDRAWN"],
    placeholderTemplateName: "issm_application_started_reminder",
    templateCode: "WA_JOURNEY_APPLICATION_STARTED_REMINDER",
  },
  {
    key: "INCOMPLETE_APPLICATION_REMINDER",
    name: "Incomplete-application reminder",
    description: "Follow up when documents are still required after application progress.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "APPLICATION_DOCUMENTS_REQUIRED",
    recipientType: "APPLICANT",
    messageCategory: "REMINDER",
    defaultDelaySeconds: 24 * 3600,
    defaultMaxFollowUps: 3,
    cancelOnInboundReply: true,
    cancelOnEvents: ["APPLICATION_SUBMITTED", "DOCUMENT_VERIFIED", "ADMISSION_CANCELLED"],
    placeholderTemplateName: "issm_incomplete_application_reminder",
    templateCode: "WA_JOURNEY_INCOMPLETE_APPLICATION_REMINDER",
  },
  {
    key: "MISSING_DOCUMENT_REMINDER",
    name: "Missing-document reminder",
    description: "Remind the student after a document rejection / re-upload request.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "DOCUMENT_REUPLOAD_REQUIRED",
    recipientType: "APPLICANT",
    messageCategory: "UTILITY",
    defaultDelaySeconds: 12 * 3600,
    defaultMaxFollowUps: 3,
    cancelOnInboundReply: true,
    cancelOnEvents: ["DOCUMENT_VERIFIED", "ADMISSION_CANCELLED"],
    placeholderTemplateName: "issm_missing_document_reminder",
    templateCode: "WA_JOURNEY_MISSING_DOCUMENT_REMINDER",
  },
  {
    key: "INTERVIEW_INVITATION",
    name: "Interview invitation",
    description: "Notify the student when an interview is scheduled.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "INTERVIEW_SCHEDULED",
    recipientType: "APPLICANT",
    messageCategory: "TRANSACTIONAL",
    defaultDelaySeconds: 0,
    defaultMaxFollowUps: 1,
    cancelOnInboundReply: false,
    cancelOnEvents: ["INTERVIEW_CANCELLED", "ADMISSION_CANCELLED"],
    placeholderTemplateName: "issm_interview_invitation",
    templateCode: "WA_JOURNEY_INTERVIEW_INVITATION",
  },
  {
    key: "INTERVIEW_REMINDER",
    name: "Interview reminder",
    description: "Reminder before the interview. Prefer REMINDER_DUE planning; also supports reschedule events.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "INTERVIEW_RESCHEDULED",
    recipientType: "APPLICANT",
    messageCategory: "REMINDER",
    defaultDelaySeconds: 0,
    defaultMaxFollowUps: 2,
    cancelOnInboundReply: false,
    cancelOnEvents: ["INTERVIEW_CANCELLED", "INTERVIEW_COMPLETED", "ADMISSION_CANCELLED"],
    placeholderTemplateName: "issm_interview_reminder",
    templateCode: "WA_JOURNEY_INTERVIEW_REMINDER",
  },
  {
    key: "APPLICATION_STATUS_UPDATE",
    name: "Application-status update",
    description: "Transactional status update when selection is recorded.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "SELECTION_RECORDED",
    recipientType: "APPLICANT",
    messageCategory: "TRANSACTIONAL",
    defaultDelaySeconds: 0,
    defaultMaxFollowUps: 1,
    cancelOnInboundReply: false,
    cancelOnEvents: ["ADMISSION_CANCELLED", "OFFER_WITHDRAWN"],
    placeholderTemplateName: "issm_application_status_update",
    templateCode: "WA_JOURNEY_APPLICATION_STATUS_UPDATE",
  },
  {
    key: "ADMISSION_CONFIRMATION",
    name: "Admission confirmation",
    description: "Confirm admission to the student after confirmation.",
    audience: "STUDENT",
    channel: "WHATSAPP",
    eventType: "ADMISSION_CONFIRMED",
    recipientType: "APPLICANT",
    messageCategory: "TRANSACTIONAL",
    defaultDelaySeconds: 0,
    defaultMaxFollowUps: 1,
    cancelOnInboundReply: false,
    cancelOnEvents: ["ADMISSION_CANCELLED"],
    placeholderTemplateName: "issm_admission_confirmed",
    templateCode: "WA_JOURNEY_ADMISSION_CONFIRMATION",
  },
  {
    key: "FINAL_NO_RESPONSE_ESCALATION",
    name: "Final non-response counsellor escalation",
    description:
      "Internal email escalation after repeated no-response. Does not send student WhatsApp and never calls Meta.",
    audience: "COUNSELLOR_INTERNAL",
    channel: "EMAIL",
    eventType: "LEAD_CREATED",
    recipientType: "ASSIGNED_COUNSELLOR",
    messageCategory: "INTERNAL_ALERT",
    defaultDelaySeconds: 72 * 3600,
    defaultMaxFollowUps: 1,
    cancelOnInboundReply: true,
    cancelOnEvents: ["LEAD_CONVERTED", "APPLICATION_STARTED", "APPLICATION_SUBMITTED"],
    placeholderTemplateName: "",
    templateCode: "WA_JOURNEY_FINAL_ESCALATION_EMAIL",
  },
] as const;

export function getWhatsAppJourney(key: string): WhatsAppJourneyDefinition | null {
  return WHATSAPP_JOURNEY_CATALOG.find((j) => j.key === key) ?? null;
}

export function isWhatsAppJourneyKey(value: string): value is WhatsAppJourneyKey {
  return (WHATSAPP_JOURNEY_KEYS as readonly string[]).includes(value);
}

export const WHATSAPP_JOURNEY_CONDITION_KEY = "whatsapp_journey_key";
export const WHATSAPP_JOURNEY_CANCEL_ON_REPLY_KEY = "whatsapp_cancel_on_inbound_reply";
export const WHATSAPP_JOURNEY_MAX_FOLLOW_UPS_KEY = "whatsapp_max_follow_ups";
export const WHATSAPP_JOURNEY_OFFICE_HOURS_ONLY_KEY = "whatsapp_office_hours_only";
export const WHATSAPP_JOURNEY_OFFICE_START_KEY = "whatsapp_office_hours_start";
export const WHATSAPP_JOURNEY_OFFICE_END_KEY = "whatsapp_office_hours_end";
export const WHATSAPP_JOURNEY_CATEGORY_KEY = "whatsapp_message_category";

/**
 * Seconds to wait until the next office-hours window in the given IANA timezone.
 * Fail-open (0) when timezone parsing fails so jobs are not permanently stuck.
 */
export function delaySecondsUntilOfficeHours(input: {
  now?: Date;
  timeZone: string;
  startHour: number;
  endHour: number;
  officeHoursOnly: boolean;
}): number {
  if (!input.officeHoursOnly) return 0;
  const start = Math.min(23, Math.max(0, Math.floor(input.startHour)));
  const end = Math.min(24, Math.max(start + 1, Math.floor(input.endHour)));
  const now = input.now ?? new Date();
  try {
    const fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: input.timeZone || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    });
    const parts = fmt.formatToParts(now);
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
    const isWeekend = weekday === "Sat" || weekday === "Sun";
    const minutesNow = hour * 60 + minute;
    const startMin = start * 60;
    const endMin = end * 60;
    if (!isWeekend && minutesNow >= startMin && minutesNow < endMin) return 0;

    // Advance to next weekday start.
    let daysAhead = 0;
    if (isWeekend) {
      daysAhead = weekday === "Sat" ? 2 : 1;
    } else if (minutesNow >= endMin) {
      daysAhead = 1;
    }
    // Approximate using UTC offset of "now" — sufficient for scheduling deferral.
    const localGuess = new Date(now.getTime());
    localGuess.setUTCDate(localGuess.getUTCDate() + daysAhead);
    // Compute remaining minutes to start of window from current local minutes.
    let waitMinutes: number;
    if (daysAhead === 0 && minutesNow < startMin) {
      waitMinutes = startMin - minutesNow;
    } else {
      waitMinutes = (daysAhead * 24 * 60 - minutesNow) + startMin;
      if (waitMinutes < 0) waitMinutes += 24 * 60;
    }
    return Math.max(0, waitMinutes * 60);
  } catch {
    return 0;
  }
}

export function journeyRuleInstallKey(journeyKey: WhatsAppJourneyKey) {
  return `WHATSAPP_JOURNEY:${journeyKey}`;
}

/** Client-safe journey list row (no server imports). */
export type WhatsAppJourneyConfigView = {
  id: string | null;
  journey_key: WhatsAppJourneyKey;
  enabled: boolean;
  template_id: string | null;
  delay_seconds: number;
  max_follow_ups: number;
  office_hours_only: boolean;
  office_hours_start: number;
  office_hours_end: number;
  automation_rule_id: string | null;
  last_error_summary: string | null;
  updated_at: string | null;
};

export type WhatsAppJourneyListItem = {
  definition: WhatsAppJourneyDefinition;
  config: WhatsAppJourneyConfigView;
  templateName: string | null;
  templateHasMetaName: boolean;
  pendingJobs: number;
  ruleEnabled: boolean;
  canEnable: boolean;
  enableBlockers: string[];
};

/** Lead statuses that must not receive automated student WhatsApp follow-ups. */
export const WHATSAPP_JOURNEY_INELIGIBLE_LEAD_STATUSES = [
  "NOT_INTERESTED",
  "CLOSED",
] as const;

/**
 * Returns false when the lead status should not receive this journey's automation.
 * Transactional confirmation/status journeys may still run for CONVERTED leads.
 */
export function isLeadStatusEligibleForJourney(input: {
  leadStatus: string | null | undefined;
  messageCategory: WhatsAppJourneyMessageCategory;
  audience: WhatsAppJourneyAudience;
}): boolean {
  if (input.audience === "COUNSELLOR_INTERNAL") return true;
  const status = (input.leadStatus ?? "").toUpperCase();
  if (!status) return true;
  if (
    (WHATSAPP_JOURNEY_INELIGIBLE_LEAD_STATUSES as readonly string[]).includes(status)
  ) {
    return false;
  }
  if (status === "CONVERTED" && input.messageCategory !== "TRANSACTIONAL") {
    // Reminder / utility / first-contact journeys must not keep firing after conversion.
    return false;
  }
  return true;
}
