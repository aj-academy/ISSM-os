import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { parseCsv } from "@/lib/imports/csv";
import { logger } from "@/lib/logger/logger";
import {
  assertAssessmentDraftEditable,
  assertCanTransitionAssessment,
} from "@/lib/placement/assessment-lifecycle";
import { toInstitutionInstant } from "@/lib/placement/institution-datetime";
import {
  assessmentGenerateParticipantsSchema,
  assessmentInputSchema,
  assessmentResultImportRowSchema,
  assessmentResultUpsertSchema,
  assessmentTransitionSchema,
  assessmentUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import {
  assertCanManagePlacementAssessmentResults,
  assertCanManagePlacementAssessments,
  assertCanPublishPlacementAssessmentResults,
  assertCanViewOwnPlacementAssessments,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  currentPlacementJourneyIdentityId,
  journeyProfileLabel,
  loadPlacementJourneyStudentDisplays,
} from "@/server/services/placement/journey-student-display";
import {
  loadCampusScopedIdentityIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import {
  type PlacementAssessment,
  type PlacementAssessmentListItem,
  type PlacementAssessmentOutcome,
  type PlacementAssessmentParticipant,
  type PlacementAssessmentParticipantSource,
  type PlacementAssessmentResult,
  type PlacementAssessmentStatus,
  type PlacementStudentAssessmentItem,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

function assertUuid(value: string, message: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError("NOT_FOUND", message);
  }
}

async function requireAssessmentManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementAssessments(session.roles);
  return session;
}

function mapAssessmentRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_ASSESSMENT_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_FORBIDDEN_PUBLISH")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish assessment results.",
    );
  }
  if (message.includes("PLACEMENT_ASSESSMENT_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can manage placement assessments.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Assessment was not found.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_DRIVE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_CONFLICT")) {
    throw new AppError(
      "CONFLICT",
      "This assessment was changed by another action. Refresh and try again.",
    );
  }
  if (message.includes("PLACEMENT_ASSESSMENT_DRAFT_ONLY")) {
    throw new AppError("VALIDATION_ERROR", "Only a DRAFT assessment can be edited.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_INVALID_TRANSITION")) {
    throw new AppError("VALIDATION_ERROR", "That assessment status change is not allowed.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_PARTICIPANT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Participant was not found for this assessment.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_STUDENT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student was not found.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  if (message.includes("PLACEMENT_ASSESSMENT_CORRECTION_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A correction reason is required.", {
      fieldErrors: { reason: "Enter a correction reason." },
    });
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "This assessment record already exists.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapAssessment(row: Record<string, unknown>): PlacementAssessment {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    name: String(row.name),
    assessment_type: String(row.assessment_type) as PlacementAssessment["assessment_type"],
    assessment_mode: String(row.assessment_mode) as PlacementAssessment["assessment_mode"],
    scoring_mode: String(row.scoring_mode) as PlacementAssessment["scoring_mode"],
    scheduled_at: row.scheduled_at == null ? null : String(row.scheduled_at),
    max_marks: row.max_marks == null ? null : (row.max_marks as number | string),
    qualifying_marks: row.qualifying_marks == null ? null : (row.qualifying_marks as number | string),
    instructions: row.instructions == null ? null : String(row.instructions),
    status: String(row.status) as PlacementAssessmentStatus,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: row.created_by == null ? null : String(row.created_by),
    updated_by: row.updated_by == null ? null : String(row.updated_by),
  };
}

function mapResult(row: Record<string, unknown>): PlacementAssessmentResult {
  const nestedStudent = row.student_profiles as
    | { register_number?: string; full_name?: string }
    | { register_number?: string; full_name?: string }[]
    | null
    | undefined;
  const student = Array.isArray(nestedStudent) ? nestedStudent[0] : nestedStudent;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    assessment_id: String(row.assessment_id),
    participant_id: String(row.participant_id),
    student_id: String(row.student_id),
    score: row.score == null ? null : (row.score as number | string),
    outcome: String(row.outcome) as PlacementAssessmentOutcome,
    entered_by: row.entered_by == null ? null : String(row.entered_by),
    entered_at: String(row.entered_at),
    updated_by: row.updated_by == null ? null : String(row.updated_by),
    updated_at: String(row.updated_at),
    correction_reason: row.correction_reason == null ? null : String(row.correction_reason),
    student_profiles: student
      ? {
          register_number: String(student.register_number ?? ""),
          full_name: String(student.full_name ?? ""),
        }
      : null,
  };
}

async function loadStudentProfile(supabase: Authed, userId: string) {
  const { data, error } = await supabase
    .from("student_profiles")
    .select("id, institution_id, status, register_number, full_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("Placement assessment student profile lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data;
}

export async function listPlacementAssessmentsForDrive(driveId: string) {
  const session = await requireAssessmentManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_assessments")
    .select(
      "id, drive_id, name, assessment_type, assessment_mode, scoring_mode, scheduled_at, max_marks, qualifying_marks, status, created_at, updated_at",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("drive_id", driveId)
    .order("created_at", { ascending: false });
  if (error) {
    logger.error("Placement assessments list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const items: PlacementAssessmentListItem[] = (data ?? []).map((row) => ({
    id: String(row.id),
    drive_id: String(row.drive_id),
    name: String(row.name),
    assessment_type: String(row.assessment_type) as PlacementAssessmentListItem["assessment_type"],
    assessment_mode: String(row.assessment_mode) as PlacementAssessmentListItem["assessment_mode"],
    scoring_mode: String(row.scoring_mode) as PlacementAssessmentListItem["scoring_mode"],
    scheduled_at: row.scheduled_at == null ? null : String(row.scheduled_at),
    max_marks: row.max_marks == null ? null : (row.max_marks as number | string),
    qualifying_marks: row.qualifying_marks == null ? null : (row.qualifying_marks as number | string),
    status: String(row.status) as PlacementAssessmentStatus,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }));
  return items;
}

export async function getPlacementAssessment(assessmentId: string) {
  const session = await requireAssessmentManager();
  assertUuid(assessmentId, "Assessment was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_assessments")
    .select("*")
    .eq("institution_id", session.user.institution_id)
    .eq("id", assessmentId)
    .maybeSingle();
  if (error) {
    logger.error("Placement assessment lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Assessment was not found.");
  }
  return mapAssessment(data as Record<string, unknown>);
}

export async function createPlacementAssessment(input: unknown) {
  const session = await requireAssessmentManager();
  const parsed = assessmentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const scheduledAt = toInstitutionInstant(parsed.data.scheduledAt, timeZone);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_placement_assessment", {
    p_drive_id: parsed.data.driveId,
    p_name: parsed.data.name,
    p_assessment_type: parsed.data.assessmentType,
    p_assessment_mode: parsed.data.assessmentMode,
    p_scoring_mode: parsed.data.scoringMode,
    p_scheduled_at: scheduledAt,
    p_max_marks: parsed.data.maxMarks,
    p_qualifying_marks: parsed.data.qualifyingMarks,
    p_instructions: parsed.data.instructions,
  });
  if (error) {
    mapAssessmentRpcError(error);
  }
  return mapAssessment((data ?? {}) as Record<string, unknown>);
}

export async function updatePlacementAssessmentDraft(input: unknown) {
  const session = await requireAssessmentManager();
  const parsed = assessmentUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const existing = await getPlacementAssessment(parsed.data.id);
  assertAssessmentDraftEditable(existing.status);
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const scheduledAt = toInstitutionInstant(parsed.data.scheduledAt, timeZone);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_placement_assessment_draft", {
    p_id: parsed.data.id,
    p_name: parsed.data.name,
    p_assessment_type: parsed.data.assessmentType,
    p_assessment_mode: parsed.data.assessmentMode,
    p_scoring_mode: parsed.data.scoringMode,
    p_scheduled_at: scheduledAt,
    p_max_marks: parsed.data.maxMarks,
    p_qualifying_marks: parsed.data.qualifyingMarks,
    p_instructions: parsed.data.instructions,
  });
  if (error) {
    mapAssessmentRpcError(error);
  }
  return mapAssessment((data ?? {}) as Record<string, unknown>);
}

export async function transitionPlacementAssessment(input: unknown) {
  const session = await requireAssessmentManager();
  const parsed = assessmentTransitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  assertCanTransitionAssessment(parsed.data.expectedStatus, parsed.data.nextStatus);
  if (parsed.data.nextStatus === "RESULTS_PUBLISHED") {
    assertCanPublishPlacementAssessmentResults(session.roles, session.moduleRoles);
  }
  if (parsed.data.nextStatus === "CANCELLED" && (!parsed.data.reason || parsed.data.reason.length < 3)) {
    throw new AppError("VALIDATION_ERROR", "A cancellation reason is required.", {
      fieldErrors: { reason: "Enter a cancellation reason." },
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("transition_placement_assessment", {
    p_id: parsed.data.id,
    p_expected_status: parsed.data.expectedStatus,
    p_next_status: parsed.data.nextStatus,
    p_reason: parsed.data.reason,
  });
  if (error) {
    mapAssessmentRpcError(error);
  }
  return mapAssessment((data ?? {}) as Record<string, unknown>);
}

export async function generatePlacementAssessmentParticipants(input: unknown) {
  await requireAssessmentManager();
  const parsed = assessmentGenerateParticipantsSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("generate_placement_assessment_participants", {
    p_assessment_id: parsed.data.assessmentId,
    p_source: parsed.data.source,
  });
  if (error) {
    mapAssessmentRpcError(error);
  }
  const count =
    typeof data === "number"
      ? data
      : data && typeof data === "object" && "generated" in (data as object)
        ? Number((data as { generated?: unknown }).generated ?? 0)
        : Number(data ?? 0);
  return { generated: Number.isFinite(count) ? count : 0 };
}

export async function listPlacementAssessmentParticipants(assessmentId: string) {
  const session = await requireAssessmentManager();
  assertUuid(assessmentId, "Assessment was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase
      .from("placement_assessment_participants")
      .select(
        "id, institution_id, assessment_id, drive_id, student_id, source, created_at, created_by",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("assessment_id", assessmentId)
      .order("created_at", { ascending: true }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Placement assessment participants list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const rawRows = data ?? [];
  const allowedIds =
    campusId && campusCode && rawRows.length > 0
      ? await loadCampusScopedIdentityIds(
          supabase,
          session.user.institution_id,
          { campusId, campusCode },
          String(rawRows[0]?.drive_id ?? "") || undefined,
        )
      : null;
  const scopedRows = allowedIds
    ? rawRows.filter((row) => allowedIds.has(String(row.student_id)))
    : rawRows;
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    scopedRows.map((row) => String(row.student_id)),
  );
  return scopedRows.map((row) => {
    const student = journeyProfileLabel(displays.get(String(row.student_id)));
    return {
      id: String(row.id),
      institution_id: String(row.institution_id),
      assessment_id: String(row.assessment_id),
      drive_id: String(row.drive_id),
      student_id: String(row.student_id),
      source: String(row.source) as PlacementAssessmentParticipantSource,
      created_at: String(row.created_at),
      created_by: row.created_by == null ? null : String(row.created_by),
      student_profiles: student
        ? {
            register_number: String(student.register_number ?? ""),
            full_name: String(student.full_name ?? ""),
          }
        : null,
    } satisfies PlacementAssessmentParticipant;
  });
}

export async function upsertPlacementAssessmentResult(input: unknown) {
  const session = await requirePlacementOperator();
  assertCanManagePlacementAssessmentResults(session.roles);
  const parsed = assessmentResultUpsertSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("upsert_placement_assessment_result", {
    p_assessment_id: parsed.data.assessmentId,
    p_student_id: parsed.data.studentId,
    p_score: parsed.data.score,
    p_outcome: parsed.data.outcome,
    p_reason: parsed.data.reason,
  });
  if (error) {
    mapAssessmentRpcError(error);
  }
  return mapResult((data ?? {}) as Record<string, unknown>);
}

export async function listPlacementAssessmentResults(assessmentId: string) {
  const session = await requireAssessmentManager();
  assertUuid(assessmentId, "Assessment was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase
      .from("placement_assessment_results")
      .select(
        "id, institution_id, assessment_id, participant_id, student_id, score, outcome, entered_by, entered_at, updated_by, updated_at, correction_reason",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("assessment_id", assessmentId)
      .order("updated_at", { ascending: false }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Placement assessment results list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const rawRows = data ?? [];
  const allowedIds =
    campusId && campusCode && rawRows.length > 0
      ? await loadCampusScopedIdentityIds(supabase, session.user.institution_id, {
          campusId,
          campusCode,
        })
      : null;
  const scopedRows = allowedIds
    ? rawRows.filter((row) => allowedIds.has(String(row.student_id)))
    : rawRows;
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    scopedRows.map((row) => String(row.student_id)),
  );
  return scopedRows.map((row) =>
    mapResult({
      ...(row as Record<string, unknown>),
      student_profiles: journeyProfileLabel(displays.get(String(row.student_id))),
    }),
  );
}

export type AssessmentResultImportSummary = {
  imported: number;
  failed: number;
  errors: Array<{ row: number; message: string }>;
};

export async function bulkImportPlacementAssessmentResults(
  assessmentId: string,
  csvText: string,
): Promise<AssessmentResultImportSummary> {
  const session = await requirePlacementOperator();
  assertCanManagePlacementAssessmentResults(session.roles);
  assertUuid(assessmentId, "Assessment was not found.");

  const rows = parseCsv(csvText);
  if (rows.length === 0) {
    throw new AppError("VALIDATION_ERROR", "CSV must include a header row and at least one data row.");
  }

  const supabase = await createAuthenticatedServerClient();
  const [{ data: participants, error: participantsError }, { campusId, campusCode }] =
    await Promise.all([
      supabase
        .from("placement_assessment_participants")
        .select("student_id, drive_id")
        .eq("institution_id", session.user.institution_id)
        .eq("assessment_id", assessmentId),
      resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
    ]);
  if (participantsError) {
    logger.error("Placement assessment import participant lookup failed", {
      code: participantsError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const rawParticipants = participants ?? [];
  const allowedIds =
    campusId && campusCode && rawParticipants.length > 0
      ? await loadCampusScopedIdentityIds(
          supabase,
          session.user.institution_id,
          { campusId, campusCode },
          String(rawParticipants[0]?.drive_id ?? "") || undefined,
        )
      : null;
  const scopedParticipants = allowedIds
    ? rawParticipants.filter((row) => allowedIds.has(String(row.student_id)))
    : rawParticipants;

  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    scopedParticipants.map((row) => String(row.student_id)),
  );
  const registerToStudentId = new Map<string, string>();
  const participantStudentIds = new Set<string>();
  for (const row of scopedParticipants) {
    participantStudentIds.add(String(row.student_id));
    const profile = journeyProfileLabel(displays.get(String(row.student_id)));
    const register = String(profile?.register_number ?? "")
      .trim()
      .toLowerCase();
    if (register) {
      registerToStudentId.set(register, String(row.student_id));
    }
  }

  let imported = 0;
  let failed = 0;
  const errors: Array<{ row: number; message: string }> = [];

  for (let index = 0; index < rows.length; index += 1) {
    const rowNumber = index + 2;
    const raw = rows[index];
    const parsed = assessmentResultImportRowSchema.safeParse({
      registerNumber: raw.register_number ?? raw.register ?? null,
      studentId: raw.student_id ?? raw.studentid ?? null,
      score: raw.score ?? null,
      outcome: raw.outcome ?? null,
    });
    if (!parsed.success) {
      failed += 1;
      errors.push({
        row: rowNumber,
        message: Object.values(zodFieldErrors(parsed.error)).join(" ") || "Invalid row.",
      });
      continue;
    }

    let studentId = parsed.data.studentId;
    if (!studentId && parsed.data.registerNumber) {
      studentId = registerToStudentId.get(parsed.data.registerNumber.toLowerCase()) ?? null;
    }
    if (!studentId) {
      failed += 1;
      errors.push({ row: rowNumber, message: "Student was not found." });
      continue;
    }
    if (!participantStudentIds.has(studentId)) {
      failed += 1;
      errors.push({ row: rowNumber, message: "Student is not a participant of this assessment." });
      continue;
    }

    const outcome = (parsed.data.outcome ?? "RESULT_PENDING") as PlacementAssessmentOutcome;
    try {
      const { error } = await supabase.rpc("upsert_placement_assessment_result", {
        p_assessment_id: assessmentId,
        p_student_id: studentId,
        p_score: parsed.data.score,
        p_outcome: outcome,
        p_reason: null,
      });
      if (error) {
        failed += 1;
        const message = error.message ?? "";
        errors.push({
          row: rowNumber,
          message: message.includes("PLACEMENT_ASSESSMENT_")
            ? "Could not save this result."
            : "Could not save this result.",
        });
        continue;
      }
      imported += 1;
    } catch {
      failed += 1;
      errors.push({ row: rowNumber, message: "Could not save this result." });
    }
  }

  return { imported, failed, errors };
}

export async function listStudentOwnPlacementAssessments() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementAssessments(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile) {
    return [] as PlacementStudentAssessmentItem[];
  }
  const identityId = await currentPlacementJourneyIdentityId(supabase, String(profile.id));

  // Participant-scoped assessments. Draft scores stay hidden until RESULTS_PUBLISHED
  // (RLS also blocks unpublished result rows for students).
  const { data: rows, error } = await supabase
    .from("placement_assessment_participants")
    .select(
      "assessment_id, placement_assessments!placement_assessment_participants_assessment_id_fkey!inner(id, drive_id, name, assessment_type, assessment_mode, scoring_mode, scheduled_at, status, placement_drives!placement_assessments_drive_id_fkey(drive_code, title, placement_companies!placement_drives_company_id_fkey(company_name))), placement_assessment_results!placement_assessment_results_participant_id_fkey(score, outcome)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("student_id", identityId)
    .neq("placement_assessments.status", "CANCELLED")
    .neq("placement_assessments.status", "DRAFT");

  if (error) {
    logger.error("Placement student assessment list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return (rows ?? []).map((row) => {
    const nestedAssessment = row.placement_assessments as
      | Record<string, unknown>
      | Record<string, unknown>[]
      | null;
    const assessment = (Array.isArray(nestedAssessment) ? nestedAssessment[0] : nestedAssessment) as
      | {
          id?: string;
          drive_id?: string;
          name?: string;
          assessment_type?: string;
          assessment_mode?: string;
          scoring_mode?: string;
          scheduled_at?: string | null;
          status?: string;
          placement_drives?: Record<string, unknown> | Record<string, unknown>[] | null;
        }
      | null;
    const nestedDrive = assessment?.placement_drives ?? null;
    const drive = (Array.isArray(nestedDrive) ? nestedDrive[0] : nestedDrive) as
      | {
          drive_code?: string;
          title?: string;
          placement_companies?: { company_name?: string } | { company_name?: string }[] | null;
        }
      | null;
    const nestedCompany = drive?.placement_companies ?? null;
    const company = Array.isArray(nestedCompany) ? nestedCompany[0] : nestedCompany;
    const nestedResult = row.placement_assessment_results as
      | { score?: number | string | null; outcome?: string | null }
      | { score?: number | string | null; outcome?: string | null }[]
      | null;
    const result = Array.isArray(nestedResult) ? nestedResult[0] : nestedResult;
    const published = String(assessment?.status ?? "") === "RESULTS_PUBLISHED";
    return {
      assessment_id: String(assessment?.id ?? row.assessment_id),
      drive_id: String(assessment?.drive_id ?? ""),
      name: String(assessment?.name ?? ""),
      assessment_type: String(
        assessment?.assessment_type ?? "OTHER",
      ) as PlacementStudentAssessmentItem["assessment_type"],
      assessment_mode: String(
        assessment?.assessment_mode ?? "OFFLINE",
      ) as PlacementStudentAssessmentItem["assessment_mode"],
      scoring_mode: String(
        assessment?.scoring_mode ?? "OUTCOME_ONLY",
      ) as PlacementStudentAssessmentItem["scoring_mode"],
      scheduled_at: assessment?.scheduled_at == null ? null : String(assessment.scheduled_at),
      status: String(assessment?.status ?? "SCHEDULED") as PlacementAssessmentStatus,
      score: published && result?.score != null ? (result.score as number | string) : null,
      outcome:
        published && result?.outcome != null
          ? (String(result.outcome) as PlacementAssessmentOutcome)
          : null,
      drive_code: String(drive?.drive_code ?? ""),
      drive_title: String(drive?.title ?? ""),
      company_name: String(company?.company_name ?? ""),
    } satisfies PlacementStudentAssessmentItem;
  });
}
