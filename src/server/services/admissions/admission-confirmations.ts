import "server-only";

import {
  BoundedPageFetchError,
  collectBoundedPages,
} from "@/lib/admissions/bounded-page-fetch";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionConfirmSchema,
  admissionConfirmationCancelSchema,
  admissionConfirmationIdSchema,
  admissionConfirmationListFilterSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsConfirmationManager,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type { RoleCode } from "@/types/roles";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplicationInterviewReadiness } from "@/server/services/admissions/interviews";
import {
  OFFERING_PROGRAMME_SELECT,
  offeringProgrammeLabel,
  type OfferingProgrammeEmbed,
} from "@/server/services/admissions/offering-programme";
import type {
  AdmissionApplicationConfirmationPanel,
  AdmissionCancellationContext,
  AdmissionConfirmation,
  AdmissionConfirmationDetailedReadiness,
  AdmissionConfirmationEvent,
  AdmissionConfirmationListItem,
  AdmissionConfirmationStatus,
  AdmissionEligibilityReviewStatus,
  AdmissionOfferStatus,
  AdmissionSelectionDecisionStatus,
  AdmissionStudentHandoverReadiness,
  AdmissionStudentHandoverStatus,
} from "@/types/admissions";
import { getStudentHandoverReadinessForApplication } from "@/server/services/admissions/student-handover";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapWriteError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("CAMPUS_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "CAMPUS_REQUIRED");
  }
  if (message.includes("CAMPUS_MISMATCH") || message.includes("CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot confirm an application for another campus.");
  }
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Confirmation was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    const cleaned =
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.";
    if (cleaned.includes("POST_HANDOVER_ACK_REQUIRED")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "This admission has already been handed over to Academics. Confirm the academic impact before cancelling.",
        { fieldErrors: { acknowledgeAcademicImpact: "Acknowledgement is required." } },
      );
    }
    throw new AppError("VALIDATION_ERROR", cleaned);
  }
  logger.error("Admissions confirmation mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function confirmationCampusSnapshotLabel(item: {
  snapshot_campus_name?: string | null;
  snapshot_campus_code?: string | null;
}): string {
  const name = item.snapshot_campus_name?.trim() ?? "";
  if (name) return name;
  const code = item.snapshot_campus_code?.trim() ?? "";
  return code || "—";
}

function applicantDisplayName(applicant: {
  first_name?: string;
  middle_name?: string | null;
  last_name?: string;
} | null) {
  if (!applicant) return "";
  return [applicant.first_name, applicant.middle_name, applicant.last_name]
    .filter((part) => !!part && String(part).trim().length > 0)
    .join(" ");
}

async function areRequiredAssessmentsPassed(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  applicationId: string,
  offeringId: string,
): Promise<{ ready: boolean; summary: string }> {
  const { data: mappings, error } = await supabase
    .from("admission_program_assessments")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", offeringId)
    .eq("status", "ACTIVE")
    .eq("requirement_level", "REQUIRED");
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!mappings?.length) {
    return { ready: true, summary: "No required assessments configured." };
  }

  const results = await Promise.all(
    mappings.map(async (mapping) => {
      const { data: latest, error: attemptError } = await supabase
        .from("admission_assessment_attempts")
        .select("result")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .eq("program_assessment_id", mapping.id)
        .eq("attempt_status", "COMPLETED")
        .order("attempt_number", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (attemptError) throw new AppError("INTERNAL_ERROR");
      return latest?.result === "PASS";
    }),
  );
  const passed = results.filter(Boolean).length;
  const ready = results.every(Boolean);
  return {
    ready,
    summary: ready
      ? `All ${mappings.length} required assessment(s) passed.`
      : `${passed} of ${mappings.length} required assessment(s) passed.`,
  };
}

type NamedCodeEmbed =
  | { code?: string | null; name?: string | null }
  | { code?: string | null; name?: string | null }[]
  | null;

type ConfirmationHandoverEmbed = {
  id: string;
  status: AdmissionStudentHandoverStatus;
  student_profile_id: string | null;
  completed_at: string | null;
  academic_batch_id: string | null;
  academic_semester_id: string | null;
  academic_section_id: string | null;
};

type ConfirmationJoinRow = AdmissionConfirmation & {
  campus_id?: string | null;
  snapshot_campus_code?: string | null;
  snapshot_campus_name?: string | null;
  admission_applications?:
    | {
        application_number: string;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
      }
    | {
        application_number: string;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
      }[]
    | null;
  admission_program_offerings?: OfferingProgrammeEmbed;
  admission_student_handovers?: ConfirmationHandoverEmbed | ConfirmationHandoverEmbed[] | null;
};

function academicMappingSummary(handover: ConfirmationHandoverEmbed | null): string | null {
  if (!handover) return null;
  // Scalar IDs only — nested batch/semester/section name embeds are not used
  // (semesters has no `code` column; PostgREST 42703 on invalid embeds).
  if (
    handover.academic_batch_id &&
    handover.academic_semester_id &&
    handover.academic_section_id
  ) {
    return "Mapped";
  }
  return null;
}

function mapConfirmationRow(row: ConfirmationJoinRow): AdmissionConfirmationListItem {
  const application = one(row.admission_applications);
  const applicant = one(application?.admission_applicants);
  const programme = offeringProgrammeLabel(row.admission_program_offerings);
  const handover = one(row.admission_student_handovers);
  const {
    admission_applications: _a,
    admission_program_offerings: _o,
    admission_student_handovers: _h,
    ...rest
  } = row;
  return {
    ...(rest as AdmissionConfirmation),
    application_number:
      application?.application_number ?? rest.snapshot_application_number ?? null,
    applicant_name:
      applicantDisplayName(applicant) || rest.snapshot_applicant_name || null,
    programme_code: programme.code,
    programme_name: programme.name ?? rest.snapshot_programme_name ?? null,
    handover_status: handover?.status ?? null,
    handover_id: handover?.id ?? null,
    student_profile_id: handover?.student_profile_id ?? null,
    handover_completed_at: handover?.completed_at ?? null,
    academic_mapping_summary: academicMappingSummary(handover),
  };
}

const CONFIRMATION_LIST_SELECT = `
  *,
  admission_applications!admission_confirmations_application_id_fkey!inner (
    application_number,
    admission_applicants!admission_applications_applicant_id_fkey!inner (first_name, middle_name, last_name)
  ),
  admission_program_offerings!admission_confirmations_admission_program_offering_id_fkey (
    ${OFFERING_PROGRAMME_SELECT}
  ),
  admission_student_handovers!admission_student_handovers_admission_confirmation_id_fkey (
    id, status, student_profile_id, completed_at,
    academic_batch_id, academic_semester_id, academic_section_id
  )
`;

const CONFIRMATION_UNIVERSITY_UNSET = "NONE";

/** Bounded page size below typical PostgREST max-rows (~1000). */
export const CONFIRMATION_LIST_BATCH_SIZE = 500;

function mapBoundedFetchFailure(error: unknown): never {
  if (error instanceof BoundedPageFetchError) {
    logger.error("Admissions confirmation bounded fetch failed", {
      message: error.message,
      code: error.causeError?.code ?? error.code,
      details: error.causeError?.details ?? null,
      hint: error.causeError?.hint ?? null,
    });
  }
  throw new AppError("INTERNAL_ERROR");
}

export async function getDetailedAdmissionConfirmationReadiness(
  applicationId: string,
): Promise<AdmissionConfirmationDetailedReadiness> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id, status, admission_program_offering_id, campus_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }

  const [
    documentChecklist,
    { data: review },
    assessment,
    interview,
    { data: decision },
    { data: acceptedOffer },
    { data: offering },
    { count: confirmedSeatsCount },
  ] = await Promise.all([
    getApplicationDocumentChecklist(applicationId),
    supabase
      .from("admission_eligibility_reviews")
      .select("status, conditions")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    areRequiredAssessmentsPassed(
      supabase,
      institutionId,
      applicationId,
      application.admission_program_offering_id,
    ),
    getApplicationInterviewReadiness(applicationId),
    supabase
      .from("admission_selection_decisions")
      .select("decision")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_offers")
      .select("id, offer_number, status")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .eq("status", "ACCEPTED")
      .order("accepted_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("admission_program_offerings")
      .select("seat_capacity")
      .eq("id", application.admission_program_offering_id)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_confirmations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", application.admission_program_offering_id)
      .eq("status", "CONFIRMED"),
  ]);

  const applicationReady = application.status === "SUBMITTED";
  const documentsReady = documentChecklist.completeness.state === "COMPLETE";
  const eligibilityStatus =
    (review?.status as AdmissionEligibilityReviewStatus | undefined) ?? null;
  const eligibilityReady =
    eligibilityStatus === "ELIGIBLE" || eligibilityStatus === "CONDITIONALLY_ELIGIBLE";
  const assessmentReady = assessment.ready;
  const interviewReady = interview.allRequiredComplete;
  const selectionDecision =
    (decision?.decision as AdmissionSelectionDecisionStatus | undefined) ?? null;
  const selectionReady = selectionDecision === "SELECTED";
  const offerStatus = (acceptedOffer?.status as AdmissionOfferStatus | undefined) ?? null;
  const offerReady = offerStatus === "ACCEPTED";
  const seatCapacity =
    offering?.seat_capacity == null ? null : Number(offering.seat_capacity);
  const confirmedSeats = confirmedSeatsCount ?? 0;
  const remainingSeats =
    seatCapacity == null ? null : Math.max(0, seatCapacity - confirmedSeats);
  const capacityReady = seatCapacity == null || confirmedSeats < seatCapacity;

  const blockers: string[] = [];
  if (!applicationReady) blockers.push("Application must be submitted.");
  // Documents are optional and non-blocking in the approved admission journey.
  if (!eligibilityReady) {
    blockers.push("Eligibility must be Eligible or Conditionally eligible.");
  }
  if (!assessmentReady) blockers.push("Required assessments must be passed.");
  if (!interviewReady) blockers.push("Required interviews must be complete.");
  if (!selectionReady) blockers.push("Selection decision must be Selected.");
  if (!offerReady) blockers.push("An accepted offer is required.");
  if (!capacityReady) {
    blockers.push(
      seatCapacity == null
        ? "Programme seat capacity is exhausted."
        : `Programme seat capacity (${seatCapacity}) is exhausted.`,
    );
  }

  const ready =
    applicationReady &&
    eligibilityReady &&
    assessmentReady &&
    interviewReady &&
    selectionReady &&
    offerReady &&
    capacityReady;

  return {
    applicationReady,
    documentsReady,
    eligibilityReady,
    assessmentReady,
    interviewReady,
    selectionReady,
    offerReady,
    capacityReady,
    ready,
    applicationStatus: application.status,
    documentsSummary: documentChecklist.completeness.summary,
    eligibilityStatus,
    eligibilityCondition: (review?.conditions as string | null | undefined) ?? null,
    assessmentSummary: assessment.summary,
    interviewSummary: interview.summary,
    selectionDecision,
    offerStatus,
    offerId: acceptedOffer?.id ?? null,
    offerNumber: acceptedOffer?.offer_number ?? null,
    seatCapacity,
    confirmedSeats,
    remainingSeats,
    blockers,
  };
}

export async function confirmAdmission(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsConfirmationManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionConfirmSchema, {
    applicationId: raw.applicationId,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: application, error: applicationError } = await supabase
    .from("admission_applications")
    .select("id, campus_id, awarding_university_id, admission_program_offering_id")
    .eq("id", data.applicationId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (applicationError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  // Destination university must be explicitly assigned before confirmation.
  // Never infer university or campus from the staff actor's operating campus.
  if (!application.awarding_university_id) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Select and confirm the awarding university before confirming admission.",
    );
  }

  let campusId = application.campus_id ? String(application.campus_id) : null;
  if (!campusId) {
    const { data: resolvedCampusId, error: resolveError } = await supabase.rpc(
      "admissions_resolve_destination_campus",
      {
        p_institution_id: ctx.session.user.institution_id,
        p_offering_id: application.admission_program_offering_id,
        p_awarding_university_id: application.awarding_university_id,
      },
    );
    if (resolveError) mapWriteError(resolveError);
    campusId = typeof resolvedCampusId === "string" ? resolvedCampusId : null;
    if (!campusId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Configure a unique academic campus mapping for this programme offering and destination university before confirming admission.",
      );
    }
  }

  const { data: row, error } = await supabase.rpc("confirm_admission", {
    p_application_id: data.applicationId,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  const confirmation = (Array.isArray(row) ? row[0] : row) as AdmissionConfirmation;
  await writeAuditLog({
    institutionId: ctx.session.user.institution_id,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "ADMISSION_CONFIRMED",
    entityType: "ADMISSION_CONFIRMATION",
    entityId: confirmation.id,
    before: { status: "PENDING", application_id: data.applicationId },
    after: {
      status: confirmation.status,
      application_id: confirmation.application_id ?? data.applicationId,
      campus_id: confirmation.campus_id ?? campusId,
      awarding_university_id: application.awarding_university_id,
    },
    metadata: {
      module: "ADMISSIONS",
      campus_id: confirmation.campus_id ?? campusId,
      awarding_university_id: application.awarding_university_id,
      application_id: confirmation.application_id ?? data.applicationId,
    },
  });
  void import("@/server/services/notifications/admissions-events").then(
    ({ flushNotificationsForAggregateBestEffort }) =>
      flushNotificationsForAggregateBestEffort(ctx.session.user.institution_id, confirmation.id),
  );
  return confirmation;
}

export async function cancelAdmissionConfirmation(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsConfirmationManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionConfirmationCancelSchema, {
    id: raw.id,
    reason: raw.reason,
    acknowledgeAcademicImpact: raw.acknowledgeAcademicImpact ?? raw.acknowledge_academic_impact,
    academicImpact: raw.academicImpact ?? raw.academic_impact ?? null,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: beforeRow } = await supabase
    .from("admission_confirmations")
    .select("id, status, application_id, campus_id")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  const { data: row, error } = await supabase.rpc("cancel_admission_confirmation", {
    p_confirmation_id: data.id,
    p_reason: data.reason,
    p_acknowledge_academic_impact: data.acknowledgeAcademicImpact ?? false,
    p_academic_impact: data.academicImpact ?? null,
  });
  if (error) mapWriteError(error);
  const confirmation = (Array.isArray(row) ? row[0] : row) as AdmissionConfirmation;
  await writeAuditLog({
    institutionId: ctx.session.user.institution_id,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "ADMISSION_CONFIRMATION_CANCELLED",
    entityType: "ADMISSION_CONFIRMATION",
    entityId: confirmation.id,
    before: beforeRow
      ? {
          status: beforeRow.status,
          application_id: beforeRow.application_id,
          campus_id: beforeRow.campus_id,
        }
      : { status: "CONFIRMED" },
    after: {
      status: confirmation.status,
      application_id: confirmation.application_id,
      campus_id: beforeRow?.campus_id ?? null,
    },
    reason: data.reason,
    metadata: {
      module: "ADMISSIONS",
      campus_id: beforeRow?.campus_id ?? null,
      application_id: confirmation.application_id,
    },
  });
  return confirmation;
}

export async function getAdmissionCancellationContext(
  confirmationId: string,
): Promise<AdmissionCancellationContext> {
  requireConfigured();
  await requireAdmissionsUser();
  parseOrThrow(admissionConfirmationIdSchema, { id: confirmationId });
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase.rpc("get_admission_cancellation_context", {
    p_confirmation_id: confirmationId,
  });
  if (error) mapWriteError(error);
  const row = (data ?? {}) as Record<string, unknown>;
  if (!row.confirmation_id) {
    throw new AppError("NOT_FOUND", "Confirmation was not found.");
  }

  const enrolmentStatus = row.academic_enrollment_status;
  return {
    confirmationId: String(row.confirmation_id),
    confirmationStatus: row.confirmation_status as AdmissionConfirmationStatus,
    handoverCompleted: row.handover_completed === true,
    handoverId: row.handover_id == null ? null : String(row.handover_id),
    handoverStatus:
      row.handover_status == null
        ? null
        : (row.handover_status as AdmissionStudentHandoverStatus),
    userId: row.user_id == null ? null : String(row.user_id),
    studentProfileId:
      row.student_profile_id == null ? null : String(row.student_profile_id),
    academicEnrollmentId:
      row.academic_enrollment_id == null ? null : String(row.academic_enrollment_id),
    academicEnrollmentStatus:
      enrolmentStatus === "ACTIVE" || enrolmentStatus === "CLOSED"
        ? enrolmentStatus
        : null,
    studentRegisterNumber:
      row.student_register_number == null
        ? null
        : String(row.student_register_number),
    studentFullName:
      row.student_full_name == null ? null : String(row.student_full_name),
  };
}

export async function getAdmissionConfirmation(
  confirmationId: string,
): Promise<{
  confirmation: AdmissionConfirmationListItem;
  events: AdmissionConfirmationEvent[];
  letterHtml: string;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  parseOrThrow(admissionConfirmationIdSchema, { id: confirmationId });

  const { data: row, error } = await supabase
    .from("admission_confirmations")
    .select(CONFIRMATION_LIST_SELECT)
    .eq("id", confirmationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    logger.error("Admissions confirmation detail failed", {
      code: error.code ?? "UNKNOWN",
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!row) {
    throw new AppError("NOT_FOUND", "Confirmation was not found.");
  }

  const confirmation = mapConfirmationRow(row as ConfirmationJoinRow);

  const { data: events, error: eventsError } = await supabase
    .from("admission_confirmation_events")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("confirmation_id", confirmation.id)
    .order("performed_at", { ascending: false });
  if (eventsError) throw new AppError("INTERNAL_ERROR");

  return {
    confirmation,
    events: (events ?? []) as AdmissionConfirmationEvent[],
    letterHtml: confirmation.letter_html?.trim() || "",
  };
}

type ReadyOfferJoinRow = {
  id: string;
  offer_number: string | null;
  application_id: string;
  admission_program_offering_id: string | null;
  accepted_at?: string | null;
  admission_applications?:
    | {
        id: string;
        application_number: string;
        status: string;
        admission_program_offering_id: string;
        awarding_university_id: string | null;
        campus_id?: string | null;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
        admission_program_offerings?: OfferingProgrammeEmbed;
        admission_awarding_universities?: NamedCodeEmbed;
      }
    | {
        id: string;
        application_number: string;
        status: string;
        admission_program_offering_id: string;
        awarding_university_id: string | null;
        campus_id?: string | null;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
        admission_program_offerings?: OfferingProgrammeEmbed;
        admission_awarding_universities?: NamedCodeEmbed;
      }[]
    | null;
};

async function fetchAllInstitutionApplicationIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  table: "admission_selection_decisions" | "admission_confirmations",
  statusColumn: "decision" | "status",
  statusValue: string,
): Promise<Set<string>> {
  type IdRow = { id: string; application_id: string };
  let expectedTotal: number | null = null;
  {
    const countQuery = supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq(statusColumn, statusValue);
    const { count, error } = await countQuery;
    if (error) {
      logger.error("Admissions confirmation support-id count failed", {
        table,
        code: error.code ?? "UNKNOWN",
        message: error.message,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    expectedTotal = typeof count === "number" ? count : null;
  }

  try {
    const rows = await collectBoundedPages<IdRow>(
      async (from, to) => {
        const { data, error } = await supabase
          .from(table)
          .select("id, application_id")
          .eq("institution_id", institutionId)
          .eq(statusColumn, statusValue)
          .order("id", { ascending: true })
          .range(from, to);
        if (error) {
          return {
            rows: [],
            error: {
              code: error.code,
              message: error.message,
              details: error.details,
              hint: error.hint,
            },
          };
        }
        return {
          rows: ((data ?? []) as Array<{ id: string; application_id: string }>).map((row) => ({
            id: String(row.id),
            application_id: String(row.application_id),
          })),
        };
      },
      {
        pageSize: CONFIRMATION_LIST_BATCH_SIZE,
        expectedTotal,
        onError: (error) =>
          logger.error("Admissions confirmation support-id page failed", {
            table,
            code: error.code ?? "UNKNOWN",
            message: error.message,
          }),
      },
    );
    return new Set(rows.map((row) => row.application_id));
  } catch (error) {
    mapBoundedFetchFailure(error);
  }
}

async function listReadyApplications(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  search?: string,
  awardingUniversityId?: string,
): Promise<AdmissionConfirmationListItem[]> {
  const readyOfferSelect = `
      id,
      offer_number,
      application_id,
      admission_program_offering_id,
      accepted_at,
      admission_applications!admission_offers_application_id_fkey!inner (
        id,
        application_number,
        status,
        admission_program_offering_id,
        awarding_university_id,
        campus_id,
        admission_applicants!admission_applications_applicant_id_fkey!inner (first_name, middle_name, last_name),
        admission_program_offerings!admission_applications_admission_program_offering_id_fkey (
          ${OFFERING_PROGRAMME_SELECT}
        ),
        admission_awarding_universities (
          name, code
        )
      )
    `;

  let expectedOfferTotal: number | null = null;
  {
    let countQuery = supabase
      .from("admission_offers")
      .select(
        "id, admission_applications!admission_offers_application_id_fkey!inner(id)",
        { count: "exact", head: true },
      )
      .eq("institution_id", institutionId)
      .eq("status", "ACCEPTED");
    if (awardingUniversityId === CONFIRMATION_UNIVERSITY_UNSET) {
      countQuery = countQuery.is("admission_applications.awarding_university_id", null);
    } else if (awardingUniversityId) {
      countQuery = countQuery.eq(
        "admission_applications.awarding_university_id",
        awardingUniversityId,
      );
    }
    const { count, error } = await countQuery;
    if (error) {
      logger.error("Admissions ready-offer count failed", {
        code: error.code ?? "UNKNOWN",
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    expectedOfferTotal = typeof count === "number" ? count : null;
  }

  let acceptedOffers: ReadyOfferJoinRow[] = [];
  try {
    acceptedOffers = await collectBoundedPages<ReadyOfferJoinRow>(
      async (from, to) => {
        let query = supabase
          .from("admission_offers")
          .select(readyOfferSelect)
          .eq("institution_id", institutionId)
          .eq("status", "ACCEPTED")
          .order("accepted_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
        if (awardingUniversityId === CONFIRMATION_UNIVERSITY_UNSET) {
          query = query.is("admission_applications.awarding_university_id", null);
        } else if (awardingUniversityId) {
          query = query.eq(
            "admission_applications.awarding_university_id",
            awardingUniversityId,
          );
        }
        const { data, error } = await query;
        if (error) {
          return {
            rows: [],
            error: {
              code: error.code,
              message: error.message,
              details: error.details,
              hint: error.hint,
            },
          };
        }
        return { rows: (data ?? []) as ReadyOfferJoinRow[] };
      },
      {
        pageSize: CONFIRMATION_LIST_BATCH_SIZE,
        expectedTotal: expectedOfferTotal,
        onError: (error) =>
          logger.error("Admissions ready-offer page failed", {
            code: error.code ?? "UNKNOWN",
            message: error.message,
            details: error.details,
            hint: error.hint,
          }),
      },
    );
  } catch (error) {
    mapBoundedFetchFailure(error);
  }

  const [selectedIds, confirmedIds] = await Promise.all([
    fetchAllInstitutionApplicationIds(
      supabase,
      institutionId,
      "admission_selection_decisions",
      "decision",
      "SELECTED",
    ),
    fetchAllInstitutionApplicationIds(
      supabase,
      institutionId,
      "admission_confirmations",
      "status",
      "CONFIRMED",
    ),
  ]);

  const seenApplications = new Set<string>();
  const items: AdmissionConfirmationListItem[] = [];

  for (const offer of acceptedOffers) {
    const applicationId = offer.application_id as string;
    if (seenApplications.has(applicationId)) continue;
    seenApplications.add(applicationId);
    if (!selectedIds.has(applicationId) || confirmedIds.has(applicationId)) continue;

    const application = one(offer.admission_applications);
    if (!application || application.status !== "SUBMITTED") continue;

    const applicationUniversityId = application.awarding_university_id ?? null;
    const applicant = one(application.admission_applicants);
    const programme = offeringProgrammeLabel(application.admission_program_offerings);
    const university = one(application.admission_awarding_universities);
    const applicantName = applicantDisplayName(applicant) || "Applicant";
    const programmeName = programme.name ?? "";
    const applicationNumber = application.application_number;
    const universityName = university?.name ?? null;
    const universityCode = university?.code ?? null;

    if (search) {
      const needle = search.toLowerCase();
      const haystack = [
        applicantName,
        applicationNumber,
        programmeName,
        offer.offer_number,
        universityName,
        universityCode,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(needle)) continue;
    }

    items.push({
      id: `ready:${applicationId}`,
      institution_id: institutionId,
      application_id: applicationId,
      applicant_id: "",
      admission_program_offering_id: application.admission_program_offering_id,
      selection_decision_id: "",
      accepted_offer_id: offer.id as string,
      awarding_university_id: applicationUniversityId,
      admission_number: "",
      status: "CONFIRMED",
      confirmed_at: "",
      confirmed_by: "",
      confirmation_remarks: null,
      outstanding_conditions: null,
      cancelled_at: null,
      cancelled_by: null,
      cancellation_reason: null,
      snapshot_applicant_name: applicantName,
      snapshot_application_number: applicationNumber,
      snapshot_programme_name: programmeName,
      snapshot_intake_name: null,
      snapshot_cycle_name: null,
      snapshot_institution_name: null,
      snapshot_offer_number: (offer.offer_number as string) ?? "",
      snapshot_offer_version: 0,
      snapshot_awarding_university_name: universityName,
      snapshot_awarding_university_code: universityCode,
      letter_html: null,
      created_at: "",
      updated_at: "",
      created_by: null,
      updated_by: null,
      applicant_name: applicantName,
      application_number: applicationNumber,
      programme_code: programme.code,
      programme_name: programmeName,
      ready_application: true,
    });
  }

  return items;
}

export async function listAdmissionConfirmations(
  filters: unknown = {},
  drillDown?: { applicationIds: string[] } | null,
): Promise<AdmissionConfirmationListItem[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const data = parseOrThrow(admissionConfirmationListFilterSchema, filters ?? {});
  const supabase = await createAuthenticatedServerClient();
  const applicationIds = drillDown ? [...new Set(drillDown.applicationIds)] : null;
  if (applicationIds && applicationIds.length === 0) return [];

  if (data.status === "READY") {
    const ready = await listReadyApplications(
      supabase,
      institutionId,
      data.search ?? undefined,
      data.awardingUniversityId || undefined,
    );
    if (!applicationIds) return ready;
    const allowed = new Set(applicationIds);
    return ready.filter((item) => allowed.has(item.application_id));
  }

  let expectedTotal: number | null = null;
  {
    let countQuery = supabase
      .from("admission_confirmations")
      .select(CONFIRMATION_LIST_SELECT, { count: "estimated", head: true })
      .eq("institution_id", institutionId);
    if (applicationIds) countQuery = countQuery.in("application_id", applicationIds);
    if (data.status === "CONFIRMED" || data.status === "CANCELLED") {
      countQuery = countQuery.eq("status", data.status);
    }
    if (data.confirmedFrom) countQuery = countQuery.gte("confirmed_at", data.confirmedFrom);
    if (data.confirmedTo) countQuery = countQuery.lte("confirmed_at", data.confirmedTo);
    if (data.awardingUniversityId === CONFIRMATION_UNIVERSITY_UNSET) {
      countQuery = countQuery.is("awarding_university_id", null);
    } else if (data.awardingUniversityId) {
      countQuery = countQuery.eq("awarding_university_id", data.awardingUniversityId);
    }
    const { count, error } = await countQuery;
    if (error) {
      logger.error("Admissions confirmation list count failed", {
        code: error.code ?? "UNKNOWN",
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    expectedTotal = typeof count === "number" ? count : null;
  }

  let rows: ConfirmationJoinRow[] = [];
  try {
    rows = await collectBoundedPages<ConfirmationJoinRow>(
      async (from, to) => {
        let query = supabase
          .from("admission_confirmations")
          .select(CONFIRMATION_LIST_SELECT)
          .eq("institution_id", institutionId)
          .order("confirmed_at", { ascending: false })
          .order("id", { ascending: false });
        if (applicationIds) query = query.in("application_id", applicationIds);
        if (data.status === "CONFIRMED" || data.status === "CANCELLED") {
          query = query.eq("status", data.status);
        }
        if (data.confirmedFrom) query = query.gte("confirmed_at", data.confirmedFrom);
        if (data.confirmedTo) query = query.lte("confirmed_at", data.confirmedTo);
        // Authoritative confirmation university (not live application university).
        if (data.awardingUniversityId === CONFIRMATION_UNIVERSITY_UNSET) {
          query = query.is("awarding_university_id", null);
        } else if (data.awardingUniversityId) {
          query = query.eq("awarding_university_id", data.awardingUniversityId);
        }
        const { data: pageRows, error } = await query.range(from, to);
        if (error) {
          return {
            rows: [],
            error: {
              code: error.code,
              message: error.message,
              details: error.details,
              hint: error.hint,
            },
          };
        }
        return { rows: (pageRows ?? []) as ConfirmationJoinRow[] };
      },
      {
        pageSize: CONFIRMATION_LIST_BATCH_SIZE,
        expectedTotal,
        onError: (error) =>
          logger.error("Admissions confirmation list page failed", {
            code: error.code ?? "UNKNOWN",
            message: error.message,
            details: error.details,
            hint: error.hint,
          }),
      },
    );
  } catch (error) {
    mapBoundedFetchFailure(error);
  }

  let items = rows.map((row) => mapConfirmationRow(row));

  if (data.handoverStatus === "NONE") {
    items = items.filter((item) => !item.handover_status);
  } else if (data.handoverStatus) {
    items = items.filter((item) => item.handover_status === data.handoverStatus);
  }

  if (data.search) {
    const needle = data.search.toLowerCase();
    items = items.filter((item) => {
      const haystack = [
        item.admission_number,
        item.application_number,
        item.applicant_name,
        item.programme_name,
        item.snapshot_applicant_name,
        item.snapshot_application_number,
        item.snapshot_offer_number,
        item.snapshot_awarding_university_name,
        item.snapshot_awarding_university_code,
        item.handover_status,
        item.academic_mapping_summary,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }

  return items;
}

export async function listApplicationConfirmations(
  applicationId: string,
): Promise<AdmissionConfirmation[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_confirmations")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("application_id", applicationId)
    .order("confirmed_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionConfirmation[];
}

export async function getApplicationConfirmationPanel(
  applicationId: string,
): Promise<AdmissionApplicationConfirmationPanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const [readiness, confirmations] = await Promise.all([
    getDetailedAdmissionConfirmationReadiness(applicationId),
    listApplicationConfirmations(applicationId),
  ]);

  const active =
    confirmations.find((row) => row.status === ("CONFIRMED" as AdmissionConfirmationStatus)) ??
    null;
  const confirmation = active ?? confirmations[0] ?? null;

  let events: AdmissionConfirmationEvent[] = [];
  if (confirmation) {
    const { data, error } = await supabase
      .from("admission_confirmation_events")
      .select("*")
      .eq("institution_id", institutionId)
      .eq("confirmation_id", confirmation.id)
      .order("performed_at", { ascending: false });
    if (error) throw new AppError("INTERNAL_ERROR");
    events = (data ?? []) as AdmissionConfirmationEvent[];
  }

  return {
    readiness,
    confirmation,
    events,
    canConfirm: readiness.ready && !active && ctx.canManageConfirmations,
    cancellationContext: confirmation
      ? await getAdmissionCancellationContext(confirmation.id)
      : null,
  };
}

/** Delegates to Phase 9 student-handover service (by application → confirmed admission). */
export async function getStudentHandoverReadiness(
  applicationId: string,
): Promise<AdmissionStudentHandoverReadiness> {
  return getStudentHandoverReadinessForApplication(applicationId);
}
