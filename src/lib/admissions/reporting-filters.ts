/**
 * Admissions MIS + Performance Reports — shared filter model.
 *
 * Every report (and the Command Center dashboard) resolves the same filter
 * shape so date-range and dimension filtering behave identically everywhere.
 *
 * Date presets use institution timezone when provided (via
 * `resolveInstitutionDateRange`), falling back to UTC when timezone is missing.
 */

import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";

export const ADMISSIONS_REPORT_DATE_PRESETS = [
  "TODAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "THIS_MONTH",
  "PREVIOUS_MONTH",
  "CUSTOM",
] as const;
export type AdmissionsReportDatePreset = (typeof ADMISSIONS_REPORT_DATE_PRESETS)[number];

export const ADMISSIONS_REPORT_DATE_PRESET_LABELS: Record<AdmissionsReportDatePreset, string> = {
  TODAY: "Today",
  LAST_7_DAYS: "Last 7 days",
  LAST_30_DAYS: "Last 30 days",
  THIS_MONTH: "This month",
  PREVIOUS_MONTH: "Previous month",
  CUSTOM: "Custom range",
};

/** Raw filter shape accepted/produced across the reporting layer and UI. */
export type AdmissionsReportFilters = {
  datePreset: AdmissionsReportDatePreset;
  /** yyyy-mm-dd, only meaningful when datePreset === "CUSTOM" */
  from: string | null;
  /** yyyy-mm-dd, only meaningful when datePreset === "CUSTOM" */
  to: string | null;
  cycleId: string | null;
  intakeId: string | null;
  programmeId: string | null;
  offeringId: string | null;
  awardingUniversityId: string | null;
  counsellorUserId: string | null;
  source: string | null;
  leadStatus: string | null;
  applicationStatus: string | null;
  /** Lead report only: ASSIGNED | UNASSIGNED | null (all). */
  assignedState: "ASSIGNED" | "UNASSIGNED" | null;
};

export const DEFAULT_ADMISSIONS_REPORT_FILTERS: AdmissionsReportFilters = {
  datePreset: "LAST_30_DAYS",
  from: null,
  to: null,
  cycleId: null, // Applied on lead/application paths via offering→intake→cycle; omitted from UI where unsupported.
  intakeId: null,
  programmeId: null,
  offeringId: null,
  awardingUniversityId: null,
  counsellorUserId: null,
  source: null,
  leadStatus: null,
  applicationStatus: null,
  assignedState: null,
};

export type AdmissionsResolvedDateRange = {
  fromIso: string;
  toIso: string;
  label: string;
  timeZone?: string;
  usedFallbackUtc?: boolean;
};

/**
 * Resolves a filter's date preset into a concrete UTC [fromIso, toIso] range
 * using the institution timezone when provided (UTC fallback).
 */
export function resolveReportingDateRange(
  filters: Pick<AdmissionsReportFilters, "datePreset" | "from" | "to">,
  now: Date = new Date(),
  timeZone?: string | null,
): AdmissionsResolvedDateRange {
  const range = resolveInstitutionDateRange({
    preset: filters.datePreset,
    customFrom: filters.from,
    customTo: filters.to,
    timeZone,
    now,
  });
  return {
    fromIso: range.fromIso ?? new Date(0).toISOString(),
    toIso: range.toIso ?? new Date().toISOString(),
    label: range.label,
    timeZone: range.timeZone,
    usedFallbackUtc: range.usedFallbackUtc,
  };
}

function readString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readUuid(value: unknown): string | null {
  const str = readString(value);
  return str && UUID_RE.test(str) ? str : null;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function readDateOnly(value: unknown): string | null {
  const str = readString(value);
  return str && DATE_ONLY_RE.test(str) ? str : null;
}

/**
 * Parses raw (untrusted) query-param-shaped input into a normalized
 * AdmissionsReportFilters object. Unknown/invalid values fall back to
 * defaults rather than throwing, since report filters are always optional.
 */
export function parseReportingFilters(
  input: Record<string, string | string[] | undefined> | URLSearchParams,
): AdmissionsReportFilters {
  const get = (key: string): unknown => {
    if (input instanceof URLSearchParams) return input.get(key) ?? undefined;
    const value = input[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const datePresetRaw = readString(get("datePreset"));
  const datePreset = (ADMISSIONS_REPORT_DATE_PRESETS as readonly string[]).includes(
    datePresetRaw ?? "",
  )
    ? (datePresetRaw as AdmissionsReportDatePreset)
    : DEFAULT_ADMISSIONS_REPORT_FILTERS.datePreset;

  return {
    datePreset,
    from: readDateOnly(get("from")),
    to: readDateOnly(get("to")),
    cycleId: readUuid(get("cycleId")),
    intakeId: readUuid(get("intakeId")),
    programmeId: readUuid(get("programmeId")),
    offeringId: readUuid(get("offeringId")),
    awardingUniversityId: readUuid(get("awardingUniversityId")),
    counsellorUserId: readUuid(get("counsellorUserId")),
    source: readString(get("source")),
    leadStatus: readString(get("leadStatus")),
    applicationStatus: readString(get("applicationStatus")),
    assignedState: (() => {
      const raw = readString(get("assignedState"));
      if (raw === "ASSIGNED" || raw === "UNASSIGNED") return raw;
      return null;
    })(),
  };
}

/**
 * Reports that can correctly apply cycleId via offering→intake→cycle.
 * Reports not listed here must not expose a cycle filter in the UI.
 */
export const ADMISSIONS_REPORTS_SUPPORTING_CYCLE = [
  "FUNNEL",
  "COUNSELLOR",
  "SOURCE",
  "PROGRAMME",
  "LEAD",
  "APPLICATION",
] as const;

export type AdmissionsReportSupportingCycle =
  (typeof ADMISSIONS_REPORTS_SUPPORTING_CYCLE)[number];

export function reportSupportsCycleFilter(reportId: string): boolean {
  return (ADMISSIONS_REPORTS_SUPPORTING_CYCLE as readonly string[]).includes(reportId);
}

/** Serializes filters back into a URLSearchParams-compatible record for links/exports. */
export function reportingFiltersToParams(filters: AdmissionsReportFilters): Record<string, string> {
  const params: Record<string, string> = { datePreset: filters.datePreset };
  if (filters.datePreset === "CUSTOM") {
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;
  }
  if (filters.cycleId) params.cycleId = filters.cycleId;
  if (filters.intakeId) params.intakeId = filters.intakeId;
  if (filters.programmeId) params.programmeId = filters.programmeId;
  if (filters.offeringId) params.offeringId = filters.offeringId;
  if (filters.awardingUniversityId) {
    params.awardingUniversityId = filters.awardingUniversityId;
  }
  if (filters.counsellorUserId) params.counsellorUserId = filters.counsellorUserId;
  if (filters.source) params.source = filters.source;
  if (filters.leadStatus) params.leadStatus = filters.leadStatus;
  if (filters.applicationStatus) params.applicationStatus = filters.applicationStatus;
  if (filters.assignedState) params.assignedState = filters.assignedState;
  return params;
}
