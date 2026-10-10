import "server-only";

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
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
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
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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

type ConfirmationJoinRow = AdmissionConfirmation & {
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
  admission_student_handovers?:
    | {
        id: string;
        status: AdmissionStudentHandoverStatus;
        student_profile_id: string | null;
      }
    | {
        id: string;
        status: AdmissionStudentHandoverStatus;
        student_profile_id: string | null;
      }[]
    | null;
};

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
    id, status, student_profile_id
  )
`;

export async function getDetailedAdmissionConfirmationReadiness(
  applicationId: string,
): Promise<AdmissionConfirmationDetailedReadiness> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id, status, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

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
  if (!documentsReady) blockers.push("Required documents are not complete.");
  if (!eligibilityReady) {
    blockers.push("Eligibility must be ELIGIBLE or CONDITIONALLY_ELIGIBLE.");
  }
  if (!assessmentReady) blockers.push("Required assessments must be passed.");
  if (!interviewReady) blockers.push("Required interviews must be complete.");
  if (!selectionReady) blockers.push("Selection decision must be SELECTED.");
  if (!offerReady) blockers.push("An ACCEPTED offer is required.");
  if (!capacityReady) {
    blockers.push(
      seatCapacity == null
        ? "Programme seat capacity is exhausted."
        : `Programme seat capacity (${seatCapacity}) is exhausted.`,
    );
  }

  const ready =
    applicationReady &&
    documentsReady &&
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
  const { data: row, error } = await supabase.rpc("confirm_admission", {
    p_application_id: data.applicationId,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionConfirmation;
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
  const { data: row, error } = await supabase.rpc("cancel_admission_confirmation", {
    p_confirmation_id: data.id,
    p_reason: data.reason,
    p_acknowledge_academic_impact: data.acknowledgeAcademicImpact ?? false,
    p_academic_impact: data.academicImpact ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionConfirmation;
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
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!row) throw new AppError("NOT_FOUND", "Confirmation was not found.");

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

async function listReadyApplications(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  search?: string,
): Promise<AdmissionConfirmationListItem[]> {
  const { data: acceptedOffers, error } = await supabase
    .from("admission_offers")
    .select(
      `
      id,
      offer_number,
      application_id,
      admission_program_offering_id,
      admission_applications!admission_offers_application_id_fkey!inner (
        id,
        application_number,
        status,
        admission_program_offering_id,
        admission_applicants!admission_applications_applicant_id_fkey!inner (first_name, middle_name, last_name),
        admission_program_offerings!admission_applications_admission_program_offering_id_fkey (
          ${OFFERING_PROGRAMME_SELECT}
        )
      )
    `,
    )
    .eq("institution_id", institutionId)
    .eq("status", "ACCEPTED")
    .order("accepted_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");

  const { data: decisions } = await supabase
    .from("admission_selection_decisions")
    .select("application_id, decision")
    .eq("institution_id", institutionId)
    .eq("decision", "SELECTED");
  const selectedIds = new Set((decisions ?? []).map((row) => row.application_id as string));

  const { data: confirmed } = await supabase
    .from("admission_confirmations")
    .select("application_id")
    .eq("institution_id", institutionId)
    .eq("status", "CONFIRMED");
  const confirmedIds = new Set((confirmed ?? []).map((row) => row.application_id as string));

  const seenApplications = new Set<string>();
  const items: AdmissionConfirmationListItem[] = [];

  for (const offer of acceptedOffers ?? []) {
    const applicationId = offer.application_id as string;
    if (seenApplications.has(applicationId)) continue;
    seenApplications.add(applicationId);
    if (!selectedIds.has(applicationId) || confirmedIds.has(applicationId)) continue;

    const application = one(
      offer.admission_applications as
        | {
            id: string;
            application_number: string;
            status: string;
            admission_program_offering_id: string;
            admission_applicants?:
              | { first_name: string; middle_name: string | null; last_name: string }
              | { first_name: string; middle_name: string | null; last_name: string }[]
              | null;
            admission_program_offerings?: OfferingProgrammeEmbed;
          }
        | {
            id: string;
            application_number: string;
            status: string;
            admission_program_offering_id: string;
            admission_applicants?:
              | { first_name: string; middle_name: string | null; last_name: string }
              | { first_name: string; middle_name: string | null; last_name: string }[]
              | null;
            admission_program_offerings?: OfferingProgrammeEmbed;
          }[]
        | null,
    );
    if (!application || application.status !== "SUBMITTED") continue;

    const applicant = one(application.admission_applicants);
    const programme = offeringProgrammeLabel(application.admission_program_offerings);
    const applicantName = applicantDisplayName(applicant) || "Applicant";
    const programmeName = programme.name ?? "";
    const applicationNumber = application.application_number;

    if (search) {
      const needle = search.toLowerCase();
      const haystack = [applicantName, applicationNumber, programmeName, offer.offer_number]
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
      awarding_university_id: null,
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
      snapshot_awarding_university_name: null,
      snapshot_awarding_university_code: null,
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
): Promise<AdmissionConfirmationListItem[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const data = parseOrThrow(admissionConfirmationListFilterSchema, filters ?? {});
  const supabase = await createAuthenticatedServerClient();

  if (data.status === "READY") {
    return listReadyApplications(supabase, institutionId, data.search ?? undefined);
  }

  let query = supabase
    .from("admission_confirmations")
    .select(CONFIRMATION_LIST_SELECT)
    .eq("institution_id", institutionId)
    .order("confirmed_at", { ascending: false });

  if (data.status === "CONFIRMED" || data.status === "CANCELLED") {
    query = query.eq("status", data.status);
  }

  const { data: rows, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  let items = (rows ?? []).map((row) => mapConfirmationRow(row as ConfirmationJoinRow));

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
        item.handover_status,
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
