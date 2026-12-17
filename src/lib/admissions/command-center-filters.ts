/**
 * Command Center filters.
 *
 * Within a category, selected values are OR. Across categories, filters are AND.
 * Lead-owned fields narrow leads, then applications linked from those leads.
 * Application-owned fields (status, stage, outcome) narrow applications, then
 * leads that converted into those applications.
 * Cycle, programme, and date apply to each record through its own columns.
 *
 * Priority is not a lead column in this schema, so it is not offered.
 * Admission outcome uses confirmation statuses that already exist.
 */

import {
  ADMISSION_BUSINESS_ROUND_LABELS,
  ADMISSION_BUSINESS_ROUNDS,
  type AdmissionBusinessRoundId,
  type BusinessFunnelStage,
} from "@/lib/admissions/business-journey";
import {
  ADMISSION_DATE_RANGE_PRESETS,
  ADMISSION_DATE_RANGE_PRESET_LABELS,
  type AdmissionDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import {
  ADMISSION_APPLICATION_STATUSES,
  ADMISSION_APPLICATION_STATUS_LABELS,
  ADMISSION_CONFIRMATION_STATUSES,
  ADMISSION_CONFIRMATION_STATUS_LABELS,
  ADMISSION_LEAD_STATUSES,
  ADMISSION_LEAD_STATUS_LABELS,
  type AdmissionApplicationStatus,
  type AdmissionConfirmationStatus,
  type AdmissionLeadStatus,
} from "@/types/admissions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_RE = /^[A-Z0-9_]{1,64}$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export type CommandCenterFilters = {
  cycleIds: string[];
  programmeIds: string[];
  counsellorIds: string[];
  sources: string[];
  vendorIds: string[];
  leadStatuses: AdmissionLeadStatus[];
  stages: AdmissionBusinessRoundId[];
  applicationStatuses: AdmissionApplicationStatus[];
  outcomes: AdmissionConfirmationStatus[];
  unassigned: boolean;
  datePreset: AdmissionDateRangePreset;
  from: string | null;
  to: string | null;
};

/** Default Command Center window — last 7 days (custom from/to overrides). */
export const COMMAND_CENTER_DEFAULT_DATE_PRESET: AdmissionDateRangePreset = "LAST_7_DAYS";

export const EMPTY_COMMAND_CENTER_FILTERS: CommandCenterFilters = {
  cycleIds: [],
  programmeIds: [],
  counsellorIds: [],
  sources: [],
  vendorIds: [],
  leadStatuses: [],
  stages: [],
  applicationStatuses: [],
  outcomes: [],
  unassigned: false,
  datePreset: COMMAND_CENTER_DEFAULT_DATE_PRESET,
  from: null,
  to: null,
};

export type CommandCenterFilterOption = { value: string; label: string };

export type CommandCenterFilterOptions = {
  cycles: CommandCenterFilterOption[];
  programmes: CommandCenterFilterOption[];
  counsellors: CommandCenterFilterOption[];
  sources: CommandCenterFilterOption[];
  vendors: CommandCenterFilterOption[];
  leadStatuses: CommandCenterFilterOption[];
  stages: CommandCenterFilterOption[];
  applicationStatuses: CommandCenterFilterOption[];
  outcomes: CommandCenterFilterOption[];
};

export function commandCenterEnumOptions(): Pick<
  CommandCenterFilterOptions,
  "leadStatuses" | "stages" | "applicationStatuses" | "outcomes"
> {
  return {
    leadStatuses: ADMISSION_LEAD_STATUSES.map((value) => ({
      value,
      label: ADMISSION_LEAD_STATUS_LABELS[value],
    })),
    stages: ADMISSION_BUSINESS_ROUNDS.map((value) => ({
      value,
      label: ADMISSION_BUSINESS_ROUND_LABELS[value],
    })),
    applicationStatuses: ADMISSION_APPLICATION_STATUSES.map((value) => ({
      value,
      label: ADMISSION_APPLICATION_STATUS_LABELS[value],
    })),
    outcomes: ADMISSION_CONFIRMATION_STATUSES.map((value) => ({
      value,
      label: ADMISSION_CONFIRMATION_STATUS_LABELS[value],
    })),
  };
}

type SearchInput = Record<string, string | string[] | undefined> | URLSearchParams;

function readMany(input: SearchInput, key: string): string[] {
  const raw =
    input instanceof URLSearchParams
      ? input.getAll(key)
      : (() => {
          const value = input[key];
          if (Array.isArray(value)) return value;
          return value ? [value] : [];
        })();
  const seen = new Set<string>();
  const values: string[] = [];
  for (const entry of raw) {
    for (const part of entry.split(",")) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      values.push(trimmed);
    }
  }
  return values;
}

function readUuids(input: SearchInput, key: string): string[] {
  return readMany(input, key).filter((value) => UUID_RE.test(value));
}

function readCodes(input: SearchInput, key: string): string[] {
  return readMany(input, key)
    .map((value) => value.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, ""))
    .filter((value) => CODE_RE.test(value));
}

function readEnum<T extends string>(input: SearchInput, key: string, allowed: readonly T[]): T[] {
  const allow = new Set<string>(allowed);
  return readMany(input, key).filter((value): value is T => allow.has(value));
}

export function parseCommandCenterFilters(input: SearchInput): CommandCenterFilters {
  const dateRaw = readMany(input, "datePreset")[0] ?? COMMAND_CENTER_DEFAULT_DATE_PRESET;
  const datePreset = (ADMISSION_DATE_RANGE_PRESETS as readonly string[]).includes(dateRaw)
    ? (dateRaw as AdmissionDateRangePreset)
    : COMMAND_CENTER_DEFAULT_DATE_PRESET;
  const from = readMany(input, "from")[0] ?? "";
  const to = readMany(input, "to")[0] ?? "";
  return {
    cycleIds: readUuids(input, "cycleId"),
    programmeIds: readUuids(input, "programmeId"),
    counsellorIds: readUuids(input, "counsellorId"),
    sources: readCodes(input, "source"),
    vendorIds: readUuids(input, "vendorId"),
    leadStatuses: readEnum(input, "leadStatus", ADMISSION_LEAD_STATUSES),
    stages: readEnum(input, "stage", ADMISSION_BUSINESS_ROUNDS),
    applicationStatuses: readEnum(input, "applicationStatus", ADMISSION_APPLICATION_STATUSES),
    outcomes: readEnum(input, "outcome", ADMISSION_CONFIRMATION_STATUSES),
    unassigned: readMany(input, "unassigned").some((value) => value === "1" || value === "true"),
    datePreset,
    from: DATE_ONLY_RE.test(from) ? from : null,
    to: DATE_ONLY_RE.test(to) ? to : null,
  };
}

/**
 * Dimension filters that narrow the stock population (programme, counsellor, etc.).
 * Date preset alone does not — stock KPIs stay institution-wide while period charts
 * and performance rankings follow the selected window via the reporting path.
 */
export function hasAdvancedCommandCenterFilters(filters: CommandCenterFilters): boolean {
  return (
    filters.cycleIds.length > 0 ||
    filters.programmeIds.length > 0 ||
    filters.counsellorIds.length > 0 ||
    filters.sources.length > 0 ||
    filters.vendorIds.length > 0 ||
    filters.leadStatuses.length > 0 ||
    filters.stages.length > 0 ||
    filters.applicationStatuses.length > 0 ||
    filters.outcomes.length > 0 ||
    filters.unassigned
  );
}

export function isCommandCenterFilterEmpty(filters: CommandCenterFilters): boolean {
  return (
    !hasAdvancedCommandCenterFilters(filters) &&
    filters.datePreset === COMMAND_CENTER_DEFAULT_DATE_PRESET &&
    !filters.from &&
    !filters.to
  );
}

export function commandCenterFilterCount(filters: CommandCenterFilters): number {
  return (
    filters.cycleIds.length +
    filters.programmeIds.length +
    filters.counsellorIds.length +
    filters.sources.length +
    filters.vendorIds.length +
    filters.leadStatuses.length +
    filters.stages.length +
    filters.applicationStatuses.length +
    filters.outcomes.length +
    (filters.unassigned ? 1 : 0) +
    (filters.datePreset !== COMMAND_CENTER_DEFAULT_DATE_PRESET ? 1 : 0)
  );
}

export function commandCenterFiltersToSearchParams(filters: CommandCenterFilters): URLSearchParams {
  const params = new URLSearchParams();
  const append = (key: string, values: string[]) => {
    for (const value of values) params.append(key, value);
  };
  append("cycleId", filters.cycleIds);
  append("programmeId", filters.programmeIds);
  append("counsellorId", filters.counsellorIds);
  append("source", filters.sources);
  append("vendorId", filters.vendorIds);
  append("leadStatus", filters.leadStatuses);
  append("stage", filters.stages);
  append("applicationStatus", filters.applicationStatuses);
  append("outcome", filters.outcomes);
  if (filters.unassigned) params.set("unassigned", "1");
  if (filters.datePreset !== COMMAND_CENTER_DEFAULT_DATE_PRESET) params.set("datePreset", filters.datePreset);
  if (filters.datePreset === "CUSTOM") {
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
  }
  return params;
}

/** Latest Apply wins. An older in-flight navigation must not replace it. */
export function isLatestNavigation(token: number, latest: number) {
  return token === latest;
}

/**
 * Fields already represented by the drill-down id set.
 * The destination must not AND a single first-value on top of a multi-select OR.
 */
export function commandCenterListSuppressions(filters: CommandCenterFilters) {
  return {
    leadSource: filters.sources.length > 0,
    leadStatus: filters.leadStatuses.length > 0,
    leadProgramme: filters.programmeIds.length > 0,
    leadAssignee: filters.counsellorIds.length > 0 || filters.unassigned,
    leadCreated: filters.datePreset !== "ALL",
    applicationProgramme: filters.programmeIds.length > 0,
    applicationCycle: filters.cycleIds.length > 0,
    applicationStatus: filters.applicationStatuses.length > 0,
  };
}

/** Null keeps every row. An empty list matches nothing and must not fall open. */
export function retainAllowedIds<T>(rows: T[], idOf: (row: T) => string | null | undefined, allowed: string[] | null): T[] {
  if (allowed === null) return rows;
  const ids = new Set(allowed);
  return rows.filter((row) => {
    const id = idOf(row);
    return id != null && ids.has(id);
  });
}

export function commandCenterFiltersHref(pathname: string, filters: CommandCenterFilters): string {
  const params = commandCenterFiltersToSearchParams(filters);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

const STOCK_LEAD_QUEUES = new Set([
  "UNASSIGNED",
  "ASSIGNED",
  "NEEDS_FOLLOW_UP",
  "OVERDUE",
  "QUALIFIED",
  "CONVERTED",
  "HISTORY",
]);

/**
 * Portfolio KPIs (Total / My leads) and stock queue badges are all-time counts.
 * Do not stamp the dashboard period onto those drills — older assigned leads
 * would show in the KPI and vanish from Lead Desk. Source/status slices still
 * inherit the dashboard period.
 */
function isAllTimeLeadPortfolioDrill(url: URL): boolean {
  const queue = url.searchParams.get("queue") ?? "";
  if (queue === "MY" || STOCK_LEAD_QUEUES.has(queue)) return true;
  if (queue !== "" && queue !== "ALL") return false;
  // Bare Total / All portfolio — no other desk filters on the link.
  for (const key of url.searchParams.keys()) {
    if (key !== "queue") return false;
  }
  return true;
}

/** Copy the dashboard date onto the list that should show the same rows. */
function stampDashboardDateWindow(url: URL, filters: CommandCenterFilters) {
  if (filters.datePreset === "ALL") return;
  if (url.pathname.startsWith("/admissions/leads")) {
    if (url.searchParams.has("createdPreset")) return;
    if (isAllTimeLeadPortfolioDrill(url)) {
      url.searchParams.set("createdPreset", "ALL");
      return;
    }
    url.searchParams.set("createdPreset", filters.datePreset);
    if (filters.datePreset === "CUSTOM") {
      if (filters.from) url.searchParams.set("createdFrom", filters.from);
      if (filters.to) url.searchParams.set("createdTo", filters.to);
    }
    return;
  }
  if (
    url.pathname === "/admissions/applications" ||
    url.pathname.startsWith("/admissions/confirmed")
  ) {
    if (url.searchParams.has("datePreset")) return;
    url.searchParams.set("datePreset", filters.datePreset);
    if (filters.datePreset === "CUSTOM") {
      if (filters.from) url.searchParams.set("from", filters.from);
      if (filters.to) url.searchParams.set("to", filters.to);
    }
  }
}

/** Preserve dashboard filters on a drill-down link without replacing a stage the link already names. */
export function withCommandCenterFilters(href: string, filters: CommandCenterFilters): string {
  const url = new URL(href, "https://issm.local");
  stampDashboardDateWindow(url, filters);
  if (isCommandCenterFilterEmpty(filters)) return `${url.pathname}${url.search}`;
  const extra = commandCenterFiltersToSearchParams(filters);
  extra.forEach((value, key) => {
    if (key === "stage" && (url.searchParams.has("businessRound") || url.searchParams.has("reachedRound"))) {
      return;
    }
    if (!url.searchParams.getAll(key).includes(value)) url.searchParams.append(key, value);
  });
  if (url.pathname.startsWith("/admissions/leads")) {
    if (filters.unassigned && filters.counsellorIds.length === 0 && !url.searchParams.has("queue")) {
      url.searchParams.set("queue", "UNASSIGNED");
      url.searchParams.set("createdPreset", "ALL");
      url.searchParams.delete("createdFrom");
      url.searchParams.delete("createdTo");
    }
    if (filters.counsellorIds.length === 1 && !url.searchParams.has("assignedToUserId")) {
      url.searchParams.set("assignedToUserId", filters.counsellorIds[0]!);
    }
  }
  return `${url.pathname}${url.search}`;
}

export type CommandCenterFilterChip = {
  param: keyof CommandCenterFilters | "datePreset";
  value: string;
  label: string;
};

export function commandCenterFilterChips(
  filters: CommandCenterFilters,
  options: CommandCenterFilterOptions,
): CommandCenterFilterChip[] {
  const labelFor = (list: CommandCenterFilterOption[], value: string) =>
    list.find((option) => option.value === value)?.label ?? value;
  const chips: CommandCenterFilterChip[] = [];
  const push = (
    param: CommandCenterFilterChip["param"],
    values: string[],
    list: CommandCenterFilterOption[],
  ) => {
    for (const value of values) chips.push({ param, value, label: labelFor(list, value) });
  };
  push("cycleIds", filters.cycleIds, options.cycles);
  push("programmeIds", filters.programmeIds, options.programmes);
  push("counsellorIds", filters.counsellorIds, options.counsellors);
  push("sources", filters.sources, options.sources);
  push("vendorIds", filters.vendorIds, options.vendors);
  push("leadStatuses", filters.leadStatuses, options.leadStatuses);
  push("stages", filters.stages, options.stages);
  push("applicationStatuses", filters.applicationStatuses, options.applicationStatuses);
  push("outcomes", filters.outcomes, options.outcomes);
  if (filters.unassigned) chips.push({ param: "unassigned", value: "1", label: "Unassigned prospects" });
  if (filters.datePreset !== COMMAND_CENTER_DEFAULT_DATE_PRESET) {
    const range =
      filters.datePreset === "CUSTOM" && (filters.from || filters.to)
        ? `${filters.from ?? "…"} – ${filters.to ?? "…"}`
        : ADMISSION_DATE_RANGE_PRESET_LABELS[filters.datePreset];
    chips.push({ param: "datePreset", value: filters.datePreset, label: range });
  }
  return chips;
}

export function withoutCommandCenterFilterValue(
  filters: CommandCenterFilters,
  param: CommandCenterFilterChip["param"],
  value: string,
): CommandCenterFilters {
  if (param === "unassigned") return { ...filters, unassigned: false };
  if (param === "datePreset") {
    return { ...filters, datePreset: COMMAND_CENTER_DEFAULT_DATE_PRESET, from: null, to: null };
  }
  const list = filters[param];
  if (!Array.isArray(list)) return filters;
  return { ...filters, [param]: list.filter((entry) => entry !== value) };
}

/**
 * R5 Confirmation is the confirmation round (entered, including pending).
 * Confirmed is the completed admission outcome and stays on the business overview.
 * The funnel therefore shows Applications through R5 only.
 */
export function visibleCommandCenterFunnelStages(stages: BusinessFunnelStage[]): BusinessFunnelStage[] {
  return stages.filter((stage) => stage.key !== "CONFIRMED");
}

export type CommandCenterLeadRow = {
  id: string;
  status: string;
  source: string;
  primarySourceId: string | null;
  assignedToUserId: string | null;
  programmeId: string | null;
  offeringId: string | null;
  createdAt: string;
  convertedApplicationId: string | null;
  nextFollowUpAt: string | null;
};

export type CommandCenterApplicationRow = {
  id: string;
  status: string;
  programmeId: string | null;
  cycleId: string | null;
  createdAt: string;
  submittedAt: string | null;
  confirmedAt: string | null;
  currentRound: string | null;
  confirmationStatus: string | null;
};

/** Submission activity has a business-event date only when submitted_at is present. */
export function applicationSubmissionEventAt(
  application: CommandCenterApplicationRow,
): string | null {
  return application.submittedAt;
}

/** Confirmation activity requires both a confirmed outcome and its business-event date. */
export function applicationConfirmationEventAt(
  application: CommandCenterApplicationRow,
): string | null {
  return application.confirmationStatus === "CONFIRMED" ? application.confirmedAt : null;
}

/** Aging may fall back to record creation because it needs a clock for every application. */
export function applicationAgeClockAt(application: CommandCenterApplicationRow): string {
  return application.submittedAt ?? application.createdAt;
}

export type CommandCenterOfferingRef = {
  programmeId: string | null;
  cycleId: string | null;
};

export function applyCommandCenterPopulation(input: {
  leads: CommandCenterLeadRow[];
  applications: CommandCenterApplicationRow[];
  filters: CommandCenterFilters;
  offerings: Map<string, CommandCenterOfferingRef>;
  vendorCodes: Set<string>;
  /** Inclusive ISO bounds. Null keeps every date. */
  createdRange: { fromIso: string; toIso: string } | null;
}): { leads: CommandCenterLeadRow[]; applications: CommandCenterApplicationRow[] } {
  const { filters, offerings, vendorCodes, createdRange } = input;

  const inRange = (value: string) => {
    if (!createdRange) return true;
    return value >= createdRange.fromIso && value <= createdRange.toIso;
  };

  const leadMatchesColumns = (lead: CommandCenterLeadRow) => {
    if (filters.leadStatuses.length > 0 && !filters.leadStatuses.includes(lead.status as AdmissionLeadStatus)) {
      return false;
    }
    if (filters.sources.length > 0 && !filters.sources.includes(lead.source)) return false;
    if (filters.vendorIds.length > 0) {
      const byId = lead.primarySourceId != null && filters.vendorIds.includes(lead.primarySourceId);
      const byCode = vendorCodes.has(lead.source);
      if (!byId && !byCode) return false;
    }
    if (filters.counsellorIds.length > 0 || filters.unassigned) {
      const assigned =
        lead.assignedToUserId != null && filters.counsellorIds.includes(lead.assignedToUserId);
      const unassigned = filters.unassigned && lead.assignedToUserId == null;
      if (!assigned && !unassigned) return false;
    }
    if (filters.programmeIds.length > 0) {
      const offeringProgramme = lead.offeringId
        ? offerings.get(lead.offeringId)?.programmeId
        : null;
      const hit =
        (lead.programmeId != null && filters.programmeIds.includes(lead.programmeId)) ||
        (offeringProgramme != null && filters.programmeIds.includes(offeringProgramme));
      if (!hit) return false;
    }
    if (filters.cycleIds.length > 0) {
      const cycleId = lead.offeringId ? offerings.get(lead.offeringId)?.cycleId : null;
      if (!cycleId || !filters.cycleIds.includes(cycleId)) return false;
    }
    if (!inRange(lead.createdAt)) return false;
    return true;
  };

  const applicationMatchesColumns = (app: CommandCenterApplicationRow) => {
    if (
      filters.applicationStatuses.length > 0 &&
      !filters.applicationStatuses.includes(app.status as AdmissionApplicationStatus)
    ) {
      return false;
    }
    if (filters.programmeIds.length > 0 && (!app.programmeId || !filters.programmeIds.includes(app.programmeId))) {
      return false;
    }
    if (filters.cycleIds.length > 0 && (!app.cycleId || !filters.cycleIds.includes(app.cycleId))) {
      return false;
    }
    if (filters.stages.length > 0 && (!app.currentRound || !filters.stages.includes(app.currentRound as AdmissionBusinessRoundId))) {
      return false;
    }
    if (
      filters.outcomes.length > 0 &&
      (!app.confirmationStatus ||
        !filters.outcomes.includes(app.confirmationStatus as AdmissionConfirmationStatus))
    ) {
      return false;
    }
    if (!inRange(app.submittedAt ?? app.createdAt)) return false;
    return true;
  };

  let leads = input.leads.filter(leadMatchesColumns);
  let applications = input.applications.filter(applicationMatchesColumns);

  const leadOwned =
    filters.leadStatuses.length > 0 ||
    filters.sources.length > 0 ||
    filters.vendorIds.length > 0 ||
    filters.counsellorIds.length > 0 ||
    filters.unassigned;
  const applicationOwned =
    filters.applicationStatuses.length > 0 ||
    filters.stages.length > 0 ||
    filters.outcomes.length > 0;

  if (leadOwned) {
    const converted = new Set(
      leads.map((lead) => lead.convertedApplicationId).filter((id): id is string => Boolean(id)),
    );
    applications = applications.filter((app) => converted.has(app.id));
  }
  if (applicationOwned) {
    const applicationIds = new Set(applications.map((app) => app.id));
    leads = leads.filter(
      (lead) => lead.convertedApplicationId != null && applicationIds.has(lead.convertedApplicationId),
    );
  }

  return { leads, applications };
}
