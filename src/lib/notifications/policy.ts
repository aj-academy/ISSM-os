import { ACTIVE_EMAIL_EVENT_KEYS, type ActiveEmailEventKey, type NotificationEventKey } from "@/types/notifications";

export const DEFAULT_EMAIL_EVENT_POLICY: Record<ActiveEmailEventKey, boolean> = {
  TIMETABLE_CREATED: false,
  TIMETABLE_UPDATED: false,
  TIMETABLE_CANCELLED: false,
  TIMETABLE_RESCHEDULED: false,
  ASSESSMENT_CREATED: false,
  ASSESSMENT_UPDATED: false,
  ANNOUNCEMENT_PUBLISHED: false,
};

export function isEmailRequested(
  policy: Partial<Record<string, boolean>> | null | undefined,
  eventKey: NotificationEventKey,
) {
  return Boolean(policy?.[eventKey]);
}

export function normalizeEmailEventPolicy(value: unknown): Record<ActiveEmailEventKey, boolean> {
  const input = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const next = { ...DEFAULT_EMAIL_EVENT_POLICY };
  for (const key of ACTIVE_EMAIL_EVENT_KEYS) {
    if (typeof input[key] === "boolean") {
      next[key] = input[key];
    }
  }
  return next;
}

export function inAppRequired(_eventKey: NotificationEventKey) {
  return true;
}
