import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AUTO_FINAL_CLEAR_REMARK } from "@/lib/placement/hiring-flow";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  finalSelectionResultCorrectSchema,
  finalSelectionResultUpsertSchema,
  finalSelectionTransitionSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import {
  assertCanCorrectPlacementFinalSelection,
  assertCanManagePlacementFinalSelection,
  assertCanPublishPlacementFinalSelection,
  assertCanViewOwnPlacementFinalSelection,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  driveStudentCampusKey,
  loadOfferSnapshotCampusByResultId,
  loadRegistrationSnapshotCampusByDriveStudent,
} from "@/server/services/placement/historical-campus-snapshots";
import {
  loadCampusScopedIdentityIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import type {
  PlacementFinalSelection,
  PlacementFinalSelectionPoolItem,
  PlacementFinalSelectionResult,
  PlacementFinalSelectionResultIdentifier,
  PlacementFinalSelectionResultStatus,
  PlacementFinalSelectionStatus,
  PlacementStudentFinalSelectionItem,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function assertUuid(value: string, message: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError("NOT_FOUND", message);
  }
}

async function requireFinalSelectionManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementFinalSelection(session.roles);
  return session;
}

function mapFinalSelectionRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_FINAL_SELECTION_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_FORBIDDEN_PUBLISH")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish final selection results.",
    );
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_FORBIDDEN_CORRECT")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can correct published final selection results.",
    );
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements operator can manage final selection.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Final selection record was not found.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_NOT_PRESENT")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only students marked present can receive a final result.",
    );
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_IN_POOL")) {
    throw new AppError("NOT_FOUND", "This student is not available for a final result on this drive.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_CANDIDATE_NOT_PROGRESSED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only students marked present can receive a final result.",
    );
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_PREP_GATE")) {
    throw new AppError("VALIDATION_ERROR", "Final result cannot be prepared for this drive.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_TERMINAL_NOT_PUBLISHED")) {
    throw new AppError("VALIDATION_ERROR", "Final result cannot be published yet.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_TERMINAL_STAGE_MISSING")) {
    throw new AppError("VALIDATION_ERROR", "Final result cannot be prepared for this drive.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_INCOMPLETE_DISPOSITION")) {
    throw new AppError("VALIDATION_ERROR", "Final result cannot be published yet.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_EMPTY_POOL")) {
    throw new AppError("VALIDATION_ERROR", "Record at least one final result before publishing.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_DELETE_FORBIDDEN")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Published final selection results cannot be deleted. Use a Head correction instead.",
    );
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A correction reason is required.", {
      fieldErrors: { reason: "Enter a correction reason." },
    });
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_FROZEN")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Published or closed final selection results cannot be edited this way. Use Head correction.",
    );
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_DRIVE_FROZEN")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Final selection cannot be operated on a cancelled or completed drive.",
    );
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_DUPLICATE_RESULT")) {
    throw new AppError("CONFLICT", "This student already has a final selection result for this drive.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_CONFLICT")) {
    throw new AppError("CONFLICT", "Final selection status changed. Refresh and try again.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_INVALID_TRANSITION")) {
    throw new AppError("VALIDATION_ERROR", "That final selection status transition is not allowed.");
  }
  if (message.includes("PLACEMENT_FINAL_SELECTION_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  logger.error("Placement final selection RPC failed", { message, code: error?.code });
  throw new AppError("INTERNAL_ERROR", "Final selection operation failed.");
}

function mapHeader(row: Record<string, unknown>): PlacementFinalSelection {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    status: row.status as PlacementFinalSelectionStatus,
    published_at: (row.published_at as string | null) ?? null,
    published_by: (row.published_by as string | null) ?? null,
    closed_at: (row.closed_at as string | null) ?? null,
    closed_by: (row.closed_by as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: (row.created_by as string | null) ?? null,
    updated_by: (row.updated_by as string | null) ?? null,
    created: typeof row.created === "boolean" ? row.created : undefined,
  };
}

function mapResult(row: Record<string, unknown>): PlacementFinalSelectionResult {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    final_selection_id: String(row.final_selection_id),
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    source_stage_id: row.source_stage_id ? String(row.source_stage_id) : null,
    source_candidate_id: row.source_candidate_id ? String(row.source_candidate_id) : null,
    status: row.status as PlacementFinalSelectionResultStatus,
    selected_role: (row.selected_role as string | null) ?? null,
    selected_location: (row.selected_location as string | null) ?? null,
    selection_date: (row.selection_date as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    correction_reason: (row.correction_reason as string | null) ?? null,
    corrected_at: (row.corrected_at as string | null) ?? null,
    corrected_by: (row.corrected_by as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: (row.created_by as string | null) ?? null,
    updated_by: (row.updated_by as string | null) ?? null,
  };
}

export async function getPlacementFinalSelectionForDrive(driveId: string) {
  const session = await requireFinalSelectionManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_final_selections")
    .select("*")
    .eq("drive_id", driveId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Failed to load final selection header", { message: error.message });
    throw new AppError("INTERNAL_ERROR", "Could not load final selection.");
  }
  return data ? mapHeader(data as Record<string, unknown>) : null;
}

export async function listPlacementFinalSelectionResults(finalSelectionId: string) {
  const session = await requireFinalSelectionManager();
  assertUuid(finalSelectionId, "Final selection was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase
      .from("placement_final_selection_results")
      .select("*")
      .eq("final_selection_id", finalSelectionId)
      .eq("institution_id", session.user.institution_id)
      .order("created_at", { ascending: true }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Failed to list final selection results", { message: error.message });
    throw new AppError("INTERNAL_ERROR", "Could not load final selection results.");
  }
  const rows = ((data ?? []) as Record<string, unknown>[]).map(mapResult);
  if (!campusId || !campusCode || rows.length === 0) return rows;
  const allowedIds = await loadCampusScopedIdentityIds(
    supabase,
    session.user.institution_id,
    { campusId, campusCode },
    rows[0]?.drive_id || undefined,
  );
  return rows.filter((row) => allowedIds.has(row.student_id));
}

export async function createOrGetPlacementFinalSelection(driveId: string) {
  await requireFinalSelectionManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_or_get_placement_final_selection", {
    p_drive_id: driveId,
  });
  if (error) mapFinalSelectionRpcError(error);
  return mapHeader((data ?? {}) as Record<string, unknown>);
}

export async function transitionPlacementFinalSelection(input: unknown) {
  const session = await requireFinalSelectionManager();
  const parsed = finalSelectionTransitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  if (parsed.data.nextStatus === "PUBLISHED") {
    assertCanPublishPlacementFinalSelection(session.roles, session.moduleRoles);
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("transition_placement_final_selection", {
    p_id: parsed.data.id,
    p_expected_status: parsed.data.expectedStatus,
    p_next_status: parsed.data.nextStatus,
    p_reason: parsed.data.reason,
  });
  if (error) mapFinalSelectionRpcError(error);
  return mapHeader((data ?? {}) as Record<string, unknown>);
}

export async function upsertPlacementFinalSelectionResult(input: unknown) {
  await requireFinalSelectionManager();
  const parsed = finalSelectionResultUpsertSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("upsert_placement_final_selection_result", {
    p_final_selection_id: parsed.data.finalSelectionId,
    p_student_id: parsed.data.studentId,
    p_status: parsed.data.status,
    p_selected_role: parsed.data.selectedRole,
    p_selected_location: parsed.data.selectedLocation,
    p_selection_date: parsed.data.selectionDate ?? null,
    p_remarks: parsed.data.remarks,
  });
  if (error) mapFinalSelectionRpcError(error);
  return mapResult((data ?? {}) as Record<string, unknown>);
}

export async function syncAutoFinalClear(input: {
  driveId: string;
  studentId: string;
  action: "set-cleared" | "revert-auto-cleared";
}) {
  if (input.action === "set-cleared") {
    const header = await createOrGetPlacementFinalSelection(input.driveId);
    if (header.status !== "DRAFT" && header.status !== "RESULTS_DRAFT") return;
    const results = await listPlacementFinalSelectionResults(header.id);
    const existing = results.find((row) => row.student_id === input.studentId);
    if (existing?.status === "SELECTED") return;
    await upsertPlacementFinalSelectionResult({
      finalSelectionId: header.id,
      studentId: input.studentId,
      status: "SELECTED",
      remarks: AUTO_FINAL_CLEAR_REMARK,
    });
    return;
  }

  const header = await getPlacementFinalSelectionForDrive(input.driveId);
  if (!header) return;
  if (header.status !== "DRAFT" && header.status !== "RESULTS_DRAFT") return;
  const results = await listPlacementFinalSelectionResults(header.id);
  const existing = results.find((row) => row.student_id === input.studentId);
  if (existing?.status === "SELECTED" && existing.remarks === AUTO_FINAL_CLEAR_REMARK) {
    await deletePlacementFinalSelectionResult(existing.id);
  }
}

export async function deletePlacementFinalSelectionResult(resultId: string) {
  await requireFinalSelectionManager();
  assertUuid(resultId, "Final selection result was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("delete_placement_final_selection_result", {
    p_result_id: resultId,
  });
  if (error) mapFinalSelectionRpcError(error);
  return mapResult((data ?? {}) as Record<string, unknown>);
}

export async function correctPlacementFinalSelectionResult(input: unknown) {
  const session = await requireFinalSelectionManager();
  assertCanCorrectPlacementFinalSelection(session.roles, session.moduleRoles);
  const parsed = finalSelectionResultCorrectSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("correct_placement_final_selection_result", {
    p_result_id: parsed.data.resultId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason,
    p_selected_role: parsed.data.selectedRole,
    p_selected_location: parsed.data.selectedLocation,
    p_selection_date: parsed.data.selectionDate ?? null,
    p_remarks: parsed.data.remarks,
  });
  if (error) mapFinalSelectionRpcError(error);
  return mapResult((data ?? {}) as Record<string, unknown>);
}

export async function listPlacementFinalSelectionPool(finalSelectionId: string) {
  const session = await requireFinalSelectionManager();
  assertUuid(finalSelectionId, "Final selection was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusCode }] = await Promise.all([
    supabase.rpc("list_placement_final_selection_pool", {
      p_final_selection_id: finalSelectionId,
    }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) mapFinalSelectionRpcError(error);
  const mapped = ((data ?? []) as PlacementFinalSelectionPoolItem[]).map((row) => ({
    candidate_id: row.candidate_id ? String(row.candidate_id) : String(row.student_id),
    student_id: String(row.student_id),
    stage_id: row.stage_id ? String(row.stage_id) : null,
    drive_id: String(row.drive_id),
    p7_decision: row.p7_decision ? String(row.p7_decision) : "",
    register_number: String(row.register_number ?? ""),
    full_name: String(row.full_name ?? ""),
    result_id: row.result_id ? String(row.result_id) : null,
    result_status: (row.result_status as PlacementFinalSelectionResultStatus | null) ?? null,
    attendance_status: row.attendance_status ? String(row.attendance_status) : null,
    latest_round_name: row.latest_round_name ? String(row.latest_round_name) : null,
    latest_round_decision: row.latest_round_decision ? String(row.latest_round_decision) : null,
    campus: null as string | null,
    specialization: row.specialization ? String(row.specialization) : null,
  }));
  const [offers, registrations] = await Promise.all([
    loadOfferSnapshotCampusByResultId(
      supabase,
      session.user.institution_id,
      mapped.flatMap((row) => (row.result_id ? [row.result_id] : [])),
    ),
    loadRegistrationSnapshotCampusByDriveStudent(
      supabase,
      session.user.institution_id,
      mapped.map((row) => row.student_id),
    ),
  ]);
  const withCampus = mapped.map((row) => ({
    ...row,
    campus:
      row.result_id && offers.has(row.result_id)
        ? (offers.get(row.result_id) ?? null)
        : (registrations.get(driveStudentCampusKey(row.drive_id, row.student_id)) ?? null),
  }));
  return campusCode ? withCampus.filter((row) => row.campus === campusCode) : withCampus;
}

export async function listPlacementFinalSelectionResultIdentifiers(finalSelectionId: string) {
  const session = await requireFinalSelectionManager();
  assertUuid(finalSelectionId, "Final selection was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase.rpc("list_placement_final_selection_result_identifiers", {
      p_final_selection_id: finalSelectionId,
    }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) mapFinalSelectionRpcError(error);
  const rows = ((data ?? []) as PlacementFinalSelectionResultIdentifier[]).map((row) => ({
    result_id: String(row.result_id),
    student_id: String(row.student_id),
    candidate_id: row.candidate_id ? String(row.candidate_id) : null,
    status: row.status as PlacementFinalSelectionResultStatus,
    register_number: String(row.register_number),
    full_name: String(row.full_name),
  }));
  if (!campusId || !campusCode || rows.length === 0) return rows;
  const allowedIds = await loadCampusScopedIdentityIds(supabase, session.user.institution_id, {
    campusId,
    campusCode,
  });
  return rows.filter((row) => allowedIds.has(row.student_id));
}

export async function listStudentOwnPlacementFinalSelection() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementFinalSelection(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_own_placement_final_selection");
  if (error) mapFinalSelectionRpcError(error);
  return ((data ?? []) as PlacementStudentFinalSelectionItem[]).map((row) => ({
    id: String(row.id),
    drive_id: String(row.drive_id),
    status: row.status as PlacementFinalSelectionResultStatus,
    role: String(row.role),
    location: String(row.location),
    selection_date: row.selection_date ? String(row.selection_date) : null,
    final_selection_status: row.final_selection_status,
    published_at: row.published_at ? String(row.published_at) : null,
    company_id: String(row.company_id),
    company_name: String(row.company_name),
    drive_title: String(row.drive_title),
    drive_job_role: String(row.drive_job_role),
    drive_job_location: String(row.drive_job_location),
  }));
}
