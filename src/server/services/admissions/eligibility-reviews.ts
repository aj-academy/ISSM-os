import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionEligibilityFinalizeSchema,
  admissionEligibilityRuleResultUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsEligibilityReviewer,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import type {
  AdmissionEligibilityCriteria,
  AdmissionEligibilityEvent,
  AdmissionEligibilityReview,
  AdmissionEligibilityReviewDetail,
  AdmissionEligibilityRule,
  AdmissionEligibilityRuleResult,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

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
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Eligibility review was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions eligibility review mutation failed", {
    code: error?.code ?? "UNKNOWN",
  });
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_ELIGIBILITY_REVIEW",
    entityId,
    before,
    after,
  });
}

export async function getEligibilityReview(
  applicationId: string,
): Promise<AdmissionEligibilityReviewDetail> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id, institution_id, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const [
    { data: review },
    { data: rules },
    documentChecklist,
  ] = await Promise.all([
    supabase
      .from("admission_eligibility_reviews")
      .select("*")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .maybeSingle(),
    supabase
      .from("admission_eligibility_rules")
      .select("*")
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", application.admission_program_offering_id)
      .eq("status", "ACTIVE")
      .order("display_order")
      .order("created_at"),
    getApplicationDocumentChecklist(applicationId),
  ]);

  let results: AdmissionEligibilityRuleResult[] = [];
  let events: AdmissionEligibilityEvent[] = [];
  if (review) {
    const [{ data: resultRows }, { data: eventRows }] = await Promise.all([
      supabase
        .from("admission_eligibility_rule_results")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("eligibility_review_id", review.id),
      supabase
        .from("admission_eligibility_events")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("eligibility_review_id", review.id)
        .order("performed_at", { ascending: false }),
    ]);
    const ruleMap = new Map(
      (rules ?? []).map((rule) => [rule.id, rule as AdmissionEligibilityRule]),
    );
    results = (resultRows ?? []).map((row) => {
      const rule = ruleMap.get(row.eligibility_rule_id);
      return {
        ...(row as AdmissionEligibilityRuleResult),
        rule_code: rule?.code,
        rule_name: rule?.name,
        rule_category: rule?.category,
        is_mandatory: rule?.is_mandatory,
      };
    });
    events = (eventRows ?? []) as AdmissionEligibilityEvent[];
  }

  return {
    review: (review as AdmissionEligibilityReview | null) ?? null,
    rules: (rules ?? []).map((row) => ({
      ...(row as AdmissionEligibilityRule),
      criteria: (row.criteria as AdmissionEligibilityCriteria) ?? {},
    })),
    results,
    events,
    documentCompleteness: documentChecklist.completeness,
  };
}

export async function startEligibilityReview(
  applicationId: string,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsEligibilityReviewer();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const supabase = await createAuthenticatedServerClient();

  const { data: application } = await supabase
    .from("admission_applications")
    .select("id, admission_program_offering_id, status")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
  if (application.status === "DRAFT" || application.status === "CANCELLED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Eligibility review can only start for submitted applications.",
    );
  }

  const { data: existing } = await supabase
    .from("admission_eligibility_reviews")
    .select("*")
    .eq("application_id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (existing) {
    if (existing.status === "PENDING" || existing.status === "PENDING_INFORMATION") {
      const { data: row, error } = await supabase.rpc("transition_admission_eligibility_review", {
        p_review_id: existing.id,
        p_to_status: "IN_REVIEW",
        p_decision_reason: null,
        p_conditions: null,
        p_remarks: null,
      });
      if (error) mapWriteError(error);
      return (Array.isArray(row) ? row[0] : row) as AdmissionEligibilityReview;
    }
    if (existing.status === "IN_REVIEW") {
      return existing as AdmissionEligibilityReview;
    }
    throw new AppError(
      "VALIDATION_ERROR",
      "Eligibility review already exists. Use reopen to continue.",
    );
  }

  const { data: rules } = await supabase
    .from("admission_eligibility_rules")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", application.admission_program_offering_id)
    .eq("status", "ACTIVE");

  const { data: review, error: insertError } = await supabase
    .from("admission_eligibility_reviews")
    .insert({
      institution_id: institutionId,
      application_id: applicationId,
      status: "PENDING",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (insertError) mapWriteError(insertError);

  if ((rules ?? []).length > 0) {
    const { error: resultsError } = await supabase
      .from("admission_eligibility_rule_results")
      .insert(
        (rules ?? []).map((rule) => ({
          institution_id: institutionId,
          eligibility_review_id: review!.id,
          eligibility_rule_id: rule.id,
          result_status: "PENDING",
        })),
      );
    if (resultsError) mapWriteError(resultsError);
  }

  const { data: row, error } = await supabase.rpc("transition_admission_eligibility_review", {
    p_review_id: review!.id,
    p_to_status: "IN_REVIEW",
    p_decision_reason: null,
    p_conditions: null,
    p_remarks: null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionEligibilityReview;
}

export async function updateEligibilityRuleResult(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsEligibilityReviewer();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionEligibilityRuleResultUpdateSchema, {
    id: raw.id,
    resultStatus: raw.resultStatus,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_eligibility_rule_results")
    .select("*, admission_eligibility_reviews!inner(status)")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Eligibility rule result was not found.");
  const review = Array.isArray(before.admission_eligibility_reviews)
    ? before.admission_eligibility_reviews[0]
    : before.admission_eligibility_reviews;
  if (!review || review.status !== "IN_REVIEW") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Rule results can only be updated while the review is in progress.",
    );
  }

  const { data: row, error } = await supabase
    .from("admission_eligibility_rule_results")
    .update({
      result_status: data.resultStatus,
      remarks: data.remarks,
      reviewed_by: ctx.session.user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);
  await audit(
    ctx.session,
    "ELIGIBILITY_RULE_RESULT_UPDATED",
    row!.id,
    { id: before.id, result_status: before.result_status },
    { id: row!.id, result_status: row!.result_status },
  );
  return row as AdmissionEligibilityRuleResult;
}

export async function finalizeEligibilityReview(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsEligibilityReviewer();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionEligibilityFinalizeSchema, {
    id: raw.id,
    toStatus: raw.toStatus,
    decisionReason: raw.decisionReason,
    conditions: raw.conditions,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("transition_admission_eligibility_review", {
    p_review_id: data.id,
    p_to_status: data.toStatus,
    p_decision_reason: data.decisionReason ?? null,
    p_conditions: data.conditions ?? null,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionEligibilityReview;
}

export async function reopenEligibilityReview(
  reviewId: string,
  clientInstitutionId: string,
) {
  return finalizeEligibilityReview(
    { id: reviewId, toStatus: "IN_REVIEW" },
    clientInstitutionId,
  );
}
