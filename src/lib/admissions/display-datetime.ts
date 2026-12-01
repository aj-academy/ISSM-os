/**
 * Deterministic admissions datetime display.
 * Prefer institution IANA timezone; fall back to UTC (never browser-local).
 * Human text is DD/MM/YY via the shared display formatter.
 */

import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatDisplayTime,
} from "@/lib/datetime/display-format";
import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";

function resolveDisplayZone(timeZone?: string | null): string {
  const trimmed = timeZone?.trim() ?? "";
  if (trimmed && isValidIanaTimeZone(trimmed)) return trimmed;
  return "UTC";
}

export function formatAdmissionDateTime(
  value: string | null | undefined,
  timeZone?: string | null,
): string {
  return formatDisplayDateTime(value, {
    timeZone: resolveDisplayZone(timeZone),
    fallbackTimeZone: "UTC",
  });
}

/** Date portion of {@link formatAdmissionDateTime}. Same zone on server and client. */
export function formatAdmissionDate(
  value: string | null | undefined,
  timeZone?: string | null,
): string {
  return formatDisplayDate(value, {
    timeZone: resolveDisplayZone(timeZone),
    fallbackTimeZone: "UTC",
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
    fallbackTimeZone: "UTC",
    fallback: "",
  });
  return clock || null;
}
