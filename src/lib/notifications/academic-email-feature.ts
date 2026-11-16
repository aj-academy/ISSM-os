/**
 * Academics assessment / announcement email fan-out gates (pure).
 * Institution email.events policy defaults remain false; these env gates
 * keep mutation-side hooks inert until product explicitly enables them.
 */

function truthyFlag(raw: string | undefined | null): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

/** When false (default), assessment schedule/reschedule/cancel does not emit notification_events. */
export function isAcademicsAssessmentNotificationsEnabled(
  raw: string | undefined | null = process.env.ISSM_ACADEMICS_ASSESSMENT_NOTIFICATIONS_ENABLED,
): boolean {
  return truthyFlag(raw);
}

/**
 * Announcement email/in-app fan-out stays off until audience model supports
 * assignment-scoped recipients (see announcementAudienceSupportedWithoutSchema).
 */
export function isAcademicsAnnouncementEmailEnabled(
  raw: string | undefined | null = process.env.ISSM_ACADEMICS_ANNOUNCEMENT_EMAIL_ENABLED,
): boolean {
  return truthyFlag(raw);
}
