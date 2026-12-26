import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  admissionDocumentTypeInputSchema,
  admissionDocumentTypeStatusSchema,
  admissionDocumentTypeUpdateSchema,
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
import type { AdmissionDocumentType } from "@/types/admissions";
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
  logger.error("Admissions document type mutation failed", { code: error?.code ?? "UNKNOWN" });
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
    entityType: "ADMISSION_DOCUMENT_TYPE",
    entityId,
    before,
    after,
  });
}

export async function listDocumentTypes(input: unknown = {}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionsMastersListQuerySchema, input);
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);
  let request = supabase
    .from("admission_document_types")
    .select("*", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .order("name")
    .range(from, from + query.pageSize - 1);
  if (query.status !== "ALL") request = request.eq("status", query.status);
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(["code", "name"], term);
    if (filters) request = request.or(filters);
  }
  const { data, error, count } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");
  return {
    rows: (data ?? []) as AdmissionDocumentType[],
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createDocumentType(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionDocumentTypeInputSchema, {
    code: raw.code,
    name: raw.name,
    description: raw.description,
    category: raw.category,
    allowedMimeTypes: raw.allowedMimeTypes,
    maxFileSizeMb: raw.maxFileSizeMb,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_document_types")
    .insert({
      institution_id: institutionId,
      code: data.code,
      name: data.name,
      description: data.description,
      category: data.category,
      allowed_mime_types: data.allowedMimeTypes,
      max_file_size_mb: data.maxFileSizeMb,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "A document type with this code already exists.");
  await audit(ctx.session, "DOCUMENT_TYPE_CREATED", row!.id, null, {
    id: row!.id,
    code: row!.code,
    status: row!.status,
  });
  return row as AdmissionDocumentType;
}

export async function updateDocumentType(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionDocumentTypeUpdateSchema, {
    id: raw.id,
    code: raw.code,
    name: raw.name,
    description: raw.description,
    category: raw.category,
    allowedMimeTypes: raw.allowedMimeTypes,
    maxFileSizeMb: raw.maxFileSizeMb,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_document_types")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Document type was not found.");

  const { data: row, error } = await supabase
    .from("admission_document_types")
    .update({
      code: data.code,
      name: data.name,
      description: data.description,
      category: data.category,
      allowed_mime_types: data.allowedMimeTypes,
      max_file_size_mb: data.maxFileSizeMb,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "A document type with this code already exists.");
  await audit(ctx.session, "DOCUMENT_TYPE_UPDATED", row!.id, {
    id: before.id,
    code: before.code,
    status: before.status,
  }, {
    id: row!.id,
    code: row!.code,
    status: row!.status,
  });
  return row as AdmissionDocumentType;
}

export async function setDocumentTypeStatus(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionDocumentTypeStatusSchema, {
    id: raw.id,
    status: raw.status,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_document_types")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Document type was not found.");
  if (before.status === data.status) {
    throw new AppError("VALIDATION_ERROR", `Document type is already ${data.status}.`);
  }
  const { data: row, error } = await supabase
    .from("admission_document_types")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update document type status.");
  await audit(ctx.session, "DOCUMENT_TYPE_UPDATED", row!.id, {
    id: before.id,
    status: before.status,
  }, {
    id: row!.id,
    status: row!.status,
  });
  return row as AdmissionDocumentType;
}
