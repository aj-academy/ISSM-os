import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionInterviewCriterionInputSchema,
  admissionInterviewCriterionStatusSchema,
  admissionInterviewRoundInputSchema,
  admissionInterviewRoundStatusSchema,
  admissionInterviewRoundUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsSetupManager,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type {
  AdmissionInterviewCriterion,
  AdmissionInterviewRound,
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

function mapWriteError(error: { message?: string; code?: string } | null, conflict: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") throw new AppError("CONFLICT", conflict);
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions interview config mutation failed", {
    code: error?.code ?? "UNKNOWN",
  });
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityType: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType,
    entityId,
    before,
    after,
  });
}

export async function listInterviewRoundsForOffering(offeringId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const [{ data: rounds, error }, { data: criteria, error: criteriaError }] = await Promise.all([
    supabase
      .from("admission_interview_rounds")
      .select("*")
      .eq("institution_id", ctx.session.user.institution_id)
      .eq("admission_program_offering_id", offeringId)
      .order("round_order")
      .order("created_at"),
    supabase
      .from("admission_interview_criteria")
      .select("interview_round_id, maximum_score, status")
      .eq("institution_id", ctx.session.user.institution_id),
  ]);
  if (error || criteriaError) throw new AppError("INTERNAL_ERROR");

  const totals = new Map<string, number>();
  for (const row of criteria ?? []) {
    if (row.status !== "ACTIVE") continue;
    const current = totals.get(row.interview_round_id) ?? 0;
    totals.set(row.interview_round_id, current + Number(row.maximum_score ?? 0));
  }

  return (rounds ?? []).map((row) => ({
    ...(row as AdmissionInterviewRound),
    criteria_total: totals.get(row.id) ?? 0,
  }));
}

export async function createInterviewRound(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewRoundInputSchema, {
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    roundOrder: raw.roundOrder,
    interviewType: raw.interviewType,
    isRequired: raw.isRequired,
    durationMinutes: raw.durationMinutes,
    minimumPanelSize: raw.minimumPanelSize,
    maximumAttempts: raw.maximumAttempts,
    minimumRecommendedScore: raw.minimumRecommendedScore,
    instructions: raw.instructions,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: offering } = await supabase
    .from("admission_program_offerings")
    .select("id")
    .eq("id", data.admissionProgramOfferingId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!offering) throw new AppError("NOT_FOUND", "Programme offering was not found.");

  const { data: row, error } = await supabase
    .from("admission_interview_rounds")
    .insert({
      institution_id: institutionId,
      admission_program_offering_id: data.admissionProgramOfferingId,
      code: data.code,
      name: data.name,
      description: data.description,
      round_order: data.roundOrder,
      interview_type: data.interviewType,
      is_required: data.isRequired ?? true,
      duration_minutes: data.durationMinutes,
      minimum_panel_size: data.minimumPanelSize,
      maximum_attempts: data.maximumAttempts,
      minimum_recommended_score: data.minimumRecommendedScore,
      instructions: data.instructions,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "An active interview round with this code or order already exists.");
  }
  await audit(ctx.session, "INTERVIEW_ROUND_CREATED", "ADMISSION_INTERVIEW_ROUND", row!.id, null, {
    id: row!.id,
    code: row!.code,
    status: row!.status,
  });
  return row as AdmissionInterviewRound;
}

export async function updateInterviewRound(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewRoundUpdateSchema, {
    id: raw.id,
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    roundOrder: raw.roundOrder,
    interviewType: raw.interviewType,
    isRequired: raw.isRequired,
    durationMinutes: raw.durationMinutes,
    minimumPanelSize: raw.minimumPanelSize,
    maximumAttempts: raw.maximumAttempts,
    minimumRecommendedScore: raw.minimumRecommendedScore,
    instructions: raw.instructions,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_interview_rounds")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Interview round was not found.");

  const { data: row, error } = await supabase
    .from("admission_interview_rounds")
    .update({
      admission_program_offering_id: data.admissionProgramOfferingId,
      code: data.code,
      name: data.name,
      description: data.description,
      round_order: data.roundOrder,
      interview_type: data.interviewType,
      is_required: data.isRequired ?? true,
      duration_minutes: data.durationMinutes,
      minimum_panel_size: data.minimumPanelSize,
      maximum_attempts: data.maximumAttempts,
      minimum_recommended_score: data.minimumRecommendedScore,
      instructions: data.instructions,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "An active interview round with this code or order already exists.");
  }
  await audit(
    ctx.session,
    "INTERVIEW_ROUND_UPDATED",
    "ADMISSION_INTERVIEW_ROUND",
    row!.id,
    { id: before.id, code: before.code, status: before.status },
    { id: row!.id, code: row!.code, status: row!.status },
  );
  return row as AdmissionInterviewRound;
}

export async function setInterviewRoundStatus(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewRoundStatusSchema, {
    id: raw.id,
    status: raw.status,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_interview_rounds")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Interview round was not found.");

  const { data: row, error } = await supabase
    .from("admission_interview_rounds")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update interview round status.");
  await audit(
    ctx.session,
    "INTERVIEW_ROUND_UPDATED",
    "ADMISSION_INTERVIEW_ROUND",
    row!.id,
    { id: before.id, status: before.status },
    { id: row!.id, status: row!.status },
  );
  return row as AdmissionInterviewRound;
}

export async function listInterviewCriteriaForRound(roundId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_interview_criteria")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("interview_round_id", roundId)
    .order("display_order")
    .order("created_at");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionInterviewCriterion[];
}

export async function createInterviewCriterion(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewCriterionInputSchema, {
    interviewRoundId: raw.interviewRoundId,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    maximumScore: raw.maximumScore,
    displayOrder: raw.displayOrder,
    isRequired: raw.isRequired,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: round } = await supabase
    .from("admission_interview_rounds")
    .select("id")
    .eq("id", data.interviewRoundId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!round) throw new AppError("NOT_FOUND", "Interview round was not found.");

  const { data: row, error } = await supabase
    .from("admission_interview_criteria")
    .insert({
      institution_id: institutionId,
      interview_round_id: data.interviewRoundId,
      code: data.code,
      name: data.name,
      description: data.description,
      maximum_score: data.maximumScore,
      display_order: data.displayOrder,
      is_required: data.isRequired ?? true,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "An active criterion with this code already exists.");
  return row as AdmissionInterviewCriterion;
}

export async function setInterviewCriterionStatus(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewCriterionStatusSchema, {
    id: raw.id,
    status: raw.status,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_interview_criteria")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update criterion status.");
  if (!row) throw new AppError("NOT_FOUND", "Interview criterion was not found.");
  return row as AdmissionInterviewCriterion;
}
