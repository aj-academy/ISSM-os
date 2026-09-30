import "server-only";

import { randomUUID } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionDocumentUploadMetaSchema,
  admissionDocumentVerifySchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsDocumentsUploader,
  requireAdmissionsDocumentsVerifier,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  ADMISSION_DEFAULT_ALLOWED_MIME_TYPES,
  ADMISSION_DEFAULT_MAX_FILE_SIZE_MB,
  ADMISSION_DOCUMENTS_BUCKET,
  computeAdmissionDocumentCompleteness,
  type AdmissionApplicationDocument,
  type AdmissionApplicationDocumentStatus,
  type AdmissionDocumentCategory,
  type AdmissionDocumentChecklistItem,
  type AdmissionDocumentCompleteness,
  type AdmissionDocumentVerificationEvent,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

const SIGNED_URL_TTL_SECONDS = 120;
const SAFE_EXTENSIONS: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
};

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

function mapWriteError(error: { message?: string; code?: string } | null, conflict: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") throw new AppError("CONFLICT", conflict);
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Document was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions application document mutation failed", {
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
    entityType: "ADMISSION_APPLICATION_DOCUMENT",
    entityId,
    before,
    after,
  });
}

function sanitizeFileName(name: string) {
  const base = name.replace(/[/\\]/g, "_").replace(/[^\w.\- ()[\]]+/g, "_").trim();
  const cleaned = base.replace(/^\.+/, "") || "document";
  return cleaned.slice(0, 180);
}

function extensionFor(fileName: string) {
  const idx = fileName.lastIndexOf(".");
  if (idx < 0) return "";
  return fileName.slice(idx).toLowerCase();
}

function sniffMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "application/pdf";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  return null;
}

function validateUploadFile(
  file: File,
  allowedMimeTypes: string[],
  maxFileSizeMb: number,
  buffer: ArrayBuffer,
) {
  const allowed =
    allowedMimeTypes.length > 0
      ? allowedMimeTypes
      : [...ADMISSION_DEFAULT_ALLOWED_MIME_TYPES];
  const maxBytes = Math.max(1, maxFileSizeMb || ADMISSION_DEFAULT_MAX_FILE_SIZE_MB) * 1024 * 1024;
  if (file.size <= 0 || buffer.byteLength <= 0) {
    throw new AppError("VALIDATION_ERROR", "Uploaded file is empty.");
  }
  if (file.size > maxBytes || buffer.byteLength > maxBytes) {
    throw new AppError(
      "VALIDATION_ERROR",
      `File exceeds the maximum size of ${maxFileSizeMb || ADMISSION_DEFAULT_MAX_FILE_SIZE_MB} MB.`,
    );
  }

  const sniffed = sniffMime(new Uint8Array(buffer.slice(0, 16)));
  const declared = (file.type || "").toLowerCase();
  const mime = sniffed ?? (allowed.includes(declared) ? declared : null);
  if (!mime || !allowed.includes(mime)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only PDF, JPEG, and PNG files configured for this document type are allowed.",
    );
  }
  if (
    declared &&
    declared !== mime &&
    !(mime === "image/jpeg" && (declared === "image/jpg" || declared === "image/pjpeg"))
  ) {
    throw new AppError("VALIDATION_ERROR", "Declared file type does not match file contents.");
  }

  const ext = extensionFor(file.name);
  const allowedExt = SAFE_EXTENSIONS[mime] ?? [];
  if (!allowedExt.includes(ext)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `File extension must be one of: ${allowedExt.join(", ")}.`,
    );
  }

  return mime;
}

function buildStoragePath(input: {
  institutionId: string;
  applicationId: string;
  documentTypeId: string;
  version: number;
  fileName: string;
}) {
  const safeName = sanitizeFileName(input.fileName);
  return `${input.institutionId}/applications/${input.applicationId}/${input.documentTypeId}/${input.version}-${randomUUID()}-${safeName}`;
}

async function removeOrphanObject(bucket: string, path: string) {
  try {
    if (isServiceRoleConfigured()) {
      const admin = createServiceRoleClient();
      await admin.storage.from(bucket).remove([path]);
      return;
    }
    const supabase = await createAuthenticatedServerClient();
    await supabase.storage.from(bucket).remove([path]);
  } catch (error) {
    logger.error("Failed to clean orphaned admissions document object", {
      bucket,
      pathPresent: Boolean(path),
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

export async function getApplicationDocumentChecklist(applicationId: string): Promise<{
  items: AdmissionDocumentChecklistItem[];
  completeness: AdmissionDocumentCompleteness;
}> {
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

  const [{ data: requirements, error: reqError }, { data: documents, error: docsError }] =
    await Promise.all([
      supabase
        .from("admission_document_requirements")
        .select(
          `id, document_type_id, requirement_level, display_order, instructions, status,
           admission_document_types!admission_document_requirements_document_type_id_fkey!inner (
             id, code, name, category, status, allowed_mime_types, max_file_size_mb
           )`,
        )
        .eq("institution_id", institutionId)
        .eq("admission_program_offering_id", application.admission_program_offering_id)
        .eq("status", "ACTIVE")
        .order("display_order")
        .order("created_at"),
      supabase
        .from("admission_application_documents")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .order("version", { ascending: false }),
    ]);
  if (reqError || docsError) throw new AppError("INTERNAL_ERROR");

  const docs = (documents ?? []) as AdmissionApplicationDocument[];
  const byType = new Map<string, AdmissionApplicationDocument[]>();
  for (const doc of docs) {
    const list = byType.get(doc.document_type_id) ?? [];
    list.push(doc);
    byType.set(doc.document_type_id, list);
  }

  const items: AdmissionDocumentChecklistItem[] = [];
  const coveredTypes = new Set<string>();

  for (const row of requirements ?? []) {
    const docType = Array.isArray(row.admission_document_types)
      ? row.admission_document_types[0]
      : row.admission_document_types;
    if (!docType) continue;
    coveredTypes.add(row.document_type_id);
    const versions = byType.get(row.document_type_id) ?? [];
    const current = versions.find((v) => v.is_current) ?? null;
    let checklist_status: AdmissionDocumentChecklistItem["checklist_status"] = "MISSING";
    if (!current) {
      checklist_status =
        row.requirement_level === "OPTIONAL" ? "OPTIONAL_MISSING" : "MISSING";
    } else {
      checklist_status = current.document_status;
    }
    items.push({
      document_type_id: row.document_type_id,
      document_type_code: docType.code,
      document_type_name: docType.name,
      document_type_category: docType.category as AdmissionDocumentCategory,
      requirement_id: row.id,
      requirement_level: row.requirement_level,
      display_order: row.display_order,
      instructions: row.instructions,
      checklist_status,
      current_document: current,
      versions,
      allowed_mime_types: docType.allowed_mime_types ?? [...ADMISSION_DEFAULT_ALLOWED_MIME_TYPES],
      max_file_size_mb: docType.max_file_size_mb ?? ADMISSION_DEFAULT_MAX_FILE_SIZE_MB,
    });
  }

  for (const [documentTypeId, versions] of byType) {
    if (coveredTypes.has(documentTypeId)) continue;
    const current = versions.find((v) => v.is_current) ?? null;
    if (!current) continue;
    const { data: docType } = await supabase
      .from("admission_document_types")
      .select("code, name, category, allowed_mime_types, max_file_size_mb")
      .eq("id", documentTypeId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    items.push({
      document_type_id: documentTypeId,
      document_type_code: docType?.code ?? "UNKNOWN",
      document_type_name: docType?.name ?? "Ad-hoc document",
      document_type_category: (docType?.category as AdmissionDocumentCategory) ?? "OTHER",
      requirement_id: null,
      requirement_level: "AD_HOC",
      display_order: 9999,
      instructions: null,
      checklist_status: current.document_status,
      current_document: current,
      versions,
      allowed_mime_types: docType?.allowed_mime_types ?? [...ADMISSION_DEFAULT_ALLOWED_MIME_TYPES],
      max_file_size_mb: docType?.max_file_size_mb ?? ADMISSION_DEFAULT_MAX_FILE_SIZE_MB,
    });
  }

  items.sort((a, b) => a.display_order - b.display_order || a.document_type_name.localeCompare(b.document_type_name));
  return { items, completeness: computeAdmissionDocumentCompleteness(items) };
}

export async function uploadApplicationDocument(
  formData: FormData,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsDocumentsUploader();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const meta = parseOrThrow(admissionDocumentUploadMetaSchema, {
    applicationId: formData.get("applicationId"),
    documentTypeId: formData.get("documentTypeId"),
    documentRequirementId: formData.get("documentRequirementId") || undefined,
  });
  const file = formData.get("file");
  if (!(file instanceof File)) {
    throw new AppError("VALIDATION_ERROR", "A file is required.");
  }

  const supabase = await createAuthenticatedServerClient();
  const [{ data: application }, { data: docType }] = await Promise.all([
    supabase
      .from("admission_applications")
      .select("id, institution_id, admission_program_offering_id, status")
      .eq("id", meta.applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_document_types")
      .select("*")
      .eq("id", meta.documentTypeId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
  ]);
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
  if (!docType) throw new AppError("NOT_FOUND", "Document type was not found.");
  if (docType.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Inactive document types cannot accept uploads.");
  }

  let requirementId: string | null = meta.documentRequirementId ?? null;
  if (requirementId) {
    const { data: requirement } = await supabase
      .from("admission_document_requirements")
      .select("*")
      .eq("id", requirementId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!requirement) throw new AppError("NOT_FOUND", "Document requirement was not found.");
    if (requirement.document_type_id !== meta.documentTypeId) {
      throw new AppError("VALIDATION_ERROR", "Requirement does not match the document type.");
    }
    if (requirement.admission_program_offering_id !== application.admission_program_offering_id) {
      throw new AppError("VALIDATION_ERROR", "Requirement does not belong to this application.");
    }
  } else {
    const { data: requirement } = await supabase
      .from("admission_document_requirements")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", application.admission_program_offering_id)
      .eq("document_type_id", meta.documentTypeId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    requirementId = requirement?.id ?? null;
  }

  const buffer = await file.arrayBuffer();
  const mime = validateUploadFile(
    file,
    docType.allowed_mime_types ?? [...ADMISSION_DEFAULT_ALLOWED_MIME_TYPES],
    docType.max_file_size_mb ?? ADMISSION_DEFAULT_MAX_FILE_SIZE_MB,
    buffer,
  );

  const { data: existingCurrent } = await supabase
    .from("admission_application_documents")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("application_id", meta.applicationId)
    .eq("document_type_id", meta.documentTypeId)
    .eq("is_current", true)
    .maybeSingle();

  if (existingCurrent && existingCurrent.document_status === "VERIFIED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Verified documents cannot be replaced. Contact an Admissions Manager if a correction is needed.",
    );
  }
  if (
    existingCurrent &&
    existingCurrent.document_status !== "REJECTED" &&
    existingCurrent.document_status !== "UPLOADED"
  ) {
    // Allow replace for UPLOADED (staff correction) and REJECTED (resubmission).
    // UNDER_REVIEW must be rejected or verified first.
    if (existingCurrent.document_status === "UNDER_REVIEW") {
      throw new AppError(
        "VALIDATION_ERROR",
        "Document is under review. Reject it with a reason before requesting resubmission.",
      );
    }
  }

  const nextVersion = existingCurrent ? existingCurrent.version + 1 : 1;
  const storagePath = buildStoragePath({
    institutionId,
    applicationId: meta.applicationId,
    documentTypeId: meta.documentTypeId,
    version: nextVersion,
    fileName: file.name,
  });

  const { error: uploadError } = await supabase.storage
    .from(ADMISSION_DOCUMENTS_BUCKET)
    .upload(storagePath, buffer, {
      contentType: mime,
      upsert: false,
    });
  if (uploadError) {
    logger.error("Admissions document storage upload failed", {
      code: uploadError.message,
    });
    throw new AppError("INTERNAL_ERROR", "File upload failed. Please try again.");
  }

  if (existingCurrent) {
    const { error: demoteError } = await supabase
      .from("admission_application_documents")
      .update({ is_current: false })
      .eq("id", existingCurrent.id)
      .eq("institution_id", institutionId)
      .eq("is_current", true);
    if (demoteError) {
      await removeOrphanObject(ADMISSION_DOCUMENTS_BUCKET, storagePath);
      mapWriteError(demoteError, "Unable to replace the previous document version.");
    }
  }

  const { data: row, error: insertError } = await supabase
    .from("admission_application_documents")
    .insert({
      institution_id: institutionId,
      application_id: meta.applicationId,
      document_type_id: meta.documentTypeId,
      document_requirement_id: requirementId,
      storage_bucket: ADMISSION_DOCUMENTS_BUCKET,
      storage_path: storagePath,
      original_file_name: sanitizeFileName(file.name),
      mime_type: mime,
      file_size_bytes: buffer.byteLength,
      document_status: "UPLOADED",
      version: nextVersion,
      is_current: true,
      submitted_at: new Date().toISOString(),
      submitted_by: ctx.session.user.id,
    })
    .select("*")
    .single();

  if (insertError || !row) {
    if (existingCurrent) {
      await supabase
        .from("admission_application_documents")
        .update({ is_current: true })
        .eq("id", existingCurrent.id)
        .eq("institution_id", institutionId);
    }
    await removeOrphanObject(ADMISSION_DOCUMENTS_BUCKET, storagePath);
    mapWriteError(insertError, "A document version conflict occurred.");
  }

  await supabase.from("admission_document_verification_events").insert({
    institution_id: institutionId,
    application_document_id: row!.id,
    from_status: null,
    to_status: "UPLOADED",
    reason: existingCurrent ? "Replacement upload" : "Initial upload",
    remarks: null,
    performed_by: ctx.session.user.id,
  });

  await audit(
    ctx.session,
    existingCurrent ? "APPLICATION_DOCUMENT_REPLACED" : "APPLICATION_DOCUMENT_UPLOADED",
    row!.id,
    existingCurrent
      ? {
          id: existingCurrent.id,
          version: existingCurrent.version,
          status: existingCurrent.document_status,
        }
      : null,
    {
      id: row!.id,
      application_id: row!.application_id,
      document_type_id: row!.document_type_id,
      version: row!.version,
      status: row!.document_status,
      original_file_name: row!.original_file_name,
      mime_type: row!.mime_type,
      file_size_bytes: row!.file_size_bytes,
    },
  );

  return row as AdmissionApplicationDocument;
}

export async function getSecureDocumentUrl(documentId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_application_documents")
    .select("id, storage_bucket, storage_path, original_file_name, mime_type")
    .eq("id", documentId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!row) throw new AppError("NOT_FOUND", "Document was not found.");

  const { data: signed, error: signError } = await supabase.storage
    .from(row.storage_bucket)
    .createSignedUrl(row.storage_path, SIGNED_URL_TTL_SECONDS);
  if (signError || !signed?.signedUrl) {
    logger.error("Admissions document signed URL failed", { code: signError?.message });
    throw new AppError("INTERNAL_ERROR", "Unable to create a secure download link.");
  }

  return {
    url: signed.signedUrl,
    expiresInSeconds: SIGNED_URL_TTL_SECONDS,
    fileName: row.original_file_name,
    mimeType: row.mime_type,
  };
}

export async function transitionApplicationDocument(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsDocumentsVerifier();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw =
    input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionDocumentVerifySchema, {
    id: raw.id,
    toStatus: raw.toStatus,
    reason: raw.reason,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();

  const { data: row, error } = await supabase.rpc("transition_admission_application_document", {
    p_document_id: data.id,
    p_to_status: data.toStatus,
    p_reason: data.reason ?? null,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error, "Unable to transition document status.");

  const result = (Array.isArray(row) ? row[0] : row) as AdmissionApplicationDocument | null;
  if (!result) throw new AppError("INTERNAL_ERROR");
  return result;
}

export async function verifyApplicationDocument(
  input: unknown,
  clientInstitutionId: string,
) {
  return transitionApplicationDocument(
    { ...(input as object), toStatus: "VERIFIED" },
    clientInstitutionId,
  );
}

export async function rejectApplicationDocument(
  input: unknown,
  clientInstitutionId: string,
) {
  return transitionApplicationDocument(
    { ...(input as object), toStatus: "REJECTED" },
    clientInstitutionId,
  );
}

export async function markApplicationDocumentUnderReview(
  input: unknown,
  clientInstitutionId: string,
) {
  return transitionApplicationDocument(
    { ...(input as object), toStatus: "UNDER_REVIEW" },
    clientInstitutionId,
  );
}

export async function listDocumentVerificationEvents(documentId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: doc } = await supabase
    .from("admission_application_documents")
    .select("id")
    .eq("id", documentId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!doc) throw new AppError("NOT_FOUND", "Document was not found.");

  const { data, error } = await supabase
    .from("admission_document_verification_events")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_document_id", documentId)
    .order("performed_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionDocumentVerificationEvent[];
}

export function isAllowedDocumentTransition(
  from: AdmissionApplicationDocumentStatus,
  to: AdmissionApplicationDocumentStatus,
) {
  if (to === "UNDER_REVIEW") return from === "UPLOADED";
  if (to === "VERIFIED") return from === "UPLOADED" || from === "UNDER_REVIEW";
  if (to === "REJECTED") return from === "UPLOADED" || from === "UNDER_REVIEW";
  return false;
}
