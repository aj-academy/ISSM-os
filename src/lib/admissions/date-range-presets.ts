/**
 * Shared date-range presets for Leads list / activity filters.
 * Bounds are UTC day edges for stable server-side filtering.
 */

export const ADMISSION_DATE_RANGE_PRESETS = [
  "ALL",
  "TODAY",
  "YESTERDAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "THIS_MONTH",
  "LAST_MONTH",
  "CUSTOM",
] as const;

export type AdmissionDateRangePreset = (typeof ADMISSION_DATE_RANGE_PRESETS)[number];

export const ADMISSION_DATE_RANGE_PRESET_LABELS: Record<AdmissionDateRangePreset, string> = {
  ALL: "All time",
  TODAY: "Today",
  YESTERDAY: "Yesterday",
  LAST_7_DAYS: "Last 7 Days",
  LAST_30_DAYS: "Last 30 Days",
  THIS_MONTH: "This Month",
  LAST_MONTH: "Last Month",
  CUSTOM: "Custom Range",
};

function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function endOfUtcDay(date: Date) {
  return new Date(startOfUtcDay(date).getTime() + 24 * 60 * 60 * 1000 - 1);
}

export function resolveDateRangePreset(
  preset: AdmissionDateRangePreset,
  customFrom?: string | null,
  customTo?: string | null,
  now = new Date(),
): { from: string | null; to: string | null } {
  if (preset === "ALL") return { from: null, to: null };
  if (preset === "CUSTOM") {
    const from = customFrom?.trim()
      ? startOfUtcDay(new Date(`${customFrom.trim()}T00:00:00.000Z`)).toISOString()
      : null;
    const to = customTo?.trim()
      ? endOfUtcDay(new Date(`${customTo.trim()}T00:00:00.000Z`)).toISOString()
      : null;
    return { from, to };
  }

  const today = startOfUtcDay(now);
  if (preset === "TODAY") {
    return { from: today.toISOString(), to: endOfUtcDay(now).toISOString() };
  }
  if (preset === "YESTERDAY") {
    const y = new Date(today);
    y.setUTCDate(y.getUTCDate() - 1);
    return { from: y.toISOString(), to: endOfUtcDay(y).toISOString() };
  }
  if (preset === "LAST_7_DAYS") {
    const from = new Date(today);
    from.setUTCDate(from.getUTCDate() - 6);
    return { from: from.toISOString(), to: endOfUtcDay(now).toISOString() };
  }
  if (preset === "LAST_30_DAYS") {
    const from = new Date(today);
    from.setUTCDate(from.getUTCDate() - 29);
    return { from: from.toISOString(), to: endOfUtcDay(now).toISOString() };
  }
  if (preset === "THIS_MONTH") {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return { from: from.toISOString(), to: endOfUtcDay(now).toISOString() };
  }
  // LAST_MONTH
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59, 999));
  return { from: from.toISOString(), to: to.toISOString() };
}
