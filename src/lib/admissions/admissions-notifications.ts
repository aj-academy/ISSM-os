/**
 * Pure types, RBAC helpers, and validation for the Admissions Notifications Hub
 * (check inbox notifications + create & send Admissions team notifications).
 */

export const ADMISSIONS_NOTIFICATION_AUDIENCES = [
  "ALL_STAFF",
  "COUNSELLORS",
  "MANAGERS",
  "SELECTED",
] as const;

export type AdmissionsNotificationAudience =
  (typeof ADMISSIONS_NOTIFICATION_AUDIENCES)[number];

export const ADMISSIONS_NOTIFICATION_AUDIENCE_LABELS: Record<
  AdmissionsNotificationAudience,
  string
> = {
  ALL_STAFF: "All Admissions Staff",
  COUNSELLORS: "All Counsellors",
  MANAGERS: "Admins & Managers",
  SELECTED: "Selected Staff",
};

export const ADMISSIONS_NOTIFICATION_PRIORITIES = ["NORMAL", "HIGH", "URGENT"] as const;
export type AdmissionsNotificationPriority =
  (typeof ADMISSIONS_NOTIFICATION_PRIORITIES)[number];

export const ADMISSIONS_NOTIFICATION_PRIORITY_LABELS: Record<
  AdmissionsNotificationPriority,
  string
> = {
  NORMAL: "Normal",
  HIGH: "High",
  URGENT: "Urgent",
};

export const ADMISSIONS_NOTIFICATION_QUICK_LINKS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "/admissions/notifications", label: "Notifications (default)" },
  { value: "/admissions/leads", label: "Lead Desk" },
  { value: "/admissions/work", label: "Follow-ups / My Work" },
  { value: "/admissions/applications", label: "Applications" },
  { value: "/admissions/interviews", label: "Interviews" },
  { value: "/admissions/reports", label: "Reports" },
  { value: "/admissions/reports?report=SOURCE_LEAD", label: "Source-wise Lead Report" },
];

export type AdmissionsNotificationRecipientOption = {
  userId: string;
  fullName: string;
  email: string;
  roleCode: string;
};

export type SentAdmissionsNotificationItem = {
  eventId: string;
  title: string;
  bodyText: string;
  priority: AdmissionsNotificationPriority;
  audience: AdmissionsNotificationAudience;
  ctaPath: string;
  senderName: string;
  createdAt: string;
  recipientCount: number;
  deliveredCount: number;
  readCount: number;
  unreadCount: number;
};

export type ValidatedCreateAdmissionsNotificationInput = {
  title: string;
  message: string;
  priority: AdmissionsNotificationPriority;
  audience: AdmissionsNotificationAudience;
  recipientUserIds: string[];
  ctaPath: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CAN_CREATE_ROLES = new Set([
  "GLOBAL_SUPER_ADMIN",
  "SUPER_ADMIN",
  "MODULE_ADMIN",
  "ADMISSIONS_ADMIN",
  "ADMISSIONS_MANAGER",
]);

/**
 * Admins & Managers can create/send Admissions notifications;
 * all other active Admissions staff can check/read their notifications.
 */
export function canCreateAdmissionsNotification(role: string | null | undefined): boolean {
  if (!role) return false;
  return CAN_CREATE_ROLES.has(role.trim().toUpperCase());
}

export function isSafeAdmissionsCtaPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed.startsWith("/admissions")) return false;
  if (trimmed.startsWith("//") || trimmed.includes("\\")) return false;
  if (/[\r\n\0]/.test(trimmed)) return false;
  return trimmed.length <= 240;
}

export function validateCreateAdmissionsNotificationInput(raw: {
  title?: unknown;
  message?: unknown;
  priority?: unknown;
  audience?: unknown;
  recipientUserIds?: unknown;
  ctaPath?: unknown;
}):
  | { ok: true; data: ValidatedCreateAdmissionsNotificationInput }
  | { ok: false; error: string } {
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (title.length < 3 || title.length > 120) {
    return { ok: false, error: "Title must be between 3 and 120 characters." };
  }

  const message = typeof raw.message === "string" ? raw.message.trim() : "";
  if (message.length < 3 || message.length > 1500) {
    return { ok: false, error: "Message must be between 3 and 1,500 characters." };
  }

  const priorityRaw =
    typeof raw.priority === "string" ? raw.priority.trim().toUpperCase() : "NORMAL";
  if (!(ADMISSIONS_NOTIFICATION_PRIORITIES as readonly string[]).includes(priorityRaw)) {
    return { ok: false, error: "Select a valid priority (Normal, High, or Urgent)." };
  }
  const priority = priorityRaw as AdmissionsNotificationPriority;

  const audienceRaw =
    typeof raw.audience === "string" ? raw.audience.trim().toUpperCase() : "ALL_STAFF";
  if (!(ADMISSIONS_NOTIFICATION_AUDIENCES as readonly string[]).includes(audienceRaw)) {
    return { ok: false, error: "Select a valid target audience." };
  }
  const audience = audienceRaw as AdmissionsNotificationAudience;

  const recipientUserIds = Array.isArray(raw.recipientUserIds)
    ? Array.from(
        new Set(
          raw.recipientUserIds
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter((item) => UUID_RE.test(item)),
        ),
      )
    : [];

  if (audience === "SELECTED" && recipientUserIds.length === 0) {
    return { ok: false, error: "Select at least one staff member to notify." };
  }

  const ctaRaw =
    typeof raw.ctaPath === "string" && raw.ctaPath.trim().length > 0
      ? raw.ctaPath.trim()
      : "/admissions/notifications";
  if (!isSafeAdmissionsCtaPath(ctaRaw)) {
    return { ok: false, error: "Link must be a valid Admissions page path." };
  }

  return {
    ok: true,
    data: {
      title,
      message,
      priority,
      audience,
      recipientUserIds,
      ctaPath: ctaRaw,
    },
  };
}
