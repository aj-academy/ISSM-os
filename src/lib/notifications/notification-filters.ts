import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import type { NotificationDatePreset } from "@/types/notifications";

export const NOTIFICATION_DATE_PRESETS: readonly NotificationDatePreset[] = [
  "ALL",
  "TODAY",
  "YESTERDAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "CUSTOM",
] as const;

export const NOTIFICATION_DATE_PRESET_LABELS: Record<NotificationDatePreset, string> = {
  ALL: "All Time",
  TODAY: "Today",
  YESTERDAY: "Yesterday",
  LAST_7_DAYS: "Last 7 Days",
  LAST_30_DAYS: "Last 30 Days",
  CUSTOM: "Custom Date Range",
};

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SOURCE_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_\- ]{0,63}$/;

export function parseNotificationDatePreset(raw: unknown): NotificationDatePreset {
  if (typeof raw !== "string") return "ALL";
  const normalized = raw.trim().toUpperCase();
  if ((NOTIFICATION_DATE_PRESETS as readonly string[]).includes(normalized)) {
    return normalized as NotificationDatePreset;
  }
  return "ALL";
}

export function parseNotificationDateOnly(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return DATE_ONLY_RE.test(trimmed) ? trimmed : null;
}

export function parseNotificationSourceCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toUpperCase() === "ALL") return null;
  if (!SOURCE_CODE_RE.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

export type ResolvedNotificationDateRange = {
  preset: NotificationDatePreset;
  fromIso: string | null;
  toIso: string | null;
  label: string;
};

export function resolveNotificationDateRange(options: {
  datePreset: NotificationDatePreset;
  from?: string | null;
  to?: string | null;
  timeZone?: string | null;
  now?: Date;
}): ResolvedNotificationDateRange {
  const { datePreset, from, to, timeZone, now } = options;
  if (datePreset === "ALL") {
    return {
      preset: "ALL",
      fromIso: null,
      toIso: null,
      label: NOTIFICATION_DATE_PRESET_LABELS.ALL,
    };
  }
  const resolved = resolveInstitutionDateRange({
    preset: datePreset,
    customFrom: from ?? null,
    customTo: to ?? null,
    timeZone,
    now,
  });
  return {
    preset: datePreset,
    fromIso: resolved.fromIso,
    toIso: resolved.toIso,
    label: resolved.label,
  };
}
