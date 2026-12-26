import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { createManualJob } from "@/server/services/admissions/communications/jobs";
import { createDocumentUploadAccess } from "@/server/services/admissions/document-upload-portal";
import { resolveDefaultTemplateId } from "@/server/services/admissions/communications/default-templates";
import type { RoleCode } from "@/types/roles";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

export type MissingRequiredDocument = {
  documentTypeId: string;
  code: string;
  name: string;
};

/**
 * Required document types for the application's offering that have no current
 * upload, or whose current upload was rejected. Scoped to `institutionId`.
 * Used by the communications worker (`{{missing_documents}}`) and by the
 * staff "Request Documents" action.
 */
export async function listMissingRequiredDocuments(
  service: ServiceClient,
  institutionId: string,
  applicationId: string,
): Promise<MissingRequiredDocument[]> {
  const { data: application } = await service
    .from("admission_applications")
    .select("id, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) return [];

  const [{ data: requirements }, { data: documents }] = await Promise.all([
    service
      .from("admission_document_requirements")
      .select(
        `document_type_id, display_order,
         admission_document_types!admission_document_requirements_document_type_id_fkey!inner (
           id, code, name, status
         )`,
      )
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", application.admission_program_offering_id)
      .eq("requirement_level", "REQUIRED")
      .eq("status", "ACTIVE")
      .order("display_order"),
    service
      .from("admission_application_documents")
      .select("document_type_id, document_status")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .eq("is_current", true),
  ]);

  const currentByType = new Map<string, string>();
  for (const doc of documents ?? []) {
    currentByType.set(doc.document_type_id as string, doc.document_status as string);
  }

  const missing: MissingRequiredDocument[] = [];
  for (const row of requirements ?? []) {
    const docType = Array.isArray(row.admission_document_types)
      ? row.admission_document_types[0]
      : row.admission_document_types;
    if (!docType || docType.status !== "ACTIVE") continue;
    const status = currentByType.get(row.document_type_id as string);
    if (status && status !== "REJECTED") continue;
    missing.push({
      documentTypeId: row.document_type_id as string,
      code: docType.code as string,
      name: docType.name as string,
    });
  }
  return missing;
}

export type RequestDocumentsResult = {
  queued: boolean;
  jobId: string | null;
  requested: Array<{ code: string; name: string }>;
  message: string;
};

/**
 * Queues the "Documents Required" EMAIL (no mailto) for an application.
 * The message lists the required documents still missing/rejected at send
 * time; the staff selection is validated against that list and audited.
 *
 * A secure, expiring upload link (`/documents/<token>`) is minted per request;
 * only its hash is stored, and the raw URL is passed to the template as the
 * one-time `documents_url` variable override.
 */
export async function requestApplicationDocuments(input: {
  applicationId: string;
  documentTypeIds: string[];
}): Promise<RequestDocumentsResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const missing = await listMissingRequiredDocuments(service, institutionId, input.applicationId);
  const selectedIds = new Set(input.documentTypeIds);
  const requested = missing.filter((doc) => selectedIds.has(doc.documentTypeId));
  if (requested.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      missing.length === 0
        ? "No required documents are missing for this application."
        : "Select at least one missing required document.",
    );
  }

  const templateId = await resolveDefaultTemplateId(institutionId, "DOCUMENTS_REQUIRED");
  if (!templateId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "No active Documents Required email template. Install defaults under Automation → Templates.",
    );
  }

  const { data: pending } = await service
    .from("admission_communication_jobs")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("application_id", input.applicationId)
    .eq("template_id", templateId)
    .in("status", ["PENDING", "PROCESSING"])
    .limit(1);
  if ((pending ?? []).length > 0) {
    throw new AppError("CONFLICT", "A documents request email is already queued for this application.");
  }

  const requestedSummary = requested.map((doc) => ({ code: doc.code, name: doc.name }));
  let jobId: string | null = null;
  let queueFailure: string | null = null;
  try {
    // Mint a hashed, expiring portal link scoped to the requested documents;
    // the raw URL travels only inside the queued job's variable overrides.
    const access = await createDocumentUploadAccess({
      applicationId: input.applicationId,
      documentTypeIds: requested.map((doc) => doc.documentTypeId),
    });
    const job = await createManualJob({
      templateId,
      channel: "EMAIL",
      recipientType: "APPLICANT",
      applicationId: input.applicationId,
      variableOverrides: { documents_url: access.documentsUrl },
    });
    jobId = job.id;
  } catch (error) {
    queueFailure = error instanceof AppError ? error.safeMessage : "Email could not be queued.";
    logger.warn("Documents request email not queued", {
      code: error instanceof AppError ? error.code : "UNKNOWN",
    });
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "APPLICATION_DOCUMENTS_REQUESTED",
    entityType: "ADMISSION_APPLICATION",
    entityId: input.applicationId,
    after: {
      requested: requestedSummary,
      job_id: jobId,
      queued: Boolean(jobId),
      queue_failure: queueFailure,
    },
  });

  if (!jobId) {
    return {
      queued: false,
      jobId: null,
      requested: requestedSummary,
      message: `Request recorded in the audit log but the email was not queued: ${queueFailure}`,
    };
  }
  return {
    queued: true,
    jobId,
    requested: requestedSummary,
    message: `Documents request email queued for ${requested.map((d) => d.name).join(", ")}.`,
  };
}

/**
 * After APPLICATION_SUBMITTED: if mandatory documents are outstanding, emit
 * APPLICATION_DOCUMENTS_REQUIRED exactly once for that outstanding set.
 * Does not fire when nothing is missing. Safe under re-submit / retries.
 */
export async function maybeEmitDocumentsRequiredAfterSubmission(input: {
  institutionId: string;
  applicationId: string;
}): Promise<{ emitted: boolean }> {
  if (!isPublicSupabaseConfigured()) return { emitted: false };
  const service = createServiceRoleClient();
  const missing = await listMissingRequiredDocuments(
    service,
    input.institutionId,
    input.applicationId,
  );
  if (missing.length === 0) return { emitted: false };

  const setKey = missing
    .map((doc) => doc.documentTypeId)
    .sort()
    .join(",");
  const eventKey = `APPLICATION_DOCUMENTS_REQUIRED:${input.applicationId}:${setKey}`;

  try {
    const { error } = await service.rpc("admissions_emit_domain_event", {
      p_institution_id: input.institutionId,
      p_event_type: "APPLICATION_DOCUMENTS_REQUIRED",
      p_aggregate_type: "ADMISSION_APPLICATION",
      p_aggregate_id: input.applicationId,
      p_event_key: eventKey,
      p_payload: {
        application_id: input.applicationId,
        missing_document_type_ids: missing.map((doc) => doc.documentTypeId),
        missing_documents: missing.map((doc) => doc.name).join(", "),
        document_names: missing.map((doc) => doc.name),
      },
    });
    if (error) {
      // Unique event_key → already emitted for this outstanding set.
      if (error.code === "23505") return { emitted: false };
      logger.warn("APPLICATION_DOCUMENTS_REQUIRED emit failed", { code: error.code });
      return { emitted: false };
    }
    return { emitted: true };
  } catch {
    return { emitted: false };
  }
}
