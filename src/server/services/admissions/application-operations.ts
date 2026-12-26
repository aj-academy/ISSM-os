import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export type ApplicationsCommandMetrics = {
  /** DRAFT applications (in-progress / new). */
  draftCount: number;
  /** SUBMITTED in the last 7 days. */
  submittedCount: number;
  pendingDocuments: number;
  pendingEligibility: number;
  pendingAssessments: number;
  pendingInterviews: number;
  pendingOffers: number;
  confirmedCount: number;
};

/**
 * Lightweight counts for the Applications command workspace.
 * Journey-derived pending stages use cheap head-count queries on stage tables.
 */
export async function getApplicationsCommandMetrics(
  institutionId: string,
): Promise<ApplicationsCommandMetrics> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  resolveInstitutionId(ctx.session.user.institution_id, institutionId);
  const scopedInstitutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    { count: draftCount },
    { count: submittedCount },
    { count: pendingDocuments },
    { count: pendingEligibility },
    { count: pendingAssessments },
    { count: pendingInterviews },
    { count: pendingOffers },
    { count: confirmedCount },
  ] = await Promise.all([
    supabase
      .from("admission_applications")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .eq("status", "DRAFT"),
    supabase
      .from("admission_applications")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .eq("status", "SUBMITTED")
      .gte("submitted_at", weekAgo),
    supabase
      .from("admission_application_documents")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .eq("is_current", true)
      .in("document_status", ["UPLOADED", "UNDER_REVIEW"]),
    supabase
      .from("admission_eligibility_reviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .in("status", ["PENDING", "IN_REVIEW", "PENDING_INFORMATION"]),
    supabase
      .from("admission_assessment_attempts")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .in("attempt_status", ["SCHEDULED", "IN_PROGRESS"]),
    supabase
      .from("admission_interviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .in("status", ["SCHEDULED", "IN_PROGRESS"]),
    supabase
      .from("admission_offers")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .in("status", ["DRAFT", "ISSUED"]),
    supabase
      .from("admission_confirmations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", scopedInstitutionId)
      .eq("status", "CONFIRMED"),
  ]);

  return {
    draftCount: draftCount ?? 0,
    submittedCount: submittedCount ?? 0,
    pendingDocuments: pendingDocuments ?? 0,
    pendingEligibility: pendingEligibility ?? 0,
    pendingAssessments: pendingAssessments ?? 0,
    pendingInterviews: pendingInterviews ?? 0,
    pendingOffers: pendingOffers ?? 0,
    confirmedCount: confirmedCount ?? 0,
  };
}
