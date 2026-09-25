import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionSelectionDecisionSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsSelectionManager,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplicationInterviewReadiness } from "@/server/services/admissions/interviews";
import type {
  AdmissionApplicationSelectionPanel,
  AdmissionEligibilityReviewStatus,
  AdmissionSelectionDecision,
  AdmissionSelectionEvent,
  AdmissionSelectionReadiness,
} from "@/types/admissions";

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
    throw new AppError("NOT_FOUND", "Selection decision was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions selection mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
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

export async function getSelectionReadiness(
  applicationId: string,
): Promise<AdmissionSelectionReadiness> {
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

  const [documentChecklist, { data: review }, assessment, interview] = await Promise.all([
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
  ]);

  const applicationReady = application.status === "SUBMITTED";
  const documentsReady = documentChecklist.completeness.state === "COMPLETE";
  const eligibilityStatus =
    (review?.status as AdmissionEligibilityReviewStatus | undefined) ?? null;
  const eligibilityReady =
    eligibilityStatus === "ELIGIBLE" || eligibilityStatus === "CONDITIONALLY_ELIGIBLE";
  const assessmentReady = assessment.ready;
  const interviewReady = interview.allRequiredComplete;

  const blockers: string[] = [];
  if (!applicationReady) blockers.push("Application must be submitted.");
  if (!documentsReady) blockers.push("Required documents are not complete.");
  if (!eligibilityReady) blockers.push("Eligibility must be ELIGIBLE or CONDITIONALLY_ELIGIBLE.");
  if (!assessmentReady) blockers.push("Required assessments must be passed.");
  if (!interviewReady) blockers.push("Required interviews must be complete.");

  const ready =
    applicationReady &&
    documentsReady &&
    eligibilityReady &&
    assessmentReady &&
    interviewReady;

  return {
    applicationReady,
    documentsReady,
    eligibilityReady,
    assessmentReady,
    interviewReady,
    ready,
    applicationStatus: application.status,
    documentsSummary: documentChecklist.completeness.summary,
    eligibilityStatus,
    eligibilityCondition: (review?.conditions as string | null | undefined) ?? null,
    assessmentSummary: assessment.summary,
    interviewSummary: interview.summary,
    interviewRecommendation: interview.latestRecommendation,
    blockers,
  };
}

export async function getSelectionDecision(
  applicationId: string,
): Promise<AdmissionSelectionDecision | null> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_selection_decisions")
    .select("*")
    .eq("application_id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as AdmissionSelectionDecision | null) ?? null;
}

export async function ensurePendingDecision(
  applicationId: string,
): Promise<AdmissionSelectionDecision> {
  requireConfigured();
  const ctx = await requireAdmissionsSelectionManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const existing = await getSelectionDecision(applicationId);
  if (existing) return existing;

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const { data, error } = await supabase
    .from("admission_selection_decisions")
    .insert({
      institution_id: institutionId,
      application_id: applicationId,
      decision: "PENDING",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      const again = await getSelectionDecision(applicationId);
      if (again) return again;
    }
    mapWriteError(error);
  }
  return data as AdmissionSelectionDecision;
}

export async function makeSelectionDecision(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSelectionManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionSelectionDecisionSchema, {
    applicationId: raw.applicationId,
    decision: raw.decision,
    decisionReason: raw.decisionReason,
    remarks: raw.remarks,
  });

  if (data.decision === "SELECTED") {
    const readiness = await getSelectionReadiness(data.applicationId);
    if (!readiness.ready) {
      throw new AppError(
        "VALIDATION_ERROR",
        readiness.blockers[0] ?? "Application is not ready for selection.",
      );
    }
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("make_admission_selection_decision", {
    p_application_id: data.applicationId,
    p_decision: data.decision,
    p_decision_reason: data.decisionReason ?? null,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionSelectionDecision;
}

export async function listSelectionEvents(
  applicationId: string,
): Promise<AdmissionSelectionEvent[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_selection_events")
    .select("*")
    .eq("application_id", applicationId)
    .eq("institution_id", institutionId)
    .order("performed_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionSelectionEvent[];
}

export async function getApplicationSelectionPanel(
  applicationId: string,
): Promise<AdmissionApplicationSelectionPanel> {
  requireConfigured();
  await requireAdmissionsUser();

  const [readiness, decision, events] = await Promise.all([
    getSelectionReadiness(applicationId),
    getSelectionDecision(applicationId),
    listSelectionEvents(applicationId),
  ]);

  return {
    readiness,
    decision,
    events,
    interviewRecommendation: readiness.interviewRecommendation,
  };
}
