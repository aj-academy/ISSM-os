import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionEligibilityRuleInputSchema,
  admissionEligibilityRuleStatusSchema,
  admissionEligibilityRuleUpdateSchema,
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
  AdmissionEligibilityCriteria,
  AdmissionEligibilityRule,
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
  logger.error("Admissions eligibility rule mutation failed", { code: error?.code ?? "UNKNOWN" });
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
    entityType: "ADMISSION_ELIGIBILITY_RULE",
    entityId,
    before,
    after,
  });
}

function mapRule(row: Record<string, unknown>): AdmissionEligibilityRule {
  return {
    ...(row as AdmissionEligibilityRule),
    criteria: (row.criteria as AdmissionEligibilityCriteria) ?? {},
  };
}

export async function listEligibilityRulesForOffering(offeringId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_eligibility_rules")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("admission_program_offering_id", offeringId)
    .order("display_order")
    .order("created_at");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => mapRule(row as Record<string, unknown>));
}

export async function createEligibilityRule(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionEligibilityRuleInputSchema, {
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    category: raw.category,
    isMandatory: raw.isMandatory,
    displayOrder: raw.displayOrder,
    criteria: {
      minimum_percentage: raw.minimum_percentage,
      required_qualification: raw.required_qualification,
      minimum_age: raw.minimum_age,
      maximum_age: raw.maximum_age,
      minimum_work_experience_years: raw.minimum_work_experience_years,
      requires_verified_documents: raw.requires_verified_documents,
      manual_review_required: raw.manual_review_required,
      notes: raw.notes,
    },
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
    .from("admission_eligibility_rules")
    .insert({
      institution_id: institutionId,
      admission_program_offering_id: data.admissionProgramOfferingId,
      code: data.code,
      name: data.name,
      description: data.description,
      category: data.category,
      criteria: data.criteria ?? {},
      is_mandatory: data.isMandatory ?? true,
      display_order: data.displayOrder,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "An active eligibility rule with this code already exists.");
  await audit(ctx.session, "ELIGIBILITY_RULE_CREATED", row!.id, null, {
    id: row!.id,
    code: row!.code,
    status: row!.status,
  });
  return mapRule(row as Record<string, unknown>);
}

export async function updateEligibilityRule(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionEligibilityRuleUpdateSchema, {
    id: raw.id,
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    category: raw.category,
    isMandatory: raw.isMandatory,
    displayOrder: raw.displayOrder,
    criteria: {
      minimum_percentage: raw.minimum_percentage,
      required_qualification: raw.required_qualification,
      minimum_age: raw.minimum_age,
      maximum_age: raw.maximum_age,
      minimum_work_experience_years: raw.minimum_work_experience_years,
      requires_verified_documents: raw.requires_verified_documents,
      manual_review_required: raw.manual_review_required,
      notes: raw.notes,
    },
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_eligibility_rules")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Eligibility rule was not found.");

  const { data: row, error } = await supabase
    .from("admission_eligibility_rules")
    .update({
      admission_program_offering_id: data.admissionProgramOfferingId,
      code: data.code,
      name: data.name,
      description: data.description,
      category: data.category,
      criteria: data.criteria ?? {},
      is_mandatory: data.isMandatory ?? true,
      display_order: data.displayOrder,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "An active eligibility rule with this code already exists.");
  await audit(
    ctx.session,
    "ELIGIBILITY_RULE_UPDATED",
    row!.id,
    { id: before.id, code: before.code, status: before.status },
    { id: row!.id, code: row!.code, status: row!.status },
  );
  return mapRule(row as Record<string, unknown>);
}

export async function setEligibilityRuleStatus(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionEligibilityRuleStatusSchema, {
    id: raw.id,
    status: raw.status,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_eligibility_rules")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Eligibility rule was not found.");
  const { data: row, error } = await supabase
    .from("admission_eligibility_rules")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update eligibility rule status.");
  await audit(
    ctx.session,
    "ELIGIBILITY_RULE_UPDATED",
    row!.id,
    { id: before.id, status: before.status },
    { id: row!.id, status: row!.status },
  );
  return mapRule(row as Record<string, unknown>);
}
