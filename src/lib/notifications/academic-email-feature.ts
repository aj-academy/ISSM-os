/**
 * Academics assessment / announcement email fan-out gates (pure).
 * Follow the shared notifications master switch used by Admissions so Academics
 * is not silently dark while Admissions notifications work on the same env.
 */

import { isNotificationsEnabled } from "@/lib/notifications/v1-config";

function truthyFlag(raw: string | undefined | null): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

/** Dedicated flag or master ISSM_NOTIFICATIONS_ENABLED. */
export function isAcademicsAssessmentNotificationsEnabled(
  raw: string | undefined | null = process.env.ISSM_ACADEMICS_ASSESSMENT_NOTIFICATIONS_ENABLED,
): boolean {
  return truthyFlag(raw) || isNotificationsEnabled();
}

/**
 * Announcement fan-out: dedicated flag or master notifications switch.
 * Audience resolution still scopes to authorized recipients in the emitter.
 */
export function isAcademicsAnnouncementEmailEnabled(
  raw: string | undefined | null = process.env.ISSM_ACADEMICS_ANNOUNCEMENT_EMAIL_ENABLED,
): boolean {
  return truthyFlag(raw) || isNotificationsEnabled();
}
