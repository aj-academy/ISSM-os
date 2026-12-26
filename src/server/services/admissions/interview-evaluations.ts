import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionInterviewEvaluationSaveSchema,
  admissionInterviewEvaluationSubmitSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsInterviewEvaluator,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type {
  AdmissionInterviewEvaluation,
  AdmissionInterviewEvaluationScore,
  AdmissionInterviewPanelRecommendation,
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
    throw new AppError("NOT_FOUND", "Interview evaluation was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions interview evaluation mutation failed", {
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
    entityType: "ADMISSION_INTERVIEW_EVALUATION",
    entityId,
    before,
    after,
  });
}

type ScoreDraft = {
  criterionId: string;
  score: number;
  remarks?: string | null;
};

function parseScoresJson(raw: string): ScoreDraft[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError("VALIDATION_ERROR", "Scores payload is not valid JSON.");
  }
  if (!Array.isArray(parsed)) {
    throw new AppError("VALIDATION_ERROR", "Scores must be a JSON array.");
  }
  return parsed.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      throw new AppError("VALIDATION_ERROR", `Score entry ${index + 1} is invalid.`);
    }
    const row = entry as Record<string, unknown>;
    const criterionId = String(row.criterionId ?? row.criterion_id ?? "");
    const score = Number(row.score);
    if (!criterionId) {
      throw new AppError("VALIDATION_ERROR", `Score entry ${index + 1} is missing criterionId.`);
    }
    if (!Number.isFinite(score) || score < 0) {
      throw new AppError("VALIDATION_ERROR", `Score entry ${index + 1} has an invalid score.`);
    }
    const remarksValue = row.remarks;
    return {
      criterionId,
      score,
      remarks:
        remarksValue == null || remarksValue === ""
          ? null
          : String(remarksValue).slice(0, 1000),
    };
  });
}

async function loadEvaluationWithScores(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  evaluationId: string,
): Promise<AdmissionInterviewEvaluation> {
  const { data: evaluation, error } = await supabase
    .from("admission_interview_evaluations")
    .select("*")
    .eq("id", evaluationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!evaluation) throw new AppError("NOT_FOUND", "Interview evaluation was not found.");

  const { data: scores, error: scoresError } = await supabase
    .from("admission_interview_evaluation_scores")
    .select(
      `*, admission_interview_criteria!admission_interview_evaluation_scores_criterion_id_fkey!inner (name, maximum_score)`,
    )
    .eq("institution_id", institutionId)
    .eq("evaluation_id", evaluationId)
    .order("created_at");
  if (scoresError) throw new AppError("INTERNAL_ERROR");

  return {
    ...(evaluation as AdmissionInterviewEvaluation),
    scores: (scores ?? []).map((row) => {
      const criterion = Array.isArray(row.admission_interview_criteria)
        ? row.admission_interview_criteria[0]
        : row.admission_interview_criteria;
      const { admission_interview_criteria: _c, ...rest } = row as Record<string, unknown>;
      return {
        ...(rest as AdmissionInterviewEvaluationScore),
        criterion_name: criterion?.name,
        maximum_score:
          criterion?.maximum_score != null ? Number(criterion.maximum_score) : undefined,
      };
    }),
  };
}

export async function getOrCreateMyEvaluation(interviewId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewEvaluator();
  const institutionId = ctx.session.user.institution_id;
  const userId = ctx.session.user.id;
  const supabase = await createAuthenticatedServerClient();

  const { data: interview } = await supabase
    .from("admission_interviews")
    .select("id, status")
    .eq("id", interviewId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!interview) throw new AppError("NOT_FOUND", "Interview was not found.");
  if (interview.status !== "SCHEDULED" && interview.status !== "IN_PROGRESS") {
    throw new AppError("VALIDATION_ERROR", "Interview is not open for evaluation.");
  }

  const { data: assignment } = await supabase
    .from("admission_interview_panel_assignments")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("interview_id", interviewId)
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (!assignment) {
    throw new AppError("FORBIDDEN", "You are not an active panel member for this interview.");
  }

  const { data: existing } = await supabase
    .from("admission_interview_evaluations")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("panel_assignment_id", assignment.id)
    .maybeSingle();

  if (existing) {
    return loadEvaluationWithScores(supabase, institutionId, existing.id);
  }

  const { data: created, error } = await supabase
    .from("admission_interview_evaluations")
    .insert({
      institution_id: institutionId,
      interview_id: interviewId,
      panel_assignment_id: assignment.id,
      evaluator_user_id: userId,
      status: "DRAFT",
    })
    .select("*")
    .single();
  if (error) mapWriteError(error);

  await audit(ctx.session, "INTERVIEW_EVALUATION_CREATED", created!.id, null, {
    id: created!.id,
    interview_id: interviewId,
    status: created!.status,
  });

  return {
    ...(created as AdmissionInterviewEvaluation),
    scores: [] as AdmissionInterviewEvaluationScore[],
  };
}

export async function saveInterviewEvaluationDraft(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewEvaluator();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewEvaluationSaveSchema, {
    interviewId: raw.interviewId,
    recommendation: raw.recommendation,
    remarks: raw.remarks,
    scoresJson: raw.scoresJson,
  });
  const scores = parseScoresJson(data.scoresJson);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const evaluation = await getOrCreateMyEvaluation(data.interviewId);
  if (evaluation.status === "SUBMITTED") {
    throw new AppError("VALIDATION_ERROR", "Submitted evaluations cannot be modified.");
  }
  if (evaluation.evaluator_user_id !== ctx.session.user.id && !ctx.canManageInterviews) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }

  const { error: updateError } = await supabase
    .from("admission_interview_evaluations")
    .update({
      recommendation: (data.recommendation as AdmissionInterviewPanelRecommendation | undefined) ?? null,
      remarks: data.remarks ?? null,
    })
    .eq("id", evaluation.id)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT");
  if (updateError) mapWriteError(updateError);

  for (const score of scores) {
    const { data: existingScore } = await supabase
      .from("admission_interview_evaluation_scores")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("evaluation_id", evaluation.id)
      .eq("criterion_id", score.criterionId)
      .maybeSingle();

    if (existingScore) {
      const { error } = await supabase
        .from("admission_interview_evaluation_scores")
        .update({
          score: score.score,
          remarks: score.remarks ?? null,
        })
        .eq("id", existingScore.id)
        .eq("institution_id", institutionId);
      if (error) mapWriteError(error);
    } else {
      const { error } = await supabase.from("admission_interview_evaluation_scores").insert({
        institution_id: institutionId,
        evaluation_id: evaluation.id,
        criterion_id: score.criterionId,
        score: score.score,
        remarks: score.remarks ?? null,
      });
      if (error) mapWriteError(error);
    }
  }

  await audit(ctx.session, "INTERVIEW_EVALUATION_DRAFT_SAVED", evaluation.id, null, {
    id: evaluation.id,
    score_count: scores.length,
  });

  return loadEvaluationWithScores(supabase, institutionId, evaluation.id);
}

export async function submitInterviewEvaluation(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewEvaluator();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewEvaluationSubmitSchema, {
    evaluationId: raw.evaluationId,
    recommendation: raw.recommendation,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("submit_admission_interview_evaluation", {
    p_evaluation_id: data.evaluationId,
    p_recommendation: data.recommendation,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  const evaluation = (Array.isArray(row) ? row[0] : row) as AdmissionInterviewEvaluation;
  return loadEvaluationWithScores(
    supabase,
    ctx.session.user.institution_id,
    evaluation.id,
  );
}
