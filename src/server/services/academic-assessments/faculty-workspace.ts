import "server-only";

import {
  EMPTY_ASSESSMENT_SCOPE_OPTIONS,
  type AssessmentScopeOptions,
} from "@/lib/academic/assessment-form";
import {
  facultyAssessmentScopeOptions,
  facultyAssignmentsOf,
  findFacultyAssignmentForScope,
  resolveFacultyAssessmentAccess,
  restrictFacultyAssessmentFilters,
  type FacultyAssessmentAccess,
  type FacultyAssignmentRow,
} from "@/lib/academic/assessment-faculty";
import {
  parseAssessmentCalendarMode,
  parseAssessmentOpsView,
  type AssessmentCalendarMode,
  type AssessmentOpsView,
} from "@/lib/academic/assessment-calendar";
import type { AcademicAssessmentQuestion } from "@/lib/academic/assessment-questions";
import type {
  AssessmentDetailResult,
  AssessmentListResult,
} from "@/lib/academic/assessment-service-contract";
import {
  EMPTY_ASSESSMENT_SUMMARY,
  isAssessmentRecordId,
  parseAssessmentListFilters,
  type AssessmentListFilters,
} from "@/lib/academic/assessment-ui";
import type { FacultyAccessProfile } from "@/lib/academic/faculty-access";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAcademicAssessmentQuestions } from "@/server/services/academic-assessments/questions";
import { getFacultyAssessmentService } from "@/server/services/academic-assessments/service";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

type SearchParams = Record<string, string | string[] | undefined>;

const ASSIGNMENT_LABEL_SELECT =
  "id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to, subjects(name, code), programmes(name, code), batches(name), semesters(name), sections(name)";

function first(params: SearchParams, key: string) {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function safeMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

type FacultyContext = { access: FacultyAssessmentAccess; timeZone: string | null };

/**
 * Read-only: the caller's own profile and ACTIVE assignments in their institution.
 * Date windows are applied in resolveFacultyAssessmentAccess using the institution's today.
 */
async function loadFacultyContext(session: SessionUser): Promise<FacultyContext> {
  const supabase = await createAuthenticatedServerClient();
  const profilePromise = supabase
    .from("faculty_profiles")
    .select("id, institution_id, status")
    .eq("user_id", session.user.id)
    .maybeSingle();
  const timeZonePromise = getInstitutionTimezone(session.user.institution_id).catch(() => null);

  const [{ data: profile, error: profileError }, timeZone] = await Promise.all([
    profilePromise,
    timeZonePromise,
  ]);
  if (profileError) throw new AppError("INTERNAL_ERROR");

  if (!profile || profile.status !== "ACTIVE") {
    return {
      access: resolveFacultyAssessmentAccess((profile as FacultyAccessProfile | null) ?? null, [], ""),
      timeZone,
    };
  }

  const { data, error } = await supabase
    .from("faculty_assignments")
    .select(ASSIGNMENT_LABEL_SELECT)
    .eq("faculty_profile_id", profile.id)
    .eq("status", "ACTIVE")
    .eq("institution_id", session.user.institution_id)
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");

  const today = timeZone ? civilTodayInTimeZone(timeZone) : null;
  if (!today) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Institution timezone is required to resolve faculty assignment dates.",
    );
  }
  return {
    access: resolveFacultyAssessmentAccess(
      profile as FacultyAccessProfile,
      (data ?? []) as unknown as FacultyAssignmentRow[],
      today,
    ),
    timeZone,
  };
}

export type FacultyAssessmentListPageData = {
  configured: boolean;
  loadError: string | null;
  /** Null until loaded (e.g. database not configured). */
  access: FacultyAssessmentAccess | null;
  filters: AssessmentListFilters;
  filterError: string | null;
  list: AssessmentListResult;
  scopeOptions: AssessmentScopeOptions;
  timeZone: string | null;
  ops: AssessmentOpsView;
  layout: AssessmentCalendarMode;
  nowIso: string;
  monthParam?: string;
};

export async function loadFacultyAssessmentListPage(
  session: SessionUser,
  searchParams: SearchParams,
): Promise<FacultyAssessmentListPageData> {
  const parsed = parseAssessmentListFilters(searchParams);
  const monthParam = first(searchParams, "month") || undefined;
  const data: FacultyAssessmentListPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    access: null,
    filters: parsed.filters,
    filterError: parsed.error,
    list: {
      persistence: "UNAVAILABLE",
      items: [],
      summary: { ...EMPTY_ASSESSMENT_SUMMARY },
      total: 0,
      page: parsed.filters.page,
      pageCount: 1,
    },
    scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
    timeZone: null,
    ops: parseAssessmentOpsView(first(searchParams, "ops")),
    layout: parseAssessmentCalendarMode(first(searchParams, "layout")),
    nowIso: new Date().toISOString(),
    monthParam,
  };
  if (!data.configured) return data;
  try {
    const { access, timeZone } = await loadFacultyContext(session);
    data.access = access;
    data.timeZone = timeZone;
    const assignments = facultyAssignmentsOf(access);
    const restricted = restrictFacultyAssessmentFilters(parsed.filters, assignments);
    data.filters = restricted.filters;
    data.filterError = parsed.error ?? restricted.error;
    data.scopeOptions = facultyAssessmentScopeOptions(assignments);
    if (access.state === "READY" && !data.filterError) {
      data.list = await getFacultyAssessmentService().listMyAssessments(data.filters);
    }
  } catch (error) {
    data.loadError = safeMessage(error, "Your assessments could not be loaded.");
  }
  return data;
}

export type FacultyAssessmentCreatePageData = {
  configured: boolean;
  loadError: string | null;
  /** Null until loaded (e.g. database not configured). */
  access: FacultyAssessmentAccess | null;
  timeZone: string | null;
};

export async function loadFacultyAssessmentCreatePage(
  session: SessionUser,
): Promise<FacultyAssessmentCreatePageData> {
  const data: FacultyAssessmentCreatePageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    access: null,
    timeZone: null,
  };
  if (!data.configured) return data;
  try {
    const { access, timeZone } = await loadFacultyContext(session);
    data.access = access;
    data.timeZone = timeZone;
  } catch (error) {
    data.loadError = safeMessage(error, "Your teaching assignments could not be loaded.");
  }
  return data;
}

export type FacultyAssessmentDetailPageData = {
  configured: boolean;
  loadError: string | null;
  /** Null until loaded (e.g. database not configured). */
  access: FacultyAssessmentAccess | null;
  detail: AssessmentDetailResult;
  timeZone: string | null;
  questions: AcademicAssessmentQuestion[];
};

export async function loadFacultyAssessmentDetailPage(
  session: SessionUser,
  id: string,
): Promise<FacultyAssessmentDetailPageData> {
  const data: FacultyAssessmentDetailPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    access: null,
    detail: { persistence: "UNAVAILABLE", assessment: null },
    timeZone: null,
    questions: [],
  };
  if (!data.configured) return data;
  try {
    const { access, timeZone } = await loadFacultyContext(session);
    data.access = access;
    data.timeZone = timeZone;
    if (access.state !== "READY" || !isAssessmentRecordId(id)) return data;
    const detail = await getFacultyAssessmentService().getMyAssessment(id);
    const covered =
      detail.assessment !== null &&
      findFacultyAssignmentForScope(access.assignments, detail.assessment) !== null;
    // An assessment outside the caller's assignments is reported exactly like a missing one.
    data.detail = covered ? detail : { persistence: detail.persistence, assessment: null };
    if (data.detail.assessment?.status === "DRAFT") {
      try {
        data.questions = await listAcademicAssessmentQuestions(id);
      } catch {
        data.questions = [];
      }
    }
  } catch (error) {
    data.loadError = safeMessage(error, "This assessment could not be loaded.");
  }
  return data;
}
