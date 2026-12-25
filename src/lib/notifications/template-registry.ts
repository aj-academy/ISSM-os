/**
 * ISSM Notifications V1 — Centralized Notification Template Registry.
 *
 * Shared across In-App Inbox, Realtime Bell, Desktop Chrome/Edge Push,
 * Android Chrome/PWA Push, and eligible iOS Home Screen PWA Push.
 *
 * Lock-screen / Web Push copy MUST NEVER expose applicant names, emails,
 * phone numbers, tokens, or internal diagnostic strings.
 */
import type {
  IssmNotificationEventType,
  NotificationCategory,
  NotificationPriority,
} from "./v1-config";

export const ISSM_NOTIFICATION_APP_NAME = "ISSM College OS";
export const ISSM_NOTIFICATION_ICON_PATH = "/icons/icon-192.png";
export const ISSM_NOTIFICATION_BADGE_PATH = "/icons/icon-192.png";

export type NotificationTemplateDefinition = {
  eventType: IssmNotificationEventType;
  /** Database-permitted notification_events.event_key (preserves schema without migrations). */
  dbEventKey: string;
  label: string;
  title: string;
  body: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  defaultCtaPath: string;
  ttlDays: number;
};

export const NOTIFICATION_TEMPLATE_ALIASES: Record<string, IssmNotificationEventType> = {
  OWNERSHIP_REMOVED: "LEAD_UNASSIGNED",
};

export const NOTIFICATION_TEMPLATE_REGISTRY: Record<
  IssmNotificationEventType,
  NotificationTemplateDefinition
> = {
  NEW_LEAD_RECEIVED: {
    eventType: "NEW_LEAD_RECEIVED",
    dbEventKey: "NEW_LEAD_RECEIVED",
    label: "New Lead Received",
    title: "New Lead Added",
    body: "A new admissions lead has been received. Open ISSM to review it.",
    category: "ADMISSIONS_LEADS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/leads",
    ttlDays: 90,
  },
  LEAD_ASSIGNED: {
    eventType: "LEAD_ASSIGNED",
    dbEventKey: "LEAD_ASSIGNED",
    label: "Lead Assigned",
    title: "New Lead Assigned",
    body: "A new admissions lead has been assigned to you. Open ISSM to view the details.",
    category: "ADMISSIONS_LEADS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/leads",
    ttlDays: 90,
  },
  LEAD_REASSIGNED: {
    eventType: "LEAD_REASSIGNED",
    dbEventKey: "LEAD_REASSIGNED",
    label: "Lead Reassigned",
    title: "Lead Reassigned to You",
    body: "A lead has been reassigned to you. Open ISSM to review it.",
    category: "ADMISSIONS_LEADS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/leads",
    ttlDays: 90,
  },
  LEAD_UNASSIGNED: {
    eventType: "LEAD_UNASSIGNED",
    dbEventKey: "LEAD_REASSIGNED",
    label: "Lead Ownership Updated",
    title: "Lead Assignment Updated",
    body: "A lead is no longer assigned to you. Open ISSM for details.",
    category: "ADMISSIONS_LEADS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/leads",
    ttlDays: 90,
  },
  DUPLICATE_LEAD_DETECTED: {
    eventType: "DUPLICATE_LEAD_DETECTED",
    dbEventKey: "DUPLICATE_LEAD_DETECTED",
    label: "Duplicate Lead Detected",
    title: "Duplicate Lead Detected",
    body: "An enquiry matching an existing admissions lead needs review.",
    category: "ADMISSIONS_LEADS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/leads",
    ttlDays: 90,
  },
  IMPORT_LEAD_SUMMARY: {
    eventType: "IMPORT_LEAD_SUMMARY",
    dbEventKey: "IMPORT_LEAD_SUMMARY",
    label: "Lead Import Summary",
    title: "Lead Import Summary",
    body: "A lead import batch has finished processing in Admissions CRM.",
    category: "ADMISSIONS_LEADS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/imports",
    ttlDays: 90,
  },
  LEAD_DELETED: {
    eventType: "LEAD_DELETED",
    dbEventKey: "LEAD_DELETED",
    label: "Lead Deleted",
    title: "Lead Deleted",
    body: "An admissions lead was deleted and is available for review in Deleted Leads.",
    category: "ADMISSIONS_LEADS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/deleted-leads",
    ttlDays: 90,
  },
  FOLLOWUP_DUE: {
    eventType: "FOLLOWUP_DUE",
    dbEventKey: "FOLLOWUP_DUE",
    label: "Follow-Up Due",
    title: "Follow-Up Due",
    body: "You have an admissions follow-up due. Open ISSM to take action.",
    category: "ADMISSIONS_FOLLOWUPS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/leads",
    ttlDays: 30,
  },
  FOLLOWUP_OVERDUE: {
    eventType: "FOLLOWUP_OVERDUE",
    dbEventKey: "FOLLOWUP_OVERDUE",
    label: "Follow-Up Overdue",
    title: "Follow-Up Overdue",
    body: "An admissions follow-up is overdue. Open ISSM to review it.",
    category: "ADMISSIONS_FOLLOWUPS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/leads",
    ttlDays: 30,
  },
  APPLICATION_SUBMITTED: {
    eventType: "APPLICATION_SUBMITTED",
    dbEventKey: "APPLICATION_SUBMITTED",
    label: "Application Submitted",
    title: "Application Submitted",
    body: "A new application has been submitted for review in ISSM.",
    category: "ADMISSIONS_APPLICATIONS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/applications",
    ttlDays: 90,
  },
  APPLICATION_STATUS_CHANGED: {
    eventType: "APPLICATION_STATUS_CHANGED",
    dbEventKey: "APPLICATION_STATUS_CHANGED",
    label: "Application Status Updated",
    title: "Application Updated",
    body: "An admissions application requires review in ISSM.",
    category: "ADMISSIONS_APPLICATIONS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/applications",
    ttlDays: 90,
  },
  INTERVIEW_SCHEDULED: {
    eventType: "INTERVIEW_SCHEDULED",
    dbEventKey: "INTERVIEW_SCHEDULED",
    label: "Interview Scheduled",
    title: "Interview Scheduled",
    body: "An admissions interview has been scheduled. Open ISSM for details.",
    category: "ADMISSIONS_INTERVIEWS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/interviews",
    ttlDays: 60,
  },
  INTERVIEW_RESCHEDULED: {
    eventType: "INTERVIEW_RESCHEDULED",
    dbEventKey: "INTERVIEW_RESCHEDULED",
    label: "Interview Rescheduled",
    title: "Interview Rescheduled",
    body: "An admissions interview schedule has been updated.",
    category: "ADMISSIONS_INTERVIEWS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/interviews",
    ttlDays: 60,
  },
  ASSESSMENT_PENDING: {
    eventType: "ASSESSMENT_PENDING",
    dbEventKey: "ASSESSMENT_PENDING",
    label: "Assessment Pending Evaluation",
    title: "Assessment Pending Evaluation",
    body: "An admissions assessment is awaiting evaluation.",
    category: "ADMISSIONS_ASSESSMENTS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/queues/assessments",
    ttlDays: 60,
  },
  ADMISSION_STATUS_CHANGED: {
    eventType: "ADMISSION_STATUS_CHANGED",
    dbEventKey: "ADMISSION_STATUS_CHANGED",
    label: "Admission Status Updated",
    title: "Admission Status Updated",
    body: "An admission offer or confirmation status has been updated.",
    category: "ADMISSIONS_STATUS",
    priority: "NORMAL",
    defaultCtaPath: "/admissions/offers",
    ttlDays: 90,
  },
  EMAIL_DELIVERY_FAILURE: {
    eventType: "EMAIL_DELIVERY_FAILURE",
    dbEventKey: "EMAIL_DELIVERY_FAILURE",
    label: "Email Delivery Alert",
    title: "Email Delivery Alert",
    body: "An outbound admissions email failed. Open Email Center to review.",
    category: "OPERATIONS_ALERTS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/communications/email-campaigns",
    ttlDays: 30,
  },
  WHATSAPP_DELIVERY_FAILURE: {
    eventType: "WHATSAPP_DELIVERY_FAILURE",
    dbEventKey: "WHATSAPP_DELIVERY_FAILURE",
    label: "WhatsApp Delivery Alert",
    title: "WhatsApp Delivery Alert",
    body: "An outbound WhatsApp message failed. Open WhatsApp Ops to review.",
    category: "OPERATIONS_ALERTS",
    priority: "HIGH",
    defaultCtaPath: "/admissions/communications/whatsapp-campaigns",
    ttlDays: 30,
  },
  WEBSITE_INTEGRATION_FAILURE: {
    eventType: "WEBSITE_INTEGRATION_FAILURE",
    dbEventKey: "WEBSITE_INTEGRATION_FAILURE",
    label: "Website Integration Alert",
    title: "Website Integration Alert",
    body: "An admissions lead integration reported a failure. Review Integrations.",
    category: "OPERATIONS_ALERTS",
    priority: "URGENT",
    defaultCtaPath: "/admissions/integrations",
    ttlDays: 30,
  },
  SYSTEM_WORKFLOW_FAILURE: {
    eventType: "SYSTEM_WORKFLOW_FAILURE",
    dbEventKey: "SYSTEM_WORKFLOW_FAILURE",
    label: "Workflow Alert",
    title: "Workflow Alert",
    body: "An admissions background workflow requires administrator review.",
    category: "OPERATIONS_ALERTS",
    priority: "URGENT",
    defaultCtaPath: "/admissions/automation/operations",
    ttlDays: 30,
  },
};

export function resolveNotificationTemplate(
  rawEventType: string | null | undefined,
): NotificationTemplateDefinition {
  const normalized = String(rawEventType ?? "").trim().toUpperCase();
  const aliased = NOTIFICATION_TEMPLATE_ALIASES[normalized] ?? normalized;
  if (aliased in NOTIFICATION_TEMPLATE_REGISTRY) {
    return NOTIFICATION_TEMPLATE_REGISTRY[aliased as IssmNotificationEventType];
  }
  return NOTIFICATION_TEMPLATE_REGISTRY.NEW_LEAD_RECEIVED;
}

export type WebPushTemplatePayload = {
  appName: string;
  title: string;
  body: string;
  icon: string;
  badge: string;
  tag: string;
  url: string;
};

export function buildWebPushTemplatePayload(
  rawEventType: string | null | undefined,
  notificationId: string,
): WebPushTemplatePayload {
  const tpl = resolveNotificationTemplate(rawEventType);
  return {
    appName: ISSM_NOTIFICATION_APP_NAME,
    title: tpl.title,
    body: tpl.body,
    icon: ISSM_NOTIFICATION_ICON_PATH,
    badge: ISSM_NOTIFICATION_BADGE_PATH,
    tag: `issm-notif-${notificationId}`,
    url: `/api/notifications/${encodeURIComponent(String(notificationId))}/open`,
  };
}

