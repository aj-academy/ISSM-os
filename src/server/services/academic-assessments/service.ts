import "server-only";

import { mapAcademicAssessmentDbError } from "@/lib/academic/assessment-db-errors";
import {
  ACADEMIC_ASSESSMENT_SELECT,
  toAssessmentDetail,
  toAssessmentListItem,
  toStudentAssessmentRecord,
  type AcademicAssessmentDbRow,
} from "@/lib/academic/assessment-row-map";
import {
  assessmentCivilDateFromInstant,
  toAssessmentInstants,
} from "@/lib/academic/assessment-schedule";
import type {
  AcademicAssessmentService,
  AssessmentDetailResult,
  AssessmentListResult,
  AssessmentMutationResult,
  CreateAssessmentRequest,
  FacultyAssessmentService,
  StudentAssessmentRecordList,
  StudentAssessmentRecordResult,
  StudentAssessmentService,
} from "@/lib/academic/assessment-service-contract";
import {
  EMPTY_ASSESSMENT_SUMMARY,
  summarizeAssessments,
  type AssessmentListFilters,
} from "@/lib/academic/assessment-ui";
import { ASSESSMENT_REPORT_CSV_MAX_ROWS } from "@/lib/academic/assessment-reports";
import type { StudentAssessmentScope } from "@/lib/academic/assessment-student";
import { AppError } from "@/lib/errors/app-error";
import { civilDateTimeToUtcIso } from "@/lib/placement/institution-datetime";
import {
  authorizeAcademicAssessmentAction,
  authorizeAcademicAssessmentReschedule,
  resolveAssessmentTimeZone,
} from "@/server/authz/assessment-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { requireActiveUser } from "@/server/authz/require-user";
import { loadSuperAdminCampusView, resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole } from "@/types/roles";
import { maybeNotifyAssessmentLifecycle } from "@/server/services/notifications/assessment-notify";
import type { AssessmentDetail } from "@/lib/academic/assessment-ui";
import type { AcademicAssessmentAction } from "@/types/academic-assessments";
import type {
  CancelAcademicAssessmentInput,
  RescheduleAcademicAssessmentInput,
  UpdateDraftAcademicAssessmentInput,
} from "@/lib/validation/academic-assessments";

export const ASSESSMENT_LIST_PAGE_SIZE = 25;

/**
 * Section embed is inner so a reader only receives assessments whose section
 * row they may already read. Campus staff therefore do not see another campus.
 */
const ASSESSMENT_READ_SELECT = ACADEMIC_ASSESSMENT_SELECT.replace(
  "sections(name)",
  "sections!inner(name)",
);

type ListOptions = {
  /** When set, fetch up to this many rows from page 1 (reports). */
  fetchLimit?: number;
};

function mutationFail(
  error: { message?: string | null; code?: string | null; details?: string | null; hint?: string | null } | null,
): AssessmentMutationResult {
  const mapped = mapAcademicAssessmentDbError(error);
  return { ok: false, code: mapped.code, message: mapped.message };
}

function asRows(data: unknown): AcademicAssessmentDbRow[] {
  if (!Array.isArray(data)) return [];
  return data as AcademicAssessmentDbRow[];
}

function asRow(data: unknown): AcademicAssessmentDbRow | null {
  if (!data) return null;
  if (Array.isArray(data)) return (data[0] as AcademicAssessmentDbRow | undefined) ?? null;
  return data as AcademicAssessmentDbRow;
}

async function institutionTimeZone() {
  const session = await requireActiveUser();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access to this assessment.");
  }
  return { institutionId, timeZone: await resolveAssessmentTimeZone(institutionId) };
}

function applyListFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query: any,
  filters: AssessmentListFilters,
  timeZone: string,
) {
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.assessmentType) query = query.eq("assessment_type", filters.assessmentType);
  if (filters.programmeId) query = query.eq("programme_id", filters.programmeId);
  if (filters.batchId) query = query.eq("batch_id", filters.batchId);
  if (filters.semesterId) query = query.eq("semester_id", filters.semesterId);
  if (filters.sectionId) query = query.eq("section_id", filters.sectionId);
  if (filters.subjectId) query = query.eq("subject_id", filters.subjectId);
  if (filters.search) {
    query = query.ilike("title", `%${filters.search.replace(/[%_]/g, "\\$&")}%`);
  }
  if (filters.fromDate) {
    query = query.gte("starts_at", civilDateTimeToUtcIso(`${filters.fromDate}T00:00:00`, timeZone));
  }
  if (filters.toDate) {
    query = query.lte("starts_at", civilDateTimeToUtcIso(`${filters.toDate}T23:59:59`, timeZone));
  }
  return query;
}

async function listAssessmentsInternal(
  filters: AssessmentListFilters,
  options: ListOptions = {},
): Promise<AssessmentListResult> {
  const session = await requireActiveUser();
  const { timeZone } = await institutionTimeZone();
  const supabase = await createAuthenticatedServerClient();
  const pageSize = options.fetchLimit ?? ASSESSMENT_LIST_PAGE_SIZE;
  const page = options.fetchLimit ? 1 : Math.max(1, filters.page);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let campusId: string | null = null;
  if (isGlobalSuperAdminRole(session.roles)) {
    campusId = (await loadSuperAdminCampusView())?.selected?.id ?? null;
  } else if ((session.activeCampusIds?.length ?? 0) > 1) {
    try {
      campusId = await resolveActorCampusIdForSession(session);
    } catch {
      return {
        persistence: "READY",
        items: [],
        summary: { ...EMPTY_ASSESSMENT_SUMMARY },
        total: 0,
        page,
        pageCount: 1,
      };
    }
  }

  let query = supabase
    .from("academic_assessments")
    .select(ASSESSMENT_READ_SELECT, { count: "exact" })
    .order("starts_at", { ascending: true })
    .order("id", { ascending: true });
  if (campusId) {
    query = query.eq("sections.campus_id", campusId);
  }
  query = applyListFilters(query, filters, timeZone);
  query = query.range(from, to);

  const { data, error, count } = await query;
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Assessments could not be loaded.");
  }

  const items = asRows(data)
    .map(toAssessmentListItem)
    .filter((row): row is NonNullable<typeof row> => row !== null);
  const total = typeof count === "number" ? count : items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const nowIso = new Date().toISOString();

  // Summary for the loaded page (ops/report loaders use fetchLimit for fuller sets).
  const summary = summarizeAssessments(items, nowIso);

  return {
    persistence: "READY",
    items,
    summary: options.fetchLimit
      ? summarizeAssessments(items, nowIso)
      : { ...summary, total },
    total,
    page,
    pageCount,
  };
}

async function getAssessmentInternal(id: string): Promise<AssessmentDetailResult> {
  await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessments")
    .select(ASSESSMENT_READ_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new AppError("INTERNAL_ERROR", "This assessment could not be loaded.");
  }
  const row = asRow(data);
  if (!row) {
    return { persistence: "READY", assessment: null };
  }
  return { persistence: "READY", assessment: toAssessmentDetail(row) };
}

async function createAssessmentInternal(input: CreateAssessmentRequest): Promise<AssessmentMutationResult> {
  const { timeZone } = await institutionTimeZone();
  const onDate = input.startsAt.slice(0, 10);
  await authorizeAcademicAssessmentAction({
    action: "CREATE",
    scope: {
      programmeId: input.programmeId,
      batchId: input.batchId,
      semesterId: input.semesterId,
      sectionId: input.sectionId,
      subjectId: input.subjectId,
    },
    onDate,
  });

  const instants = toAssessmentInstants(
    { startsAt: input.startsAt, endsAt: input.endsAt },
    timeZone,
  );
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_academic_assessment", {
    p_programme_id: input.programmeId,
    p_batch_id: input.batchId,
    p_semester_id: input.semesterId,
    p_section_id: input.sectionId,
    p_subject_id: input.subjectId,
    p_title: input.title,
    p_assessment_type: input.assessmentType,
    p_starts_at: instants.startsAt,
    p_ends_at: instants.endsAt,
    p_maximum_marks: input.maximumMarks,
    p_instructions: input.instructions,
  });
  if (error) return mutationFail(error);
  const created = asRow(data);
  if (!created?.id) {
    return { ok: false, code: "VALIDATION_ERROR", message: "The assessment could not be created." };
  }

  if (input.scheduleOnCreate) {
    const scheduled = await scheduleAssessmentInternal({ id: created.id });
    if (!scheduled.ok) return scheduled;
  }
  return { ok: true, id: created.id };
}

async function updateAssessmentDraftInternal(
  input: UpdateDraftAcademicAssessmentInput,
): Promise<AssessmentMutationResult> {
  const detail = await getAssessmentInternal(input.id);
  if (!detail.assessment) {
    return { ok: false, code: "NOT_FOUND", message: "This assessment could not be found." };
  }
  if (detail.assessment.status !== "DRAFT") {
    return {
      ok: false,
      code: "CONFLICT",
      message: "Only draft assessments can be edited. Refresh and try again.",
    };
  }

  const { timeZone } = await institutionTimeZone();
  await authorizeAcademicAssessmentAction({
    action: "UPDATE_DRAFT",
    scope: {
      programmeId: detail.assessment.programmeId,
      batchId: detail.assessment.batchId,
      semesterId: detail.assessment.semesterId,
      sectionId: detail.assessment.sectionId,
      subjectId: detail.assessment.subjectId,
    },
    onDate: input.startsAt.slice(0, 10),
  });

  const instants = toAssessmentInstants(
    { startsAt: input.startsAt, endsAt: input.endsAt },
    timeZone,
  );
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_academic_assessment_draft", {
    p_id: input.id,
    p_title: input.title,
    p_assessment_type: input.assessmentType,
    p_starts_at: instants.startsAt,
    p_ends_at: instants.endsAt,
    p_maximum_marks: input.maximumMarks,
    p_instructions: input.instructions,
  });
  if (error) return mutationFail(error);
  const row = asRow(data);
  if (!row?.id) {
    return { ok: false, code: "VALIDATION_ERROR", message: "The assessment could not be updated." };
  }
  return { ok: true, id: row.id };
}

async function scheduleAssessmentInternal(input: { id: string }): Promise<AssessmentMutationResult> {
  const detail = await getAssessmentInternal(input.id);
  if (!detail.assessment) {
    return { ok: false, code: "NOT_FOUND", message: "This assessment could not be found." };
  }
  const { timeZone } = await institutionTimeZone();
  await authorizeAcademicAssessmentAction({
    action: "SCHEDULE",
    scope: {
      programmeId: detail.assessment.programmeId,
      batchId: detail.assessment.batchId,
      semesterId: detail.assessment.semesterId,
      sectionId: detail.assessment.sectionId,
      subjectId: detail.assessment.subjectId,
    },
    onDate: assessmentCivilDateFromInstant(detail.assessment.startsAt, timeZone),
  });

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("schedule_academic_assessment", {
    p_id: input.id,
  });
  if (error) return mutationFail(error);
  const row = asRow(data);
  if (!row?.id) {
    return { ok: false, code: "VALIDATION_ERROR", message: "The assessment could not be scheduled." };
  }
  await maybeNotifyAssessmentFromDetail(detail.assessment, "SCHEDULE");
  return { ok: true, id: row.id };
}

async function rescheduleAssessmentInternal(
  input: RescheduleAcademicAssessmentInput,
): Promise<AssessmentMutationResult> {
  const detail = await getAssessmentInternal(input.id);
  if (!detail.assessment) {
    return { ok: false, code: "NOT_FOUND", message: "This assessment could not be found." };
  }

  const { timeZone } = await institutionTimeZone();
  await authorizeAcademicAssessmentReschedule({
    scope: {
      programmeId: detail.assessment.programmeId,
      batchId: detail.assessment.batchId,
      semesterId: detail.assessment.semesterId,
      sectionId: detail.assessment.sectionId,
      subjectId: detail.assessment.subjectId,
    },
    newStartsAt: input.startsAt,
  });

  const instants = toAssessmentInstants(
    { startsAt: input.startsAt, endsAt: input.endsAt },
    timeZone,
  );
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("reschedule_academic_assessment", {
    p_id: input.id,
    p_starts_at: instants.startsAt,
    p_ends_at: instants.endsAt,
  });
  if (error) return mutationFail(error);
  const row = asRow(data);
  if (!row?.id) {
    return { ok: false, code: "VALIDATION_ERROR", message: "The assessment could not be rescheduled." };
  }
  await maybeNotifyAssessmentFromDetail(
    { ...detail.assessment, startsAt: instants.startsAt, endsAt: instants.endsAt },
    "RESCHEDULE",
  );
  return { ok: true, id: row.id };
}

async function completeAssessmentInternal(input: { id: string }): Promise<AssessmentMutationResult> {
  const detail = await getAssessmentInternal(input.id);
  if (!detail.assessment) {
    return { ok: false, code: "NOT_FOUND", message: "This assessment could not be found." };
  }
  const { timeZone } = await institutionTimeZone();
  await authorizeAcademicAssessmentAction({
    action: "COMPLETE",
    scope: {
      programmeId: detail.assessment.programmeId,
      batchId: detail.assessment.batchId,
      semesterId: detail.assessment.semesterId,
      sectionId: detail.assessment.sectionId,
      subjectId: detail.assessment.subjectId,
    },
    onDate: assessmentCivilDateFromInstant(detail.assessment.startsAt, timeZone),
  });

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("complete_academic_assessment", {
    p_id: input.id,
  });
  if (error) return mutationFail(error);
  const row = asRow(data);
  if (!row?.id) {
    return { ok: false, code: "VALIDATION_ERROR", message: "The assessment could not be completed." };
  }
  return { ok: true, id: row.id };
}

async function cancelAssessmentInternal(
  input: CancelAcademicAssessmentInput,
): Promise<AssessmentMutationResult> {
  const detail = await getAssessmentInternal(input.id);
  if (!detail.assessment) {
    return { ok: false, code: "NOT_FOUND", message: "This assessment could not be found." };
  }
  const { timeZone } = await institutionTimeZone();
  await authorizeAcademicAssessmentAction({
    action: "CANCEL",
    scope: {
      programmeId: detail.assessment.programmeId,
      batchId: detail.assessment.batchId,
      semesterId: detail.assessment.semesterId,
      sectionId: detail.assessment.sectionId,
      subjectId: detail.assessment.subjectId,
    },
    onDate: assessmentCivilDateFromInstant(detail.assessment.startsAt, timeZone),
  });

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("cancel_academic_assessment", {
    p_id: input.id,
    p_cancellation_reason: input.cancellationReason,
  });
  if (error) return mutationFail(error);
  const row = asRow(data);
  if (!row?.id) {
    return { ok: false, code: "VALIDATION_ERROR", message: "The assessment could not be cancelled." };
  }
  await maybeNotifyAssessmentFromDetail(detail.assessment, "CANCEL");
  return { ok: true, id: row.id };
}

async function maybeNotifyAssessmentFromDetail(
  assessment: AssessmentDetail,
  action: Extract<AcademicAssessmentAction, "SCHEDULE" | "RESCHEDULE" | "CANCEL" | "COMPLETE">,
) {
  try {
    const session = await requireActiveUser();
    const institutionId = session.user.institution_id;
    if (!institutionId) return;
    await maybeNotifyAssessmentLifecycle({
      action,
      assessmentId: assessment.id,
      assessmentTitle: assessment.title,
      subjectLabel: assessment.subjectLabel || "Subject",
      sectionLabel: assessment.sectionLabel || "Section",
      scheduleLabel: assessment.startsAt,
      scope: {
        institutionId,
        programmeId: assessment.programmeId,
        batchId: assessment.batchId,
        semesterId: assessment.semesterId,
        sectionId: assessment.sectionId,
        subjectId: assessment.subjectId,
      },
    });
  } catch {
    // Never fail the assessment mutation for notification issues.
  }
}

async function listStudentAssessments(
  scope: StudentAssessmentScope,
): Promise<StudentAssessmentRecordList> {
  await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessments")
    .select(ASSESSMENT_READ_SELECT)
    .eq("institution_id", scope.institutionId)
    .eq("programme_id", scope.programmeId)
    .eq("batch_id", scope.batchId)
    .eq("semester_id", scope.semesterId)
    .eq("section_id", scope.sectionId)
    .not("student_visible_at", "is", null)
    .in("status", ["SCHEDULED", "COMPLETED", "CANCELLED"])
    .order("starts_at", { ascending: true })
    .limit(ASSESSMENT_REPORT_CSV_MAX_ROWS);

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Your assessments could not be loaded.");
  }

  const records = asRows(data)
    .map(toStudentAssessmentRecord)
    .filter((row): row is NonNullable<typeof row> => row !== null);

  return { persistence: "READY", records };
}

async function getStudentAssessment(
  scope: StudentAssessmentScope,
  id: string,
): Promise<StudentAssessmentRecordResult> {
  await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessments")
    .select(ASSESSMENT_READ_SELECT)
    .eq("id", id)
    .eq("institution_id", scope.institutionId)
    .eq("programme_id", scope.programmeId)
    .eq("batch_id", scope.batchId)
    .eq("semester_id", scope.semesterId)
    .eq("section_id", scope.sectionId)
    .maybeSingle();

  if (error) {
    throw new AppError("INTERNAL_ERROR", "This assessment could not be loaded.");
  }
  const row = asRow(data);
  if (!row) {
    return { persistence: "READY", record: null };
  }
  return { persistence: "READY", record: toStudentAssessmentRecord(row) };
}

const academicAssessmentService: AcademicAssessmentService = {
  listAssessments: (filters) => listAssessmentsInternal(filters),
  getAssessment: getAssessmentInternal,
  createAssessment: createAssessmentInternal,
  updateAssessmentDraft: updateAssessmentDraftInternal,
  scheduleAssessment: scheduleAssessmentInternal,
  rescheduleAssessment: rescheduleAssessmentInternal,
  completeAssessment: completeAssessmentInternal,
  cancelAssessment: cancelAssessmentInternal,
};

const facultyAssessmentService: FacultyAssessmentService = {
  listMyAssessments: (filters) => listAssessmentsInternal(filters),
  getMyAssessment: getAssessmentInternal,
  createAssessment: createAssessmentInternal,
  updateAssessmentDraft: updateAssessmentDraftInternal,
  scheduleAssessment: scheduleAssessmentInternal,
  rescheduleAssessment: rescheduleAssessmentInternal,
  completeAssessment: completeAssessmentInternal,
};

const studentAssessmentService: StudentAssessmentService = {
  listMyAssessments: listStudentAssessments,
  getMyAssessment: getStudentAssessment,
};

export function getAcademicAssessmentService(): AcademicAssessmentService {
  return academicAssessmentService;
}

export function getFacultyAssessmentService(): FacultyAssessmentService {
  return facultyAssessmentService;
}

export function getStudentAssessmentService(): StudentAssessmentService {
  return studentAssessmentService;
}

/** True once Assessment persistence is backed by academic_assessments + RPCs. */
export function isAcademicAssessmentPersistenceWired() {
  return true;
}

/** Report loaders fetch a bounded full filter set (not UI page size). */
export async function listAssessmentsForReport(filters: AssessmentListFilters) {
  return listAssessmentsInternal(filters, { fetchLimit: ASSESSMENT_REPORT_CSV_MAX_ROWS });
}
