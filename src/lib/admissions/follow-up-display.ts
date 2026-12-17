/**
 * Lead / call follow-up due labels for desk tables.
 * Relative day word + absolute slash date (dd/mm/yyyy), never a second relative word.
 */

import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function civilDateInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function addCivilDays(civil: string, days: number): string {
  const [year, month, day] = civil.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function resolveZone(timeZone?: string | null): string {
  const trimmed = timeZone?.trim() ?? "";
  return trimmed && isValidIanaTimeZone(trimmed) ? trimmed : "UTC";
}

/** Absolute follow-up stamp: dd/mm/yyyy, HH:mm */
export function formatFollowUpDateTime(
  value: string,
  timeZone?: string | null,
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const zone = resolveZone(timeZone);
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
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
  const day = map.day;
  const month = map.month;
  const year = map.year;
  const hour = map.hour === "24" ? "00" : map.hour;
  const minute = map.minute;
  if (!day || !month || !year || hour == null || minute == null) return "";
  return `${pad(Number(day))}/${pad(Number(month))}/${year}, ${pad(Number(hour))}:${pad(Number(minute))}`;
}

export type FollowUpDisplayTone = "danger" | "warning" | "info" | "neutral";

export function followUpDisplayLabel(
  value: string | null | undefined,
  timeZone?: string | null,
): { label: string; tone: FollowUpDisplayTone } {
  if (!value?.trim()) return { label: "", tone: "neutral" };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { label: "", tone: "neutral" };
  const zone = resolveZone(timeZone);
  const formatted = formatFollowUpDateTime(value, zone);
  if (!formatted) return { label: "", tone: "neutral" };
  const due = civilDateInZone(date, zone);
  const today = civilDateInZone(new Date(), zone);
  if (due < today) return { label: `Overdue · ${formatted}`, tone: "danger" };
  if (due === today) return { label: `Today · ${formatted}`, tone: "warning" };
  if (due === addCivilDays(today, 1)) return { label: `Tomorrow · ${formatted}`, tone: "info" };
  if (due === addCivilDays(today, 2)) return { label: `Day after · ${formatted}`, tone: "info" };
  return { label: formatted, tone: "neutral" };
}
