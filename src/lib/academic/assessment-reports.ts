import {
  assessmentCivilDate,
  isCompletionPendingAssessment,
  isUpcomingAssessment,
} from "@/lib/academic/assessment-upcoming";
import {
  assessmentTypeLabel,
  assessmentStatusLabel,
  formatAssessmentMaximumMarks,
  summarizeAssessments,
  type AssessmentListFilters,
  type AssessmentListItem,
  type AssessmentSummaryCounts,
  type AssessmentWorkspaceRole,
  EMPTY_ASSESSMENT_FILTERS,
  isAssessmentRecordId,
  parseAssessmentListFilters,
} from "@/lib/academic/assessment-ui";
import { canAssessmentCapability } from "@/lib/academic/assessment-security-matrix";
import { toCsv } from "@/lib/imports/csv";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import type { AcademicAssessmentStatus, AcademicAssessmentType } from "@/types/academic-assessments";

export const ASSESSMENT_REPORT_KINDS = [
  "overview",
  "upcoming",
  "by_subject",
  "by_section",
  "by_type",
  "completion",
  "completion_pending",
  "cancelled",
  "activity",
] as const;

export type AssessmentReportKind = (typeof ASSESSMENT_REPORT_KINDS)[number];

export const ASSESSMENT_REPORT_KIND_LABELS: Record<AssessmentReportKind, string> = {
  overview: "Overview",
  upcoming: "Upcoming",
  by_subject: "By Subject",
  by_section: "By Section",
  by_type: "By Type",
  completion: "Completion Status",
  completion_pending: "Completion Pending",
  cancelled: "Cancelled",
  activity: "Date-range Activity",
};

/** Faculty-facing report kinds — own assignment scope only. */
export const FACULTY_ASSESSMENT_REPORT_KINDS = [
  "upcoming",
  "completion_pending",
  "completion",
  "cancelled",
] as const satisfies readonly AssessmentReportKind[];

export const ASSESSMENT_REPORT_CSV_HEADERS = [
  "Assessment",
  "Type",
  "Subject",
  "Programme",
  "Batch",
  "Semester",
  "Section",
  "Start",
  "End",
  "Maximum Marks",
  "Status",
] as const;

export const ASSESSMENT_REPORT_CSV_MAX_ROWS = 10_000;

export type AssessmentReportRole = Exclude<AssessmentWorkspaceRole, never>;

export type AssessmentReportFilters = AssessmentListFilters & {
  kind: AssessmentReportKind;
};

export type AssessmentReportGroupRow = {
  key: string;
  label: string;
  total: number;
  draft: number;
  scheduled: number;
  upcoming: number;
  completionPending: number;
  completed: number;
  cancelled: number;
};

export type AssessmentReportMetrics = AssessmentSummaryCounts & {
  /** Alias for UI cards — same as completionPending. */
  completionPending: number;
};

export type AssessmentReportViewModel = {
  kind: AssessmentReportKind;
  role: AssessmentReportRole;
  metrics: AssessmentReportMetrics;
  items: AssessmentListItem[];
  groups: AssessmentReportGroupRow[];
  filters: AssessmentReportFilters;
  canExport: boolean;
};

export const ADMIN_ASSESSMENT_REPORTS_PATH = "/academics/admin/assessments/reports";
export const COORDINATOR_ASSESSMENT_REPORTS_PATH = "/academics/coordinator/assessments/reports";
export const FACULTY_ASSESSMENT_REPORTS_PATH = "/academics/faculty/assessments/reports";

export function assessmentReportsPath(role: AssessmentReportRole) {
  if (role === "FACULTY") return FACULTY_ASSESSMENT_REPORTS_PATH;
  if (role === "FACULTY_COORDINATOR") return COORDINATOR_ASSESSMENT_REPORTS_PATH;
  return ADMIN_ASSESSMENT_REPORTS_PATH;
}

export function canAccessAssessmentReports(role: AssessmentReportRole | "STUDENT") {
  return canAssessmentCapability(role, "REPORTS");
}

export function canExportAssessmentReports(role: AssessmentReportRole | "STUDENT") {
  return canAssessmentCapability(role, "EXPORT_CSV");
}

export function parseAssessmentReportKind(value: unknown, role: AssessmentReportRole): AssessmentReportKind {
  const raw = String(value ?? "");
  if (!(ASSESSMENT_REPORT_KINDS as readonly string[]).includes(raw)) {
    return role === "FACULTY" ? "upcoming" : "overview";
  }
  const kind = raw as AssessmentReportKind;
  if (role === "FACULTY" && !(FACULTY_ASSESSMENT_REPORT_KINDS as readonly string[]).includes(kind)) {
    return "upcoming";
  }
  return kind;
}

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Parses report filters. Scope UUIDs are accepted as filter values but never
 * expand the caller's authorized dataset — callers must already clamp rows.
 */
export function parseAssessmentReportFilters(
  params: SearchParams,
  role: AssessmentReportRole,
): { filters: AssessmentReportFilters; error: string | null } {
  const { filters, error } = parseAssessmentListFilters(params);
  return {
    filters: {
      ...filters,
      kind: parseAssessmentReportKind(
        Array.isArray(params.kind) ? params.kind[0] : params.kind,
        role,
      ),
    },
    error,
  };
}

export function assessmentReportHref(
  role: AssessmentReportRole,
  filters: AssessmentReportFilters,
  overrides: Partial<AssessmentReportFilters> = {},
) {
  const next = { ...filters, ...overrides };
  const base = assessmentReportsPath(role);
  const query = new URLSearchParams();
  if (next.kind !== (role === "FACULTY" ? "upcoming" : "overview")) {
    query.set("kind", next.kind);
  }
  const entries: Array<[string, string]> = [
    ["q", next.search],
    ["status", next.status],
    ["type", next.assessmentType],
    ["programmeId", next.programmeId],
    ["batchId", next.batchId],
    ["semesterId", next.semesterId],
    ["sectionId", next.sectionId],
    ["subjectId", next.subjectId],
    ["from", next.fromDate],
    ["to", next.toDate],
  ];
  for (const [key, value] of entries) {
    if (value) query.set(key, value);
  }
  if (next.page > 1) query.set("page", String(next.page));
  const qs = query.toString();
  return qs ? `${base}?${qs}` : base;
}

function matchesListFilters(
  item: AssessmentListItem,
  filters: AssessmentListFilters,
  timeZone: string | null,
  nowIso: string,
) {
  if (filters.search) {
    const hay = `${item.title} ${item.subjectLabel} ${item.sectionLabel}`.toLowerCase();
    if (!hay.includes(filters.search.toLowerCase())) return false;
  }
  if (filters.status && item.status !== filters.status) return false;
  if (filters.assessmentType && item.assessmentType !== filters.assessmentType) return false;
  // Scope UUID filters are applied only when the item carries matching labels via id-free rows —
  // report rows are already scope-clamped by the loader; these filter by display fields when ids
  // are not on the list item. Programme/batch/etc. UUID filters are enforced by the caller
  // before building the report (restrictFaculty / coordinator scope). Date range uses civil dates.
  if (filters.fromDate || filters.toDate) {
    const date = assessmentCivilDate(item.startsAt, timeZone);
    if (!date) return false;
    if (filters.fromDate && date < filters.fromDate) return false;
    if (filters.toDate && date > filters.toDate) return false;
  }
  void nowIso;
  return true;
}

/**
 * Filter report rows by kind. Input must already be role-scoped.
 * Does not invent rows when the source list is empty / UNAVAILABLE.
 */
export function filterAssessmentReportItems(
  items: readonly AssessmentListItem[],
  filters: AssessmentReportFilters,
  nowIso: string,
  timeZone: string | null,
) {
  const base = items.filter((item) => matchesListFilters(item, filters, timeZone, nowIso));
  switch (filters.kind) {
    case "overview":
    case "activity":
    case "by_subject":
    case "by_section":
    case "by_type":
    case "completion":
      return base;
    case "upcoming":
      return base.filter((item) => isUpcomingAssessment(item, nowIso));
    case "completion_pending":
      return base.filter((item) => isCompletionPendingAssessment(item, nowIso));
    case "cancelled":
      return base.filter((item) => item.status === "CANCELLED");
    default:
      return base;
  }
}

function emptyGroup(key: string, label: string): AssessmentReportGroupRow {
  return {
    key,
    label,
    total: 0,
    draft: 0,
    scheduled: 0,
    upcoming: 0,
    completionPending: 0,
    completed: 0,
    cancelled: 0,
  };
}

function bumpGroup(group: AssessmentReportGroupRow, item: AssessmentListItem, nowIso: string) {
  group.total += 1;
  if (item.status === "DRAFT") group.draft += 1;
  if (item.status === "SCHEDULED") {
    group.scheduled += 1;
    if (isUpcomingAssessment(item, nowIso)) group.upcoming += 1;
    if (isCompletionPendingAssessment(item, nowIso)) group.completionPending += 1;
  }
  if (item.status === "COMPLETED") group.completed += 1;
  if (item.status === "CANCELLED") group.cancelled += 1;
}

export function groupAssessmentReportItems(
  items: readonly AssessmentListItem[],
  kind: AssessmentReportKind,
  nowIso: string,
): AssessmentReportGroupRow[] {
  if (kind !== "by_subject" && kind !== "by_section" && kind !== "by_type" && kind !== "completion") {
    return [];
  }
  const map = new Map<string, AssessmentReportGroupRow>();
  for (const item of items) {
    let key: string;
    let label: string;
    if (kind === "by_subject") {
      key = item.subjectLabel;
      label = item.subjectLabel;
    } else if (kind === "by_section") {
      key = `${item.programmeLabel}|${item.batchLabel}|${item.semesterLabel}|${item.sectionLabel}`;
      label = `${item.programmeLabel} · ${item.batchLabel} · ${item.semesterLabel} · Section ${item.sectionLabel}`;
    } else if (kind === "by_type") {
      key = item.assessmentType;
      label = assessmentTypeLabel(item.assessmentType);
    } else {
      key = item.status;
      label = assessmentStatusLabel(item.status);
    }
    const group = map.get(key) ?? emptyGroup(key, label);
    bumpGroup(group, item, nowIso);
    map.set(key, group);
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function buildAssessmentReportViewModel(input: {
  role: AssessmentReportRole;
  items: readonly AssessmentListItem[];
  filters: AssessmentReportFilters;
  nowIso: string;
  timeZone: string | null;
}): AssessmentReportViewModel {
  const filtered = filterAssessmentReportItems(
    input.items,
    input.filters,
    input.nowIso,
    input.timeZone,
  );
  const metrics = summarizeAssessments(input.items, input.nowIso);
  return {
    kind: input.filters.kind,
    role: input.role,
    metrics,
    items: filtered,
    groups: groupAssessmentReportItems(filtered, input.filters.kind, input.nowIso),
    filters: input.filters,
    canExport: canExportAssessmentReports(input.role),
  };
}

/** Faculty reports never expose institution-wide totals from unscoped inputs. */
export function facultyReportItemsStayInAssignmentScope(
  items: readonly AssessmentListItem[],
  allowedSubjectLabels: ReadonlySet<string>,
  allowedSectionLabels: ReadonlySet<string>,
) {
  return items.every(
    (item) =>
      allowedSubjectLabels.has(item.subjectLabel) && allowedSectionLabels.has(item.sectionLabel),
  );
}

function formatScheduleCell(iso: string | null, timeZone: string | null) {
  if (!iso) return "";
  return formatInstantInTimeZone(iso, timeZone);
}

/**
 * Typed CSV transform only. Callers supply already-authorized rows.
 * Does not invent assessments when the list is empty.
 */
export function assessmentReportRowsToCsv(
  items: readonly AssessmentListItem[],
  timeZone: string | null,
): string {
  if (items.length > ASSESSMENT_REPORT_CSV_MAX_ROWS) {
    throw new Error(
      `CSV export is limited to ${ASSESSMENT_REPORT_CSV_MAX_ROWS} rows. Narrow the report filters and try again.`,
    );
  }
  const rows = items.map((item) => [
    item.title,
    assessmentTypeLabel(item.assessmentType),
    item.subjectLabel,
    item.programmeLabel,
    item.batchLabel,
    item.semesterLabel,
    item.sectionLabel,
    formatScheduleCell(item.startsAt, timeZone),
    formatScheduleCell(item.endsAt, timeZone),
    formatAssessmentMaximumMarks(item.maximumMarks),
    assessmentStatusLabel(item.status),
  ]);
  return `\uFEFF${toCsv([...ASSESSMENT_REPORT_CSV_HEADERS], rows)}`;
}

/** Export query helper — never embeds institution or untrusted scope expanders. */
export function assessmentReportExportQuery(filters: AssessmentReportFilters) {
  const query = new URLSearchParams();
  query.set("kind", filters.kind);
  const entries: Array<[string, string]> = [
    ["q", filters.search],
    ["status", filters.status],
    ["type", filters.assessmentType],
    ["programmeId", filters.programmeId],
    ["batchId", filters.batchId],
    ["semesterId", filters.semesterId],
    ["sectionId", filters.sectionId],
    ["subjectId", filters.subjectId],
    ["from", filters.fromDate],
    ["to", filters.toDate],
  ];
  for (const [key, value] of entries) {
    if (value) {
      if (key.endsWith("Id") && !isAssessmentRecordId(value)) continue;
      query.set(key, value);
    }
  }
  return query.toString();
}

export function emptyAssessmentReportFilters(role: AssessmentReportRole): AssessmentReportFilters {
  return {
    ...EMPTY_ASSESSMENT_FILTERS,
    kind: role === "FACULTY" ? "upcoming" : "overview",
  };
}

export type AssessmentReportMetricCard = { label: string; value: number };

export function assessmentReportMetricCards(
  metrics: AssessmentReportMetrics,
  role: AssessmentReportRole,
): AssessmentReportMetricCard[] {
  if (role === "FACULTY") {
    return [
      { label: "My Assessments", value: metrics.total },
      { label: "Upcoming", value: metrics.upcoming },
      { label: "Completion Pending", value: metrics.completionPending },
      { label: "Completed", value: metrics.completed },
      { label: "Cancelled", value: metrics.cancelled },
    ];
  }
  return [
    { label: "Total", value: metrics.total },
    { label: "Draft", value: metrics.draft },
    { label: "Scheduled", value: metrics.scheduled },
    { label: "Completion Pending", value: metrics.completionPending },
    { label: "Completed", value: metrics.completed },
    { label: "Cancelled", value: metrics.cancelled },
  ];
}

export function assessmentReportTableColumns(kind: AssessmentReportKind): string[] {
  if (kind === "by_subject" || kind === "by_section" || kind === "by_type" || kind === "completion") {
    return ["Group", "Total", "Draft", "Scheduled", "Upcoming", "Pending", "Completed", "Cancelled"];
  }
  return [
    "Assessment",
    "Type",
    "Subject",
    "Section",
    "Start",
    "Status",
  ];
}

export function assessmentReportTableRows(
  report: AssessmentReportViewModel,
  timeZone: string | null,
): string[][] {
  if (report.groups.length > 0) {
    return report.groups.map((g) => [
      g.label,
      String(g.total),
      String(g.draft),
      String(g.scheduled),
      String(g.upcoming),
      String(g.completionPending),
      String(g.completed),
      String(g.cancelled),
    ]);
  }
  return report.items.map((item) => [
    item.title,
    assessmentTypeLabel(item.assessmentType),
    item.subjectLabel,
    `Section ${item.sectionLabel}`,
    formatScheduleCell(item.startsAt, timeZone),
    assessmentStatusLabel(item.status),
  ]);
}

/** Rejects Marks/result vocabulary in report surfaces (maximum_marks label is allowed). */
export function assessmentReportCopyIsMarksFree(text: string) {
  const forbidden = ["GPA", "CGPA", "pass/fail", "marks obtained", "marks_obtained"];
  const lower = text.toLowerCase();
  if (forbidden.some((term) => lower.includes(term.toLowerCase()))) return false;
  if (/\bgrades?\b/i.test(text)) return false;
  if (/\bscores?\b/i.test(text)) return false;
  if (/\bpercentage\b/i.test(text)) return false;
  if (/\brank\b/i.test(text)) return false;
  if (/\bresults?\b/i.test(text)) return false;
  return true;
}

export type { AcademicAssessmentStatus, AcademicAssessmentType };
