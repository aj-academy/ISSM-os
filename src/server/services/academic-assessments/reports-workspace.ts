import "server-only";

import {
  buildAssessmentReportViewModel,
  canAccessAssessmentReports,
  emptyAssessmentReportFilters,
  parseAssessmentReportFilters,
  type AssessmentReportRole,
  type AssessmentReportViewModel,
} from "@/lib/academic/assessment-reports";
import {
  EMPTY_ASSESSMENT_SCOPE_OPTIONS,
  type AssessmentScopeOptions,
} from "@/lib/academic/assessment-form";
import type { AssessmentPersistenceState } from "@/lib/academic/assessment-service-contract";
import {
  EMPTY_ASSESSMENT_SUMMARY,
  type AssessmentListItem,
} from "@/lib/academic/assessment-ui";
import {
  facultyAssessmentScopeOptions,
  facultyAssignmentsOf,
  resolveFacultyAssessmentAccess,
  restrictFacultyAssessmentFilters,
  type FacultyAssessmentAccess,
  type FacultyAssignmentRow,
} from "@/lib/academic/assessment-faculty";
import type { FacultyAccessProfile } from "@/lib/academic/faculty-access";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  listAssessmentsForReport,
} from "@/server/services/academic-assessments/service";
import { listAssessmentScopeOptions } from "@/server/services/academic-assessments/scope-options";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

type SearchParams = Record<string, string | string[] | undefined>;

function safeMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

export type AssessmentReportsPageData = {
  configured: boolean;
  loadError: string | null;
  accessNotice: string | null;
  persistence: AssessmentPersistenceState;
  report: AssessmentReportViewModel;
  scopeOptions: AssessmentScopeOptions;
  timeZone: string | null;
  filterError: string | null;
};

function emptyReport(role: AssessmentReportRole): AssessmentReportViewModel {
  const filters = emptyAssessmentReportFilters(role);
  return buildAssessmentReportViewModel({
    role,
    items: [],
    filters,
    nowIso: new Date().toISOString(),
    timeZone: null,
  });
}

/** Manager reports: institution (Admin) or coordinator Academic scope via scope options. */
export async function loadAssessmentReportsPage(
  session: SessionUser,
  role: Exclude<AssessmentReportRole, "FACULTY">,
  searchParams: SearchParams,
): Promise<AssessmentReportsPageData> {
  if (!canAccessAssessmentReports(role)) {
    return {
      configured: isPublicSupabaseConfigured(),
      loadError: null,
      accessNotice: "Assessment reports are not available for your role.",
      persistence: "UNAVAILABLE",
      report: emptyReport(role),
      scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
      timeZone: null,
      filterError: null,
    };
  }
  const { filters, error: filterError } = parseAssessmentReportFilters(searchParams, role);
  const data: AssessmentReportsPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    accessNotice: null,
    persistence: "UNAVAILABLE",
    report: buildAssessmentReportViewModel({
      role,
      items: [],
      filters,
      nowIso: new Date().toISOString(),
      timeZone: null,
    }),
    scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
    timeZone: null,
    filterError,
  };
  if (!data.configured) return data;
  try {
    const [timeZone, scopeOptions, list] = await Promise.all([
      getInstitutionTimezone(session.user.institution_id).catch(() => null),
      listAssessmentScopeOptions(role),
      filterError ? Promise.resolve(null) : listAssessmentsForReport(filters),
    ]);
    data.timeZone = timeZone;
    data.scopeOptions = scopeOptions;
    if (filterError || !list) return data;
    data.persistence = list.persistence;
    // Service already returns institution/coordinator-scoped rows when wired; never invent rows.
    data.report = buildAssessmentReportViewModel({
      role,
      items: list.items,
      filters,
      nowIso: new Date().toISOString(),
      timeZone,
    });
  } catch (error) {
    data.loadError = safeMessage(error, "Assessment reports could not be loaded.");
  }
  return data;
}

const ASSIGNMENT_LABEL_SELECT =
  "id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to, subjects(name, code), programmes(name, code), batches(name), semesters(name), sections(name)";

/** Faculty reports: only the caller's valid teaching assignments. */
export async function loadFacultyAssessmentReportsPage(
  session: SessionUser,
  searchParams: SearchParams,
): Promise<AssessmentReportsPageData & { access: FacultyAssessmentAccess | null }> {
  const role = "FACULTY" as const;
  const { filters, error: filterError } = parseAssessmentReportFilters(searchParams, role);
  const data: AssessmentReportsPageData & { access: FacultyAssessmentAccess | null } = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    accessNotice: null,
    persistence: "UNAVAILABLE",
    report: buildAssessmentReportViewModel({
      role,
      items: [],
      filters,
      nowIso: new Date().toISOString(),
      timeZone: null,
    }),
    scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
    timeZone: null,
    filterError,
    access: null,
  };
  if (!data.configured) return data;
  try {
    const supabase = await createAuthenticatedServerClient();
    const { data: profile, error: profileError } = await supabase
      .from("faculty_profiles")
      .select("id, institution_id, status")
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (profileError) throw new AppError("INTERNAL_ERROR");

    let timeZone: string | null = null;
    try {
      timeZone = await getInstitutionTimezone(session.user.institution_id);
    } catch {
      timeZone = null;
    }
    data.timeZone = timeZone;

    if (!profile || profile.status !== "ACTIVE") {
      data.access = resolveFacultyAssessmentAccess(
        (profile as FacultyAccessProfile | null) ?? null,
        [],
        "",
      );
      data.accessNotice =
        data.access.state === "NO_PROFILE"
          ? "Your faculty profile has not been set up yet."
          : "Your faculty profile is not active.";
      return data;
    }

    const { data: rows, error } = await supabase
      .from("faculty_assignments")
      .select(ASSIGNMENT_LABEL_SELECT)
      .eq("faculty_profile_id", profile.id)
      .eq("status", "ACTIVE")
      .eq("institution_id", session.user.institution_id);
    if (error) throw new AppError("INTERNAL_ERROR");

    const today = timeZone ? civilTodayInTimeZone(timeZone) : null;
    if (!today) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Institution timezone is required to resolve faculty assignment dates.",
      );
    }
    const access = resolveFacultyAssessmentAccess(
      profile as FacultyAccessProfile,
      (rows ?? []) as unknown as FacultyAssignmentRow[],
      today,
    );
    data.access = access;
    const assignments = facultyAssignmentsOf(access);
    if (access.state !== "READY") {
      data.accessNotice = "You do not have active teaching assignments for Assessment reports.";
      return data;
    }
    const restricted = restrictFacultyAssessmentFilters(filters, assignments);
    data.filterError = filterError ?? restricted.error;
    data.scopeOptions = facultyAssessmentScopeOptions(assignments);
    if (data.filterError) return data;

    // Faculty RLS + prior filter restriction; bounded report fetch (not UI page size).
    const list = await listAssessmentsForReport(restricted.filters);
    data.persistence = list.persistence;
    data.report = buildAssessmentReportViewModel({
      role,
      items: list.items,
      filters: { ...restricted.filters, kind: filters.kind },
      nowIso: new Date().toISOString(),
      timeZone,
    });
  } catch (error) {
    data.loadError = safeMessage(error, "Your assessment reports could not be loaded.");
  }
  return data;
}

/** Pure helper for tests: build a report from supplied scoped rows (no persistence). */
export function buildScopedAssessmentReport(input: {
  role: AssessmentReportRole;
  items: AssessmentListItem[];
  searchParams?: SearchParams;
  nowIso?: string;
  timeZone?: string | null;
}) {
  const { filters, error } = parseAssessmentReportFilters(input.searchParams ?? {}, input.role);
  return {
    filterError: error,
    report: buildAssessmentReportViewModel({
      role: input.role,
      items: input.items,
      filters,
      nowIso: input.nowIso ?? new Date().toISOString(),
      timeZone: input.timeZone ?? null,
    }),
    summary: EMPTY_ASSESSMENT_SUMMARY,
  };
}
