import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { resolveAppUrl } from "@/lib/env/app-url";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  sanitizeAdmissionFileName,
  validateAdmissionUpload,
} from "@/lib/admissions/document-file-policy";
import {
  buildDocumentsPortalUrl,
  clampDocumentUploadExpiryHours,
  documentUploadExpiresAt,
  hashDocumentUploadToken,
  mintDocumentUploadRawToken,
  normalizeDocumentUploadToken,
} from "@/lib/admissions/document-upload-token";
import {
  canStudentUploadForStatus,
  portalAllowedExtensions,
  safePortalRejectionReason,
  sortPortalItems,
  type DocumentPortalItem,
  type DocumentPortalItemStatus,
  type DocumentPortalUploadResult,
  type DocumentPortalView,
} from "@/lib/admissions/document-upload-portal";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsApplicationsWriter,
  requireAdmissionsLeadOpsManager,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { selectWithOptionalScope } from "@/server/identity/service-scope";
import {
  buildAdmissionDocumentStoragePath,
  removeOrphanAdmissionDocumentObject,
} from "@/server/services/admissions/application-documents";
import { consumeAdmissionApiRateLimit } from "@/server/services/admissions/rate-limit";
import {
  ADMISSION_DEFAULT_ALLOWED_MIME_TYPES,
  ADMISSION_DEFAULT_MAX_FILE_SIZE_MB,
  ADMISSION_DOCUMENTS_BUCKET,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

export type {
  DocumentPortalItem,
  DocumentPortalUploadResult,
  DocumentPortalView,
} from "@/lib/admissions/document-upload-portal";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** One generic message for unknown / revoked / expired / mismatched links. */
const INVALID_LINK = "This documents link is not valid or has expired.";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function invalidLink(): never {
  throw new AppError("NOT_FOUND", INVALID_LINK);
}

// ---------------------------------------------------------------------------
// Staff: mint a portal link
// ---------------------------------------------------------------------------

export type CreateDocumentUploadAccessInput = {
  applicationId: string;
  /** Restrict the portal to these document types. Omit for the full checklist. */
  documentTypeIds?: string[] | null;
  expiresInHours?: number;
};

export type DocumentUploadAccess = {
  /** Returned once for delivery (email); never persisted. */
  rawToken: string;
  documentsUrl: string;
  expiresAt: string;
};

async function requireDocumentAccessStaff(): Promise<AdmissionsAccessContext> {
  try {
    return await requireAdmissionsLeadOpsManager();
  } catch {
    return requireAdmissionsApplicationsWriter();
  }
}

type PortalApplication = {
  id: string;
  institution_id: string;
  applicant_id: string;
  application_number: string;
  status: string;
  admission_program_offering_id: string;
  scope_id?: string | null;
};

async function loadPortalApplication(
  service: ServiceClient,
  institutionId: string,
  applicationId: string,
  applicantId?: string,
): Promise<PortalApplication | null> {
  const { data, error } = await selectWithOptionalScope(
    (columns) => {
      let query = service
        .from("admission_applications")
        .select(columns)
        .eq("id", applicationId)
        .eq("institution_id", institutionId);
      if (applicantId) query = query.eq("applicant_id", applicantId);
      return query.maybeSingle();
    },
    "id, institution_id, applicant_id, application_number, status, admission_program_offering_id",
  );
  if (error) {
    logger.error("Document portal application lookup failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data as PortalApplication | null) ?? null;
}

/**
 * Mints a one-time-visible secure upload link for an application. Only the
 * SHA-256 hash is stored. Any earlier PENDING link for the application is
 * revoked so a single live link exists per application.
 */
export async function createDocumentUploadAccess(
  input: CreateDocumentUploadAccessInput,
): Promise<DocumentUploadAccess> {
  requireConfigured();
  const ctx = await requireDocumentAccessStaff();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  if (!UUID_RE.test(input.applicationId ?? "")) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  const authed = await createAuthenticatedServerClient();
  const { data: visibleApp, error: visibleErr } = await authed
    .from("admission_applications")
    .select("id")
    .eq("id", input.applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (visibleErr) {
    logger.error("Document portal application RLS check failed", { code: visibleErr.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!visibleApp) throw new AppError("NOT_FOUND", "Application was not found.");

  const application = await loadPortalApplication(service, institutionId, input.applicationId);
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
  if (application.status === "CANCELLED") {
    throw new AppError("CONFLICT", "Cancelled applications cannot receive a documents link.");
  }

  let requestedIds: string[] | null = null;
  if (input.documentTypeIds && input.documentTypeIds.length > 0) {
    const unique = Array.from(new Set(input.documentTypeIds));
    if (unique.some((id) => !UUID_RE.test(id))) {
      throw new AppError("VALIDATION_ERROR", "Select valid document types.");
    }
    const requirements = await loadOfferingRequirements(service, application);
    const allowed = new Set(requirements.map((row) => row.documentTypeId));
    if (unique.some((id) => !allowed.has(id))) {
      throw new AppError("VALIDATION_ERROR", "A selected document is not part of this application's checklist.");
    }
    requestedIds = unique;
  }

  const hours = clampDocumentUploadExpiryHours(input.expiresInHours);
  const expiresAt = documentUploadExpiresAt(hours);
  const rawToken = mintDocumentUploadRawToken();

  // Supersede any live link for this application (one active link at a time).
  const { error: revokeError } = await service
    .from("admission_document_upload_tokens")
    .update({ status: "REVOKED" })
    .eq("institution_id", institutionId)
    .eq("application_id", application.id)
    .eq("status", "PENDING");
  if (revokeError) {
    logger.error("Document portal link supersede failed", { code: revokeError.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to create the documents link.");
  }

  const { data: row, error } = await service
    .from("admission_document_upload_tokens")
    .insert({
      institution_id: institutionId,
      application_id: application.id,
      applicant_id: application.applicant_id,
      token_hash: hashDocumentUploadToken(rawToken),
      expires_at: expiresAt,
      status: "PENDING",
      requested_document_type_ids: requestedIds,
      created_by: ctx.session.user.id,
    })
    .select("id")
    .single();
  if (error || !row) {
    logger.error("Document portal link create failed", { code: error?.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to create the documents link.");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "DOCUMENT_UPLOAD_LINK_CREATED",
    entityType: "ADMISSION_APPLICATION",
    entityId: application.id,
    after: {
      link_id: row.id as string,
      expires_at: expiresAt,
      requested_document_type_ids: requestedIds,
    },
  });

  return {
    rawToken,
    documentsUrl: buildDocumentsPortalUrl(resolveAppUrl(), rawToken),
    expiresAt,
  };
}

/**
 * Service-role mint for automated DOCUMENTS_REQUIRED jobs (no staff session).
 * Same security model as staff mint: hash stored, raw token returned once.
 */
export async function mintDocumentUploadAccessSystem(input: {
  institutionId: string;
  applicationId: string;
  documentTypeIds?: string[] | null;
  createdByUserId?: string | null;
  expiresInHours?: number;
}): Promise<DocumentUploadAccess> {
  requireConfigured();
  const service = createServiceRoleClient();
  if (!UUID_RE.test(input.applicationId ?? "")) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  const application = await loadPortalApplication(
    service,
    input.institutionId,
    input.applicationId,
  );
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
  if (application.status === "CANCELLED") {
    throw new AppError("CONFLICT", "Cancelled applications cannot receive a documents link.");
  }

  let requestedIds: string[] | null = null;
  if (input.documentTypeIds && input.documentTypeIds.length > 0) {
    const unique = Array.from(new Set(input.documentTypeIds));
    if (unique.some((id) => !UUID_RE.test(id))) {
      throw new AppError("VALIDATION_ERROR", "Select valid document types.");
    }
    requestedIds = unique;
  }

  const hours = clampDocumentUploadExpiryHours(input.expiresInHours);
  const expiresAt = documentUploadExpiresAt(hours);
  const rawToken = mintDocumentUploadRawToken();

  await service
    .from("admission_document_upload_tokens")
    .update({ status: "REVOKED" })
    .eq("institution_id", input.institutionId)
    .eq("application_id", application.id)
    .eq("status", "PENDING");

  const { data: row, error } = await service
    .from("admission_document_upload_tokens")
    .insert({
      institution_id: input.institutionId,
      application_id: application.id,
      applicant_id: application.applicant_id,
      token_hash: hashDocumentUploadToken(rawToken),
      expires_at: expiresAt,
      status: "PENDING",
      requested_document_type_ids: requestedIds,
      created_by: input.createdByUserId ?? null,
    })
    .select("id")
    .single();
  if (error || !row) {
    logger.error("System document portal link create failed", { code: error?.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to create the documents link.");
  }

  return {
    rawToken,
    documentsUrl: buildDocumentsPortalUrl(resolveAppUrl(), rawToken),
    expiresAt,
  };
}

// ---------------------------------------------------------------------------
// Checklist loading (service role; always institution + application scoped)
// ---------------------------------------------------------------------------

type RequirementRow = {
  documentTypeId: string;
  requirementId: string;
  requirementLevel: "REQUIRED" | "OPTIONAL";
  displayOrder: number;
  name: string;
  allowedMimeTypes: string[];
  maxFileSizeMb: number;
};

async function loadOfferingRequirements(
  service: ServiceClient,
  application: PortalApplication,
): Promise<RequirementRow[]> {
  const { data, error } = await service
    .from("admission_document_requirements")
    .select(
      `id, document_type_id, requirement_level, display_order,
       admission_document_types!admission_document_requirements_document_type_id_fkey!inner (
         id, name, status, allowed_mime_types, max_file_size_mb
       )`,
    )
    .eq("institution_id", application.institution_id)
    .eq("admission_program_offering_id", application.admission_program_offering_id)
    .eq("status", "ACTIVE")
    .order("display_order")
    .order("created_at");
  if (error) {
    logger.error("Document portal requirements lookup failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const rows: RequirementRow[] = [];
  for (const row of data ?? []) {
    const docType = Array.isArray(row.admission_document_types)
      ? row.admission_document_types[0]
      : row.admission_document_types;
    if (!docType || docType.status !== "ACTIVE") continue;
    rows.push({
      documentTypeId: row.document_type_id as string,
      requirementId: row.id as string,
      requirementLevel: row.requirement_level === "OPTIONAL" ? "OPTIONAL" : "REQUIRED",
      displayOrder: Number(row.display_order ?? 100),
      name: docType.name as string,
      allowedMimeTypes:
        (docType.allowed_mime_types as string[] | null) ?? [...ADMISSION_DEFAULT_ALLOWED_MIME_TYPES],
      maxFileSizeMb: Number(docType.max_file_size_mb ?? ADMISSION_DEFAULT_MAX_FILE_SIZE_MB),
    });
  }
  return rows;
}

type CurrentDocumentRow = {
  id: string;
  document_type_id: string;
  document_status: DocumentPortalItemStatus;
  version: number;
  rejection_reason: string | null;
  original_file_name: string | null;
  submitted_at: string | null;
};

async function loadCurrentDocuments(
  service: ServiceClient,
  application: PortalApplication,
): Promise<Map<string, CurrentDocumentRow>> {
  // Explicit allow-list: no storage path, verifier ids or remarks.
  const { data, error } = await service
    .from("admission_application_documents")
    .select("id, document_type_id, document_status, version, rejection_reason, original_file_name, submitted_at")
    .eq("institution_id", application.institution_id)
    .eq("application_id", application.id)
    .eq("is_current", true);
  if (error) {
    logger.error("Document portal documents lookup failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const map = new Map<string, CurrentDocumentRow>();
  for (const row of (data ?? []) as CurrentDocumentRow[]) map.set(row.document_type_id, row);
  return map;
}

// ---------------------------------------------------------------------------
// Token resolution
// ---------------------------------------------------------------------------

type TokenRow = {
  id: string;
  institution_id: string;
  application_id: string;
  applicant_id: string;
  expires_at: string;
  status: "PENDING" | "USED" | "REVOKED" | "EXPIRED";
  requested_document_type_ids: string[] | null;
};

type ResolvedPortal = {
  tokenHash: string;
  token: TokenRow;
  application: PortalApplication;
};

async function enforceRateLimit(kind: string, tokenHash: string, limit: number) {
  const ok = await consumeAdmissionApiRateLimit({
    bucketKey: `docs:${kind}:${tokenHash.slice(0, 32)}`,
    limit,
    windowSeconds: 60,
  });
  if (!ok) throw new AppError("RATE_LIMITED");
}

/** Every failure here is the same generic NOT_FOUND (no token-state oracle). */
async function resolveToken(service: ServiceClient, tokenHash: string): Promise<ResolvedPortal> {
  const { data, error } = await service
    .from("admission_document_upload_tokens")
    .select("id, institution_id, application_id, applicant_id, expires_at, status, requested_document_type_ids")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error) {
    logger.error("Document portal token lookup failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const token = data as TokenRow | null;
  if (!token) return invalidLink();
  if (token.status === "REVOKED" || token.status === "EXPIRED") return invalidLink();
  if (new Date(token.expires_at).getTime() <= Date.now()) {
    if (token.status === "PENDING") {
      await service
        .from("admission_document_upload_tokens")
        .update({ status: "EXPIRED" })
        .eq("id", token.id)
        .eq("status", "PENDING");
    }
    return invalidLink();
  }

  // Institution + application + applicant scoped; never trust the token alone.
  const application = await loadPortalApplication(
    service,
    token.institution_id,
    token.application_id,
    token.applicant_id,
  );
  if (!application || application.status === "CANCELLED") return invalidLink();
  return { tokenHash, token, application };
}

type Checklist = {
  items: DocumentPortalItem[];
  requiredTotal: number;
  requiredReceived: number;
  /** True when no in-scope item is still missing or rejected. */
  complete: boolean;
};

async function buildChecklist(service: ServiceClient, resolved: ResolvedPortal): Promise<Checklist> {
  const { token, application } = resolved;
  const [requirements, current] = await Promise.all([
    loadOfferingRequirements(service, application),
    loadCurrentDocuments(service, application),
  ]);

  const scope =
    token.requested_document_type_ids && token.requested_document_type_ids.length > 0
      ? new Set(token.requested_document_type_ids)
      : null;
  const uploadsOpen = token.status === "PENDING";

  const items: DocumentPortalItem[] = [];
  const seen = new Set<string>();
  for (const req of requirements) {
    if (scope && !scope.has(req.documentTypeId)) continue;
    if (seen.has(req.documentTypeId)) continue;
    seen.add(req.documentTypeId);
    const doc = current.get(req.documentTypeId);
    const status: DocumentPortalItemStatus = doc ? doc.document_status : "MISSING";
    items.push({
      documentTypeId: req.documentTypeId,
      name: req.name,
      requirementLevel: req.requirementLevel,
      status,
      canUpload: uploadsOpen && canStudentUploadForStatus(status),
      rejectionReason: status === "REJECTED" ? safePortalRejectionReason(doc?.rejection_reason) : null,
      uploadedFileName: doc ? doc.original_file_name : null,
      uploadedAt: doc ? doc.submitted_at : null,
      allowedExtensions: portalAllowedExtensions(req.allowedMimeTypes),
      maxFileSizeMb: req.maxFileSizeMb,
    });
  }

  const sorted = sortPortalItems(items);
  const required = sorted.filter((item) => item.requirementLevel === "REQUIRED");
  const needsAction = (item: DocumentPortalItem) =>
    item.status === "MISSING" || item.status === "REJECTED";
  // Scoped links are complete when every requested document is in; full links
  // when every required document is in.
  const complete = (scope ? sorted : required).every((item) => !needsAction(item));
  return {
    items: sorted,
    requiredTotal: required.length,
    requiredReceived: required.filter((item) => !needsAction(item)).length,
    complete,
  };
}

async function institutionName(service: ServiceClient, institutionId: string) {
  const { data } = await service
    .from("institutions")
    .select("name")
    .eq("id", institutionId)
    .maybeSingle();
  return (data?.name as string | null | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Public (token holder): service role only. No staff session.
// ---------------------------------------------------------------------------

/** Safe checklist for the student: no staff notes, remarks, lead source or storage paths. */
export async function resolveDocumentPortalByToken(rawToken: string): Promise<DocumentPortalView> {
  requireConfigured();
  const token = normalizeDocumentUploadToken(rawToken);
  if (!token) return invalidLink();
  const tokenHash = hashDocumentUploadToken(token);
  await enforceRateLimit("view", tokenHash, 60);

  const service = createServiceRoleClient();
  const resolved = await resolveToken(service, tokenHash);
  const checklist = await buildChecklist(service, resolved);
  return {
    institutionName: await institutionName(service, resolved.token.institution_id),
    applicationNumber: resolved.application.application_number,
    expiresAt: resolved.token.expires_at,
    uploadsOpen: resolved.token.status === "PENDING",
    requiredTotal: checklist.requiredTotal,
    requiredReceived: checklist.requiredReceived,
    items: checklist.items,
  };
}

function mapWriteError(error: { message?: string; code?: string } | null): never {
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "This document was just updated. Refresh the page and try again.");
  }
  if ((error?.message ?? "").includes("ADMISSIONS_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "This document cannot be uploaded right now.");
  }
  logger.error("Document portal write failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR", "Upload failed. Please try again.");
}

export async function uploadDocumentByToken(input: {
  rawToken: string;
  documentTypeId: string;
  file: File;
}): Promise<DocumentPortalUploadResult> {
  requireConfigured();
  const token = normalizeDocumentUploadToken(input.rawToken);
  if (!token) return invalidLink();
  const tokenHash = hashDocumentUploadToken(token);
  await enforceRateLimit("upload", tokenHash, 12);

  const service = createServiceRoleClient();
  const resolved = await resolveToken(service, tokenHash);
  const { application } = resolved;
  const institutionId = application.institution_id;

  if (resolved.token.status !== "PENDING") {
    throw new AppError("VALIDATION_ERROR", "This link no longer accepts uploads. Contact Admissions.");
  }
  if (!UUID_RE.test(input.documentTypeId ?? "")) {
    throw new AppError("VALIDATION_ERROR", "Select a document to upload.");
  }
  if (!(input.file instanceof File)) {
    throw new AppError("VALIDATION_ERROR", "A file is required.");
  }

  const scope = resolved.token.requested_document_type_ids;
  if (scope && scope.length > 0 && !scope.includes(input.documentTypeId)) {
    throw new AppError("VALIDATION_ERROR", "That document is not part of this request.");
  }

  const requirements = await loadOfferingRequirements(service, application);
  const requirement = requirements.find((row) => row.documentTypeId === input.documentTypeId);
  if (!requirement) {
    throw new AppError("VALIDATION_ERROR", "That document is not part of this request.");
  }

  const currentDocs = await loadCurrentDocuments(service, application);
  const existing = currentDocs.get(input.documentTypeId) ?? null;
  const status: DocumentPortalItemStatus = existing ? existing.document_status : "MISSING";
  if (!canStudentUploadForStatus(status)) {
    throw new AppError(
      "VALIDATION_ERROR",
      status === "VERIFIED"
        ? "This document is already verified."
        : "This document has already been received and is awaiting review.",
    );
  }

  const buffer = await input.file.arrayBuffer();
  const mime = validateAdmissionUpload({
    fileName: input.file.name,
    declaredType: input.file.type,
    fileSize: input.file.size,
    buffer,
    allowedMimeTypes: requirement.allowedMimeTypes,
    maxFileSizeMb: requirement.maxFileSizeMb,
    requireSniffedContent: true,
  });

  const nextVersion = existing ? existing.version + 1 : 1;
  const storagePath = buildAdmissionDocumentStoragePath({
    institutionId,
    applicationId: application.id,
    documentTypeId: input.documentTypeId,
    version: nextVersion,
    fileName: input.file.name,
  });

  const { error: uploadError } = await service.storage
    .from(ADMISSION_DOCUMENTS_BUCKET)
    .upload(storagePath, buffer, { contentType: mime, upsert: false });
  if (uploadError) {
    logger.error("Document portal storage upload failed", { code: uploadError.message });
    throw new AppError("INTERNAL_ERROR", "File upload failed. Please try again.");
  }

  if (existing) {
    const { error: demoteError } = await service
      .from("admission_application_documents")
      .update({ is_current: false })
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .eq("is_current", true)
      .eq("document_status", "REJECTED");
    if (demoteError) {
      await removeOrphanAdmissionDocumentObject(ADMISSION_DOCUMENTS_BUCKET, storagePath);
      mapWriteError(demoteError);
    }
  }

  const applicationScopeId = typeof application.scope_id === "string" ? application.scope_id : null;
  const { data: row, error: insertError } = await service
    .from("admission_application_documents")
    .insert({
      institution_id: institutionId,
      application_id: application.id,
      document_type_id: input.documentTypeId,
      document_requirement_id: requirement.requirementId,
      storage_bucket: ADMISSION_DOCUMENTS_BUCKET,
      storage_path: storagePath,
      original_file_name: sanitizeAdmissionFileName(input.file.name),
      mime_type: mime,
      file_size_bytes: buffer.byteLength,
      document_status: "UPLOADED",
      version: nextVersion,
      is_current: true,
      submitted_at: new Date().toISOString(),
      submitted_by: null,
      ...(applicationScopeId ? { scope_id: applicationScopeId } : {}),
    })
    .select("id, document_type_id, document_status, version")
    .single();

  if (insertError || !row) {
    if (existing) {
      await service
        .from("admission_application_documents")
        .update({ is_current: true })
        .eq("id", existing.id)
        .eq("institution_id", institutionId);
    }
    await removeOrphanAdmissionDocumentObject(ADMISSION_DOCUMENTS_BUCKET, storagePath);
    mapWriteError(insertError);
  }
  const created = row as { id: string; document_type_id: string; document_status: string; version: number };

  await service.from("admission_document_verification_events").insert({
    institution_id: institutionId,
    application_document_id: created.id,
    from_status: null,
    to_status: "UPLOADED",
    reason: existing ? "Applicant re-upload via secure link" : "Applicant upload via secure link",
    remarks: null,
    performed_by: null,
  });

  await writeAuditLog({
    institutionId,
    actorUserId: null,
    actorRole: null,
    action: existing ? "APPLICATION_DOCUMENT_REPLACED_BY_APPLICANT" : "APPLICATION_DOCUMENT_UPLOADED_BY_APPLICANT",
    entityType: "ADMISSION_APPLICATION_DOCUMENT",
    entityId: created.id,
    before: existing
      ? { id: existing.id, version: existing.version, status: existing.document_status }
      : null,
    after: {
      application_id: application.id,
      document_type_id: input.documentTypeId,
      version: created.version,
      status: "UPLOADED",
      mime_type: mime,
      file_size_bytes: buffer.byteLength,
      link_id: resolved.token.id,
    },
  });

  // Mark the link USED once nothing in scope is missing/rejected.
  const checklist = await buildChecklist(service, resolved);
  await service
    .from("admission_document_upload_tokens")
    .update({
      last_used_at: new Date().toISOString(),
      ...(checklist.complete ? { status: "USED" } : {}),
    })
    .eq("id", resolved.token.id)
    .eq("institution_id", institutionId)
    .eq("status", "PENDING");

  return { documentTypeId: input.documentTypeId, status: "UPLOADED" };
}
