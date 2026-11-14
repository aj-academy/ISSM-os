import "server-only";

import {
  parseAssessmentCalendarMode,
  parseAssessmentOpsView,
  type AssessmentCalendarMode,
  type AssessmentOpsView,
} from "@/lib/academic/assessment-calendar";
import {
  EMPTY_ASSESSMENT_SCOPE_OPTIONS,
  type AssessmentScopeOptions,
} from "@/lib/academic/assessment-form";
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
  type AssessmentManagerRole,
} from "@/lib/academic/assessment-ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import type { SessionUser } from "@/server/authz/require-user";
import { listAssessmentScopeOptions } from "@/server/services/academic-assessments/scope-options";
import { listAcademicAssessmentQuestions } from "@/server/services/academic-assessments/questions";
import { getAcademicAssessmentService } from "@/server/services/academic-assessments/service";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string) {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function safeMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

async function loadTimeZone(session: SessionUser) {
  try {
    return (await getInstitutionTimezone(session.user.institution_id)) ?? null;
  } catch {
    return null;
  }
}

export type AssessmentListPageData = {
  configured: boolean;
  loadError: string | null;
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

export async function loadAssessmentListPage(
  session: SessionUser,
  role: AssessmentManagerRole,
  searchParams: SearchParams,
): Promise<AssessmentListPageData> {
  const { filters, error: filterError } = parseAssessmentListFilters(searchParams);
  const monthParam = first(searchParams, "month") || undefined;
  const data: AssessmentListPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    filters,
    filterError,
    list: {
      persistence: "UNAVAILABLE",
      items: [],
      summary: { ...EMPTY_ASSESSMENT_SUMMARY },
      total: 0,
      page: filters.page,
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
    const [scopeOptions, timeZone, list] = await Promise.all([
      listAssessmentScopeOptions(role),
      loadTimeZone(session),
      filterError
        ? Promise.resolve(null)
        : getAcademicAssessmentService().listAssessments(filters),
    ]);
    data.scopeOptions = scopeOptions;
    data.timeZone = timeZone;
    if (list) data.list = list;
  } catch (error) {
    data.loadError = safeMessage(error, "Assessments could not be loaded.");
  }
  return data;
}

export type AssessmentCreatePageData = {
  configured: boolean;
  loadError: string | null;
  scopeOptions: AssessmentScopeOptions;
  timeZone: string | null;
};

export async function loadAssessmentCreatePage(
  session: SessionUser,
  role: AssessmentManagerRole,
): Promise<AssessmentCreatePageData> {
  const data: AssessmentCreatePageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
    timeZone: null,
  };
  if (!data.configured) return data;
  try {
    const [scopeOptions, timeZone] = await Promise.all([
      listAssessmentScopeOptions(role),
      loadTimeZone(session),
    ]);
    data.scopeOptions = scopeOptions;
    data.timeZone = timeZone;
  } catch (error) {
    data.loadError = safeMessage(error, "Academic options could not be loaded.");
  }
  return data;
}

export type AssessmentDetailPageData = {
  configured: boolean;
  loadError: string | null;
  detail: AssessmentDetailResult;
  timeZone: string | null;
  questions: AcademicAssessmentQuestion[];
};

export async function loadAssessmentDetailPage(
  session: SessionUser,
  id: string,
): Promise<AssessmentDetailPageData> {
  const data: AssessmentDetailPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    detail: { persistence: "UNAVAILABLE", assessment: null },
    timeZone: null,
    questions: [],
  };
  if (!data.configured || !isAssessmentRecordId(id)) return data;
  try {
    const [detail, timeZone] = await Promise.all([
      getAcademicAssessmentService().getAssessment(id),
      loadTimeZone(session),
    ]);
    data.detail = detail;
    data.timeZone = timeZone;
    if (detail.assessment?.status === "DRAFT") {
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
