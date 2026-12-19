/**
 * Admissions MIS + Performance Reports — shared filter model.
 *
 * Every report (and the Command Center dashboard) resolves the same filter
 * shape so date-range and dimension filtering behave identically everywhere.
 *
 * Date presets use institution timezone when provided (via
 * `resolveInstitutionDateRange`), falling back to UTC when timezone is missing.
 *
 * Multi-select: `programmeIds` / `counsellorUserIds` are authoritative arrays.
 * Singular `programmeId` / `counsellorUserId` remain for backward-compatible URLs.
 */

import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";

export const ADMISSIONS_REPORT_DATE_PRESETS = [
  "TODAY",
  "YESTERDAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "THIS_MONTH",
  "PREVIOUS_MONTH",
  "CUSTOM",
] as const;
export type AdmissionsReportDatePreset = (typeof ADMISSIONS_REPORT_DATE_PRESETS)[number];

export const ADMISSIONS_REPORT_DATE_PRESET_LABELS: Record<AdmissionsReportDatePreset, string> = {
  TODAY: "Today",
  YESTERDAY: "Yesterday",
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
  /** @deprecated Prefer programmeIds; kept as first selected id for legacy callers. */
  programmeId: string | null;
  programmeIds: string[];
  offeringId: string | null;
  awardingUniversityId: string | null;
  /** @deprecated Prefer counsellorUserIds. */
  counsellorUserId: string | null;
  counsellorUserIds: string[];
  source: string | null;
  /** Multi-source filter. Empty means all sources. Singular `source` remains for legacy URLs. */
  sources: string[];
  leadStatus: string | null;
  applicationStatus: string | null;
  /** Lead report only: ASSIGNED | UNASSIGNED | null (all). */
  assignedState: "ASSIGNED" | "UNASSIGNED" | null;
  /** Latest recorded call outcome. */
  callStatus: string | null;
  contactedState: "CONTACTED" | "NOT_CONTACTED" | null;
  /** Call-activity window. ALL means no call-date restriction. */
  callDatePreset: AdmissionsReportDatePreset | "ALL";
  callFrom: string | null;
  callTo: string | null;
  page: number;
  pageSize: number;
};

export const DEFAULT_ADMISSIONS_REPORT_FILTERS: AdmissionsReportFilters = {
  datePreset: "LAST_30_DAYS",
  from: null,
  to: null,
  cycleId: null,
  intakeId: null,
  programmeId: null,
  programmeIds: [],
  offeringId: null,
  awardingUniversityId: null,
  counsellorUserId: null,
  counsellorUserIds: [],
  source: null,
  sources: [],
  leadStatus: null,
  applicationStatus: null,
  assignedState: null,
  callStatus: null,
  contactedState: null,
  callDatePreset: "ALL",
  callFrom: null,
  callTo: null,
  page: 1,
  pageSize: 50,
};

export type AdmissionsResolvedDateRange = {
  fromIso: string;
  toIso: string;
  label: string;
  timeZone?: string;
  usedFallbackUtc?: boolean;
};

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

function readUuidList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return Array.from(
      new Set(value.map((item) => readUuid(item)).filter((item): item is string => Boolean(item))),
    );
  }
  const raw = readString(value);
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((part) => readUuid(part))
        .filter((item): item is string => Boolean(item)),
    ),
  );
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function readDateOnly(value: unknown): string | null {
  const str = readString(value);
  return str && DATE_ONLY_RE.test(str) ? str : null;
}

function getParam(
  input: Record<string, string | string[] | undefined> | URLSearchParams,
  key: string,
): unknown {
  if (input instanceof URLSearchParams) {
    const all = input.getAll(key);
    if (all.length > 1) return all;
    return input.get(key) ?? undefined;
  }
  return input[key];
}

/** Programme ids to apply (empty = no programme filter). */
export function resolveProgrammeFilterIds(filters: AdmissionsReportFilters): string[] {
  if (filters.programmeIds.length > 0) return filters.programmeIds;
  return filters.programmeId ? [filters.programmeId] : [];
}

/** Counsellor ids to apply (empty = no counsellor filter / all in scope). */
export function resolveCounsellorFilterIds(filters: AdmissionsReportFilters): string[] {
  if (filters.counsellorUserIds.length > 0) return filters.counsellorUserIds;
  return filters.counsellorUserId ? [filters.counsellorUserId] : [];
}

const SOURCE_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$/;

function readSourceCode(value: unknown): string | null {
  const str = readString(value);
  if (!str || !SOURCE_CODE_RE.test(str)) return null;
  return str.toUpperCase();
}

function readSourceList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return Array.from(
      new Set(value.map((item) => readSourceCode(item)).filter((item): item is string => Boolean(item))),
    );
  }
  const raw = readString(value);
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((part) => readSourceCode(part))
        .filter((item): item is string => Boolean(item)),
    ),
  );
}

function readPositiveInt(value: unknown, fallback: number, max: number): number {
  const raw = typeof value === "number" ? String(value) : readString(value);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

/** Source codes to apply (empty = all sources). */
export function resolveSourceFilterCodes(filters: AdmissionsReportFilters): string[] {
  if (filters.sources.length > 0) return filters.sources;
  const raw = filters.source?.trim();
  return raw ? [raw] : [];
}

export function resolveCallActivityDateRange(
  filters: Pick<AdmissionsReportFilters, "callDatePreset" | "callFrom" | "callTo">,
  now: Date = new Date(),
  timeZone?: string | null,
): AdmissionsResolvedDateRange | null {
  if (filters.callDatePreset === "ALL") return null;
  return resolveReportingDateRange(
    {
      datePreset: filters.callDatePreset,
      from: filters.callFrom,
      to: filters.callTo,
    },
    now,
    timeZone,
  );
}

export function parseReportingFilters(
  input: Record<string, string | string[] | undefined> | URLSearchParams,
): AdmissionsReportFilters {
  const get = (key: string): unknown => getParam(input, key);

  const datePresetRaw = readString(get("datePreset"));
  const datePreset = (ADMISSIONS_REPORT_DATE_PRESETS as readonly string[]).includes(
    datePresetRaw ?? "",
  )
    ? (datePresetRaw as AdmissionsReportDatePreset)
    : DEFAULT_ADMISSIONS_REPORT_FILTERS.datePreset;

  const programmeIds = (() => {
    const many = readUuidList(get("programmeIds"));
    if (many.length > 0) return many;
    const one = readUuid(get("programmeId"));
    return one ? [one] : [];
  })();

  const counsellorUserIds = (() => {
    const many = readUuidList(get("counsellorUserIds"));
    if (many.length > 0) return many;
    const one = readUuid(get("counsellorUserId"));
    return one ? [one] : [];
  })();

  const sources = (() => {
    const many = readSourceList(get("sources"));
    if (many.length > 0) return many;
    const one = readSourceCode(get("source"));
    return one ? [one] : [];
  })();

  const callDatePresetRaw = readString(get("callDatePreset"));
  const callDatePreset =
    callDatePresetRaw === "ALL" ||
    (ADMISSIONS_REPORT_DATE_PRESETS as readonly string[]).includes(callDatePresetRaw ?? "")
      ? ((callDatePresetRaw as AdmissionsReportFilters["callDatePreset"]) ?? "ALL")
      : "ALL";

  const callStatusRaw = readString(get("callStatus"));
  const contactedRaw = readString(get("contactedState"));

  return {
    datePreset,
    from: readDateOnly(get("from")),
    to: readDateOnly(get("to")),
    cycleId: readUuid(get("cycleId")),
    intakeId: readUuid(get("intakeId")),
    programmeId: programmeIds[0] ?? null,
    programmeIds,
    offeringId: readUuid(get("offeringId")),
    awardingUniversityId: readUuid(get("awardingUniversityId")),
    counsellorUserId: counsellorUserIds[0] ?? null,
    counsellorUserIds,
    source: readString(get("source")) ?? sources[0] ?? null,
    sources: sources.length > 0 ? sources : (() => {
      const legacy = readSourceCode(get("source"));
      return legacy ? [legacy] : [];
    })(),
    leadStatus: readString(get("leadStatus")),
    applicationStatus: readString(get("applicationStatus")),
    assignedState: (() => {
      const raw = readString(get("assignedState"));
      if (raw === "ASSIGNED" || raw === "UNASSIGNED") return raw;
      return null;
    })(),
    callStatus: callStatusRaw ? callStatusRaw.toUpperCase() : null,
    contactedState:
      contactedRaw === "CONTACTED" || contactedRaw === "NOT_CONTACTED" ? contactedRaw : null,
    callDatePreset,
    callFrom: readDateOnly(get("callFrom")),
    callTo: readDateOnly(get("callTo")),
    page: readPositiveInt(get("page"), 1, 100_000),
    pageSize: (() => {
      const size = readPositiveInt(get("pageSize"), 50, 100);
      return size === 25 || size === 50 || size === 100 ? size : 50;
    })(),
  };
}

export const ADMISSIONS_REPORTS_SUPPORTING_CYCLE = [
  "FUNNEL",
  "COUNSELLOR",
  "SOURCE",
  "PROGRAMME",
  "LEAD",
  "SOURCE_LEAD",
  "APPLICATION",
] as const;

export type AdmissionsReportSupportingCycle =
  (typeof ADMISSIONS_REPORTS_SUPPORTING_CYCLE)[number];

export function reportSupportsCycleFilter(reportId: string): boolean {
  return (ADMISSIONS_REPORTS_SUPPORTING_CYCLE as readonly string[]).includes(reportId);
}

export function reportingFiltersToParams(filters: AdmissionsReportFilters): Record<string, string> {
  const params: Record<string, string> = { datePreset: filters.datePreset };
  if (filters.datePreset === "CUSTOM") {
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;
  }
  if (filters.cycleId) params.cycleId = filters.cycleId;
  if (filters.intakeId) params.intakeId = filters.intakeId;
  const programmeIds = resolveProgrammeFilterIds(filters);
  if (programmeIds.length === 1) params.programmeId = programmeIds[0];
  if (programmeIds.length > 1) params.programmeIds = programmeIds.join(",");
  if (filters.offeringId) params.offeringId = filters.offeringId;
  if (filters.awardingUniversityId) {
    params.awardingUniversityId = filters.awardingUniversityId;
  }
  const counsellorIds = resolveCounsellorFilterIds(filters);
  if (counsellorIds.length === 1) params.counsellorUserId = counsellorIds[0];
  if (counsellorIds.length > 1) params.counsellorUserIds = counsellorIds.join(",");
  const sourceCodes = resolveSourceFilterCodes(filters);
  if (sourceCodes.length === 1) params.source = sourceCodes[0];
  if (sourceCodes.length > 1) params.sources = sourceCodes.join(",");
  if (filters.leadStatus) params.leadStatus = filters.leadStatus;
  if (filters.applicationStatus) params.applicationStatus = filters.applicationStatus;
  if (filters.assignedState) params.assignedState = filters.assignedState;
  if (filters.callStatus) params.callStatus = filters.callStatus;
  if (filters.contactedState) params.contactedState = filters.contactedState;
  if (filters.callDatePreset && filters.callDatePreset !== "ALL") {
    params.callDatePreset = filters.callDatePreset;
    if (filters.callDatePreset === "CUSTOM") {
      if (filters.callFrom) params.callFrom = filters.callFrom;
      if (filters.callTo) params.callTo = filters.callTo;
    }
  }
  if (filters.page > 1) params.page = String(filters.page);
  if (filters.pageSize !== 50) params.pageSize = String(filters.pageSize);
  return params;
}
