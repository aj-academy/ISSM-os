import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  offerCorrectSchema,
  offerCreateSchema,
  offerStaffDecisionSchema,
  offerTransitionSchema,
  offerUpdateDraftSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import {
  assertCanCorrectPlacementOffer,
  assertCanManagePlacementOffer,
  assertCanPublishPlacementOffer,
  assertCanRecordPlacementOfferDecision,
  assertCanViewOwnPlacementOffer,
  assertCanWithdrawPlacementOffer,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  driveStudentCampusKey,
  loadOfferSnapshotCampusById,
  loadRegistrationSnapshotCampusByDriveStudent,
} from "@/server/services/placement/historical-campus-snapshots";
import {
  loadCampusRegisteredStudentIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import type {
  PlacementJoiningStatus,
  PlacementNotJoinedReason,
  PlacementOffer,
  PlacementOfferDecisionConfirmationSource,
  PlacementOfferDeclineReasonCode,
  PlacementOfferEmploymentType,
  PlacementOfferIdentifier,
  PlacementOfferStatus,
  PlacementOffersJoiningBoardRow,
  PlacementStudentOfferItem,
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
  if (message.includes("PLACEMENT_OFFER_FORBIDDEN_DECISION")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can record offer accept/decline decisions.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_STUDENT_DECISION_DISABLED")) {
    throw new AppError(
      "FORBIDDEN",
      "Students cannot accept or decline placement offers. Placement Admin records decisions.",
    );
  }
  if (message.includes("PLACEMENT_OFFER_CONFIRMATION_SOURCE_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Confirmation source is required.", {
      fieldErrors: { confirmationSource: "Select how the decision was confirmed." },
    });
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
      "Only a published (issued) offer can receive an Accepted or Declined decision.",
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
    decision_confirmation_source:
      (row.decision_confirmation_source as PlacementOfferDecisionConfirmationSource | null) ?? null,
    decision_confirmation_reference: (row.decision_confirmation_reference as string | null) ?? null,
    decision_notes: (row.decision_notes as string | null) ?? null,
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
  const session = await requireOfferManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId }] = await Promise.all([
    supabase.rpc("list_placement_offers_for_drive", {
      p_drive_id: driveId,
    }),
    resolvePlacementSelectedCampusContext(session, { supabase }),
  ]);
  if (error) mapOfferRpcError(error);
  const rows = ((data ?? []) as Record<string, unknown>[]).map(mapOffer);
  if (!campusId || rows.length === 0) return rows;
  const scope = await loadCampusRegisteredStudentIds(
    supabase,
    session.user.institution_id,
    campusId,
    driveId,
  );
  return rows.filter((row) => scope.studentIds.has(row.student_id));
}

export async function listPlacementOfferIdentifiers(driveId: string) {
  const session = await requireOfferManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId }] = await Promise.all([
    supabase.rpc("list_placement_offer_identifiers", {
      p_drive_id: driveId,
    }),
    resolvePlacementSelectedCampusContext(session, { supabase }),
  ]);
  if (error) mapOfferRpcError(error);
  const rows = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    offer_id: String(row.offer_id),
    student_id: String(row.student_id),
    status: row.status as PlacementOfferStatus,
    register_number: String(row.register_number),
    full_name: String(row.full_name),
  })) as PlacementOfferIdentifier[];
  if (!campusId || rows.length === 0) return rows;
  const scope = await loadCampusRegisteredStudentIds(
    supabase,
    session.user.institution_id,
    campusId,
    driveId,
  );
  return rows.filter((row) => scope.studentIds.has(row.student_id));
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
  const offer = mapOffer((data ?? {}) as Record<string, unknown>);
  if (parsed.data.nextStatus === "PUBLISHED") {
    const { maybeSendPlacementTransactionalEmail } = await import(
      "@/server/services/placement/placement-email-notify"
    );
    // Student recipient resolution deferred; master + event flags default OFF.
    void maybeSendPlacementTransactionalEmail({
      eventKey: "PLACEMENT_OFFER_PUBLISHED",
      toEmail: null,
      recipientName: "Student",
      summaryLine: "A placement offer is available for review in Placements.",
      idempotencyKey: `placement:PLACEMENT_OFFER_PUBLISHED:${offer.id}`,
      ctaPath: "/placements",
    });
  }
  return offer;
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

/** @deprecated Student self-service is disabled at DB + authz. Kept to return FORBIDDEN. */
export async function acceptOwnPlacementOffer(offerId: string) {
  requireConfigured();
  await requireRole(["STUDENT"]);
  assertUuid(offerId, "Offer was not found.");
  throw new AppError(
    "FORBIDDEN",
    "Students cannot accept or decline placement offers. Placement Admin records decisions.",
  );
}

/** @deprecated Student self-service is disabled at DB + authz. Kept to return FORBIDDEN. */
export async function declineOwnPlacementOffer(_input: unknown) {
  requireConfigured();
  await requireRole(["STUDENT"]);
  throw new AppError(
    "FORBIDDEN",
    "Students cannot accept or decline placement offers. Placement Admin records decisions.",
  );
}

export async function recordPlacementOfferDecision(input: unknown) {
  const session = await requireOfferManager();
  assertCanRecordPlacementOfferDecision(session.roles, session.moduleRoles);
  const parsed = offerStaffDecisionSchema.safeParse(input);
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
  const { data, error } = await supabase.rpc("record_placement_offer_decision", {
    p_offer_id: parsed.data.offerId,
    p_decision: parsed.data.decision,
    p_decision_date: parsed.data.decisionDate ?? null,
    p_confirmation_source: parsed.data.confirmationSource,
    p_confirmation_reference: parsed.data.confirmationReference ?? null,
    p_decision_notes: parsed.data.decisionNotes ?? null,
    p_decline_reason_code: parsed.data.declineReasonCode ?? null,
    p_decline_reason_text: parsed.data.declineReasonText ?? null,
  });
  if (error) mapOfferRpcError(error);
  return mapOffer((data ?? {}) as Record<string, unknown>);
}

function mapBoardRow(row: Record<string, unknown>): PlacementOffersJoiningBoardRow {
  return {
    final_selection_result_id: String(row.final_selection_result_id),
    student_id: String(row.student_id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id),
    final_result_status: "SELECTED",
    final_selection_header_status: String(row.final_selection_header_status),
    is_actionable: Boolean(row.is_actionable),
    company_name: String(row.company_name ?? "—"),
    drive_title: String(row.drive_title ?? "—"),
    hiring_role: String(row.hiring_role ?? "—"),
    register_number: String(row.register_number ?? "—"),
    full_name: String(row.full_name ?? "—"),
    campus: null,
    specialization: row.specialization != null ? String(row.specialization) : null,
    offer_id: row.offer_id != null ? String(row.offer_id) : null,
    offer_status: (row.offer_status as PlacementOfferStatus | null) ?? null,
    offered_role: row.offered_role != null ? String(row.offered_role) : null,
    offered_location: (row.offered_location as string | null) ?? null,
    employment_type: (row.employment_type as PlacementOfferEmploymentType | null) ?? null,
    annual_ctc: coerceNumber(row.annual_ctc),
    fixed_compensation: coerceNumber(row.fixed_compensation),
    variable_compensation: coerceNumber(row.variable_compensation),
    stipend: coerceNumber(row.stipend),
    offer_date: (row.offer_date as string | null) ?? null,
    acceptance_deadline: (row.acceptance_deadline as string | null) ?? null,
    expected_joining_date: (row.expected_joining_date as string | null) ?? null,
    offer_letter_reference: (row.offer_letter_reference as string | null) ?? null,
    staff_remarks: (row.staff_remarks as string | null) ?? null,
    student_decision_at: (row.student_decision_at as string | null) ?? null,
    decline_reason_code: (row.decline_reason_code as PlacementOfferDeclineReasonCode | null) ?? null,
    decline_reason_text: (row.decline_reason_text as string | null) ?? null,
    decision_confirmation_source:
      (row.decision_confirmation_source as PlacementOfferDecisionConfirmationSource | null) ?? null,
    decision_confirmation_reference:
      (row.decision_confirmation_reference as string | null) ?? null,
    decision_notes: (row.decision_notes as string | null) ?? null,
    published_at: (row.published_at as string | null) ?? null,
    joining_id: row.joining_id != null ? String(row.joining_id) : null,
    joining_status: (row.joining_status as PlacementJoiningStatus | null) ?? null,
    actual_joining_date: (row.actual_joining_date as string | null) ?? null,
    joining_reference: (row.joining_reference as string | null) ?? null,
    joining_remarks: (row.joining_remarks as string | null) ?? null,
    not_joined_reason: (row.not_joined_reason as PlacementNotJoinedReason | null) ?? null,
    not_joined_reason_text: (row.not_joined_reason_text as string | null) ?? null,
    finalized_at: (row.finalized_at as string | null) ?? null,
  };
}

export async function listPlacementOffersJoiningBoard(includeDraftCleared = true) {
  const session = await requireOfferManager();
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusCode }] = await Promise.all([
    supabase.rpc("list_placement_offers_joining_board", {
      p_include_draft_cleared: includeDraftCleared,
    }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) mapOfferRpcError(error);
  const rows = Array.isArray(data) ? data : [];
  const mapped = (rows as Record<string, unknown>[]).map(mapBoardRow);
  const [offers, registrations] = await Promise.all([
    loadOfferSnapshotCampusById(
      supabase,
      session.user.institution_id,
      mapped.flatMap((row) => (row.offer_id ? [row.offer_id] : [])),
    ),
    loadRegistrationSnapshotCampusByDriveStudent(
      supabase,
      session.user.institution_id,
      mapped.map((row) => row.student_id),
    ),
  ]);
  const withCampus = mapped.map((row) => ({
    ...row,
    campus: row.offer_id
      ? (offers.get(row.offer_id) ?? null)
      : (registrations.get(driveStudentCampusKey(row.drive_id, row.student_id)) ?? null),
  }));
  return campusCode ? withCampus.filter((row) => row.campus === campusCode) : withCampus;
}

export { summarizeOffersJoiningBoard } from "@/lib/placement/offers-joining-display";

export async function listStudentOwnPlacementOffers() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementOffer(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_own_placement_offers");
  if (error) mapOfferRpcError(error);
  return ((data ?? []) as Record<string, unknown>[]).map(mapStudentOffer);
}
