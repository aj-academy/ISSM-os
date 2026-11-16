export const NOTIFICATION_EVENT_KEYS = [
  "TIMETABLE_CREATED",
  "TIMETABLE_UPDATED",
  "TIMETABLE_CANCELLED",
  "TIMETABLE_RESCHEDULED",
  "ASSESSMENT_CREATED",
  "ASSESSMENT_UPDATED",
  "MARKS_PUBLISHED",
  "DOCUMENT_REQUESTED",
  "DOCUMENT_REJECTED",
  "DOCUMENT_VERIFIED",
  "ANNOUNCEMENT_PUBLISHED",
  "ATTENDANCE_WARNING",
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
