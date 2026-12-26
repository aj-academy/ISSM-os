import "server-only";

import { canWaiveAdmissionR1, assertCanWaiveAdmissionR1 } from "@/lib/admissions/access";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  buildR1CompleteDraft,
  buildR1WaiverDraft,
  evaluateR1Progression,
  r1CompleteSchema,
  r1WaiveSchema,
  type R1DecisionBasis,
  type R1DecisionValue,
  type R1LegacyAttemptInput,
  type R1MetAttemptInput,
} from "@/lib/admissions/r1-progression";
import { zodFieldErrors } from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  assertCanEvaluateAdmissionsAssessments,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplicationAssessmentPanel } from "@/server/services/admissions/assessment-attempts";
import { getEligibilityReview } from "@/server/services/admissions/eligibility-reviews";
import type { RoleCode } from "@/types/roles";

export type AdmissionR1Decision = {
  id: string;
  applicationId: string;
  decision: R1DecisionValue;
  basis: R1DecisionBasis;
  reason: string | null;
  metAttemptId: string | null;
  assessmentAttemptId: string | null;
  evidenceScore: number | null;
  evidenceMaxScore: number | null;
  evidencePercentage: number | null;
  evidenceResult: string | null;
  evidenceSubmittedAt: string | null;
  decidedAt: string;
};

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
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "R1 has already been decided for this application.");
  }
  if (error?.code === "42P01") {
    throw new AppError(
      "VALIDATION_ERROR",
      "R1 progression is not available yet. Contact your administrator.",
    );
  }
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have permission to decide R1.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*ADMISSIONS_VALIDATION:\s*/i, "") ||
        "R1 could not be updated from the recorded attempts.",
    );
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapDecision(row: Record<string, unknown>): AdmissionR1Decision {
  const decision = String(row.decision);
  const basis = String(row.basis);
  if (decision !== "COMPLETED" && decision !== "NOT_REQUIRED") {
    throw new AppError("INTERNAL_ERROR");
  }
  if (
    basis !== "MET_PASS" &&
    basis !== "LEGACY_ASSESSMENT_PASS" &&
    basis !== "ADMIN_WAIVER"
  ) {
    throw new AppError("INTERNAL_ERROR");
  }
  return {
    id: String(row.id),
    applicationId: String(row.application_id),
    decision,
    basis,
    reason: (row.reason as string | null) ?? null,
    metAttemptId: (row.met_attempt_id as string | null) ?? null,
    assessmentAttemptId: (row.assessment_attempt_id as string | null) ?? null,
    evidenceScore: row.evidence_score == null ? null : Number(row.evidence_score),
    evidenceMaxScore: row.evidence_max_score == null ? null : Number(row.evidence_max_score),
    evidencePercentage:
      row.evidence_percentage == null ? null : Number(row.evidence_percentage),
    evidenceResult: (row.evidence_result as string | null) ?? null,
    evidenceSubmittedAt: (row.evidence_submitted_at as string | null) ?? null,
    decidedAt: String(row.decided_at),
  };
}

export async function getApplicationR1JourneySignals(applicationId: string): Promise<{
  metAttempts: R1MetAttemptInput[];
  decision: R1DecisionValue | null;
}> {
  const decision = await getApplicationR1Decision(applicationId);
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
    return { metAttempts: [], decision: decision?.decision ?? null };
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_met_attempts")
    .select("id, status, result, score, max_score, percentage, submitted_at, met_test_id")
    .eq("institution_id", institutionId)
    .eq("application_id", applicationId);
  if (error) return { metAttempts: [], decision: decision?.decision ?? null };
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const testIds = [...new Set(rows.map((row) => String(row.met_test_id)))];
  const passMarks = new Map<string, number>();
  if (testIds.length > 0) {
    const { data: tests } = await supabase
      .from("admission_met_tests")
      .select("id, pass_mark")
      .eq("institution_id", institutionId)
      .in("id", testIds);
    for (const test of tests ?? []) {
      if (test.pass_mark != null) passMarks.set(String(test.id), Number(test.pass_mark));
    }
  }
  return {
    decision: decision?.decision ?? null,
    metAttempts: rows.map((row) => ({
      id: String(row.id),
      status: String(row.status),
      result: row.result === "PASS" || row.result === "FAIL" ? row.result : null,
      score: row.score == null ? null : Number(row.score),
      maxScore: row.max_score == null ? null : Number(row.max_score),
      percentage: row.percentage == null ? null : Number(row.percentage),
      submittedAt: (row.submitted_at as string | null) ?? null,
      passMark: passMarks.get(String(row.met_test_id)) ?? null,
    })),
  };
}

export async function getApplicationR1Decision(
  applicationId: string,
): Promise<AdmissionR1Decision | null> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  if (!/^[0-9a-f-]{36}$/i.test(applicationId)) return null;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_r1_decisions")
    .select(
      "id, application_id, decision, basis, reason, met_attempt_id, assessment_attempt_id, evidence_score, evidence_max_score, evidence_percentage, evidence_result, evidence_submitted_at, decided_at",
    )
    .eq("institution_id", institutionId)
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return null;
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) return null;
  return mapDecision(data as Record<string, unknown>);
}

async function loadContext(applicationId: string, institutionId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id, status, institution_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application || application.institution_id !== institutionId) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }

  const [documents, eligibility, assessment, attemptsResult, decision] = await Promise.all([
    getApplicationDocumentChecklist(applicationId),
    getEligibilityReview(applicationId),
    getApplicationAssessmentPanel(applicationId),
    supabase
      .from("admission_met_attempts")
      .select("id, status, result, score, max_score, percentage, submitted_at, met_test_id")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId),
    supabase
      .from("admission_r1_decisions")
      .select(
        "id, application_id, decision, basis, reason, met_attempt_id, assessment_attempt_id, evidence_score, evidence_max_score, evidence_percentage, evidence_result, evidence_submitted_at, decided_at",
      )
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .maybeSingle(),
  ]);

  if (attemptsResult.error) mapWriteError(attemptsResult.error);
  if (decision.error) mapWriteError(decision.error);

  const attemptRows = (attemptsResult.data ?? []) as Array<Record<string, unknown>>;
  const testIds = [...new Set(attemptRows.map((row) => String(row.met_test_id)))];
  const passMarks = new Map<string, number>();
  if (testIds.length > 0) {
    const { data: tests, error: testError } = await supabase
      .from("admission_met_tests")
      .select("id, pass_mark")
      .eq("institution_id", institutionId)
      .in("id", testIds);
    if (testError) throw new AppError("INTERNAL_ERROR");
    for (const test of tests ?? []) {
      if (test.pass_mark != null) passMarks.set(String(test.id), Number(test.pass_mark));
    }
  }

  const metAttempts: R1MetAttemptInput[] = attemptRows.map((row) => ({
    id: String(row.id),
    status: String(row.status),
    result: row.result === "PASS" || row.result === "FAIL" ? row.result : null,
    score: row.score == null ? null : Number(row.score),
    maxScore: row.max_score == null ? null : Number(row.max_score),
    percentage: row.percentage == null ? null : Number(row.percentage),
    submittedAt: (row.submitted_at as string | null) ?? null,
    passMark: passMarks.get(String(row.met_test_id)) ?? null,
  }));

  const requiredAssessmentIds = assessment.mappings
    .filter((mapping) => mapping.requirement_level === "REQUIRED" && mapping.status === "ACTIVE")
    .map((mapping) => mapping.id);
  const legacyAttempts: R1LegacyAttemptInput[] = assessment.attempts.map((attempt) => ({
    id: attempt.id,
    programAssessmentId: attempt.program_assessment_id,
    attemptNumber: attempt.attempt_number,
    attemptStatus: attempt.attempt_status,
    result: attempt.result,
    score: attempt.score,
    evaluatedAt: attempt.evaluated_at,
    passMarks: attempt.pass_marks,
  }));

  const existing = decision.data
    ? mapDecision(decision.data as Record<string, unknown>)
    : null;

  const evaluation = evaluateR1Progression({
    applicationStatus: String(application.status),
    documentsComplete: documents.completeness.state === "COMPLETE",
    eligibilityStatus: eligibility.review?.status ?? null,
    requiredAssessmentIds,
    legacyAttempts,
    metAttempts,
    decision: existing?.decision ?? null,
  });

  return { supabase, existing, evaluation };
}

async function insertDecision(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  applicationId: string,
  draft: {
    decision: R1DecisionValue;
    basis: R1DecisionBasis;
    reason: string | null;
    metAttemptId: string | null;
    assessmentAttemptId: string | null;
  },
) {
  const { data, error } = await supabase
    .from("admission_r1_decisions")
    .insert({
      institution_id: institutionId,
      application_id: applicationId,
      decision: draft.decision,
      basis: draft.basis,
      reason: draft.reason,
      met_attempt_id: draft.metAttemptId,
      assessment_attempt_id: draft.assessmentAttemptId,
    })
    .select(
      "id, application_id, decision, basis, reason, met_attempt_id, assessment_attempt_id, evidence_score, evidence_max_score, evidence_percentage, evidence_result, evidence_submitted_at, decided_at",
    )
    .single();
  if (error) mapWriteError(error);
  return mapDecision(data as Record<string, unknown>);
}

export async function completeR1AndMoveToR2(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanEvaluateAdmissionsAssessments(ctx.canEvaluateAssessments);
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(r1CompleteSchema, input);
  const { supabase, existing, evaluation } = await loadContext(data.applicationId, institutionId);
  if (existing?.decision === "COMPLETED") return existing;
  if (existing) {
    throw new AppError("CONFLICT", "R1 has already been decided for this application.");
  }
  const draft = buildR1CompleteDraft(evaluation);
  if (!draft) {
    throw new AppError(
      "VALIDATION_ERROR",
      evaluation.completeBlockers[0] ?? "R1 cannot be completed from the recorded attempts.",
    );
  }
  const saved = await insertDecision(supabase, institutionId, data.applicationId, draft);
  if (saved.evidenceScore == null || saved.evidenceResult !== "PASS" || !saved.evidenceSubmittedAt) {
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "R1_COMPLETED",
    entityType: "ADMISSION_APPLICATION",
    entityId: data.applicationId,
    reason: null,
    after: {
      decision_id: saved.id,
      basis: saved.basis,
      met_attempt_id: saved.metAttemptId,
      evidence_result: saved.evidenceResult,
      evidence_score: saved.evidenceScore,
      evidence_submitted_at: saved.evidenceSubmittedAt,
    },
  });
  return saved;
}

export async function markR1NotRequired(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanWaiveAdmissionR1(
    canWaiveAdmissionR1({
      canManageTeam: ctx.canManageTeam,
      admissionsRole: ctx.admissionsRole,
    }),
  );
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(r1WaiveSchema, input);
  const { supabase, existing, evaluation } = await loadContext(data.applicationId, institutionId);
  if (existing?.decision === "NOT_REQUIRED") return existing;
  if (existing) {
    throw new AppError("CONFLICT", "R1 has already been decided for this application.");
  }
  if (!evaluation.canWaive) {
    throw new AppError(
      "VALIDATION_ERROR",
      evaluation.waiveBlockers[0] ?? "R1 cannot be marked not required.",
    );
  }
  const draft = buildR1WaiverDraft(data.reason);
  if (!draft) {
    throw new AppError("VALIDATION_ERROR", "Enter a reason of at least 10 characters.", {
      fieldErrors: { reason: "Enter a reason of at least 10 characters." },
    });
  }
  const saved = await insertDecision(supabase, institutionId, data.applicationId, draft);
  if (saved.evidenceScore != null || saved.evidenceResult != null) {
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "R1_NOT_REQUIRED",
    entityType: "ADMISSION_APPLICATION",
    entityId: data.applicationId,
    reason: saved.reason,
    after: {
      decision_id: saved.id,
      basis: saved.basis,
      evidence_score: null,
      evidence_result: null,
    },
  });
  return saved;
}
