import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, toPositiveInt } from "@/lib/pagination";
import {
  ACADEMIC_COMPLIANCE_CATEGORIES,
  ACADEMIC_COMPLIANCE_CHECKLIST_STATUSES,
  ACADEMIC_COMPLIANCE_HUB_TABS,
  ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS,
  ACADEMIC_COMPLIANCE_REQUIREMENT_STATUSES,
  ACADEMIC_COMPLIANCE_STUDENT_TABS,
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES,
  type AcademicComplianceCategory,
  type AcademicComplianceChecklistStatus,
  type AcademicComplianceHubTab,
  type AcademicComplianceRequirementLevel,
  type AcademicComplianceRequirementStatus,
  type AcademicComplianceStudentTab,
  type AcademicComplianceSubmissionStatus,
} from "@/types/academic-document-compliance";

function first(value: unknown) {
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseUuid(raw: unknown): string {
  const value = String(first(raw) ?? "").trim();
  return /^[0-9a-f-]{36}$/i.test(value) ? value : "";
}

function parseEnum<T extends string>(raw: unknown, allowed: readonly T[], fallback: T | "ALL"): T | "ALL" {
  const value = String(first(raw) ?? fallback);
  if (value === "ALL") return "ALL";
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export type ComplianceRequirementsQuery = {
  tab: AcademicComplianceHubTab;
  page: number;
  pageSize: number;
  q: string;
  category: AcademicComplianceCategory | "ALL";
  level: AcademicComplianceRequirementLevel | "ALL";
  status: AcademicComplianceRequirementStatus | "ALL";
  campusId: string;
  programmeId: string;
  academicYearId: string;
};

export type ComplianceTrackerQuery = {
  tab: AcademicComplianceHubTab;
  page: number;
  pageSize: number;
  q: string;
  status: AcademicComplianceSubmissionStatus | "MISSING" | "ALL";
  requirementId: string;
  campusId: string;
  sectionId: string;
  overdue: "1" | "0" | "ALL";
};

export type ComplianceQueueQuery = {
  tab: AcademicComplianceHubTab;
  page: number;
  pageSize: number;
  q: string;
  status: AcademicComplianceSubmissionStatus | "ALL";
  campusId: string;
  sectionId: string;
};

export type ComplianceChecklistQuery = {
  tab: AcademicComplianceStudentTab;
  page: number;
  pageSize: number;
  q: string;
  checklistStatus: AcademicComplianceChecklistStatus | "ALL";
  level: AcademicComplianceRequirementLevel | "ALL";
};

export function parseComplianceHubTab(
  input: Record<string, string | string[] | undefined>,
  allowed: readonly AcademicComplianceHubTab[],
  fallback: AcademicComplianceHubTab = "repository",
): AcademicComplianceHubTab {
  const raw = String(first(input.tab) ?? fallback);
  return allowed.includes(raw as AcademicComplianceHubTab)
    ? (raw as AcademicComplianceHubTab)
    : fallback;
}

export function parseComplianceRequirementsQuery(
  input: Record<string, string | string[] | undefined>,
): ComplianceRequirementsQuery {
  return {
    tab: parseComplianceHubTab(input, ACADEMIC_COMPLIANCE_HUB_TABS, "requirements"),
    page: toPositiveInt(first(input.page), DEFAULT_PAGE),
    pageSize: Math.min(MAX_PAGE_SIZE, toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE)),
    q: String(first(input.q) ?? first(input.search) ?? "").trim(),
    category: parseEnum(input.category, ACADEMIC_COMPLIANCE_CATEGORIES, "ALL"),
    level: parseEnum(input.level, ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS, "ALL"),
    status: parseEnum(input.status, ACADEMIC_COMPLIANCE_REQUIREMENT_STATUSES, "ACTIVE"),
    campusId: parseUuid(input.campusId),
    programmeId: parseUuid(input.programmeId),
    academicYearId: parseUuid(input.academicYearId),
  };
}

export function parseComplianceTrackerQuery(
  input: Record<string, string | string[] | undefined>,
): ComplianceTrackerQuery {
  const statusRaw = String(first(input.status) ?? "ALL");
  const status =
    statusRaw === "MISSING" ||
    ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES.includes(
      statusRaw as AcademicComplianceSubmissionStatus,
    )
      ? (statusRaw as ComplianceTrackerQuery["status"])
      : "ALL";
  const overdueRaw = String(first(input.overdue) ?? "ALL");
  const overdue =
    overdueRaw === "1" || overdueRaw === "0" ? (overdueRaw as "1" | "0") : "ALL";

  return {
    tab: parseComplianceHubTab(input, ACADEMIC_COMPLIANCE_HUB_TABS, "tracker"),
    page: toPositiveInt(first(input.page), DEFAULT_PAGE),
    pageSize: Math.min(MAX_PAGE_SIZE, toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE)),
    q: String(first(input.q) ?? first(input.search) ?? "").trim(),
    status,
    requirementId: parseUuid(input.requirementId),
    campusId: parseUuid(input.campusId),
    sectionId: parseUuid(input.sectionId),
    overdue,
  };
}

export function parseComplianceQueueQuery(
  input: Record<string, string | string[] | undefined>,
): ComplianceQueueQuery {
  return {
    tab: parseComplianceHubTab(input, ACADEMIC_COMPLIANCE_HUB_TABS, "queue"),
    page: toPositiveInt(first(input.page), DEFAULT_PAGE),
    pageSize: Math.min(MAX_PAGE_SIZE, toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE)),
    q: String(first(input.q) ?? first(input.search) ?? "").trim(),
    status: parseEnum(input.status, ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES, "ALL"),
    campusId: parseUuid(input.campusId),
    sectionId: parseUuid(input.sectionId),
  };
}

export function parseComplianceChecklistQuery(
  input: Record<string, string | string[] | undefined>,
): ComplianceChecklistQuery {
  const tabRaw = String(first(input.tab) ?? "checklist");
  const tab = ACADEMIC_COMPLIANCE_STUDENT_TABS.includes(tabRaw as AcademicComplianceStudentTab)
    ? (tabRaw as AcademicComplianceStudentTab)
    : "checklist";
  return {
    tab,
    page: toPositiveInt(first(input.page), DEFAULT_PAGE),
    pageSize: Math.min(MAX_PAGE_SIZE, toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE)),
    q: String(first(input.q) ?? first(input.search) ?? "").trim(),
    checklistStatus: parseEnum(input.checklistStatus, ACADEMIC_COMPLIANCE_CHECKLIST_STATUSES, "ALL"),
    level: parseEnum(input.level, ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS, "ALL"),
  };
}

function applyCommonParams(
  params: URLSearchParams,
  next: { page: number; pageSize: number; q?: string; tab?: string },
) {
  params.set("page", String(next.page));
  params.set("pageSize", String(next.pageSize));
  if (next.tab) params.set("tab", next.tab);
  if (next.q) params.set("q", next.q);
}

export function complianceRequirementsHref(
  basePath: string,
  query: ComplianceRequirementsQuery,
  patch: Partial<ComplianceRequirementsQuery> = {},
) {
  const next = { ...query, ...patch };
  const params = new URLSearchParams();
  applyCommonParams(params, next);
  if (next.category !== "ALL") params.set("category", next.category);
  if (next.level !== "ALL") params.set("level", next.level);
  if (next.status !== "ALL") params.set("status", next.status);
  if (next.campusId) params.set("campusId", next.campusId);
  if (next.programmeId) params.set("programmeId", next.programmeId);
  if (next.academicYearId) params.set("academicYearId", next.academicYearId);
  return `${basePath}?${params.toString()}`;
}

export function complianceTrackerHref(
  basePath: string,
  query: ComplianceTrackerQuery,
  patch: Partial<ComplianceTrackerQuery> = {},
) {
  const next = { ...query, ...patch };
  const params = new URLSearchParams();
  applyCommonParams(params, next);
  if (next.status !== "ALL") params.set("status", next.status);
  if (next.requirementId) params.set("requirementId", next.requirementId);
  if (next.campusId) params.set("campusId", next.campusId);
  if (next.sectionId) params.set("sectionId", next.sectionId);
  if (next.overdue !== "ALL") params.set("overdue", next.overdue);
  return `${basePath}?${params.toString()}`;
}

export function complianceQueueHref(
  basePath: string,
  query: ComplianceQueueQuery,
  patch: Partial<ComplianceQueueQuery> = {},
) {
  const next = { ...query, ...patch };
  const params = new URLSearchParams();
  applyCommonParams(params, next);
  if (next.status !== "ALL") params.set("status", next.status);
  if (next.campusId) params.set("campusId", next.campusId);
  if (next.sectionId) params.set("sectionId", next.sectionId);
  return `${basePath}?${params.toString()}`;
}

export function complianceChecklistHref(
  basePath: string,
  query: ComplianceChecklistQuery,
  patch: Partial<ComplianceChecklistQuery> = {},
) {
  const next = { ...query, ...patch };
  const params = new URLSearchParams();
  applyCommonParams(params, next);
  if (next.checklistStatus !== "ALL") params.set("checklistStatus", next.checklistStatus);
  if (next.level !== "ALL") params.set("level", next.level);
  return `${basePath}?${params.toString()}`;
}

export function complianceHubHref(
  basePath: string,
  tab: AcademicComplianceHubTab,
  extra: Record<string, string | undefined> = {},
) {
  const params = new URLSearchParams();
  params.set("tab", tab);
  params.set("page", "1");
  params.set("pageSize", String(DEFAULT_PAGE_SIZE));
  for (const [key, value] of Object.entries(extra)) {
    if (value) params.set(key, value);
  }
  return `${basePath}?${params.toString()}`;
}
