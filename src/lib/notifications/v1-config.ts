/**
 * ISSM Notifications V1 — shared pure configuration, event taxonomy,
 * privacy-safe push copy, and feature-flag helpers.
 *
 * No server-only secrets here. Feature flags default OFF everywhere.
 */

export const ISSM_NOTIFICATIONS_ENABLED_ENV = "ISSM_NOTIFICATIONS_ENABLED";
export const ISSM_WEB_PUSH_ENABLED_ENV = "ISSM_WEB_PUSH_ENABLED";
export const ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY_ENV =
  "ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY";

function truthyFlag(raw: string | undefined | null): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

function falsyFlag(raw: string | undefined | null): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "false" || normalized === "0" || normalized === "no";
}

export function isNotificationsEnabled(
  raw: string | undefined | null = process.env.ISSM_NOTIFICATIONS_ENABLED,
): boolean {
  return truthyFlag(raw);
}

/**
 * Stage 3A Pilot Gate: defaults FAIL-CLOSED to true (TEST data_class / TEST scope only)
 * whenever unset, empty, or any value other than an explicit "false"/"0"/"no".
 */
export function isNotificationsPilotTestScopeOnly(
  raw: string | undefined | null = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY,
): boolean {
  return !falsyFlag(raw);
}

export function isWebPushEnabled(
  rawPush: string | undefined | null = process.env.ISSM_WEB_PUSH_ENABLED,
  rawMaster: string | undefined | null = process.env.ISSM_NOTIFICATIONS_ENABLED,
): boolean {
  return isNotificationsEnabled(rawMaster) && truthyFlag(rawPush);
}

export const ADMISSIONS_NOTIFICATION_EVENT_TYPES = [
  "NEW_LEAD_RECEIVED",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "DUPLICATE_LEAD_DETECTED",
  "IMPORT_LEAD_SUMMARY",
  "LEAD_DELETED",
  "FOLLOWUP_DUE",
  "FOLLOWUP_OVERDUE",
  "APPLICATION_SUBMITTED",
  "APPLICATION_STATUS_CHANGED",
  "INTERVIEW_SCHEDULED",
  "INTERVIEW_RESCHEDULED",
  "ASSESSMENT_PENDING",
  "ADMISSION_STATUS_CHANGED",
] as const;

export const OPERATIONS_NOTIFICATION_EVENT_TYPES = [
  "EMAIL_DELIVERY_FAILURE",
  "WHATSAPP_DELIVERY_FAILURE",
  "WEBSITE_INTEGRATION_FAILURE",
  "SYSTEM_WORKFLOW_FAILURE",
] as const;

export const ISSM_V1_NOTIFICATION_EVENT_TYPES = [
  ...ADMISSIONS_NOTIFICATION_EVENT_TYPES,
  ...OPERATIONS_NOTIFICATION_EVENT_TYPES,
] as const;

export type IssmNotificationEventType = (typeof ISSM_V1_NOTIFICATION_EVENT_TYPES)[number];

export const NOTIFICATION_CATEGORIES = [
  "ADMISSIONS_LEADS",
  "ADMISSIONS_FOLLOWUPS",
  "ADMISSIONS_APPLICATIONS",
  "ADMISSIONS_INTERVIEWS",
  "ADMISSIONS_ASSESSMENTS",
  "ADMISSIONS_STATUS",
  "OPERATIONS_ALERTS",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const NOTIFICATION_TARGET_TYPES = [
  "ADMISSION_LEAD",
  "ADMISSION_APPLICATION",
  "ADMISSION_INTERVIEW",
  "ADMISSION_ASSESSMENT",
  "ADMISSION_CONFIRMATION",
  "EMAIL_CENTER",
  "WHATSAPP_OPS",
  "INTEGRATIONS",
  "AUTOMATION",
] as const;

export type NotificationTargetType = (typeof NOTIFICATION_TARGET_TYPES)[number];

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  ADMISSIONS_LEADS: "New & Assigned Leads",
  ADMISSIONS_FOLLOWUPS: "Follow-ups (Due & Overdue)",
  ADMISSIONS_APPLICATIONS: "Applications & Reviews",
  ADMISSIONS_INTERVIEWS: "Interviews",
  ADMISSIONS_ASSESSMENTS: "Pending Assessments",
  ADMISSIONS_STATUS: "Offers & Admission Status",
  OPERATIONS_ALERTS: "Operations & Delivery Alerts",
};

/**
 * Institution policy: critical system/workflow operational alerts stay enabled
 * in-app for responsible administrators and cannot be silently disabled.
 */
export const MANDATORY_IN_APP_CATEGORIES: ReadonlySet<NotificationCategory> = new Set([
  "OPERATIONS_ALERTS",
]);

export function categoryForEventType(eventType: string): NotificationCategory {
  switch (eventType) {
    case "NEW_LEAD_RECEIVED":
    case "LEAD_ASSIGNED":
    case "LEAD_REASSIGNED":
    case "DUPLICATE_LEAD_DETECTED":
    case "IMPORT_LEAD_SUMMARY":
    case "LEAD_DELETED":
      return "ADMISSIONS_LEADS";
    case "FOLLOWUP_DUE":
    case "FOLLOWUP_OVERDUE":
      return "ADMISSIONS_FOLLOWUPS";
    case "APPLICATION_SUBMITTED":
    case "APPLICATION_STATUS_CHANGED":
      return "ADMISSIONS_APPLICATIONS";
    case "INTERVIEW_SCHEDULED":
    case "INTERVIEW_RESCHEDULED":
      return "ADMISSIONS_INTERVIEWS";
    case "ASSESSMENT_PENDING":
      return "ADMISSIONS_ASSESSMENTS";
    case "ADMISSION_STATUS_CHANGED":
      return "ADMISSIONS_STATUS";
    case "EMAIL_DELIVERY_FAILURE":
    case "WHATSAPP_DELIVERY_FAILURE":
    case "WEBSITE_INTEGRATION_FAILURE":
    case "SYSTEM_WORKFLOW_FAILURE":
      return "OPERATIONS_ALERTS";
    default:
      return "ADMISSIONS_LEADS";
  }
}

export function defaultPriorityForEventType(eventType: IssmNotificationEventType): NotificationPriority {
  switch (eventType) {
    case "SYSTEM_WORKFLOW_FAILURE":
    case "WEBSITE_INTEGRATION_FAILURE":
      return "URGENT";
    case "FOLLOWUP_OVERDUE":
    case "EMAIL_DELIVERY_FAILURE":
    case "WHATSAPP_DELIVERY_FAILURE":
    case "INTERVIEW_SCHEDULED":
    case "INTERVIEW_RESCHEDULED":
    case "LEAD_ASSIGNED":
    case "LEAD_REASSIGNED":
    case "DUPLICATE_LEAD_DETECTED":
    case "LEAD_DELETED":
      return "HIGH";
    case "NEW_LEAD_RECEIVED":
    case "IMPORT_LEAD_SUMMARY":
    case "FOLLOWUP_DUE":
    case "APPLICATION_SUBMITTED":
    case "APPLICATION_STATUS_CHANGED":
    case "ASSESSMENT_PENDING":
    case "ADMISSION_STATUS_CHANGED":
      return "NORMAL";
  }
}

export function isCriticalNotificationPriority(priority: NotificationPriority): boolean {
  return priority === "HIGH" || priority === "URGENT";
}

/**
 * Strip sensitive PII patterns (phone numbers, email addresses, tokens/secrets,
 * control characters) before persisting or showing notification text.
 */
export function sanitizeNotificationText(raw: string, maxLength = 220): string {
  const cleaned = String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/(?:\+?\d[\d\s-]{7,}\d)/g, "[redacted-phone]")
    .replace(/(?:bearer\s+\S+|sb_secret_\S+|re_[a-zA-Z0-9_]+|sk_[a-zA-Z0-9_]+)/gi, "[redacted]")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned) return "Notification update";
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/**
 * Lock-screen / Web Push copy MUST NEVER expose student names, phone numbers,
 * emails, DOBs, tokens, or internal diagnostic strings. Always use safe generic copy.
 */
export function safePushCopyForEvent(eventType: IssmNotificationEventType): {
  title: string;
  body: string;
} {
  switch (eventType) {
    case "NEW_LEAD_RECEIVED":
      return {
        title: "New lead received",
        body: "A new admissions enquiry is ready for review in ISSM.",
      };
    case "LEAD_ASSIGNED":
      return {
        title: "New lead assigned",
        body: "An admissions lead has been assigned to you.",
      };
    case "LEAD_REASSIGNED":
      return {
        title: "Lead reassigned to you",
        body: "An admissions lead has been reassigned to your queue.",
      };
    case "DUPLICATE_LEAD_DETECTED":
      return {
        title: "Duplicate lead detected",
        body: "An enquiry matching an existing admissions lead needs review.",
      };
    case "IMPORT_LEAD_SUMMARY":
      return {
        title: "Lead import summary",
        body: "A lead import batch has finished processing in Admissions CRM.",
      };
    case "LEAD_DELETED":
      return {
        title: "Lead deleted",
        body: "An admissions lead was deleted and is available for review in Deleted Leads.",
      };
    case "FOLLOWUP_DUE":
      return {
        title: "Follow-up due",
        body: "An admission follow-up requires your attention.",
      };
    case "FOLLOWUP_OVERDUE":
      return {
        title: "Follow-up overdue",
        body: "An overdue admission follow-up requires your attention.",
      };
    case "APPLICATION_SUBMITTED":
      return {
        title: "Application submitted",
        body: "A new application has been submitted for review.",
      };
    case "APPLICATION_STATUS_CHANGED":
      return {
        title: "Application updated",
        body: "An application requires review in ISSM.",
      };
    case "INTERVIEW_SCHEDULED":
      return {
        title: "Interview scheduled",
        body: "An interview has been scheduled.",
      };
    case "INTERVIEW_RESCHEDULED":
      return {
        title: "Interview rescheduled",
        body: "An interview schedule has been updated.",
      };
    case "ASSESSMENT_PENDING":
      return {
        title: "Assessment pending review",
        body: "An admission assessment requires evaluation.",
      };
    case "ADMISSION_STATUS_CHANGED":
      return {
        title: "Admission status updated",
        body: "An admission status update requires your attention.",
      };
    case "EMAIL_DELIVERY_FAILURE":
      return {
        title: "Email delivery alert",
        body: "An outbound admissions email delivery failed. Open Email Center to review.",
      };
    case "WHATSAPP_DELIVERY_FAILURE":
      return {
        title: "WhatsApp delivery alert",
        body: "An outbound WhatsApp delivery failed. Open WhatsApp Ops to review.",
      };
    case "WEBSITE_INTEGRATION_FAILURE":
      return {
        title: "Website integration alert",
        body: "An admissions lead integration reported a failure. Review Integrations.",
      };
    case "SYSTEM_WORKFLOW_FAILURE":
      return {
        title: "Workflow alert",
        body: "An admissions background workflow requires administrator attention.",
      };
  }
}

export function realtimeTopicForUser(institutionId: string, userId: string): string {
  return `notifications:${institutionId}:${userId}`;
}

export function isSafeRelativeAppPath(path: string | null | undefined): path is string {
  if (!path) return false;
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return false;
  if (/[\r\n\0]/.test(path)) return false;
  return true;
}

export function formatNotificationTimeIst(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function currentIstDateKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export const PUSH_RATE_LIMIT_MAX_PER_HOUR = 20;
export const DEFAULT_NOTIFICATION_TTL_DAYS = 90;
