/**
 * Deterministic admissions datetime display.
 * Prefer institution IANA timezone; fall back to UTC (never browser-local).
 */

import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function partsMap(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const map: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return map;
}

function resolveDisplayZone(timeZone?: string | null): string {
  const trimmed = timeZone?.trim() ?? "";
  if (trimmed && isValidIanaTimeZone(trimmed)) return trimmed;
  return "UTC";
}

export function formatAdmissionDateTime(
  value: string | null | undefined,
  timeZone?: string | null,
): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = partsMap(date, resolveDisplayZone(timeZone));
  const day = parts.day ?? "—";
  const monthIdx = Number(parts.month ?? "0") - 1;
  const month = MONTHS[monthIdx] ?? "—";
  const year = parts.year ?? "—";
  // Some ICU builds emit "24" for midnight with hour12:false; normalize for SSR/client parity.
  const hourRaw = parts.hour ?? "00";
  const hour = hourRaw === "24" ? "00" : hourRaw.padStart(2, "0");
  const minute = (parts.minute ?? "00").padStart(2, "0");
  return `${day} ${month} ${year}, ${hour}:${minute}`;
}

/** Date portion of {@link formatAdmissionDateTime}. Same zone on server and client. */
export function formatAdmissionDate(
  value: string | null | undefined,
  timeZone?: string | null,
): string {
  const formatted = formatAdmissionDateTime(value, timeZone);
  if (formatted === "—") return formatted;
  const comma = formatted.lastIndexOf(", ");
  return comma === -1 ? formatted : formatted.slice(0, comma);
}

/** Clock portion of {@link formatAdmissionDateTime}, or null when the value is empty. */
export function formatAdmissionClock(
  value: string | null | undefined,
  timeZone?: string | null,
): string | null {
  const formatted = formatAdmissionDateTime(value, timeZone);
  if (formatted === "—") return null;
  const comma = formatted.lastIndexOf(", ");
  if (comma === -1) return null;
  return formatted.slice(comma + 2);
}
