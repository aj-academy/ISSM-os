import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionDocumentRequirementInputSchema,
  admissionDocumentRequirementStatusSchema,
  admissionDocumentRequirementUpdateSchema,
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
  AdmissionDocumentCategory,
  AdmissionDocumentRequirementListItem,
  AdmissionDocumentTypeStatus,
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
  logger.error("Admissions document requirement mutation failed", {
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
    entityType: "ADMISSION_DOCUMENT_REQUIREMENT",
    entityId,
    before,
    after,
  });
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function mapRequirement(row: Record<string, unknown>): AdmissionDocumentRequirementListItem {
  const docType = one(
    row.admission_document_types as
      | {
          code: string;
          name: string;
          category: string;
          status: string;
          allowed_mime_types: string[];
          max_file_size_mb: number;
        }
      | {
          code: string;
          name: string;
          category: string;
          status: string;
          allowed_mime_types: string[];
          max_file_size_mb: number;
        }[]
      | null,
  );
  const { admission_document_types: _t, ...rest } = row;
  return {
    ...(rest as Omit<
      AdmissionDocumentRequirementListItem,
      | "document_type_code"
      | "document_type_name"
      | "document_type_category"
      | "document_type_status"
      | "allowed_mime_types"
      | "max_file_size_mb"
    >),
    document_type_code: docType?.code ?? "",
    document_type_name: docType?.name ?? "",
    document_type_category: (docType?.category as AdmissionDocumentCategory) ?? "OTHER",
    document_type_status: (docType?.status as AdmissionDocumentTypeStatus) ?? "ACTIVE",
    allowed_mime_types: docType?.allowed_mime_types ?? [],
    max_file_size_mb: docType?.max_file_size_mb ?? 5,
  };
}

export async function listDocumentRequirementsForOffering(offeringId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_document_requirements")
    .select(
      `*, admission_document_types!admission_document_requirements_document_type_id_fkey!inner (
        code, name, category, status, allowed_mime_types, max_file_size_mb
      )`,
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("admission_program_offering_id", offeringId)
    .order("display_order")
    .order("created_at");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => mapRequirement(row as Record<string, unknown>));
}

export async function createDocumentRequirement(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionDocumentRequirementInputSchema, {
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    documentTypeId: raw.documentTypeId,
    requirementLevel: raw.requirementLevel,
    displayOrder: raw.displayOrder,
    instructions: raw.instructions,
  });
  const supabase = await createAuthenticatedServerClient();

  const [{ data: offering }, { data: docType }] = await Promise.all([
    supabase
      .from("admission_program_offerings")
      .select("id, institution_id")
      .eq("id", data.admissionProgramOfferingId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_document_types")
      .select("id, institution_id, status")
      .eq("id", data.documentTypeId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
  ]);
  if (!offering) throw new AppError("NOT_FOUND", "Programme offering was not found.");
  if (!docType) throw new AppError("NOT_FOUND", "Document type was not found.");
  if (docType.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Inactive document types cannot be required.");
  }

  const { data: row, error } = await supabase
    .from("admission_document_requirements")
    .insert({
      institution_id: institutionId,
      admission_program_offering_id: data.admissionProgramOfferingId,
      document_type_id: data.documentTypeId,
      requirement_level: data.requirementLevel,
      display_order: data.displayOrder,
      instructions: data.instructions,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "This document type is already required for the selected offering.");
  }
  await audit(ctx.session, "DOCUMENT_REQUIREMENT_CREATED", row!.id, null, {
    id: row!.id,
    admission_program_offering_id: row!.admission_program_offering_id,
    document_type_id: row!.document_type_id,
    requirement_level: row!.requirement_level,
  });
  return row!;
}

export async function updateDocumentRequirement(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionDocumentRequirementUpdateSchema, {
    id: raw.id,
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    documentTypeId: raw.documentTypeId,
    requirementLevel: raw.requirementLevel,
    displayOrder: raw.displayOrder,
    instructions: raw.instructions,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_document_requirements")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Document requirement was not found.");

  const { data: row, error } = await supabase
    .from("admission_document_requirements")
    .update({
      admission_program_offering_id: data.admissionProgramOfferingId,
      document_type_id: data.documentTypeId,
      requirement_level: data.requirementLevel,
      display_order: data.displayOrder,
      instructions: data.instructions,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "This document type is already required for the selected offering.");
  }
  await audit(ctx.session, "DOCUMENT_REQUIREMENT_UPDATED", row!.id, {
    id: before.id,
    requirement_level: before.requirement_level,
    status: before.status,
  }, {
    id: row!.id,
    requirement_level: row!.requirement_level,
    status: row!.status,
  });
  return row!;
}

export async function setDocumentRequirementStatus(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionDocumentRequirementStatusSchema, {
    id: raw.id,
    status: raw.status,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_document_requirements")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Document requirement was not found.");
  const { data: row, error } = await supabase
    .from("admission_document_requirements")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update requirement status.");
  await audit(ctx.session, "DOCUMENT_REQUIREMENT_UPDATED", row!.id, {
    id: before.id,
    status: before.status,
  }, {
    id: row!.id,
    status: row!.status,
  });
  return row!;
}
