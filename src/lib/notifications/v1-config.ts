/**
 * ISSM Notifications V1 — shared pure configuration, event taxonomy,
 * privacy-safe push copy, and feature-flag helpers.
 *
 * No server-only secrets here. Feature flags default OFF everywhere.
 */
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  ISSM_NOTIFICATION_APP_NAME,
  ISSM_NOTIFICATION_BADGE_PATH,
  ISSM_NOTIFICATION_ICON_PATH,
  NOTIFICATION_TEMPLATE_REGISTRY,
  buildWebPushTemplatePayload,
  resolveNotificationTemplate,
  type NotificationTemplateDefinition,
  type WebPushTemplatePayload,
} from "@/lib/notifications/template-registry";

export const ISSM_NOTIFICATIONS_ENABLED_ENV = "ISSM_NOTIFICATIONS_ENABLED";
export const ISSM_WEB_PUSH_ENABLED_ENV = "ISSM_WEB_PUSH_ENABLED";
export const ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY_ENV =
  "ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY";
export const ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT_ENV = "ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT";

export {
  ISSM_NOTIFICATION_APP_NAME,
  ISSM_NOTIFICATION_BADGE_PATH,
  ISSM_NOTIFICATION_ICON_PATH,
  NOTIFICATION_TEMPLATE_REGISTRY,
  buildWebPushTemplatePayload,
  resolveNotificationTemplate,
  type NotificationTemplateDefinition,
  type WebPushTemplatePayload,
};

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

/**
 * Returns a validated UTC ISO cutover timestamp when `ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT`
 * is set, preventing pre-activation historical domain events from replaying stale alerts.
 */
export function getNotificationsEventCutoverIso(
  raw: string | undefined | null = process.env.ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT,
): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) return null;
  return new Date(parsedMs).toISOString();
}

export function isEventBeforeNotificationCutover(
  occurredAtIso: string | null | undefined,
  cutoverIso: string | null = getNotificationsEventCutoverIso(),
): boolean {
  if (!cutoverIso || !occurredAtIso) return false;
  const cutoverMs = Date.parse(cutoverIso);
  const occurredMs = Date.parse(String(occurredAtIso));
  if (!Number.isFinite(cutoverMs) || !Number.isFinite(occurredMs)) return false;
  return occurredMs < cutoverMs;
}

export const ADMISSIONS_NOTIFICATION_EVENT_TYPES = [
  "NEW_LEAD_RECEIVED",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "LEAD_UNASSIGNED",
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
  if (!String(eventType ?? "").trim()) return "ADMISSIONS_LEADS";
  return resolveNotificationTemplate(eventType).category;
}

export function defaultPriorityForEventType(eventType: IssmNotificationEventType): NotificationPriority {
  return resolveNotificationTemplate(eventType).priority;
}

export function dbEventKeyForNotificationEventType(
  eventType: IssmNotificationEventType | string,
): string {
  return resolveNotificationTemplate(eventType).dbEventKey;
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
 * emails, DOBs, tokens, or internal diagnostic strings. Always uses the centralized registry.
 */
export function safePushCopyForEvent(eventType: IssmNotificationEventType): {
  title: string;
  body: string;
} {
  const tpl = resolveNotificationTemplate(eventType);
  return { title: tpl.title, body: tpl.body };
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
  return formatDisplayDateTime(iso, { timeZone: "Asia/Kolkata", fallback: "" });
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
export const IN_APP_ASSIGNMENT_BURST_LIMIT_PER_MINUTE = 10;
export const DEFAULT_NOTIFICATION_TTL_DAYS = 90;
