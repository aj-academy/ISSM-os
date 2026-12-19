/**
 * Deterministic admissions datetime display.
 * Prefer institution IANA timezone; fall back to Asia/Kolkata (never browser-local).
 * Human text is DD/MM/YY via the shared display formatter.
 */

import {
  ISSM_DISPLAY_TIME_ZONE,
  formatDisplayDate,
  formatDisplayDateTime,
  formatDisplayTime,
} from "@/lib/datetime/display-format";
import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";

function resolveDisplayZone(timeZone?: string | null): string {
  const trimmed = timeZone?.trim() ?? "";
  if (trimmed && isValidIanaTimeZone(trimmed)) return trimmed;
  return ISSM_DISPLAY_TIME_ZONE;
}

export function formatAdmissionDateTime(
  value: string | null | undefined,
  timeZone?: string | null,
): string {
  return formatDisplayDateTime(value, {
    timeZone: resolveDisplayZone(timeZone),
    fallbackTimeZone: ISSM_DISPLAY_TIME_ZONE,
  });
}

/** Date portion of {@link formatAdmissionDateTime}. Same zone on server and client. */
export function formatAdmissionDate(
  value: string | null | undefined,
  timeZone?: string | null,
): string {
  return formatDisplayDate(value, {
    timeZone: resolveDisplayZone(timeZone),
    fallbackTimeZone: ISSM_DISPLAY_TIME_ZONE,
  });
}

/** Clock portion of {@link formatAdmissionDateTime}, or null when the value is empty. */
export function formatAdmissionClock(
  value: string | null | undefined,
  timeZone?: string | null,
): string | null {
  if (!value) return null;
  const clock = formatDisplayTime(value, {
    timeZone: resolveDisplayZone(timeZone),
    fallbackTimeZone: ISSM_DISPLAY_TIME_ZONE,
    fallback: "",
  });
  return clock || null;
}
