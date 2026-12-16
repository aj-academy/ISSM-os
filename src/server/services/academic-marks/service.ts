import "server-only";

import { mapAcademicMarksDbError } from "@/lib/academic/marks-db-errors";
import { ACADEMIC_MARKS_RPC, type MarksMutationResult } from "@/lib/academic/marks-service-contract";
import type {
  MarksCorrectionSummary,
  MarksEligibleAssessmentRow,
  MarksRosterEditRow,
  MarksWorkspaceAssessment,
} from "@/lib/academic/marks-ui";
import { AppError } from "@/lib/errors/app-error";
import {
  ACADEMIC_MARK_ENTRY_STATUSES,
  type AcademicAssessmentMarkCorrectionRequest,
  type AcademicMarkEntryStatus,
  type AcademicMarksCorrectionDecision,
  type AcademicMarksWorkflowStatusOrNone,
} from "@/types/academic-marks";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { requireActiveUser } from "@/server/authz/require-user";
import { loadSuperAdminCampusView, resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole } from "@/types/roles";
import { toMarksDraftRpcEntries } from "@/lib/validation/academic-marks";
import type { SaveAcademicAssessmentMarksDraftInput } from "@/lib/validation/academic-marks";

type Embedded = { name?: string | null; code?: string | null } | null;

type AssessmentMarksRow = {
  id: string;
  title: string;
  assessment_type: string;
  status: string;
  starts_at: string;
  maximum_marks: number | string;
  marks_status: string | null;
  marks_started_at: string | null;
  marks_submitted_at: string | null;
  marks_submitted_by: string | null;
  marks_locked_at: string | null;
  marks_locked_by: string | null;
  results_published_at: string | null;
  results_published_by: string | null;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  subject_id: string;
  institution_id: string;
  programmes?: Embedded | Embedded[];
  batches?: Embedded | Embedded[];
  semesters?: Embedded | Embedded[];
  sections?: Embedded | Embedded[];
  subjects?: Embedded | Embedded[];
};

const ASSESSMENT_MARKS_SELECT = `
  id,
  title,
  assessment_type,
  status,
  starts_at,
  maximum_marks,
  marks_status,
  marks_started_at,
  marks_submitted_at,
  marks_submitted_by,
  marks_locked_at,
  marks_locked_by,
  results_published_at,
  results_published_by,
  programme_id,
  batch_id,
  semester_id,
  section_id,
  subject_id,
  institution_id,
  programmes(name, code),
  batches(name, code),
  semesters(name),
  sections!inner(name, code, campus_id),
  subjects(name, code)
`;

async function resolveMarksCampusScopeId(): Promise<{ campusId: string | null; blocked: boolean }> {
  const session = await requireActiveUser();
  if (isGlobalSuperAdminRole(session.roles)) {
    const campusId = (await loadSuperAdminCampusView())?.selected?.id ?? null;
    return { campusId, blocked: false };
  }
  if ((session.activeCampusIds?.length ?? 0) > 1) {
    try {
      const campusId = await resolveActorCampusIdForSession(session);
      return { campusId, blocked: false };
    } catch {
      return { campusId: null, blocked: true };
    }
  }
  return { campusId: null, blocked: false };
}

function embedOne(value: Embedded | Embedded[] | undefined): Embedded {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function labelOf(value: Embedded | Embedded[] | undefined, fallback = "—") {
  const row = embedOne(value);
  const name = row?.name?.trim();
  if (name) return name;
  const code = row?.code?.trim();
  if (code) return code;
  return fallback;
}

function parseMarksStatus(value: string | null): AcademicMarksWorkflowStatusOrNone {
  if (value === "DRAFT" || value === "SUBMITTED" || value === "LOCKED") return value;
  return null;
}

function toListRow(row: AssessmentMarksRow): MarksEligibleAssessmentRow {
  const programme = embedOne(row.programmes);
  return {
    id: row.id,
    title: row.title,
    assessmentType: row.assessment_type,
    subjectLabel: labelOf(row.subjects),
    sectionLabel: labelOf(row.sections),
    programmeLabel: labelOf(row.programmes),
    programmeCode: String(programme?.code ?? "").trim(),
    batchLabel: labelOf(row.batches),
    semesterLabel: labelOf(row.semesters),
    startsAt: row.starts_at,
    maximumMarks: Number(row.maximum_marks),
    marksStatus: parseMarksStatus(row.marks_status),
    resultsPublishedAt: row.results_published_at,
  };
}

function mutationFail(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): MarksMutationResult<never> {
  return mapAcademicMarksDbError(error);
}

function isEntryStatus(value: string): value is AcademicMarkEntryStatus {
  return (ACADEMIC_MARK_ENTRY_STATUSES as readonly string[]).includes(value);
}

async function loadCompletedAssessment(assessmentId: string): Promise<AssessmentMarksRow> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessments")
    .select(ASSESSMENT_MARKS_SELECT)
    .eq("id", assessmentId)
    .eq("status", "COMPLETED")
    .maybeSingle();

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Assessment marks could not be loaded.");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "This completed assessment could not be found.");
  }
  return data as unknown as AssessmentMarksRow;
}

export async function listEligibleMarksAssessments(): Promise<MarksEligibleAssessmentRow[]> {
  const { campusId, blocked } = await resolveMarksCampusScopeId();
  if (blocked) return [];
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("academic_assessments")
    .select(ASSESSMENT_MARKS_SELECT)
    .eq("status", "COMPLETED")
    .order("starts_at", { ascending: false })
    .limit(200);
  if (campusId) {
    query = query.eq("sections.campus_id", campusId);
  }
  const { data, error } = await query;

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Marks assessments could not be loaded.");
  }
  return (data as unknown as AssessmentMarksRow[] | null)?.map(toListRow) ?? [];
}

export async function getMarksWorkspaceAssessment(
  assessmentId: string,
): Promise<MarksWorkspaceAssessment> {
  const row = await loadCompletedAssessment(assessmentId);
  const base = toListRow(row);
  return {
    ...base,
    marksStartedAt: row.marks_started_at,
    marksSubmittedAt: row.marks_submitted_at,
    marksSubmittedBy: row.marks_submitted_by,
    marksLockedAt: row.marks_locked_at,
    marksLockedBy: row.marks_locked_by,
    resultsPublishedBy: row.results_published_by,
    programmeId: row.programme_id,
    batchId: row.batch_id,
    semesterId: row.semester_id,
    sectionId: row.section_id,
    subjectId: row.subject_id,
    institutionId: row.institution_id,
  };
}

async function loadMaterializedRoster(assessmentId: string): Promise<MarksRosterEditRow[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessment_marks")
    .select(
      "id, student_profile_id, entry_status, marks_obtained, remarks, student_profiles(full_name, register_number)",
    )
    .eq("assessment_id", assessmentId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Marks roster could not be loaded.");
  }

  return (data ?? []).map((row) => {
    const profileRaw = row.student_profiles as
      | { full_name?: string; register_number?: string }
      | Array<{ full_name?: string; register_number?: string }>
      | null;
    const profile = Array.isArray(profileRaw) ? profileRaw[0] : profileRaw;
    const status = String(row.entry_status);
    return {
      studentProfileId: String(row.student_profile_id),
      studentName: String(profile?.full_name ?? "—"),
      registerNumber: String(profile?.register_number ?? "—"),
      entryStatus: isEntryStatus(status) ? status : "NOT_EVALUATED",
      marksObtained: row.marks_obtained == null ? null : Number(row.marks_obtained),
      remarks: row.remarks == null ? null : String(row.remarks),
      markRowId: String(row.id),
    };
  });
}

async function loadDynamicRoster(assessment: MarksWorkspaceAssessment): Promise<MarksRosterEditRow[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select("student_profile_id, student_profiles!inner(id, full_name, register_number, status)")
    .eq("status", "ACTIVE")
    .eq("institution_id", assessment.institutionId)
    .eq("programme_id", assessment.programmeId)
    .eq("batch_id", assessment.batchId)
    .eq("semester_id", assessment.semesterId)
    .eq("section_id", assessment.sectionId);

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Eligible students could not be loaded.");
  }

  const rows: MarksRosterEditRow[] = [];
  for (const row of data ?? []) {
    const profileRaw = row.student_profiles as
      | { id?: string; full_name?: string; register_number?: string; status?: string }
      | Array<{ id?: string; full_name?: string; register_number?: string; status?: string }>
      | null;
    const profile = Array.isArray(profileRaw) ? profileRaw[0] : profileRaw;
    if (!profile || profile.status !== "ACTIVE") continue;
    rows.push({
      studentProfileId: String(row.student_profile_id),
      studentName: String(profile.full_name ?? "—"),
      registerNumber: String(profile.register_number ?? "—"),
      entryStatus: "NOT_EVALUATED",
      marksObtained: null,
      remarks: null,
      markRowId: null,
    });
  }

  rows.sort((a, b) => a.registerNumber.localeCompare(b.registerNumber) || a.studentName.localeCompare(b.studentName));
  return rows;
}

export async function loadMarksRoster(
  assessment: MarksWorkspaceAssessment,
): Promise<{ roster: MarksRosterEditRow[]; materialized: boolean }> {
  if (assessment.marksStatus != null) {
    return { roster: await loadMaterializedRoster(assessment.id), materialized: true };
  }
  return { roster: await loadDynamicRoster(assessment), materialized: false };
}

export async function listMarksCorrections(assessmentId: string): Promise<MarksCorrectionSummary[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessment_mark_correction_requests")
    .select("id, status, reason, created_at, reviewed_at, review_note")
    .eq("assessment_id", assessmentId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Marks correction requests could not be loaded.");
  }

  return (data ?? []).map((row) => ({
    id: String(row.id),
    status: row.status as MarksCorrectionSummary["status"],
    reason: String(row.reason),
    requestedAt: String(row.created_at),
    reviewedAt: row.reviewed_at == null ? null : String(row.reviewed_at),
    reviewNote: row.review_note == null ? null : String(row.review_note),
  }));
}

export async function saveMarksDraft(
  assessmentId: string,
  entries: SaveAcademicAssessmentMarksDraftInput["entries"],
): Promise<MarksMutationResult<MarksWorkspaceAssessment>> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(ACADEMIC_MARKS_RPC.saveDraft, {
    p_assessment_id: assessmentId,
    p_entries: toMarksDraftRpcEntries(entries),
  });
  if (error) return mutationFail(error);
  const id = (data as { id?: string } | null)?.id ?? assessmentId;
  return { ok: true, data: await getMarksWorkspaceAssessment(id) };
}

export async function submitMarks(
  assessmentId: string,
): Promise<MarksMutationResult<MarksWorkspaceAssessment>> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(ACADEMIC_MARKS_RPC.submit, {
    p_assessment_id: assessmentId,
  });
  if (error) return mutationFail(error);
  const id = (data as { id?: string } | null)?.id ?? assessmentId;
  const workspace = await getMarksWorkspaceAssessment(id);
  try {
    const { maybeNotifyMarksSubmitted } = await import(
      "@/server/services/notifications/marks-notify"
    );
    await maybeNotifyMarksSubmitted({
      assessmentId: id,
      assessmentTitle: workspace.title,
      subjectLabel: workspace.subjectLabel,
      sectionLabel: workspace.sectionLabel,
    });
  } catch {
    // Notification failures must not roll back submission.
  }
  return { ok: true, data: workspace };
}

export async function lockMarks(
  assessmentId: string,
): Promise<MarksMutationResult<MarksWorkspaceAssessment>> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(ACADEMIC_MARKS_RPC.lock, {
    p_assessment_id: assessmentId,
  });
  if (error) return mutationFail(error);
  const id = (data as { id?: string } | null)?.id ?? assessmentId;
  const workspace = await getMarksWorkspaceAssessment(id);
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "MARKS_LOCKED",
      sourceEntityId: id,
      metadata: { assessmentTitle: workspace.title },
    });
  } catch {
    // Notification failures must not roll back locking.
  }
  return { ok: true, data: workspace };
}

export async function publishMarks(
  assessmentId: string,
): Promise<MarksMutationResult<MarksWorkspaceAssessment>> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(ACADEMIC_MARKS_RPC.publish, {
    p_assessment_id: assessmentId,
  });
  if (error) return mutationFail(error);
  const id = (data as { id?: string } | null)?.id ?? assessmentId;
  const workspace = await getMarksWorkspaceAssessment(id);
  try {
    const { maybeNotifyMarksPublished } = await import(
      "@/server/services/notifications/marks-notify"
    );
    await maybeNotifyMarksPublished({
      assessmentId: id,
      assessmentTitle: workspace.title,
      subjectLabel: workspace.subjectLabel,
      sectionLabel: workspace.sectionLabel,
    });
  } catch {
    // Notification failures must not roll back publication.
  }
  return { ok: true, data: workspace };
}

export async function requestMarksCorrection(
  assessmentId: string,
  reason: string,
): Promise<MarksMutationResult<AcademicAssessmentMarkCorrectionRequest>> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(ACADEMIC_MARKS_RPC.requestCorrection, {
    p_assessment_id: assessmentId,
    p_reason: reason,
  });
  if (error) return mutationFail(error);
  const req = data as AcademicAssessmentMarkCorrectionRequest;
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "MARKS_CORRECTION_REQUESTED",
      sourceEntityId: req.id,
      metadata: { assessmentId },
    });
  } catch {
    // Notification failures must not roll back correction request.
  }
  return { ok: true, data: req };
}

export async function reviewMarksCorrection(
  requestId: string,
  decision: AcademicMarksCorrectionDecision,
  reviewNote?: string | null,
): Promise<MarksMutationResult<AcademicAssessmentMarkCorrectionRequest>> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(ACADEMIC_MARKS_RPC.reviewCorrection, {
    p_request_id: requestId,
    p_decision: decision,
    p_review_note: reviewNote ?? null,
  });
  if (error) return mutationFail(error);
  const req = data as AcademicAssessmentMarkCorrectionRequest;
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "MARKS_CORRECTION_DECIDED",
      sourceEntityId: req.id,
      metadata: { decision },
    });
  } catch {
    // Notification failures must not roll back correction review.
  }
  return { ok: true, data: req };
}

export type StudentPublishedResult = {
  assessmentId: string;
  title: string;
  assessmentType: string;
  subjectLabel: string;
  sectionLabel: string;
  startsAt: string;
  maximumMarks: number;
  entryStatus: AcademicMarkEntryStatus;
  marksObtained: number | null;
  remarks: string | null;
  resultsPublishedAt: string;
};

export async function listStudentPublishedResults(): Promise<StudentPublishedResult[]> {
  const supabase = await createAuthenticatedServerClient();
  // RLS: own marks + results_published_at not null on parent assessment
  const { data, error } = await supabase
    .from("academic_assessment_marks")
    .select(
      `
      entry_status,
      marks_obtained,
      remarks,
      assessment_id,
      academic_assessments!inner(
        id,
        title,
        assessment_type,
        starts_at,
        maximum_marks,
        results_published_at,
        subjects(name, code),
        sections(name, code)
      )
    `,
    )
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Published results could not be loaded.");
  }

  const out: StudentPublishedResult[] = [];
  for (const row of data ?? []) {
    const assessmentRaw = row.academic_assessments as unknown as
      | AssessmentMarksRow
      | AssessmentMarksRow[]
      | null;
    const assessment = Array.isArray(assessmentRaw) ? assessmentRaw[0] : assessmentRaw;
    if (!assessment?.results_published_at) continue;
    const status = String(row.entry_status);
    out.push({
      assessmentId: String(assessment.id),
      title: String(assessment.title),
      assessmentType: String(assessment.assessment_type),
      subjectLabel: labelOf(assessment.subjects),
      sectionLabel: labelOf(assessment.sections),
      startsAt: String(assessment.starts_at),
      maximumMarks: Number(assessment.maximum_marks),
      entryStatus: isEntryStatus(status) ? status : "NOT_EVALUATED",
      marksObtained: row.marks_obtained == null ? null : Number(row.marks_obtained),
      remarks: row.remarks == null ? null : String(row.remarks),
      resultsPublishedAt: String(assessment.results_published_at),
    });
  }
  return out;
}

export async function getStudentPublishedResult(
  assessmentId: string,
): Promise<StudentPublishedResult | null> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessment_marks")
    .select(
      `
      entry_status,
      marks_obtained,
      remarks,
      assessment_id,
      academic_assessments!inner(
        id,
        title,
        assessment_type,
        starts_at,
        maximum_marks,
        results_published_at,
        subjects(name, code),
        sections(name, code)
      )
    `,
    )
    .eq("assessment_id", assessmentId)
    .maybeSingle();

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Published result could not be loaded.");
  }
  if (!data) return null;

  const assessmentRaw = data.academic_assessments as
    | AssessmentMarksRow
    | AssessmentMarksRow[]
    | null;
  const assessment = Array.isArray(assessmentRaw) ? assessmentRaw[0] : assessmentRaw;
  if (!assessment?.results_published_at) return null;
  const status = String(data.entry_status);
  return {
    assessmentId: String(assessment.id),
    title: String(assessment.title),
    assessmentType: String(assessment.assessment_type),
    subjectLabel: labelOf(assessment.subjects),
    sectionLabel: labelOf(assessment.sections),
    startsAt: String(assessment.starts_at),
    maximumMarks: Number(assessment.maximum_marks),
    entryStatus: isEntryStatus(status) ? status : "NOT_EVALUATED",
    marksObtained: data.marks_obtained == null ? null : Number(data.marks_obtained),
    remarks: data.remarks == null ? null : String(data.remarks),
    resultsPublishedAt: String(assessment.results_published_at),
  };
}

export async function listMarksReportSheetRows(options?: {
  assessmentId?: string;
  publishedOnly?: boolean;
}): Promise<import("@/lib/academic/marks-reports").MarksReportSheetRow[]> {
  const { campusId, blocked } = await resolveMarksCampusScopeId();
  if (blocked) return [];
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("academic_assessment_marks")
    .select(
      `
      entry_status,
      marks_obtained,
      remarks,
      student_profile_id,
      student_profiles(full_name, register_number),
      academic_assessments!inner(
        id,
        title,
        assessment_type,
        maximum_marks,
        results_published_at,
        programmes(name, code),
        subjects(name, code),
        sections!inner(name, code, campus_id)
      )
    `,
    )
    .limit(5000);

  if (options?.assessmentId) {
    query = query.eq("assessment_id", options.assessmentId);
  }
  if (campusId) {
    query = query.eq("academic_assessments.sections.campus_id", campusId);
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Marks report data could not be loaded.");
  }

  const rows: import("@/lib/academic/marks-reports").MarksReportSheetRow[] = [];
  for (const row of data ?? []) {
    const assessmentRaw = row.academic_assessments as unknown as
      | AssessmentMarksRow
      | AssessmentMarksRow[]
      | null;
    const assessment = Array.isArray(assessmentRaw) ? assessmentRaw[0] : assessmentRaw;
    if (!assessment) continue;
    if (options?.publishedOnly && !assessment.results_published_at) continue;
    const profileRaw = row.student_profiles as
      | { full_name?: string; register_number?: string }
      | Array<{ full_name?: string; register_number?: string }>
      | null;
    const profile = Array.isArray(profileRaw) ? profileRaw[0] : profileRaw;
    const status = String(row.entry_status);
    const programme = embedOne(assessment.programmes);
    rows.push({
      assessmentId: String(assessment.id),
      assessmentTitle: String(assessment.title),
      assessmentType: String(assessment.assessment_type),
      programmeLabel: labelOf(assessment.programmes),
      programmeCode: String(programme?.code ?? "").trim(),
      subjectLabel: labelOf(assessment.subjects),
      sectionLabel: labelOf(assessment.sections),
      studentProfileId: String(row.student_profile_id),
      studentName: String(profile?.full_name ?? "—"),
      registerNumber: String(profile?.register_number ?? "—"),
      entryStatus: isEntryStatus(status) ? status : "NOT_EVALUATED",
      marksObtained: row.marks_obtained == null ? null : Number(row.marks_obtained),
      maximumMarks: Number(assessment.maximum_marks),
      remarks: row.remarks == null ? null : String(row.remarks),
      resultsPublishedAt: assessment.results_published_at,
    });
  }
  return rows;
}
