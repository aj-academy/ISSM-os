import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  joiningCorrectSchema,
  joiningCreateSchema,
  joiningFinalizeJoinedSchema,
  joiningFinalizeNotJoinedSchema,
  joiningUpdateAwaitingSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import {
  assertCanCorrectPlacementJoining,
  assertCanFinalizePlacementJoining,
  assertCanManagePlacementJoining,
  assertCanViewOwnPlacementJoining,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  loadCampusRegisteredStudentIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import type {
  PlacementJoining,
  PlacementJoiningStatus,
  PlacementNotJoinedReason,
  PlacementStudentJoiningItem,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function assertUuid(value: string, message: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new AppError("NOT_FOUND", message);
  }
}

async function requireJoiningManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementJoining(session.roles);
  return session;
}

function mapJoiningRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_JOINING_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_JOINING_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_JOINING_FORBIDDEN_FINALIZE")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can finalize placement joinings.",
    );
  }
  if (message.includes("PLACEMENT_JOINING_FORBIDDEN_CORRECT")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can correct finalized placement joinings.",
    );
  }
  if (message.includes("PLACEMENT_JOINING_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements operator can manage placement joinings.");
  }
  if (message.includes("PLACEMENT_JOINING_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Placement joining record was not found.");
  }
  if (message.includes("PLACEMENT_JOINING_OFFER_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Placement offer was not found.");
  }
  if (message.includes("PLACEMENT_JOINING_OFFER_NOT_ACCEPTED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A joining record can only be created for an accepted offer.",
    );
  }
  if (message.includes("PLACEMENT_JOINING_DUPLICATE")) {
    throw new AppError("CONFLICT", "A joining record already exists for this offer.");
  }
  if (message.includes("PLACEMENT_JOINING_NOT_AWAITING")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This joining record is no longer awaiting and cannot be edited.",
    );
  }
  if (message.includes("PLACEMENT_JOINING_NOT_FINALIZED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only finalized joining records can be corrected.",
    );
  }
  if (message.includes("PLACEMENT_JOINING_DATE_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Actual joining date is required.", {
      fieldErrors: { actualJoiningDate: "Actual joining date is required." },
    });
  }
  if (message.includes("PLACEMENT_JOINING_REASON_TEXT_REQUIRED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Please explain your reason when selecting 'Other'.",
      { fieldErrors: { notJoinedReasonText: "Explain your reason when selecting 'Other'." } },
    );
  }
  if (message.includes("PLACEMENT_JOINING_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A not-joined reason is required.", {
      fieldErrors: { notJoinedReason: "Select a reason." },
    });
  }
  if (message.includes("PLACEMENT_JOINING_CORRECTION_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A correction reason is required.", {
      fieldErrors: { reason: "Enter a correction reason." },
    });
  }
  if (message.includes("PLACEMENT_JOINING_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  logger.error("Placement joining RPC failed", { message, code: error?.code });
  throw new AppError("INTERNAL_ERROR", "Placement joining operation failed.");
}

function mapJoining(row: Record<string, unknown>): PlacementJoining {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    offer_id: String(row.offer_id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id),
    student_id: String(row.student_id),
    status: row.status as PlacementJoiningStatus,
    employee_id: (row.employee_id as string | null) ?? null,
    joining_reference: (row.joining_reference as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    actual_joining_date: (row.actual_joining_date as string | null) ?? null,
    not_joined_reason: (row.not_joined_reason as PlacementNotJoinedReason | null) ?? null,
    not_joined_reason_text: (row.not_joined_reason_text as string | null) ?? null,
    finalized_at: (row.finalized_at as string | null) ?? null,
    finalized_by: (row.finalized_by as string | null) ?? null,
    correction_reason: (row.correction_reason as string | null) ?? null,
    corrected_at: (row.corrected_at as string | null) ?? null,
    corrected_by: (row.corrected_by as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: (row.created_by as string | null) ?? null,
    updated_by: (row.updated_by as string | null) ?? null,
    expected_joining_date: row.expected_joining_date
      ? String(row.expected_joining_date)
      : undefined,
    register_number: row.register_number ? String(row.register_number) : undefined,
    full_name: row.full_name ? String(row.full_name) : undefined,
    company_name: row.company_name ? String(row.company_name) : undefined,
    drive_title: row.drive_title ? String(row.drive_title) : undefined,
  };
}

function mapStudentJoining(row: Record<string, unknown>): PlacementStudentJoiningItem {
  return {
    id: String(row.id),
    offer_id: String(row.offer_id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id),
    status: row.status as PlacementJoiningStatus,
    actual_joining_date: (row.actual_joining_date as string | null) ?? null,
    not_joined_reason: (row.not_joined_reason as PlacementNotJoinedReason | null) ?? null,
    not_joined_reason_text: (row.not_joined_reason_text as string | null) ?? null,
    employee_id: (row.employee_id as string | null) ?? null,
    joining_reference: (row.joining_reference as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    expected_joining_date: (row.expected_joining_date as string | null) ?? null,
    company_name: String(row.company_name),
    drive_title: String(row.drive_title),
  };
}

export async function listPlacementJoiningsForDrive(driveId: string) {
  const session = await requireJoiningManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId }] = await Promise.all([
    supabase.rpc("list_placement_joinings_for_drive", {
      p_drive_id: driveId,
    }),
    resolvePlacementSelectedCampusContext(session, { supabase }),
  ]);
  if (error) mapJoiningRpcError(error);
  const rows = ((data ?? []) as Record<string, unknown>[]).map(mapJoining);
  if (!campusId || rows.length === 0) return rows;
  const scope = await loadCampusRegisteredStudentIds(
    supabase,
    session.user.institution_id,
    campusId,
    driveId,
  );
  return rows.filter((row) => scope.studentIds.has(row.student_id));
}

export async function createPlacementJoining(input: unknown) {
  await requireJoiningManager();
  const parsed = joiningCreateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_placement_joining", {
    p_offer_id: parsed.data.offerId,
  });
  if (error) mapJoiningRpcError(error);
  return mapJoining((data ?? {}) as Record<string, unknown>);
}

export async function updatePlacementJoiningAwaiting(input: unknown) {
  await requireJoiningManager();
  const parsed = joiningUpdateAwaitingSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_placement_joining_awaiting", {
    p_joining_id: parsed.data.joiningId,
    p_employee_id: parsed.data.employeeId ?? null,
    p_joining_reference: parsed.data.joiningReference ?? null,
    p_remarks: parsed.data.remarks ?? null,
  });
  if (error) mapJoiningRpcError(error);
  return mapJoining((data ?? {}) as Record<string, unknown>);
}

export async function finalizePlacementJoiningJoined(input: unknown) {
  const session = await requireJoiningManager();
  assertCanFinalizePlacementJoining(session.roles, session.moduleRoles);
  const parsed = joiningFinalizeJoinedSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("finalize_placement_joining_joined", {
    p_joining_id: parsed.data.joiningId,
    p_actual_joining_date: parsed.data.actualJoiningDate,
  });
  if (error) mapJoiningRpcError(error);
  const joining = mapJoining((data ?? {}) as Record<string, unknown>);
  const { maybeSendPlacementTransactionalEmail } = await import(
    "@/server/services/placement/placement-email-notify"
  );
  void maybeSendPlacementTransactionalEmail({
    eventKey: "PLACEMENT_JOINING_FINALIZED",
    toEmail: null,
    recipientName: "Student",
    summaryLine: "Your placement joining status was updated. Open Placements for details.",
    idempotencyKey: `placement:PLACEMENT_JOINING_FINALIZED:${joining.id}:JOINED`,
    ctaPath: "/placements",
  });
  return joining;
}

export async function finalizePlacementJoiningNotJoined(input: unknown) {
  const session = await requireJoiningManager();
  assertCanFinalizePlacementJoining(session.roles, session.moduleRoles);
  const parsed = joiningFinalizeNotJoinedSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("finalize_placement_joining_not_joined", {
    p_joining_id: parsed.data.joiningId,
    p_not_joined_reason: parsed.data.notJoinedReason,
    p_not_joined_reason_text: parsed.data.notJoinedReasonText ?? null,
  });
  if (error) mapJoiningRpcError(error);
  return mapJoining((data ?? {}) as Record<string, unknown>);
}

export async function correctPlacementJoining(input: unknown) {
  const session = await requireJoiningManager();
  assertCanCorrectPlacementJoining(session.roles, session.moduleRoles);
  const parsed = joiningCorrectSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("correct_placement_joining", {
    p_joining_id: parsed.data.joiningId,
    p_status: parsed.data.status,
    p_actual_joining_date: parsed.data.actualJoiningDate ?? null,
    p_employee_id: parsed.data.employeeId ?? null,
    p_joining_reference: parsed.data.joiningReference ?? null,
    p_remarks: parsed.data.remarks ?? null,
    p_not_joined_reason: parsed.data.notJoinedReason ?? null,
    p_not_joined_reason_text: parsed.data.notJoinedReasonText ?? null,
    p_reason: parsed.data.reason,
  });
  if (error) mapJoiningRpcError(error);
  return mapJoining((data ?? {}) as Record<string, unknown>);
}

export async function listStudentOwnPlacementJoinings() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementJoining(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_own_placement_joinings");
  if (error) mapJoiningRpcError(error);
  return ((data ?? []) as Record<string, unknown>[]).map(mapStudentJoining);
}
