import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { historicalPlacementCampus } from "@/lib/placement/historical-campus";
import { assertCanManagePlacementOffer } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
export { summarizeDriveOutcomeRoster } from "@/lib/placement/drive-outcome-display";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  loadOfferSnapshotCampusById,
  loadRegistrationSnapshotCampusById,
} from "@/server/services/placement/historical-campus-snapshots";
import { resolvePlacementSelectedCampusContext } from "@/server/services/placement/campus-scope";
import { loadPlacementJourneyStudentDisplays } from "@/server/services/placement/journey-student-display";
import { listPlacementOffersJoiningBoard } from "@/server/services/placement/offers";
import type {
  PlacementDriveOutcomeRosterRow,
  PlacementFinalSelectionResultStatus,
  PlacementJoiningStatus,
  PlacementNotJoinedReason,
  PlacementOfferDecisionConfirmationSource,
  PlacementOfferDeclineReasonCode,
  PlacementOfferEmploymentType,
  PlacementOfferStatus,
  PlacementOffersJoiningBoardRow,
} from "@/types/placement";

function preferFinalSelectionHeader<T extends { status: string }>(headers: T[] | null | undefined): T | null {
  if (!headers || headers.length === 0) return null;
  const rank = (status: string) => {
    if (status === "PUBLISHED") return 0;
    if (status === "CLOSED") return 1;
    if (status === "RESULTS_DRAFT") return 2;
    if (status === "DRAFT") return 3;
    return 4;
  };
  return [...headers].sort((a, b) => rank(a.status) - rank(b.status))[0] ?? null;
}

function displayOrDash(value: string | null | undefined): string {
  const trimmed = String(value ?? "").trim();
  return trimmed || "—";
}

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

function coerceNumber(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapRosterRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_OFFER_UNAUTHENTICATED") || message.includes("UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_ROSTER_DRIVE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  if (message.includes("PLACEMENT_OFFER_FORBIDDEN") || message.includes("FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements operator can access the roster.");
  }
  logger.error("Placement roster RPC error", { code: error?.code, message });
  throw new AppError("INTERNAL_ERROR", "Failed to load drive roster.");
}

function mapRosterRow(row: Record<string, unknown>): PlacementDriveOutcomeRosterRow {
  return {
    registration_id: String(row.registration_id),
    student_id: String(row.student_id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id ?? ""),
    company_name: displayOrDash(row.company_name as string | null | undefined),
    drive_title: displayOrDash(row.drive_title as string | null | undefined),
    hiring_role: displayOrDash(row.hiring_role as string | null | undefined),
    full_name: displayOrDash(row.full_name as string | null | undefined),
    register_number: displayOrDash(row.register_number as string | null | undefined),
    department: row.department != null ? String(row.department) : null,
    campus: null,
    specialization: row.specialization != null ? String(row.specialization) : null,
    // Final selection
    final_selection_result_id:
      row.final_selection_result_id != null ? String(row.final_selection_result_id) : null,
    final_result_status:
      (row.final_result_status as PlacementFinalSelectionResultStatus | null) ?? null,
    final_selection_header_status:
      row.final_selection_header_status != null
        ? String(row.final_selection_header_status)
        : null,
    is_actionable: Boolean(row.is_actionable),
    // Offer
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
    decline_reason_code:
      (row.decline_reason_code as PlacementOfferDeclineReasonCode | null) ?? null,
    decline_reason_text: (row.decline_reason_text as string | null) ?? null,
    decision_confirmation_source:
      (row.decision_confirmation_source as PlacementOfferDecisionConfirmationSource | null) ?? null,
    decision_confirmation_reference:
      (row.decision_confirmation_reference as string | null) ?? null,
    decision_notes: (row.decision_notes as string | null) ?? null,
    published_at: (row.published_at as string | null) ?? null,
    // Offer letter receipt (null until migration applied)
    offer_letter_received_at: (row.offer_letter_received_at as string | null) ?? null,
    offer_letter_received_by: (row.offer_letter_received_by as string | null) ?? null,
    offer_letter_storage_path: (row.offer_letter_storage_path as string | null) ?? null,
    offer_letter_storage_bucket: (row.offer_letter_storage_bucket as string | null) ?? null,
    offer_letter_file_name: (row.offer_letter_file_name as string | null) ?? null,
    offer_letter_mime_type: (row.offer_letter_mime_type as string | null) ?? null,
    offer_letter_size_bytes: coerceNumber(row.offer_letter_size_bytes),
    offer_letter_uploaded_at: (row.offer_letter_uploaded_at as string | null) ?? null,
    offer_letter_uploaded_by: (row.offer_letter_uploaded_by as string | null) ?? null,
    // Joining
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

/**
 * Composed fallback query when the RPC is not yet deployed (PGRST202).
 * Loads REGISTERED participants for the drive and builds roster rows using
 * direct table queries. Offer-letter receipt columns default to null.
 */
async function listRosterComposed(
  driveId: string,
  session: Awaited<ReturnType<typeof requireOfferManager>>,
): Promise<PlacementDriveOutcomeRosterRow[]> {
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });

  // Load drive + company
  const { data: drive, error: driveError } = await supabase
    .from("placement_drives")
    .select("id, company_id, title, institution_id")
    .eq("id", driveId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (driveError) {
    logger.error("Roster composed: drive load failed", { code: driveError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!drive) throw new AppError("NOT_FOUND", "Drive was not found.");

  const { data: company, error: companyError } = await supabase
    .from("placement_companies")
    .select("id, company_name")
    .eq("id", drive.company_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (companyError) {
    logger.error("Roster composed: company load failed", { code: companyError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  // Load REGISTERED registrations
  let regReq = supabase
    .from("placement_registrations")
    .select("id, student_id, campus_code")
    .eq("drive_id", driveId)
    .eq("institution_id", institutionId)
    .eq("status", "REGISTERED");
  if (campusId) {
    regReq = regReq.eq("campus_id", campusId);
  }
  const { data: registrations, error: regError } = await regReq;
  if (regError) {
    logger.error("Roster composed: registrations load failed", { code: regError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!registrations || registrations.length === 0) return [];

  const studentIds = registrations.map((r) => r.student_id as string);

  // Journey identity ids on registrations resolve via profile and/or qualifications.
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    institutionId,
    studentIds,
  );

  // Load qualifications by placement_identity_id (not student_profiles.id).
  const { data: qualifications, error: qualError } = await supabase
    .from("placement_student_qualifications")
    .select("placement_identity_id, campus, specialization, updated_at")
    .in("placement_identity_id", studentIds)
    .eq("institution_id", institutionId)
    .order("updated_at", { ascending: false });
  if (qualError) {
    logger.error("Roster composed: qualifications load failed", { code: qualError.code });
    // Non-fatal — continue with nulls
  }

  // Load final selection header for this drive
  const { data: headers, error: headerError } = await supabase
    .from("placement_final_selections")
    .select("id, status")
    .eq("drive_id", driveId)
    .eq("institution_id", institutionId)
    .in("status", ["PUBLISHED", "CLOSED", "DRAFT", "RESULTS_DRAFT"]);
  if (headerError) {
    logger.error("Roster composed: final selection header load failed", {
      code: headerError.code,
    });
    // Non-fatal
  }
  const header = preferFinalSelectionHeader(headers);

  // Load final selection results for those students
  const resultsByStudentId: Record<string, Record<string, unknown>> = {};
  if (header) {
    const { data: results, error: resultsError } = await supabase
      .from("placement_final_selection_results")
      .select("id, student_id, status, final_selection_id")
      .eq("final_selection_id", header.id)
      .eq("institution_id", institutionId)
      .in("student_id", studentIds);
    if (resultsError) {
      logger.error("Roster composed: results load failed", { code: resultsError.code });
      // Non-fatal
    }
    if (results) {
      for (const r of results) {
        resultsByStudentId[r.student_id as string] = r as Record<string, unknown>;
      }
    }
  }

  // Load offers linked to result IDs
  const resultIds = Object.values(resultsByStudentId).map((r) => r.id as string);
  const offersByResultId: Record<string, Record<string, unknown>> = {};
  if (resultIds.length > 0) {
    const { data: offers, error: offersError } = await supabase
      .from("placement_offers")
      .select(
        "id, final_selection_result_id, status, offered_role, offered_location, employment_type, annual_ctc, fixed_compensation, variable_compensation, stipend, offer_date, acceptance_deadline, expected_joining_date, offer_letter_reference, staff_remarks, student_decision_at, decline_reason_code, decline_reason_text, decision_confirmation_source, decision_confirmation_reference, decision_notes, published_at, campus_code",
      )
      .in("final_selection_result_id", resultIds)
      .eq("institution_id", institutionId);
    if (offersError) {
      logger.error("Roster composed: offers load failed", { code: offersError.code });
      // Non-fatal
    }
    if (offers) {
      for (const o of offers) {
        offersByResultId[o.final_selection_result_id as string] = o as Record<string, unknown>;
      }
    }
  }

  // Load joinings
  const offerIds = Object.values(offersByResultId).map((o) => o.id as string);
  const joiningsByOfferId: Record<string, Record<string, unknown>> = {};
  if (offerIds.length > 0) {
    const { data: joinings, error: joiningsError } = await supabase
      .from("placement_joinings")
      .select(
        "id, offer_id, status, actual_joining_date, joining_reference, remarks, not_joined_reason, not_joined_reason_text, finalized_at",
      )
      .in("offer_id", offerIds)
      .eq("institution_id", institutionId);
    if (joiningsError) {
      logger.error("Roster composed: joinings load failed", { code: joiningsError.code });
      // Non-fatal
    }
    if (joinings) {
      for (const j of joinings) {
        joiningsByOfferId[j.offer_id as string] = j as Record<string, unknown>;
      }
    }
  }

  const qualByIdentity = new Map<string, { campus: string | null; specialization: string | null }>();
  for (const q of qualifications ?? []) {
    const identityId = String(q.placement_identity_id ?? "");
    if (!identityId || qualByIdentity.has(identityId)) continue;
    qualByIdentity.set(identityId, {
      campus: q.campus == null ? null : String(q.campus),
      specialization: q.specialization == null ? null : String(q.specialization),
    });
  }

  return registrations.map((reg) => {
    const studentId = reg.student_id as string;
    const display = displays.get(studentId);
    const qual = qualByIdentity.get(studentId) ?? null;
    const result = resultsByStudentId[studentId] ?? null;
    const offer = result ? (offersByResultId[result.id as string] ?? null) : null;
    const joining = offer ? (joiningsByOfferId[offer.id as string] ?? null) : null;

    const finalResultStatus =
      (result?.status as PlacementFinalSelectionResultStatus | null) ?? null;
    const headerStatus = header ? (header.status as string) : null;
    const isActionable = Boolean(
      finalResultStatus === "SELECTED" &&
        headerStatus &&
        ["PUBLISHED", "CLOSED"].includes(headerStatus),
    );

    const department =
      display?.specialization ??
      display?.campus ??
      qual?.specialization ??
      qual?.campus ??
      null;

    return {
      registration_id: String(reg.id),
      student_id: studentId,
      drive_id: driveId,
      company_id: String(drive.company_id),
      company_name: String((company as Record<string, unknown> | null)?.company_name ?? "—"),
      drive_title: String(drive.title ?? "—"),
      hiring_role: String(drive.title ?? "—"),
      full_name: displayOrDash(display?.name),
      register_number: displayOrDash(display?.registerNumber),
      department,
      campus: offer
        ? historicalPlacementCampus(
            offer.campus_code == null ? null : String(offer.campus_code),
          )
        : historicalPlacementCampus(
            reg.campus_code == null ? null : String(reg.campus_code),
          ),
      specialization: display?.specialization ?? qual?.specialization ?? null,
      final_selection_result_id: result ? String(result.id) : null,
      final_result_status: finalResultStatus,
      final_selection_header_status: headerStatus,
      is_actionable: isActionable,
      // Offer fields
      offer_id: offer ? String(offer.id) : null,
      offer_status: (offer?.status as PlacementOfferStatus | null) ?? null,
      offered_role: offer?.offered_role != null ? String(offer.offered_role) : null,
      offered_location: (offer?.offered_location as string | null) ?? null,
      employment_type: (offer?.employment_type as PlacementOfferEmploymentType | null) ?? null,
      annual_ctc: coerceNumber(offer?.annual_ctc),
      fixed_compensation: coerceNumber(offer?.fixed_compensation),
      variable_compensation: coerceNumber(offer?.variable_compensation),
      stipend: coerceNumber(offer?.stipend),
      offer_date: (offer?.offer_date as string | null) ?? null,
      acceptance_deadline: (offer?.acceptance_deadline as string | null) ?? null,
      expected_joining_date: (offer?.expected_joining_date as string | null) ?? null,
      offer_letter_reference: (offer?.offer_letter_reference as string | null) ?? null,
      staff_remarks: (offer?.staff_remarks as string | null) ?? null,
      student_decision_at: (offer?.student_decision_at as string | null) ?? null,
      decline_reason_code:
        (offer?.decline_reason_code as PlacementOfferDeclineReasonCode | null) ?? null,
      decline_reason_text: (offer?.decline_reason_text as string | null) ?? null,
      decision_confirmation_source:
        (offer?.decision_confirmation_source as PlacementOfferDecisionConfirmationSource | null) ??
        null,
      decision_confirmation_reference:
        (offer?.decision_confirmation_reference as string | null) ?? null,
      decision_notes: (offer?.decision_notes as string | null) ?? null,
      published_at: (offer?.published_at as string | null) ?? null,
      // Letter receipt — not available in composed fallback (pre-migration)
      offer_letter_received_at: null,
      offer_letter_received_by: null,
      offer_letter_storage_path: null,
      offer_letter_storage_bucket: null,
      offer_letter_file_name: null,
      offer_letter_mime_type: null,
      offer_letter_size_bytes: null,
      offer_letter_uploaded_at: null,
      offer_letter_uploaded_by: null,
      // Joining
      joining_id: joining ? String(joining.id) : null,
      joining_status: (joining?.status as PlacementJoiningStatus | null) ?? null,
      actual_joining_date: (joining?.actual_joining_date as string | null) ?? null,
      joining_reference: (joining?.joining_reference as string | null) ?? null,
      joining_remarks: (joining?.remarks as string | null) ?? null,
      not_joined_reason: (joining?.not_joined_reason as PlacementNotJoinedReason | null) ?? null,
      not_joined_reason_text: (joining?.not_joined_reason_text as string | null) ?? null,
      finalized_at: (joining?.finalized_at as string | null) ?? null,
    };
  });
}

const OFFER_LETTER_SELECT = [
  "id",
  "offer_letter_received_at",
  "offer_letter_received_by",
  "offer_letter_storage_path",
  "offer_letter_storage_bucket",
  "offer_letter_file_name",
  "offer_letter_mime_type",
  "offer_letter_size_bytes",
  "offer_letter_uploaded_at",
  "offer_letter_uploaded_by",
].join(", ");

type OfferLetterMeta = {
  offer_letter_received_at: string | null;
  offer_letter_received_by: string | null;
  offer_letter_storage_path: string | null;
  offer_letter_storage_bucket: string | null;
  offer_letter_file_name: string | null;
  offer_letter_mime_type: string | null;
  offer_letter_size_bytes: number | null;
  offer_letter_uploaded_at: string | null;
  offer_letter_uploaded_by: string | null;
};

const EMPTY_LETTER_META: OfferLetterMeta = {
  offer_letter_received_at: null,
  offer_letter_received_by: null,
  offer_letter_storage_path: null,
  offer_letter_storage_bucket: null,
  offer_letter_file_name: null,
  offer_letter_mime_type: null,
  offer_letter_size_bytes: null,
  offer_letter_uploaded_at: null,
  offer_letter_uploaded_by: null,
};

function boardRowToRosterRow(
  row: PlacementOffersJoiningBoardRow,
  letter: OfferLetterMeta = EMPTY_LETTER_META,
): PlacementDriveOutcomeRosterRow {
  return {
    // Board rows are SELECTED final-selection results; use result id as the stable row key.
    registration_id: row.final_selection_result_id,
    student_id: row.student_id,
    drive_id: row.drive_id,
    company_id: row.company_id,
    company_name: row.company_name,
    drive_title: row.drive_title,
    hiring_role: row.hiring_role,
    full_name: row.full_name,
    register_number: row.register_number,
    department: row.specialization ?? row.campus,
    campus: row.campus,
    specialization: row.specialization,
    final_selection_result_id: row.final_selection_result_id,
    final_result_status: row.final_result_status,
    final_selection_header_status: row.final_selection_header_status,
    is_actionable: row.is_actionable,
    offer_id: row.offer_id,
    offer_status: row.offer_status,
    offered_role: row.offered_role,
    offered_location: row.offered_location,
    employment_type: row.employment_type,
    annual_ctc: row.annual_ctc,
    fixed_compensation: row.fixed_compensation,
    variable_compensation: row.variable_compensation,
    stipend: row.stipend,
    offer_date: row.offer_date,
    acceptance_deadline: row.acceptance_deadline,
    expected_joining_date: row.expected_joining_date,
    offer_letter_reference: row.offer_letter_reference,
    staff_remarks: row.staff_remarks,
    student_decision_at: row.student_decision_at,
    decline_reason_code: row.decline_reason_code,
    decline_reason_text: row.decline_reason_text,
    decision_confirmation_source: row.decision_confirmation_source,
    decision_confirmation_reference: row.decision_confirmation_reference,
    decision_notes: row.decision_notes,
    published_at: row.published_at,
    ...letter,
    joining_id: row.joining_id,
    joining_status: row.joining_status,
    actual_joining_date: row.actual_joining_date,
    joining_reference: row.joining_reference,
    joining_remarks: row.joining_remarks,
    not_joined_reason: row.not_joined_reason,
    not_joined_reason_text: row.not_joined_reason_text,
    finalized_at: row.finalized_at,
  };
}

async function loadOfferLetterMetaByOfferId(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  offerIds: string[],
): Promise<Map<string, OfferLetterMeta>> {
  const unique = [...new Set(offerIds.filter(Boolean))];
  const out = new Map<string, OfferLetterMeta>();
  if (unique.length === 0) return out;

  const chunkSize = 200;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from("placement_offers")
      .select(OFFER_LETTER_SELECT)
      .eq("institution_id", institutionId)
      .in("id", chunk);
    if (error) {
      // Letter columns/migration may be absent; keep Manage usable without attachments.
      logger.warn("Aggregate roster: offer letter metadata unavailable", { code: error.code });
      return out;
    }
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      const id = String(row.id);
      out.set(id, {
        offer_letter_received_at: (row.offer_letter_received_at as string | null) ?? null,
        offer_letter_received_by: (row.offer_letter_received_by as string | null) ?? null,
        offer_letter_storage_path: (row.offer_letter_storage_path as string | null) ?? null,
        offer_letter_storage_bucket: (row.offer_letter_storage_bucket as string | null) ?? null,
        offer_letter_file_name: (row.offer_letter_file_name as string | null) ?? null,
        offer_letter_mime_type: (row.offer_letter_mime_type as string | null) ?? null,
        offer_letter_size_bytes: coerceNumber(row.offer_letter_size_bytes),
        offer_letter_uploaded_at: (row.offer_letter_uploaded_at as string | null) ?? null,
        offer_letter_uploaded_by: (row.offer_letter_uploaded_by as string | null) ?? null,
      });
    }
  }
  return out;
}

/**
 * Institution-scoped Offers & Joining aggregate across all authorized companies/drives.
 * Uses list_placement_offers_joining_board (SELECTED + optional draft cleared) — not N+1 per drive.
 */
export async function listPlacementOffersJoiningAggregateRoster(
  includeDraftCleared = true,
): Promise<PlacementDriveOutcomeRosterRow[]> {
  const session = await requireOfferManager();
  const board = await listPlacementOffersJoiningBoard(includeDraftCleared);
  const supabase = await createAuthenticatedServerClient();
  const offerIds: string[] = [];
  for (const row of board) {
    if (row.offer_id) offerIds.push(row.offer_id);
  }
  const letters = await loadOfferLetterMetaByOfferId(
    supabase,
    session.user.institution_id,
    offerIds,
  );
  return board.map((row) =>
    boardRowToRosterRow(row, row.offer_id ? letters.get(row.offer_id) ?? EMPTY_LETTER_META : EMPTY_LETTER_META),
  );
}

/**
 * Load all REGISTERED participants for a placement drive with their
 * final result, offer, and joining outcome.
 *
 * Tries the list_placement_drive_outcome_roster RPC first; on PGRST202
 * (function not found — migration not yet applied) falls back to a
 * composed query so the UI works before the migration is applied.
 */
export async function listPlacementDriveOutcomeRoster(
  driveId: string,
): Promise<PlacementDriveOutcomeRosterRow[]> {
  const session = await requireOfferManager();
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();

  // Try RPC first
  const { data, error } = await supabase.rpc("list_placement_drive_outcome_roster", {
    p_drive_id: driveId,
  });

  if (error) {
    // PGRST202 = function not found (migration not applied yet) — fall back
    if (error.code === "PGRST202") {
      logger.info("list_placement_drive_outcome_roster RPC not found; using composed fallback");
      return listRosterComposed(driveId, session);
    }
    mapRosterRpcError(error);
  }

  const rows = Array.isArray(data) ? data : [];
  const [{ campusCode }, withCampus] = await Promise.all([
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
    applyRosterSnapshotCampus(
      supabase,
      session.user.institution_id,
      (rows as Record<string, unknown>[]).map(mapRosterRow),
    ),
  ]);
  return campusCode ? withCampus.filter((row) => row.campus === campusCode) : withCampus;
}

/**
 * The outcome RPC still returns the live qualification campus. Replace it
 * with the registration snapshot, or the offer snapshot when an offer exists.
 */
async function applyRosterSnapshotCampus(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  rows: PlacementDriveOutcomeRosterRow[],
) {
  const [registrations, offers] = await Promise.all([
    loadRegistrationSnapshotCampusById(
      supabase,
      institutionId,
      rows.map((row) => row.registration_id),
    ),
    loadOfferSnapshotCampusById(
      supabase,
      institutionId,
      rows.reduce<string[]>((ids, row) => {
        if (row.offer_id) ids.push(row.offer_id);
        return ids;
      }, []),
    ),
  ]);
  return rows.map((row) => ({
    ...row,
    campus: row.offer_id
      ? (offers.get(row.offer_id) ?? null)
      : (registrations.get(row.registration_id) ?? null),
  }));
}

// summarizeDriveOutcomeRoster is re-exported above from @/lib/placement/drive-outcome-display
