import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { parseCsv } from "@/lib/imports/csv";
import { logger } from "@/lib/logger/logger";
import { finalResultSyncForStageDecision } from "@/lib/placement/hiring-flow";
import { toInstitutionInstant } from "@/lib/placement/institution-datetime";
import {
  assertCanTransitionSelectionStage,
  assertSelectionStageDraftEditable,
} from "@/lib/placement/selection-lifecycle";
import {
  selectionDecisionImportRowSchema,
  selectionDecisionUpsertSchema,
  selectionGenerateCandidatesSchema,
  selectionStageInputSchema,
  selectionStageTransitionSchema,
  selectionStageUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import {
  assertCanManagePlacementSelectionDecisions,
  assertCanManagePlacementSelectionStages,
  assertCanPublishPlacementSelectionResults,
  assertCanViewOwnPlacementSelectionStatus,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { syncAutoFinalClear } from "@/server/services/placement/final-selection";
import {
  driveStudentCampusKey,
  loadParticipationSnapshotCampus,
} from "@/server/services/placement/historical-campus-snapshots";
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
import type {
  PlacementSelectionCandidate,
  PlacementSelectionCandidateSource,
  PlacementSelectionDecision,
  PlacementSelectionDecisionValue,
  PlacementSelectionStage,
  PlacementSelectionStageListItem,
  PlacementSelectionStageStatus,
  PlacementStudentSelectionItem,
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

async function requireSelectionManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementSelectionStages(session.roles);
  return session;
}

function mapSelectionRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_SELECTION_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_SELECTION_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_SELECTION_FORBIDDEN_PUBLISH")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish selection results.",
    );
  }
  if (message.includes("PLACEMENT_SELECTION_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements operator can manage selection stages.");
  }
  if (message.includes("PLACEMENT_SELECTION_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Selection stage was not found.");
  }
  if (message.includes("PLACEMENT_SELECTION_SEQUENCE_CONFLICT")) {
    throw new AppError("CONFLICT", "That stage sequence is already used on this drive.");
  }
  if (message.includes("PLACEMENT_SELECTION_CONFLICT")) {
    throw new AppError(
      "CONFLICT",
      "This selection stage was changed by another action. Refresh and try again.",
    );
  }
  if (message.includes("PLACEMENT_SELECTION_INVALID_TRANSITION")) {
    throw new AppError("VALIDATION_ERROR", "That selection stage status change is not allowed.");
  }
  if (message.includes("PLACEMENT_SELECTION_PARTICIPANT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student was not found.");
  }
  if (message.includes("PLACEMENT_SELECTION_CORRECTION_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A correction reason is required.", {
      fieldErrors: { reason: "Enter a correction reason." },
    });
  }
  if (message.includes("PLACEMENT_SELECTION_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "This selection record already exists.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapStage(row: Record<string, unknown>): PlacementSelectionStage {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    stage_type: String(row.stage_type) as PlacementSelectionStage["stage_type"],
    display_name: String(row.display_name),
    sequence_no: Number(row.sequence_no),
    scheduled_at: row.scheduled_at == null ? null : String(row.scheduled_at),
    stage_mode:
      row.stage_mode == null ? null : (String(row.stage_mode) as PlacementSelectionStage["stage_mode"]),
    venue: row.venue == null ? null : String(row.venue),
    instructions: row.instructions == null ? null : String(row.instructions),
    status: String(row.status) as PlacementSelectionStageStatus,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: row.created_by == null ? null : String(row.created_by),
    updated_by: row.updated_by == null ? null : String(row.updated_by),
  };
}

function mapCandidate(row: Record<string, unknown>): PlacementSelectionCandidate {
  const nestedStudent = row.student_profiles as
    | { register_number?: string; full_name?: string }
    | { register_number?: string; full_name?: string }[]
    | null
    | undefined;
  const student = Array.isArray(nestedStudent) ? nestedStudent[0] : nestedStudent;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    stage_id: String(row.stage_id),
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    source: String(row.source) as PlacementSelectionCandidateSource,
    source_ref_id: row.source_ref_id == null ? null : String(row.source_ref_id),
    gd_group_code: row.gd_group_code == null ? null : String(row.gd_group_code),
    created_at: String(row.created_at),
    created_by: row.created_by == null ? null : String(row.created_by),
    student_profiles: student
      ? {
          register_number: String(student.register_number ?? ""),
          full_name: String(student.full_name ?? ""),
        }
      : null,
  };
}

function mapDecision(row: Record<string, unknown>): PlacementSelectionDecision {
  const nestedStudent = row.student_profiles as
    | { register_number?: string; full_name?: string }
    | { register_number?: string; full_name?: string }[]
    | null
    | undefined;
  const student = Array.isArray(nestedStudent) ? nestedStudent[0] : nestedStudent;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    stage_id: String(row.stage_id),
    candidate_id: String(row.candidate_id),
    student_id: String(row.student_id),
    decision: String(row.decision) as PlacementSelectionDecisionValue,
    remarks: row.remarks == null ? null : String(row.remarks),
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

export async function listPlacementSelectionStagesForDrive(driveId: string) {
  const session = await requireSelectionManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_selection_stages")
    .select(
      "id, drive_id, stage_type, display_name, sequence_no, scheduled_at, stage_mode, venue, status, created_at, updated_at",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("drive_id", driveId)
    .order("sequence_no", { ascending: true });
  if (error) {
    logger.error("Placement selection stages list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    drive_id: String(row.drive_id),
    stage_type: String(row.stage_type) as PlacementSelectionStageListItem["stage_type"],
    display_name: String(row.display_name),
    sequence_no: Number(row.sequence_no),
    scheduled_at: row.scheduled_at == null ? null : String(row.scheduled_at),
    stage_mode:
      row.stage_mode == null
        ? null
        : (String(row.stage_mode) as PlacementSelectionStageListItem["stage_mode"]),
    venue: row.venue == null ? null : String(row.venue),
    status: String(row.status) as PlacementSelectionStageStatus,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  })) satisfies PlacementSelectionStageListItem[];
}

export async function getPlacementSelectionStage(stageId: string) {
  const session = await requireSelectionManager();
  assertUuid(stageId, "Selection stage was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_selection_stages")
    .select("*")
    .eq("institution_id", session.user.institution_id)
    .eq("id", stageId)
    .maybeSingle();
  if (error) {
    logger.error("Placement selection stage lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Selection stage was not found.");
  }
  return mapStage(data as Record<string, unknown>);
}

export async function createPlacementSelectionStage(input: unknown) {
  const session = await requireSelectionManager();
  const parsed = selectionStageInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const scheduledAt = toInstitutionInstant(parsed.data.scheduledAt, timeZone);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_placement_selection_stage", {
    p_drive_id: parsed.data.driveId,
    p_stage_type: parsed.data.stageType,
    p_display_name: parsed.data.displayName,
    p_sequence_no: parsed.data.sequenceNo,
    p_scheduled_at: scheduledAt,
    p_stage_mode: parsed.data.stageMode,
    p_venue: parsed.data.venue,
    p_instructions: parsed.data.instructions,
  });
  if (error) {
    mapSelectionRpcError(error);
  }
  return mapStage((data ?? {}) as Record<string, unknown>);
}

export async function updatePlacementSelectionStageDraft(input: unknown) {
  const session = await requireSelectionManager();
  const parsed = selectionStageUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const existing = await getPlacementSelectionStage(parsed.data.id);
  assertSelectionStageDraftEditable(existing.status);
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const scheduledAt = toInstitutionInstant(parsed.data.scheduledAt, timeZone);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_placement_selection_stage_draft", {
    p_id: parsed.data.id,
    p_stage_type: parsed.data.stageType,
    p_display_name: parsed.data.displayName,
    p_sequence_no: parsed.data.sequenceNo,
    p_scheduled_at: scheduledAt,
    p_stage_mode: parsed.data.stageMode,
    p_venue: parsed.data.venue,
    p_instructions: parsed.data.instructions,
  });
  if (error) {
    mapSelectionRpcError(error);
  }
  return mapStage((data ?? {}) as Record<string, unknown>);
}

export async function movePlacementSelectionStage(stageId: string, direction: "up" | "down") {
  await requireSelectionManager();
  assertUuid(stageId, "Selection stage was not found.");
  const stage = await getPlacementSelectionStage(stageId);
  const stages = await listPlacementSelectionStagesForDrive(stage.drive_id);
  const active = stages
    .filter((row) => row.status !== "CANCELLED")
    .sort((a, b) => a.sequence_no - b.sequence_no);
  const index = active.findIndex((row) => row.id === stage.id);
  const neighbor = direction === "up" ? active[index - 1] : active[index + 1];
  if (!neighbor) return stage;
  if (stage.status !== "DRAFT" || neighbor.status !== "DRAFT") {
    throw new AppError("VALIDATION_ERROR", "Rounds can be reordered while they are still draft.");
  }
  const neighborStage = await getPlacementSelectionStage(neighbor.id);
  const temp = Math.max(...stages.map((row) => row.sequence_no)) + 1;
  await writeStageSequence(stage, temp);
  await writeStageSequence(neighborStage, stage.sequence_no);
  return writeStageSequence(stage, neighbor.sequence_no);
}

async function writeStageSequence(
  stage: Awaited<ReturnType<typeof getPlacementSelectionStage>>,
  sequenceNo: number,
) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_placement_selection_stage_draft", {
    p_id: stage.id,
    p_stage_type: stage.stage_type,
    p_display_name: stage.display_name,
    p_sequence_no: sequenceNo,
    p_scheduled_at: stage.scheduled_at,
    p_stage_mode: stage.stage_mode,
    p_venue: stage.venue,
    p_instructions: stage.instructions,
  });
  if (error) mapSelectionRpcError(error);
  return mapStage((data ?? {}) as Record<string, unknown>);
}

export async function transitionPlacementSelectionStage(input: unknown) {
  const session = await requireSelectionManager();
  const parsed = selectionStageTransitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  assertCanTransitionSelectionStage(parsed.data.expectedStatus, parsed.data.nextStatus);
  if (parsed.data.nextStatus === "RESULTS_PUBLISHED") {
    assertCanPublishPlacementSelectionResults(session.roles, session.moduleRoles);
  }
  if (parsed.data.nextStatus === "CANCELLED" && (!parsed.data.reason || parsed.data.reason.length < 3)) {
    throw new AppError("VALIDATION_ERROR", "A cancellation reason is required.", {
      fieldErrors: { reason: "Enter a cancellation reason." },
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("transition_placement_selection_stage", {
    p_id: parsed.data.id,
    p_expected_status: parsed.data.expectedStatus,
    p_next_status: parsed.data.nextStatus,
    p_reason: parsed.data.reason,
  });
  if (error) {
    mapSelectionRpcError(error);
  }
  return mapStage((data ?? {}) as Record<string, unknown>);
}

export async function generatePlacementSelectionCandidates(input: unknown) {
  await requireSelectionManager();
  const parsed = selectionGenerateCandidatesSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("generate_placement_selection_candidates", {
    p_stage_id: parsed.data.stageId,
    p_source: parsed.data.source,
    p_source_ref_id: parsed.data.sourceRefId,
  });
  if (error) {
    mapSelectionRpcError(error);
  }
  const count =
    data && typeof data === "object" && "generated" in (data as object)
      ? Number((data as { generated?: unknown }).generated ?? 0)
      : Number(data ?? 0);
  return { generated: Number.isFinite(count) ? count : 0 };
}

export async function listPlacementSelectionCandidates(stageId: string) {
  const session = await requireSelectionManager();
  assertUuid(stageId, "Selection stage was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusCode }] = await Promise.all([
    supabase
      .from("placement_selection_candidates")
      .select(
        "id, institution_id, stage_id, drive_id, student_id, source, source_ref_id, gd_group_code, created_at, created_by",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("stage_id", stageId)
      .order("created_at", { ascending: true }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Placement selection candidates list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    (data ?? []).map((row) => String(row.student_id)),
  );
  const snapshots = await loadParticipationSnapshotCampus(
    supabase,
    session.user.institution_id,
    (data ?? []).map((row) => ({
      driveId: String(row.drive_id),
      studentId: String(row.student_id),
    })),
  );
  const items = (data ?? []).map((row) => {
    const mapped = mapCandidate({
      ...(row as Record<string, unknown>),
      student_profiles: journeyProfileLabel(displays.get(String(row.student_id))),
    });
    const resolvedCampus =
      snapshots.get(driveStudentCampusKey(String(row.drive_id), String(row.student_id))) ?? null;
    if (!mapped.student_profiles) {
      return { mapped, resolvedCampus };
    }
    return {
      mapped: {
        ...mapped,
        student_profiles: {
          ...mapped.student_profiles,
          campus: resolvedCampus,
        },
      },
      resolvedCampus,
    };
  });
  return items
    .filter((entry) => !campusCode || entry.resolvedCampus === campusCode)
    .map((entry) => entry.mapped);
}

export async function listPlacementSelectionDecisions(stageId: string) {
  const session = await requireSelectionManager();
  assertUuid(stageId, "Selection stage was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase
      .from("placement_selection_decisions")
      .select(
        "id, institution_id, stage_id, candidate_id, student_id, decision, remarks, entered_by, entered_at, updated_by, updated_at, correction_reason",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("stage_id", stageId)
      .order("updated_at", { ascending: false }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Placement selection decisions list failed", { code: error.code });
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
    mapDecision({
      ...(row as Record<string, unknown>),
      student_profiles: journeyProfileLabel(displays.get(String(row.student_id))),
    }),
  );
}

async function syncFinalResultForStageDecision(input: {
  stageId: string;
  studentId: string;
  decision: string;
}) {
  const supabase = await createAuthenticatedServerClient();
  const { data: stage, error } = await supabase
    .from("placement_selection_stages")
    .select("id, drive_id, status")
    .eq("id", input.stageId)
    .maybeSingle();
  if (error || !stage) return;
  const stages = await listPlacementSelectionStagesForDrive(String(stage.drive_id));
  const action = finalResultSyncForStageDecision({
    stageId: input.stageId,
    nextDecision: input.decision,
    stages: stages.map((row) => ({
      id: row.id,
      sequenceNo: row.sequence_no,
      status: row.status,
    })),
  });
  if (action === "none") return;
  await syncAutoFinalClear({
    driveId: String(stage.drive_id),
    studentId: input.studentId,
    action,
  });
}

export async function upsertPlacementSelectionDecision(input: unknown) {
  const session = await requirePlacementOperator();
  assertCanManagePlacementSelectionDecisions(session.roles);
  const parsed = selectionDecisionUpsertSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("upsert_placement_selection_decision", {
    p_stage_id: parsed.data.stageId,
    p_student_id: parsed.data.studentId,
    p_decision: parsed.data.decision,
    p_remarks: parsed.data.remarks,
    p_reason: parsed.data.reason,
    p_gd_group_code: parsed.data.gdGroupCode,
    p_ensure_company_shortlist: parsed.data.ensureCompanyShortlist,
  });
  if (error) {
    mapSelectionRpcError(error);
  }
  const decision = mapDecision((data ?? {}) as Record<string, unknown>);
  await syncFinalResultForStageDecision({
    stageId: parsed.data.stageId,
    studentId: decision.student_id || parsed.data.studentId,
    decision: decision.decision,
  });
  return decision;
}

export type SelectionDecisionImportSummary = {
  imported: number;
  failed: number;
  errors: Array<{ row: number; message: string }>;
};

export async function bulkImportPlacementSelectionDecisions(
  stageId: string,
  csvText: string,
  options?: { allowCompanyShortlist?: boolean },
): Promise<SelectionDecisionImportSummary> {
  const session = await requirePlacementOperator();
  assertCanManagePlacementSelectionDecisions(session.roles);
  assertUuid(stageId, "Selection stage was not found.");

  const rows = parseCsv(csvText);
  if (rows.length === 0) {
    throw new AppError("VALIDATION_ERROR", "CSV must include a header row and at least one data row.");
  }

  const supabase = await createAuthenticatedServerClient();
  const [{ data: candidates, error: candidatesError }, { campusId, campusCode }] =
    await Promise.all([
      supabase
        .from("placement_selection_candidates")
        .select("student_id, drive_id")
        .eq("institution_id", session.user.institution_id)
        .eq("stage_id", stageId),
      resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
    ]);
  if (candidatesError) {
    logger.error("Placement selection import candidate lookup failed", {
      code: candidatesError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const rawCandidates = candidates ?? [];
  const allowedIds =
    campusId && campusCode && rawCandidates.length > 0
      ? await loadCampusScopedIdentityIds(
          supabase,
          session.user.institution_id,
          { campusId, campusCode },
          String(rawCandidates[0]?.drive_id ?? "") || undefined,
        )
      : null;
  const scopedCandidates = allowedIds
    ? rawCandidates.filter((row) => allowedIds.has(String(row.student_id)))
    : rawCandidates;

  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    scopedCandidates.map((row) => String(row.student_id)),
  );
  const registerToStudentId = new Map<string, string>();
  const candidateStudentIds = new Set<string>();
  for (const row of scopedCandidates) {
    candidateStudentIds.add(String(row.student_id));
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
  const seen = new Set<string>();
  const allowCompanyShortlist = Boolean(options?.allowCompanyShortlist);

  for (let index = 0; index < rows.length; index += 1) {
    const rowNumber = index + 2;
    const raw = rows[index];
    const parsed = selectionDecisionImportRowSchema.safeParse({
      registerNumber: raw.register_number ?? raw.register ?? null,
      studentId: raw.student_id ?? raw.studentid ?? null,
      decision: raw.decision ?? raw.outcome ?? null,
      gdGroupCode: raw.gd_group_code ?? raw.gd_group ?? raw.group ?? null,
      remarks: raw.remarks ?? null,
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
      studentId =
        registerToStudentId.get(parsed.data.registerNumber.toLowerCase()) ??
        (await resolveRegisterInInstitution(
          supabase,
          session.user.institution_id,
          parsed.data.registerNumber,
        ));
    }
    if (!studentId) {
      failed += 1;
      errors.push({ row: rowNumber, message: "Student was not found." });
      continue;
    }
    if (seen.has(studentId)) {
      failed += 1;
      errors.push({ row: rowNumber, message: "Duplicate student in import." });
      continue;
    }
    seen.add(studentId);

    const isCandidate = candidateStudentIds.has(studentId);
    if (!isCandidate && !allowCompanyShortlist) {
      failed += 1;
      errors.push({ row: rowNumber, message: "Student is not a candidate of this stage." });
      continue;
    }

    try {
      const { error } = await supabase.rpc("upsert_placement_selection_decision", {
        p_stage_id: stageId,
        p_student_id: studentId,
        p_decision: parsed.data.decision,
        p_remarks: parsed.data.remarks,
        p_reason: null,
        p_gd_group_code: parsed.data.gdGroupCode,
        p_ensure_company_shortlist: !isCandidate && allowCompanyShortlist,
      });
      if (error) {
        failed += 1;
        const message = error.message ?? "";
        errors.push({
          row: rowNumber,
          message: message.includes("PLACEMENT_SELECTION_")
            ? message.slice(0, 120)
            : "Decision could not be saved.",
        });
        continue;
      }
      candidateStudentIds.add(studentId);
      if (parsed.data.decision) {
        await syncFinalResultForStageDecision({
          stageId,
          studentId,
          decision: parsed.data.decision,
        });
      }
      imported += 1;
    } catch {
      failed += 1;
      errors.push({ row: rowNumber, message: "Decision could not be saved." });
    }
  }

  return { imported, failed, errors };
}

async function resolveRegisterInInstitution(
  supabase: Authed,
  institutionId: string,
  registerNumber: string,
) {
  const { data, error } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("institution_id", institutionId)
    .ilike("register_number", registerNumber.trim())
    .maybeSingle();
  if (error || !data) {
    return null;
  }
  return String(data.id);
}

export async function listStudentOwnPlacementSelectionStatus() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementSelectionStatus(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, institution_id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (profileError) {
    logger.error("Placement selection student profile lookup failed", { code: profileError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!profile) {
    return [] as PlacementStudentSelectionItem[];
  }
  const identityId = await currentPlacementJourneyIdentityId(supabase, String(profile.id));

  const { data: candidates, error: candidateError } = await supabase
    .from("placement_selection_candidates")
    .select(
      "stage_id, drive_id, gd_group_code, placement_selection_stages!placement_selection_candidates_stage_id_fkey(id, display_name, stage_type, sequence_no, scheduled_at, stage_mode, venue, status, drive_id)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("student_id", identityId);
  if (candidateError) {
    logger.error("Placement selection student candidates list failed", {
      code: candidateError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const stageIds = (candidates ?? [])
    .map((row) => String(row.stage_id))
    .filter((id, index, arr) => arr.indexOf(id) === index);

  const { data: decisions, error: decisionError } = stageIds.length
    ? await supabase
        .from("placement_selection_decisions")
        .select("stage_id, decision")
        .eq("institution_id", session.user.institution_id)
        .eq("student_id", identityId)
        .in("stage_id", stageIds)
    : { data: [], error: null };
  if (decisionError) {
    logger.error("Placement selection student decisions list failed", {
      code: decisionError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const decisionByStage = new Map<string, PlacementSelectionDecisionValue>();
  for (const row of decisions ?? []) {
    decisionByStage.set(String(row.stage_id), String(row.decision) as PlacementSelectionDecisionValue);
  }

  const driveIds = (candidates ?? [])
    .map((row) => String(row.drive_id))
    .filter((id, index, arr) => arr.indexOf(id) === index);

  const { data: drives, error: driveError } = driveIds.length
    ? await supabase
        .from("placement_drives")
        .select(
          "id, drive_code, title, placement_companies!placement_drives_company_id_fkey(company_name)",
        )
        .eq("institution_id", session.user.institution_id)
        .in("id", driveIds)
    : { data: [], error: null };
  if (driveError) {
    logger.error("Placement selection student drives list failed", { code: driveError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const driveMeta = new Map<
    string,
    { drive_code: string; drive_title: string; company_name: string }
  >();
  for (const row of drives ?? []) {
    const nested = row.placement_companies as
      | { company_name?: string }
      | { company_name?: string }[]
      | null;
    const company = Array.isArray(nested) ? nested[0] : nested;
    driveMeta.set(String(row.id), {
      drive_code: String(row.drive_code ?? ""),
      drive_title: String(row.title ?? ""),
      company_name: String(company?.company_name ?? ""),
    });
  }

  const items: PlacementStudentSelectionItem[] = [];
  for (const row of candidates ?? []) {
    const nestedStage = row.placement_selection_stages as
      | Record<string, unknown>
      | Record<string, unknown>[]
      | null;
    const stage = Array.isArray(nestedStage) ? nestedStage[0] : nestedStage;
    if (!stage) continue;
    const status = String(stage.status) as PlacementSelectionStageStatus;
    if (status === "DRAFT" || status === "CANCELLED") continue;
    const meta = driveMeta.get(String(row.drive_id)) ?? {
      drive_code: "",
      drive_title: "",
      company_name: "",
    };
    const published = status === "RESULTS_PUBLISHED" || status === "CLOSED";
    items.push({
      stage_id: String(stage.id),
      drive_id: String(row.drive_id),
      display_name: String(stage.display_name),
      stage_type: String(stage.stage_type) as PlacementStudentSelectionItem["stage_type"],
      sequence_no: Number(stage.sequence_no),
      scheduled_at: stage.scheduled_at == null ? null : String(stage.scheduled_at),
      stage_mode:
        stage.stage_mode == null
          ? null
          : (String(stage.stage_mode) as PlacementStudentSelectionItem["stage_mode"]),
      venue: stage.venue == null ? null : String(stage.venue),
      status,
      decision: published ? (decisionByStage.get(String(stage.id)) ?? null) : null,
      gd_group_code: row.gd_group_code == null ? null : String(row.gd_group_code),
      drive_code: meta.drive_code,
      drive_title: meta.drive_title,
      company_name: meta.company_name,
    });
  }

  items.sort((a, b) => {
    if (a.drive_id === b.drive_id) return a.sequence_no - b.sequence_no;
    return a.drive_code.localeCompare(b.drive_code);
  });
  return items;
}
