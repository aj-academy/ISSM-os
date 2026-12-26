import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionAssessmentDefinitionInputSchema,
  admissionAssessmentDefinitionStatusSchema,
  admissionAssessmentDefinitionUpdateSchema,
  admissionProgramAssessmentInputSchema,
  admissionProgramAssessmentStatusSchema,
  admissionProgramAssessmentUpdateSchema,
  admissionsListOffset,
  admissionsMastersListQuerySchema,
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
  AdmissionAssessmentDefinition,
  AdmissionAssessmentType,
  AdmissionProgramAssessment,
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
  logger.error("Admissions assessment config mutation failed", {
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

export async function listAssessmentDefinitions(input: unknown = {}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionsMastersListQuerySchema, input);
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);
  let request = supabase
    .from("admission_assessment_definitions")
    .select("*", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .order("name")
    .range(from, from + query.pageSize - 1);
  if (query.status !== "ALL") request = request.eq("status", query.status);
  const { data, error, count } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");
  return {
    rows: (data ?? []) as AdmissionAssessmentDefinition[],
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createAssessmentDefinition(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentDefinitionInputSchema, {
    code: raw.code,
    name: raw.name,
    description: raw.description,
    assessmentType: raw.assessmentType,
    maximumMarks: raw.maximumMarks,
    passMarks: raw.passMarks,
    durationMinutes: raw.durationMinutes,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_assessment_definitions")
    .insert({
      institution_id: institutionId,
      code: data.code,
      name: data.name,
      description: data.description,
      assessment_type: data.assessmentType,
      maximum_marks: data.maximumMarks,
      pass_marks: data.passMarks,
      duration_minutes: data.durationMinutes,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "An assessment with this code already exists.");
  await audit(ctx.session, "ASSESSMENT_CREATED", "ADMISSION_ASSESSMENT_DEFINITION", row!.id, null, {
    id: row!.id,
    code: row!.code,
  });
  return row as AdmissionAssessmentDefinition;
}

export async function updateAssessmentDefinition(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentDefinitionUpdateSchema, {
    id: raw.id,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    assessmentType: raw.assessmentType,
    maximumMarks: raw.maximumMarks,
    passMarks: raw.passMarks,
    durationMinutes: raw.durationMinutes,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_assessment_definitions")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Assessment was not found.");
  const { data: row, error } = await supabase
    .from("admission_assessment_definitions")
    .update({
      code: data.code,
      name: data.name,
      description: data.description,
      assessment_type: data.assessmentType,
      maximum_marks: data.maximumMarks,
      pass_marks: data.passMarks,
      duration_minutes: data.durationMinutes,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "An assessment with this code already exists.");
  await audit(
    ctx.session,
    "ASSESSMENT_UPDATED",
    "ADMISSION_ASSESSMENT_DEFINITION",
    row!.id,
    { id: before.id, code: before.code },
    { id: row!.id, code: row!.code },
  );
  return row as AdmissionAssessmentDefinition;
}

export async function setAssessmentDefinitionStatus(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentDefinitionStatusSchema, {
    id: raw.id,
    status: raw.status,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_assessment_definitions")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update assessment status.");
  if (!row) throw new AppError("NOT_FOUND", "Assessment was not found.");
  await audit(ctx.session, "ASSESSMENT_UPDATED", "ADMISSION_ASSESSMENT_DEFINITION", row.id, null, {
    id: row.id,
    status: row.status,
  });
  return row as AdmissionAssessmentDefinition;
}

export async function listProgramAssessmentsForOffering(offeringId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_program_assessments")
    .select(
      `*, admission_assessment_definitions!admission_program_assessments_assessment_definition_id_fkey!inner (
        code, name, assessment_type, maximum_marks, pass_marks, duration_minutes, status
      )`,
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("admission_program_offering_id", offeringId)
    .order("created_at");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const def = Array.isArray(row.admission_assessment_definitions)
      ? row.admission_assessment_definitions[0]
      : row.admission_assessment_definitions;
    const { admission_assessment_definitions: _d, ...rest } = row as Record<string, unknown>;
    return {
      ...(rest as AdmissionProgramAssessment),
      assessment_code: def?.code ?? "",
      assessment_name: def?.name ?? "",
      assessment_type: (def?.assessment_type as AdmissionAssessmentType) ?? "MET",
      maximum_marks: Number(def?.maximum_marks ?? 0),
      pass_marks: Number(
        (rest as AdmissionProgramAssessment).pass_marks_override ?? def?.pass_marks ?? 0,
      ),
      duration_minutes: def?.duration_minutes ?? null,
    } satisfies AdmissionProgramAssessment;
  });
}

export async function createProgramAssessment(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionProgramAssessmentInputSchema, {
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    assessmentDefinitionId: raw.assessmentDefinitionId,
    requirementLevel: raw.requirementLevel,
    maximumAttempts: raw.maximumAttempts,
    passMarksOverride: raw.passMarksOverride,
    instructions: raw.instructions,
  });
  const supabase = await createAuthenticatedServerClient();
  const [{ data: offering }, { data: definition }] = await Promise.all([
    supabase
      .from("admission_program_offerings")
      .select("id")
      .eq("id", data.admissionProgramOfferingId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_assessment_definitions")
      .select("id, status, maximum_marks, pass_marks")
      .eq("id", data.assessmentDefinitionId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
  ]);
  if (!offering) throw new AppError("NOT_FOUND", "Programme offering was not found.");
  if (!definition) throw new AppError("NOT_FOUND", "Assessment was not found.");
  if (definition.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Inactive assessments cannot be mapped.");
  }
  if (
    data.passMarksOverride != null &&
    data.passMarksOverride > Number(definition.maximum_marks)
  ) {
    throw new AppError("VALIDATION_ERROR", "Pass marks override cannot exceed maximum marks.");
  }

  const { data: row, error } = await supabase
    .from("admission_program_assessments")
    .insert({
      institution_id: institutionId,
      admission_program_offering_id: data.admissionProgramOfferingId,
      assessment_definition_id: data.assessmentDefinitionId,
      requirement_level: data.requirementLevel,
      maximum_attempts: data.maximumAttempts,
      pass_marks_override: data.passMarksOverride,
      instructions: data.instructions,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "This assessment is already mapped to the selected offering.");
  }
  await audit(ctx.session, "ASSESSMENT_MAPPED", "ADMISSION_PROGRAM_ASSESSMENT", row!.id, null, {
    id: row!.id,
    admission_program_offering_id: row!.admission_program_offering_id,
    assessment_definition_id: row!.assessment_definition_id,
  });
  return row as AdmissionProgramAssessment;
}

export async function updateProgramAssessment(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionProgramAssessmentUpdateSchema, {
    id: raw.id,
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    assessmentDefinitionId: raw.assessmentDefinitionId,
    requirementLevel: raw.requirementLevel,
    maximumAttempts: raw.maximumAttempts,
    passMarksOverride: raw.passMarksOverride,
    instructions: raw.instructions,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_program_assessments")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Programme assessment was not found.");
  const { data: row, error } = await supabase
    .from("admission_program_assessments")
    .update({
      admission_program_offering_id: data.admissionProgramOfferingId,
      assessment_definition_id: data.assessmentDefinitionId,
      requirement_level: data.requirementLevel,
      maximum_attempts: data.maximumAttempts,
      pass_marks_override: data.passMarksOverride,
      instructions: data.instructions,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "This assessment is already mapped to the selected offering.");
  }
  await audit(
    ctx.session,
    "ASSESSMENT_UPDATED",
    "ADMISSION_PROGRAM_ASSESSMENT",
    row!.id,
    { id: before.id },
    { id: row!.id },
  );
  return row as AdmissionProgramAssessment;
}

export async function setProgramAssessmentStatus(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionProgramAssessmentStatusSchema, {
    id: raw.id,
    status: raw.status,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_program_assessments")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update programme assessment status.");
  if (!row) throw new AppError("NOT_FOUND", "Programme assessment was not found.");
  await audit(ctx.session, "ASSESSMENT_UPDATED", "ADMISSION_PROGRAM_ASSESSMENT", row.id, null, {
    id: row.id,
    status: row.status,
  });
  return row as AdmissionProgramAssessment;
}
