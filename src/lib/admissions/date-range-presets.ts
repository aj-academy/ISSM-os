/**
 * Shared date-range presets for Leads list / activity / calls filters.
 * Bounds use institution timezone when provided; otherwise UTC.
 */

import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";

export const ADMISSION_DATE_RANGE_PRESETS = [
  "ALL",
  "TODAY",
  "YESTERDAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "THIS_MONTH",
  "LAST_MONTH",
  "LAST_2_MONTHS",
  "LAST_3_MONTHS",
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
  LAST_2_MONTHS: "Last 2 Months",
  LAST_3_MONTHS: "Last 3 Months",
  CUSTOM: "Custom Range",
};

/** Lead Desk Quick dropdown — kept short and CRM-friendly. */
export const LEAD_DESK_QUICK_DATE_PRESETS = [
  "TODAY",
  "YESTERDAY",
  "THIS_MONTH",
  "LAST_2_MONTHS",
  "LAST_3_MONTHS",
] as const satisfies readonly AdmissionDateRangePreset[];

/**
 * Resolve preset to UTC ISO bounds for timestamptz queries.
 * Pass institution timezone when available.
 */
export function resolveDateRangePreset(
  preset: AdmissionDateRangePreset,
  customFrom?: string | null,
  customTo?: string | null,
  now = new Date(),
  timeZone?: string | null,
): { from: string | null; to: string | null } {
  const range = resolveInstitutionDateRange({
    preset,
    customFrom,
    customTo,
    timeZone,
    now,
  });
  return { from: range.fromIso, to: range.toIso };
}
