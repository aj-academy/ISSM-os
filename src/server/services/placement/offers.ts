import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  offerCorrectSchema,
  offerCreateSchema,
  offerDeclineSchema,
  offerTransitionSchema,
  offerUpdateDraftSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import {
  assertCanCorrectPlacementOffer,
  assertCanManagePlacementOffer,
  assertCanPublishPlacementOffer,
  assertCanWithdrawPlacementOffer,
  assertCanDecideOwnPlacementOffer,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  PlacementOffer,
  PlacementOfferDeclineReasonCode,
  PlacementOfferEmploymentType,
  PlacementOfferIdentifier,
  PlacementOfferStatus,
  PlacementStudentOfferItem,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function assertUuid(value: string, message: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new AppError("NOT_FOUND", message);
  }
}

async function requireOfferManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementOffer(session.roles);
  return session;
}

function mapOfferRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_OFFER_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_OFFER_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_OFFER_FORBIDDEN_TRANSITION")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish or withdraw placement offers.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_FORBIDDEN_CORRECT")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can correct published placement offers.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements operator can manage placement offers.");
  }
  if (message.includes("PLACEMENT_OFFER_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Placement offer was not found.");
  }
  if (message.includes("PLACEMENT_OFFER_SOURCE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Final selection result was not found.");
  }
  if (message.includes("PLACEMENT_OFFER_SOURCE_NOT_SELECTED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only students with Final Result Cleared can receive a placement offer.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_SOURCE_NOT_PUBLISHED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Placement offers can only be created under a published or closed final selection.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_DRIVE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "The placement drive was not found.");
  }
  if (message.includes("PLACEMENT_OFFER_ROLE_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Offered role is required.", {
      fieldErrors: { offeredRole: "Offered role is required." },
    });
  }
  if (message.includes("PLACEMENT_OFFER_EMPLOYMENT_TYPE_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Employment type is required.", {
      fieldErrors: { employmentType: "Select an employment type." },
    });
  }
  if (message.includes("PLACEMENT_OFFER_NOT_DRAFT")) {
    throw new AppError("VALIDATION_ERROR", "This offer is no longer a draft and cannot be edited.");
  }
  if (message.includes("PLACEMENT_OFFER_NOT_PUBLISHED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This offer is not in a state that allows student action.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_DEADLINE_PASSED")) {
    throw new AppError("VALIDATION_ERROR", "The acceptance deadline for this offer has passed.");
  }
  if (message.includes("PLACEMENT_OFFER_DECLINE_CODE_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A decline reason code is required.", {
      fieldErrors: { declineReasonCode: "Select a decline reason." },
    });
  }
  if (message.includes("PLACEMENT_OFFER_DECLINE_TEXT_REQUIRED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Please explain your reason when selecting 'Other'.",
      { fieldErrors: { declineReasonText: "Explain your reason when selecting 'Other'." } },
    );
  }
  if (message.includes("PLACEMENT_OFFER_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A reason is required.", {
      fieldErrors: { reason: "Enter a reason." },
    });
  }
  if (message.includes("PLACEMENT_OFFER_DUPLICATE")) {
    throw new AppError("CONFLICT", "A placement offer already exists for this selection result.");
  }
  if (message.includes("PLACEMENT_OFFER_JOINING_EXISTS")) {
    throw new AppError(
      "CONFLICT",
      "This offer cannot be withdrawn because a joining record already exists.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_CONFLICT")) {
    throw new AppError(
      "CONFLICT",
      "Offer status changed while you were working. Refresh and try again.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_INVALID_TRANSITION")) {
    throw new AppError("VALIDATION_ERROR", "That offer status transition is not allowed.");
  }
  if (message.includes("PLACEMENT_OFFER_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  logger.error("Placement offer RPC failed", { message, code: error?.code });
  throw new AppError("INTERNAL_ERROR", "Placement offer operation failed.");
}

function coerceNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function mapOffer(row: Record<string, unknown>): PlacementOffer {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    final_selection_result_id: String(row.final_selection_result_id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id),
    student_id: String(row.student_id),
    offered_role: String(row.offered_role),
    offered_location: (row.offered_location as string | null) ?? null,
    employment_type: row.employment_type as PlacementOfferEmploymentType,
    currency: String(row.currency ?? "INR"),
    annual_ctc: coerceNumber(row.annual_ctc),
    fixed_compensation: coerceNumber(row.fixed_compensation),
    variable_compensation: coerceNumber(row.variable_compensation),
    stipend: coerceNumber(row.stipend),
    offer_date: (row.offer_date as string | null) ?? null,
    acceptance_deadline: (row.acceptance_deadline as string | null) ?? null,
    expected_joining_date: (row.expected_joining_date as string | null) ?? null,
    offer_letter_reference: (row.offer_letter_reference as string | null) ?? null,
    status: row.status as PlacementOfferStatus,
    decline_reason_code: (row.decline_reason_code as PlacementOfferDeclineReasonCode | null) ?? null,
    decline_reason_text: (row.decline_reason_text as string | null) ?? null,
    student_decision_at: (row.student_decision_at as string | null) ?? null,
    published_at: (row.published_at as string | null) ?? null,
    published_by: (row.published_by as string | null) ?? null,
    withdrawn_at: (row.withdrawn_at as string | null) ?? null,
    withdrawn_by: (row.withdrawn_by as string | null) ?? null,
    withdrawal_reason: (row.withdrawal_reason as string | null) ?? null,
    correction_reason: (row.correction_reason as string | null) ?? null,
    corrected_at: (row.corrected_at as string | null) ?? null,
    corrected_by: (row.corrected_by as string | null) ?? null,
    staff_remarks: (row.staff_remarks as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: (row.created_by as string | null) ?? null,
    updated_by: (row.updated_by as string | null) ?? null,
    register_number: row.register_number ? String(row.register_number) : undefined,
    full_name: row.full_name ? String(row.full_name) : undefined,
    company_name: row.company_name ? String(row.company_name) : undefined,
    drive_title: row.drive_title ? String(row.drive_title) : undefined,
  };
}

function mapStudentOffer(row: Record<string, unknown>): PlacementStudentOfferItem {
  return {
    id: String(row.id),
    final_selection_result_id: String(row.final_selection_result_id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id),
    status: row.status as PlacementOfferStatus,
    offered_role: String(row.offered_role),
    offered_location: (row.offered_location as string | null) ?? null,
    employment_type: row.employment_type as PlacementOfferEmploymentType,
    currency: String(row.currency ?? "INR"),
    annual_ctc: coerceNumber(row.annual_ctc),
    fixed_compensation: coerceNumber(row.fixed_compensation),
    variable_compensation: coerceNumber(row.variable_compensation),
    stipend: coerceNumber(row.stipend),
    offer_date: (row.offer_date as string | null) ?? null,
    acceptance_deadline: (row.acceptance_deadline as string | null) ?? null,
    expected_joining_date: (row.expected_joining_date as string | null) ?? null,
    offer_letter_reference: (row.offer_letter_reference as string | null) ?? null,
    decline_reason_code: (row.decline_reason_code as PlacementOfferDeclineReasonCode | null) ?? null,
    decline_reason_text: (row.decline_reason_text as string | null) ?? null,
    student_decision_at: (row.student_decision_at as string | null) ?? null,
    published_at: (row.published_at as string | null) ?? null,
    withdrawn_at: (row.withdrawn_at as string | null) ?? null,
    withdrawal_reason: (row.withdrawal_reason as string | null) ?? null,
    company_name: String(row.company_name),
    drive_title: String(row.drive_title),
  };
}

export async function listPlacementOffersForDrive(driveId: string) {
  await requireOfferManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_placement_offers_for_drive", {
    p_drive_id: driveId,
  });
  if (error) mapOfferRpcError(error);
  return ((data ?? []) as Record<string, unknown>[]).map(mapOffer);
}

export async function listPlacementOfferIdentifiers(driveId: string) {
  await requireOfferManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_placement_offer_identifiers", {
    p_drive_id: driveId,
  });
  if (error) mapOfferRpcError(error);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    offer_id: String(row.offer_id),
    student_id: String(row.student_id),
    status: row.status as PlacementOfferStatus,
    register_number: String(row.register_number),
    full_name: String(row.full_name),
  })) as PlacementOfferIdentifier[];
}

export async function createPlacementOffer(input: unknown) {
  await requireOfferManager();
  const parsed = offerCreateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_placement_offer", {
    p_final_selection_result_id: parsed.data.finalSelectionResultId,
    p_offered_role: parsed.data.offeredRole ?? null,
    p_offered_location: parsed.data.offeredLocation ?? null,
    p_employment_type: parsed.data.employmentType,
    p_annual_ctc: parsed.data.annualCtc ?? null,
    p_fixed_compensation: parsed.data.fixedCompensation ?? null,
    p_variable_compensation: parsed.data.variableCompensation ?? null,
    p_stipend: parsed.data.stipend ?? null,
    p_offer_date: parsed.data.offerDate ?? null,
    p_acceptance_deadline: parsed.data.acceptanceDeadline ?? null,
    p_expected_joining_date: parsed.data.expectedJoiningDate ?? null,
    p_offer_letter_reference: parsed.data.offerLetterReference ?? null,
    p_staff_remarks: parsed.data.staffRemarks ?? null,
  });
  if (error) mapOfferRpcError(error);
  return mapOffer((data ?? {}) as Record<string, unknown>);
}

export async function updatePlacementOfferDraft(input: unknown) {
  await requireOfferManager();
  const parsed = offerUpdateDraftSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_placement_offer_draft", {
    p_offer_id: parsed.data.offerId,
    p_offered_role: parsed.data.offeredRole ?? null,
    p_offered_location: parsed.data.offeredLocation ?? null,
    p_employment_type: parsed.data.employmentType,
    p_annual_ctc: parsed.data.annualCtc ?? null,
    p_fixed_compensation: parsed.data.fixedCompensation ?? null,
    p_variable_compensation: parsed.data.variableCompensation ?? null,
    p_stipend: parsed.data.stipend ?? null,
    p_offer_date: parsed.data.offerDate ?? null,
    p_acceptance_deadline: parsed.data.acceptanceDeadline ?? null,
    p_expected_joining_date: parsed.data.expectedJoiningDate ?? null,
    p_offer_letter_reference: parsed.data.offerLetterReference ?? null,
    p_staff_remarks: parsed.data.staffRemarks ?? null,
  });
  if (error) mapOfferRpcError(error);
  return mapOffer((data ?? {}) as Record<string, unknown>);
}

export async function transitionPlacementOffer(input: unknown) {
  const session = await requireOfferManager();
  const parsed = offerTransitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  if (parsed.data.nextStatus === "PUBLISHED") {
    assertCanPublishPlacementOffer(session.roles, session.moduleRoles);
  }
  if (parsed.data.nextStatus === "WITHDRAWN") {
    assertCanWithdrawPlacementOffer(session.roles, session.moduleRoles);
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("transition_placement_offer", {
    p_id: parsed.data.id,
    p_expected_status: parsed.data.expectedStatus,
    p_next_status: parsed.data.nextStatus,
    p_reason: parsed.data.reason ?? null,
  });
  if (error) mapOfferRpcError(error);
  return mapOffer((data ?? {}) as Record<string, unknown>);
}

export async function correctPlacementOffer(input: unknown) {
  const session = await requireOfferManager();
  assertCanCorrectPlacementOffer(session.roles, session.moduleRoles);
  const parsed = offerCorrectSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("correct_placement_offer", {
    p_offer_id: parsed.data.offerId,
    p_offered_role: parsed.data.offeredRole ?? null,
    p_offered_location: parsed.data.offeredLocation ?? null,
    p_employment_type: parsed.data.employmentType,
    p_annual_ctc: parsed.data.annualCtc ?? null,
    p_fixed_compensation: parsed.data.fixedCompensation ?? null,
    p_variable_compensation: parsed.data.variableCompensation ?? null,
    p_stipend: parsed.data.stipend ?? null,
    p_offer_date: parsed.data.offerDate ?? null,
    p_acceptance_deadline: parsed.data.acceptanceDeadline ?? null,
    p_expected_joining_date: parsed.data.expectedJoiningDate ?? null,
    p_offer_letter_reference: parsed.data.offerLetterReference ?? null,
    p_staff_remarks: parsed.data.staffRemarks ?? null,
    p_reason: parsed.data.reason,
  });
  if (error) mapOfferRpcError(error);
  return mapOffer((data ?? {}) as Record<string, unknown>);
}

export async function acceptOwnPlacementOffer(offerId: string) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanDecideOwnPlacementOffer(session.roles);
  assertUuid(offerId, "Offer was not found.");
  const supabase = await createAuthenticatedServerClient();
  // Separate RPC so EXPIRED can commit before accept rejects past-deadline rows.
  const { error: expireError } = await supabase.rpc("expire_placement_offer_if_due", {
    p_offer_id: offerId,
  });
  if (expireError) mapOfferRpcError(expireError);
  const { data, error } = await supabase.rpc("accept_own_placement_offer", {
    p_offer_id: offerId,
  });
  if (error) mapOfferRpcError(error);
  return mapStudentOffer((data ?? {}) as Record<string, unknown>);
}

export async function declineOwnPlacementOffer(input: unknown) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanDecideOwnPlacementOffer(session.roles);
  const parsed = offerDeclineSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { error: expireError } = await supabase.rpc("expire_placement_offer_if_due", {
    p_offer_id: parsed.data.offerId,
  });
  if (expireError) mapOfferRpcError(expireError);
  const { data, error } = await supabase.rpc("decline_own_placement_offer", {
    p_offer_id: parsed.data.offerId,
    p_decline_reason_code: parsed.data.declineReasonCode,
    p_decline_reason_text: parsed.data.declineReasonText ?? null,
  });
  if (error) mapOfferRpcError(error);
  return mapStudentOffer((data ?? {}) as Record<string, unknown>);
}

export async function listStudentOwnPlacementOffers() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanDecideOwnPlacementOffer(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_own_placement_offers");
  if (error) mapOfferRpcError(error);
  return ((data ?? []) as Record<string, unknown>[]).map(mapStudentOffer);
}
