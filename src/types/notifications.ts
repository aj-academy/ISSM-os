export const NOTIFICATION_EVENT_KEYS = [
  "TIMETABLE_CREATED",
  "TIMETABLE_UPDATED",
  "TIMETABLE_CANCELLED",
  "TIMETABLE_RESCHEDULED",
  "ASSESSMENT_CREATED",
  "ASSESSMENT_UPDATED",
  "MARKS_PUBLISHED",
  "MARKS_SUBMITTED",
  "MARKS_LOCKED",
  "MARKS_CORRECTION_REQUESTED",
  "MARKS_CORRECTION_DECIDED",
  "DOCUMENT_REQUESTED",
  "DOCUMENT_SUBMITTED",
  "DOCUMENT_REJECTED",
  "DOCUMENT_VERIFIED",
  "STUDENT_ENROLLED",
  "ANNOUNCEMENT_PUBLISHED",
  "ATTENDANCE_WARNING",
  "ATTENDANCE_CORRECTION_REQUESTED",
  "ATTENDANCE_CORRECTION_DECIDED",
  "TEACHING_MATERIAL_PUBLISHED",
  "SUBJECT_FACULTY_ASSIGNED",
  "CLASS_TEACHER_ASSIGNED",
  "MENTOR_ASSIGNED",
  "FACULTY_DIRECT_NOTIFICATION",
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
  "EMAIL_DELIVERY_FAILURE",
  "WHATSAPP_DELIVERY_FAILURE",
  "WEBSITE_INTEGRATION_FAILURE",
  "SYSTEM_WORKFLOW_FAILURE",
] as const;

export type NotificationEventKey = (typeof NOTIFICATION_EVENT_KEYS)[number];

/**
 * Email-eligible Academics event keys exposed in institution email.events policy.
 * Defaults remain false (DEC-08). MARKS/DOCUMENT/ATTENDANCE stay reserved until product approval.
 */
export const ACTIVE_EMAIL_EVENT_KEYS = [
  "TIMETABLE_CREATED",
  "TIMETABLE_UPDATED",
  "TIMETABLE_CANCELLED",
  "TIMETABLE_RESCHEDULED",
  "ASSESSMENT_CREATED",
  "ASSESSMENT_UPDATED",
  "ANNOUNCEMENT_PUBLISHED",
] as const;

export type ActiveEmailEventKey = (typeof ACTIVE_EMAIL_EVENT_KEYS)[number];

export const NOTIFICATION_IMPORTANCE = ["NORMAL", "IMPORTANT"] as const;
export type NotificationImportance = (typeof NOTIFICATION_IMPORTANCE)[number];

export const EMAIL_DELIVERY_STATUSES = [
  "QUEUED",
  "PROCESSING",
  "PROVIDER_ACCEPTED",
  "DELIVERED",
  "FAILED",
  "BOUNCED",
  "SKIPPED",
] as const;
export type EmailDeliveryStatus = (typeof EMAIL_DELIVERY_STATUSES)[number];

export type NotificationRecipient = {
  userId: string;
  email: string;
  kind: "FACULTY" | "STUDENT";
};

export type NotificationItem = {
  id: string;
  title: string;
  bodyText: string;
  ctaPath: string | null;
  importance: NotificationImportance;
  readAt: string | null;
  createdAt: string;
};

export type EmailDeliveryAdminRow = {
  id: string;
  eventId: string;
  eventKey: string;
  toEmail: string;
  templateKey: string;
  status: EmailDeliveryStatus;
  attemptCount: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
};

export type DeliveryMonitorSummary = {
  eventId: string;
  eventKey: string;
  recipientCount: number;
  queued: number;
  accepted: number;
  delivered: number;
  failed: number;
  bounced: number;
  createdAt: string;
};

export type NotificationPriorityV1 = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export type NotificationCategoryV1 =
  | "ADMISSIONS_LEADS"
  | "ADMISSIONS_FOLLOWUPS"
  | "ADMISSIONS_APPLICATIONS"
  | "ADMISSIONS_INTERVIEWS"
  | "ADMISSIONS_ASSESSMENTS"
  | "ADMISSIONS_STATUS"
  | "OPERATIONS_ALERTS";

export type NotificationDatePreset =
  | "ALL"
  | "TODAY"
  | "YESTERDAY"
  | "LAST_7_DAYS"
  | "LAST_30_DAYS"
  | "CUSTOM";

export type NotificationSourceOption = {
  code: string;
  name: string;
};

export type NotificationItemV1 = NotificationItem & {
  eventType: string | null;
  category: string;
  priority: NotificationPriorityV1;
  targetType: string | null;
  targetId: string | null;
  leadSourceCode?: string | null;
  leadSourceLabel?: string | null;
};

export type PaginatedNotificationsResult = {
  enabled: boolean;
  items: NotificationItemV1[];
  unreadCount: number;
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
};

export type NotificationPreferenceRow = {
  category: NotificationCategoryV1;
  label: string;
  mandatoryInApp: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  nonCriticalEnabled: boolean;
};

export type PushDeviceItem = {
  id: string;
  deviceId: string;
  deviceLabel: string;
  platform: "DESKTOP_WEB" | "ANDROID_WEB" | "IOS_PWA" | "WEB" | "OTHER";
  userAgentSummary: string | null;
  enabled: boolean;
  failureCount: number;
  lastErrorCode: string | null;
  createdAt: string;
  lastSeenAt: string;
  disabledAt: string | null;
  disabledReason: string | null;
};

