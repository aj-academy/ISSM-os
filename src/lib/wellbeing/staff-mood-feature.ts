/**
 * Staff daily mood check-in master gate.
 * Default OFF until controlled Production pilot authorization sets
 * ISSM_STAFF_MOOD_CHECKIN_ENABLED=true (or 1/yes).
 * Disabling must never affect authentication or other dashboards.
 */

function truthyFlag(raw: string | undefined | null): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

export const STAFF_MOOD_CHECKIN_ENABLED_ENV = "ISSM_STAFF_MOOD_CHECKIN_ENABLED";

export function isStaffMoodCheckinEnabled(
  raw: string | undefined | null = process.env.ISSM_STAFF_MOOD_CHECKIN_ENABLED,
): boolean {
  return truthyFlag(raw);
}
