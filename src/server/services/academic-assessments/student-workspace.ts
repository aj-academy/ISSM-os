import "server-only";

import {
  filterStudentAssessments,
  isStudentAssessmentVisible,
  parseStudentAssessmentFilters,
  resolveStudentAssessmentAccess,
  studentAssessmentScope,
  studentSubjectOptions,
  summarizeStudentAssessments,
  toStudentAssessmentDetail,
  toStudentAssessmentItem,
  type StudentAccessProfile,
  type StudentAssessmentAccess,
  type StudentAssessmentDetail,
  type StudentAssessmentFilters,
  type StudentAssessmentListItem,
  type StudentAssessmentSummary,
  type StudentEnrolmentRow,
} from "@/lib/academic/assessment-student";
import { isAssessmentRecordId } from "@/lib/academic/assessment-ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, isAppError } from "@/lib/errors/app-error";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getStudentAssessmentService } from "@/server/services/academic-assessments/service";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

type SearchParams = Record<string, string | string[] | undefined>;

const ENROLMENT_LABEL_SELECT =
  "id, institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id, status, programmes(name, code), batches(name), semesters(name), sections(name)";

function safeMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

type StudentContext = { access: StudentAssessmentAccess; timeZone: string | null };

/** Read-only: the caller's own profile and ACTIVE enrolment in their institution. */
async function loadStudentContext(session: SessionUser): Promise<StudentContext> {
  const supabase = await createAuthenticatedServerClient();
  const profilePromise = supabase
    .from("student_profiles")
    .select("id, institution_id, status")
    .eq("user_id", session.user.id)
    .maybeSingle();
  const timeZonePromise = getInstitutionTimezone(session.user.institution_id).catch(() => null);
  const { data: profile, error: profileError } = await profilePromise;
  const timeZone = await timeZonePromise;
  if (profileError) throw new AppError("INTERNAL_ERROR");

  if (!profile || profile.status !== "ACTIVE") {
    return {
      access: resolveStudentAssessmentAccess((profile as StudentAccessProfile | null) ?? null, []),
      timeZone,
    };
  }

  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select(ENROLMENT_LABEL_SELECT)
    .eq("student_profile_id", profile.id)
    .eq("status", "ACTIVE")
    .eq("institution_id", session.user.institution_id);
  if (error) throw new AppError("INTERNAL_ERROR");

  return {
    access: resolveStudentAssessmentAccess(
      profile as StudentAccessProfile,
      (data ?? []) as unknown as StudentEnrolmentRow[],
    ),
    timeZone,
  };
}

export type StudentAssessmentListPageData = {
  configured: boolean;
  loadError: string | null;
  /** Null until loaded (e.g. database not configured). */
  access: StudentAssessmentAccess | null;
  filters: StudentAssessmentFilters;
  filterError: string | null;
  /** Every visible assessment in the enrolment; used for totals and subject options. */
  total: number;
  summary: StudentAssessmentSummary;
  items: StudentAssessmentListItem[];
  allItems: StudentAssessmentListItem[];
  subjects: Array<{ id: string; label: string }>;
  nowIso: string;
  timeZone: string | null;
};

export async function loadStudentAssessmentListPage(
  session: SessionUser,
  searchParams: SearchParams,
): Promise<StudentAssessmentListPageData> {
  const { filters, error: filterError } = parseStudentAssessmentFilters(searchParams);
  const nowIso = new Date().toISOString();
  const data: StudentAssessmentListPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    access: null,
    filters,
    filterError,
    total: 0,
    summary: { upcoming: 0, completed: 0, cancelled: 0 },
    items: [],
    allItems: [],
    subjects: [],
    nowIso,
    timeZone: null,
  };
  if (!data.configured) return data;
  try {
    const { access, timeZone } = await loadStudentContext(session);
    data.access = access;
    data.timeZone = timeZone;
    if (access.state !== "READY") return data;
    const { records } = await getStudentAssessmentService().listMyAssessments(
      studentAssessmentScope(access.enrolment),
    );
    const visible = records
      .filter((record) => isStudentAssessmentVisible(record, access))
      .map(toStudentAssessmentItem);
    data.total = visible.length;
    data.summary = summarizeStudentAssessments(visible, nowIso);
    data.subjects = studentSubjectOptions(visible);
    data.allItems = visible;
    data.items = filterError ? [] : filterStudentAssessments(visible, filters, nowIso, timeZone);
  } catch (error) {
    data.loadError = safeMessage(error, "Your assessments could not be loaded.");
  }
  return data;
}

export type StudentAssessmentDetailPageData = {
  configured: boolean;
  loadError: string | null;
  access: StudentAssessmentAccess | null;
  assessment: StudentAssessmentDetail | null;
  timeZone: string | null;
};

export async function loadStudentAssessmentDetailPage(
  session: SessionUser,
  id: string,
): Promise<StudentAssessmentDetailPageData> {
  const data: StudentAssessmentDetailPageData = {
    configured: isPublicSupabaseConfigured(),
    loadError: null,
    access: null,
    assessment: null,
    timeZone: null,
  };
  if (!data.configured) return data;
  try {
    const { access, timeZone } = await loadStudentContext(session);
    data.access = access;
    data.timeZone = timeZone;
    if (access.state !== "READY" || !isAssessmentRecordId(id)) return data;
    const { record } = await getStudentAssessmentService().getMyAssessment(
      studentAssessmentScope(access.enrolment),
      id,
    );
    // Out-of-scope, draft or never-scheduled records are reported exactly like missing ones.
    data.assessment =
      record && record.id === id && isStudentAssessmentVisible(record, access)
        ? toStudentAssessmentDetail(record)
        : null;
  } catch (error) {
    data.loadError = safeMessage(error, "This assessment could not be loaded.");
  }
  return data;
}
