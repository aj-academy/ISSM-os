import { addCivilDays, civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";

export const STAFF_MOOD_DEFAULT_TIMEZONE = "Asia/Kolkata";
export const STAFF_MOOD_COMMENT_MAX = 500;
export const STAFF_MOOD_HISTORY_LIMIT = 60;
/** Approved retention: keep individual mood responses and comments for 30 local days. */
export const STAFF_MOOD_RETENTION_DAYS = 30;

export const STAFF_MOOD_PRIVACY_NOTICE =
  "Optional staff wellbeing check-in. Participation is voluntary (Skip anytime). Your individual mood and comments are private to you. Authorized platform admins may see institution-level participation counts and aggregated mood trends only — never your individual responses. Records and comments are retained for 30 days, then deleted. Mood scores are never used for performance ratings or access control.";

export const STAFF_MOOD_OPTIONS = [
  { score: 1, label: "Very Low", emoji: "😞" },
  { score: 2, label: "Low", emoji: "😕" },
  { score: 3, label: "Okay", emoji: "😐" },
  { score: 4, label: "Good", emoji: "🙂" },
  { score: 5, label: "Great", emoji: "😄" },
] as const;

export type StaffMoodScore = (typeof STAFF_MOOD_OPTIONS)[number]["score"];
export type StaffMoodResponseStatus = "SUBMITTED" | "SKIPPED";

export function isStaffMoodScore(value: unknown): value is StaffMoodScore {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function staffMoodOptionFor(score: StaffMoodScore) {
  return STAFF_MOOD_OPTIONS.find((option) => option.score === score) ?? STAFF_MOOD_OPTIONS[2];
}

/** Civil YYYY-MM-DD for the institution timezone, falling back to Asia/Kolkata. */
export function staffMoodCivilToday(timeZone: string | null | undefined): string {
  const zone =
    typeof timeZone === "string" && timeZone.trim().length > 0
      ? timeZone.trim()
      : STAFF_MOOD_DEFAULT_TIMEZONE;
  return civilTodayInTimeZone(zone) ?? civilTodayInTimeZone(STAFF_MOOD_DEFAULT_TIMEZONE) ?? "1970-01-01";
}

/** Oldest retained civil check-in date (inclusive) for the institution timezone. */
export function staffMoodRetentionCutoffDate(
  timeZone: string | null | undefined,
  retentionDays: number = STAFF_MOOD_RETENTION_DAYS,
): string {
  const days = Number.isFinite(retentionDays) ? Math.max(1, Math.floor(retentionDays)) : STAFF_MOOD_RETENTION_DAYS;
  return addCivilDays(staffMoodCivilToday(timeZone), -days);
}

export function clampStaffMoodReportFromDate(
  fromDate: string,
  timeZone: string | null | undefined,
  retentionDays: number = STAFF_MOOD_RETENTION_DAYS,
): string {
  const cutoff = staffMoodRetentionCutoffDate(timeZone, retentionDays);
  return fromDate < cutoff ? cutoff : fromDate;
}

/**
 * Staff-facing check-in only. Pure STUDENT identities are excluded.
 * Users with no platform roles (e.g. admissions membership only) remain eligible.
 */
export function isStaffMoodCheckinEligible(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
): boolean {
  if (moduleRoles.length > 0) return true;
  const nonStudent = roles.filter((role) => role !== "STUDENT");
  if (nonStudent.length > 0) return true;
  if (roles.length === 0) return true;
  return false;
}

export function moodCheckinSessionKey(userId: string, checkinDate: string): string {
  return `issm-staff-mood-checkin:${userId}:${checkinDate}`;
}
