import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  buildApplicationTimelineItems,
  type ApplicationTimelineItem,
} from "@/lib/admissions/application-timeline";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

/**
 * Derived Application Activity Timeline from authoritative stage tables.
 * Does not invent events for stages that never occurred (e.g. MET when not required).
 */
export async function getApplicationTimeline(
  applicationId: string,
): Promise<ApplicationTimelineItem[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id, created_at, submitted_at, status")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const [
    documentsResult,
    eligibilityReviewResult,
    interviewsResult,
    offersResult,
    confirmationResult,
    handoverResult,
    metAttemptsResult,
    selectionEventsResult,
  ] = await Promise.all([
    supabase
      .from("admission_application_documents")
      .select(
        `id, document_status, submitted_at, verified_at, created_at, rejection_reason, document_type_id,
         admission_document_types!admission_application_documents_document_type_id_fkey ( name )`,
      )
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId),
    supabase
      .from("admission_eligibility_reviews")
      .select("id, status, decision_reason, reviewed_at, created_at, updated_at")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_interviews")
      .select("id")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId),
    supabase
      .from("admission_offers")
      .select("id")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId),
    supabase
      .from("admission_confirmations")
      .select("id")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_student_handovers")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .maybeSingle(),
    supabase
      .from("admission_met_attempts")
      .select(
        `id, status, attempt_number, created_at, started_at, submitted_at, result, percentage, auto_submitted,
         admission_met_tests!admission_met_attempts_met_test_id_fkey ( title )`,
      )
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .order("created_at", { ascending: false }),
    supabase
      .from("admission_selection_events")
      .select("id, event_type, to_decision, reason, remarks, performed_at")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
          .order("performed_at", { ascending: false }),
    supabase
      .from("admission_r1_decision_events")
      .select("id, event_type, basis, reason, evidence_result, evidence_score, performed_at")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .order("performed_at", { ascending: false }),
  ]);

  const documentRows = documentsResult.data ?? [];
  const documentIds = documentRows.map((row) => row.id as string);
  const documentNameById = new Map<string, string>();
  for (const row of documentRows) {
    const type = Array.isArray(row.admission_document_types)
      ? row.admission_document_types[0]
      : row.admission_document_types;
    documentNameById.set(row.id as string, (type as { name?: string } | null)?.name ?? "Document");
  }
  const documents = documentRows.map((row) => ({
    id: row.id as string,
    document_status: String(row.document_status ?? "UPLOADED"),
    document_type_name: documentNameById.get(row.id as string) ?? null,
    submitted_at: (row.submitted_at as string | null) ?? null,
    verified_at: (row.verified_at as string | null) ?? null,
    created_at: String(row.created_at),
    rejection_reason: (row.rejection_reason as string | null) ?? null,
  }));
  const interviewIds = (interviewsResult.data ?? []).map((row) => row.id as string);
  const offerIds = (offersResult.data ?? []).map((row) => row.id as string);
  const eligibilityReviewRow = eligibilityReviewResult.data;
  const eligibilityReviewId = eligibilityReviewRow?.id as string | undefined;
  const confirmationId = confirmationResult.data?.id as string | undefined;
  const handoverId = handoverResult.data?.id as string | undefined;

  const [
    documentEventsResult,
    eligibilityEventsResult,
    interviewEventsResult,
    offerEventsResult,
    confirmationEventsResult,
    handoverEventsResult,
    r1EventsResult,
  ] = await Promise.all([
    documentIds.length > 0
      ? supabase
          .from("admission_document_verification_events")
          .select(
            "id, application_document_id, to_status, from_status, reason, remarks, performed_at, performed_by",
          )
          .eq("institution_id", institutionId)
          .in("application_document_id", documentIds)
          .order("performed_at", { ascending: false })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    eligibilityReviewId
      ? supabase
          .from("admission_eligibility_events")
          .select("id, to_status, reason, remarks, performed_at")
          .eq("institution_id", institutionId)
          .eq("eligibility_review_id", eligibilityReviewId)
          .order("performed_at", { ascending: false })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    interviewIds.length > 0
      ? supabase
          .from("admission_interview_events")
          .select("id, interview_id, event_type, to_status, reason, remarks, performed_at")
          .eq("institution_id", institutionId)
          .in("interview_id", interviewIds)
          .order("performed_at", { ascending: false })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    offerIds.length > 0
      ? supabase
          .from("admission_offer_events")
          .select("id, offer_id, event_type, to_status, reason, remarks, performed_at")
          .eq("institution_id", institutionId)
          .in("offer_id", offerIds)
          .order("performed_at", { ascending: false })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    confirmationId
      ? supabase
          .from("admission_confirmation_events")
          .select("id, event_type, reason, remarks, performed_at")
          .eq("institution_id", institutionId)
          .eq("confirmation_id", confirmationId)
          .order("performed_at", { ascending: false })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    handoverId
      ? supabase
          .from("admission_student_handover_events")
          .select("id, event_type, reason, remarks, performed_at")
          .eq("institution_id", institutionId)
          .eq("handover_id", handoverId)
          .order("performed_at", { ascending: false })
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    supabase
      .from("admission_r1_decision_events")
      .select("id, event_type, basis, reason, evidence_result, evidence_score, performed_at")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .order("performed_at", { ascending: false }),
  ]);

  const documentEvents = (documentEventsResult.data ?? []).map((row) => ({
    id: String(row.id),
    application_document_id: String(row.application_document_id),
    to_status: String(row.to_status),
    from_status: (row.from_status as string | null) ?? null,
    reason: (row.reason as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    performed_at: String(row.performed_at),
    performed_by_name: null as string | null,
    document_type_name: documentNameById.get(String(row.application_document_id)) ?? null,
  }));

  const metAttempts = (metAttemptsResult.data ?? []).map((row) => {
    const test = Array.isArray(row.admission_met_tests)
      ? row.admission_met_tests[0]
      : row.admission_met_tests;
    return {
      id: String(row.id),
      status: String(row.status),
      test_title: (test as { title?: string } | null)?.title ?? null,
      attempt_number: Number(row.attempt_number ?? 1),
      created_at: String(row.created_at),
      started_at: (row.started_at as string | null) ?? null,
      submitted_at: (row.submitted_at as string | null) ?? null,
      result: (row.result as string | null) ?? null,
      percentage: row.percentage == null ? null : Number(row.percentage),
      auto_submitted: Boolean(row.auto_submitted),
    };
  });

  return buildApplicationTimelineItems({
    application: {
      id: application.id as string,
      created_at: application.created_at as string,
      submitted_at: (application.submitted_at as string | null) ?? null,
      status: application.status as string,
    },
    documents,
    documentEvents,
    eligibilityReview: eligibilityReviewRow
      ? {
          id: String(eligibilityReviewRow.id),
          status: String(eligibilityReviewRow.status),
          decision_reason: (eligibilityReviewRow.decision_reason as string | null) ?? null,
          reviewed_at: (eligibilityReviewRow.reviewed_at as string | null) ?? null,
          created_at: String(eligibilityReviewRow.created_at),
          updated_at: (eligibilityReviewRow.updated_at as string | null) ?? null,
        }
      : null,
    eligibilityEvents: (eligibilityEventsResult.data ?? []).map((row) => ({
      id: String(row.id),
      to_status: String(row.to_status),
      reason: (row.reason as string | null) ?? null,
      remarks: (row.remarks as string | null) ?? null,
      performed_at: String(row.performed_at),
    })),
    metAttempts,
    r1Events: r1EventsResult.error
      ? []
      : (r1EventsResult.data ?? []).map((row) => ({
          id: String(row.id),
          event_type: String(row.event_type),
          basis: (row.basis as string | null) ?? null,
          reason: (row.reason as string | null) ?? null,
          evidence_result: (row.evidence_result as string | null) ?? null,
          evidence_score: row.evidence_score == null ? null : Number(row.evidence_score),
          performed_at: String(row.performed_at),
        })),
    interviewEvents: (interviewEventsResult.data ?? []).map((row) => ({
      id: String(row.id),
      interview_id: String(row.interview_id),
      event_type: String(row.event_type),
      to_status: (row.to_status as string | null) ?? null,
      reason: (row.reason as string | null) ?? null,
      remarks: (row.remarks as string | null) ?? null,
      performed_at: String(row.performed_at),
    })),
    selectionEvents: (selectionEventsResult.data ?? []).map((row) => ({
      id: String(row.id),
      event_type: String(row.event_type),
      to_decision: (row.to_decision as string | null) ?? null,
      reason: (row.reason as string | null) ?? null,
      remarks: (row.remarks as string | null) ?? null,
      performed_at: String(row.performed_at),
    })),
    offerEvents: (offerEventsResult.data ?? []).map((row) => ({
      id: String(row.id),
      offer_id: String(row.offer_id),
      event_type: String(row.event_type),
      to_status: (row.to_status as string | null) ?? null,
      reason: (row.reason as string | null) ?? null,
      remarks: (row.remarks as string | null) ?? null,
      performed_at: String(row.performed_at),
    })),
    confirmationEvents: (confirmationEventsResult.data ?? []).map((row) => ({
      id: String(row.id),
      event_type: String(row.event_type),
      reason: (row.reason as string | null) ?? null,
      remarks: (row.remarks as string | null) ?? null,
      performed_at: String(row.performed_at),
    })),
    handoverEvents: (handoverEventsResult.data ?? []).map((row) => ({
      id: String(row.id),
      event_type: String(row.event_type),
      reason: (row.reason as string | null) ?? null,
      remarks: (row.remarks as string | null) ?? null,
      performed_at: String(row.performed_at),
    })),
  });
}
