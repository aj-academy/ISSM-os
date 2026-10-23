import "server-only";

import {
  assertCorrectionReason,
  assertHtmlOfficialMarks,
  parseEvaluationMarks,
  parseOfficialNumber,
  type EvaluationAction,
} from "@/lib/admissions/assessment-evaluation";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsAssessmentEvaluator } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AssessmentEvaluationResult = {
  attemptId: string;
  evaluationStatus: string | null;
  score: number | null;
  maxScore: number | null;
  percentage: number | null;
  result: "PASS" | "FAIL" | null;
};

function mapEvaluationError(error: { message?: string; code?: string }): never {
  const message = error.message ?? "";
  if (/function|schema cache|does not exist/i.test(message)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Evaluation is not available until the assessment migration is applied.",
    );
  }
  if (/finalized score is locked|finalized marks are locked/i.test(message)) {
    throw new AppError(
      "CONFLICT",
      "This score is finalized. A correction needs authorization and a reason.",
    );
  }
  if (/ADMISSIONS_NOT_FOUND/i.test(message)) {
    throw new AppError("NOT_FOUND", "Assessment attempt was not found.");
  }
  if (/ADMISSIONS_VALIDATION/i.test(message)) {
    const detail = message.split("ADMISSIONS_VALIDATION:")[1]?.split("\n")[0]?.trim();
    throw new AppError(
      "VALIDATION_ERROR",
      (detail || "The evaluation could not be saved.").replace(/"/g, "").slice(0, 240),
    );
  }
  logger.error("Assessment evaluation RPC failed", { code: error.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function numberOrNull(value: unknown) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export async function recordAssessmentEvaluation(formData: FormData): Promise<AssessmentEvaluationResult> {
  const ctx = await requireAdmissionsAssessmentEvaluator();
  const institutionId = ctx.session.user.institution_id;
  const clientInstitutionId = String(formData.get("institutionId") ?? "");
  if (clientInstitutionId && clientInstitutionId !== institutionId) {
    throw new AppError("FORBIDDEN", "This attempt belongs to another institution.");
  }

  const attemptId = String(formData.get("attemptId") ?? "");
  if (!UUID_RE.test(attemptId)) throw new AppError("NOT_FOUND", "Assessment attempt was not found.");

  const intent = String(formData.get("intent") ?? "");
  if (intent !== "DRAFT" && intent !== "FINALIZE" && intent !== "CORRECT") {
    throw new AppError("VALIDATION_ERROR", "Choose save draft, finalize, or an authorized correction.");
  }
  const action = intent as EvaluationAction;
  const remarks = String(formData.get("remarks") ?? "").trim().slice(0, 4000);
  const reason = String(formData.get("reason") ?? "");
  if (action === "CORRECT") {
    const reasonError = assertCorrectionReason(reason);
    if (reasonError) throw new AppError("VALIDATION_ERROR", reasonError);
  }

  const entries: [string, string][] = [];
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") entries.push([key, value]);
  }
  const parsedMarks = parseEvaluationMarks(entries);
  if (!parsedMarks.ok) throw new AppError("VALIDATION_ERROR", parsedMarks.message);

  let draftScore: number | null = null;
  let draftMax: number | null = null;
  if (String(formData.get("deliveryMode") ?? "") === "HTML") {
    const officialScore = parseOfficialNumber(String(formData.get("officialScore") ?? ""));
    const officialMax = parseOfficialNumber(String(formData.get("officialMax") ?? ""));
    if (Number.isNaN(officialScore) || Number.isNaN(officialMax)) {
      throw new AppError("VALIDATION_ERROR", "Official marks must be numbers.");
    }
    const needsMarks = action !== "DRAFT" || officialScore != null || officialMax != null;
    if (needsMarks) {
      const message = assertHtmlOfficialMarks({ officialScore, officialMax });
      if (message) throw new AppError("VALIDATION_ERROR", message);
    }
    draftScore = officialScore;
    draftMax = officialMax;
  }

  const service = createServiceRoleClient();
  const { data, error } = await service.rpc("admissions_met_record_evaluation", {
    p_institution_id: institutionId,
    p_attempt_id: attemptId,
    p_actor_user_id: ctx.session.user.id,
    p_action: action,
    p_remarks: remarks || null,
    p_draft_score: draftScore,
    p_draft_max: draftMax,
    p_items: parsedMarks.items.map((item) => ({
      question_id: item.questionId,
      marks: item.marks,
      note: item.note,
    })),
    p_reason: action === "CORRECT" ? reason.trim() : null,
  });
  if (error) mapEvaluationError(error);

  const row = (data ?? {}) as Record<string, unknown>;
  const result = row.result === "PASS" || row.result === "FAIL" ? row.result : null;
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action:
      action === "CORRECT"
        ? "ASSESSMENT_EVALUATION_CORRECTED"
        : action === "FINALIZE"
          ? "ASSESSMENT_EVALUATION_FINALIZED"
          : "ASSESSMENT_EVALUATION_DRAFT_SAVED",
    entityType: "ADMISSION_MET_ATTEMPT",
    entityId: attemptId,
    reason: action === "CORRECT" ? reason.trim() : null,
    after: {
      evaluation_status: row.evaluation_status ?? null,
      score: numberOrNull(row.score),
      max_score: numberOrNull(row.max_score),
      percentage: numberOrNull(row.percentage),
      result,
    },
  });

  return {
    attemptId,
    evaluationStatus: typeof row.evaluation_status === "string" ? row.evaluation_status : null,
    score: numberOrNull(row.score),
    maxScore: numberOrNull(row.max_score),
    percentage: numberOrNull(row.percentage),
    result,
  };
}
