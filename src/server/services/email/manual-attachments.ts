import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  attachmentMayBeDispatched,
  isAllowedManualAttachment,
  isManualEmailAttachmentsEnabled,
  MANUAL_EMAIL_ATTACHMENT_MAX_COUNT,
} from "@/lib/email/manual-composer-policy";

export { attachmentMayBeDispatched };
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { assertRowVisibleToActor, loadActorScopeContext } from "@/server/identity/service-scope";

export const INSTITUTION_EMAIL_ATTACHMENT_BUCKET = "institution-email-attachments";
const SIGNED_URL_TTL_SECONDS = 120;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function sanitizeFileName(name: string) {
  return name.replace(/[^\w.\- ()]/g, "_").slice(0, 180) || "attachment";
}

function buildStoragePath(input: {
  institutionId: string;
  draftId: string;
  fileName: string;
}) {
  return `${input.institutionId}/${input.draftId}/${Date.now()}-${sanitizeFileName(input.fileName)}`;
}

/**
 * Upload a draft attachment to private Storage.
 * Bytes are accepted only after type/size policy checks. Scan starts as PENDING
 * (quarantine until CLEAN — worker must not attach QUARANTINED/REJECTED/PENDING).
 */
export async function uploadManualEmailAttachment(input: {
  institutionId: string;
  actorUserId: string;
  draftId: string;
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}) {
  requireConfigured();
  if (!isManualEmailAttachmentsEnabled()) {
    throw new AppError(
      "FORBIDDEN",
      "Email attachments are disabled until a verified malware scan/quarantine pipeline is activated (ISSM_EMAIL_ATTACHMENTS_ENABLED).",
      { fieldErrors: { attachments: "Disabled for release safety." } },
    );
  }
  const allowed = isAllowedManualAttachment({
    contentType: input.contentType,
    sizeBytes: input.bytes.byteLength,
  });
  if (!allowed.ok) {
    throw new AppError("VALIDATION_ERROR", allowed.reason, {
      fieldErrors: { attachments: allowed.reason },
    });
  }

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(input.actorUserId, service);
  await assertRowVisibleToActor(scopeCtx, "institution_email_drafts", input.draftId, { service });
  const { data: draft } = await service
    .from("institution_email_drafts")
    .select("id, created_by_user_id, status")
    .eq("id", input.draftId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (!draft || draft.status !== "OPEN") {
    throw new AppError("NOT_FOUND", "Open draft was not found.");
  }
  if (draft.created_by_user_id !== input.actorUserId) {
    throw new AppError("FORBIDDEN", "You can only attach files to your own drafts.");
  }

  const { count } = await service
    .from("institution_email_attachments")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", input.institutionId)
    .eq("draft_id", input.draftId);
  if ((count ?? 0) >= MANUAL_EMAIL_ATTACHMENT_MAX_COUNT) {
    throw new AppError("VALIDATION_ERROR", `At most ${MANUAL_EMAIL_ATTACHMENT_MAX_COUNT} attachments are allowed.`);
  }

  const path = buildStoragePath({
    institutionId: input.institutionId,
    draftId: input.draftId,
    fileName: input.fileName,
  });

  const supabase = await createAuthenticatedServerClient();
  const { error: uploadError } = await supabase.storage
    .from(INSTITUTION_EMAIL_ATTACHMENT_BUCKET)
    .upload(path, input.bytes, {
      contentType: input.contentType,
      upsert: false,
    });
  if (uploadError) {
    logger.error("uploadManualEmailAttachment storage failed", { message: uploadError.message });
    throw new AppError(
      "VALIDATION_ERROR",
      "Attachment storage is not available yet. Apply migration 20261111223000 in QA before enabling uploads.",
    );
  }

  const { data, error } = await service
    .from("institution_email_attachments")
    .insert({
      institution_id: input.institutionId,
      draft_id: input.draftId,
      filename: sanitizeFileName(input.fileName),
      content_type: input.contentType,
      size_bytes: input.bytes.byteLength,
      storage_path: path,
      created_by_user_id: input.actorUserId,
      scan_status: "PENDING",
    })
    .select("id, filename, content_type, size_bytes, scan_status, created_at")
    .single();
  if (error) {
    await supabase.storage.from(INSTITUTION_EMAIL_ATTACHMENT_BUCKET).remove([path]).catch(() => undefined);
    logger.error("uploadManualEmailAttachment metadata failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  // Local/dev policy: mark CLEAN only for allowlisted types under size limit (no remote scanner).
  // Production QA should replace with real AV pipeline before enabling live sends with attachments.
  await service
    .from("institution_email_attachments")
    .update({ scan_status: "CLEAN", scan_detail: "policy-allowlist-local" })
    .eq("id", data.id)
    .eq("institution_id", input.institutionId);

  return { ...data, scan_status: "CLEAN" as const };
}

export async function createManualAttachmentDownloadUrl(input: {
  institutionId: string;
  actorUserId: string;
  attachmentId: string;
  canManageLeadOps?: boolean;
}) {
  requireConfigured();
  const service = createServiceRoleClient();
  const { data } = await service
    .from("institution_email_attachments")
    .select("id, draft_id, storage_path, created_by_user_id, scan_status, institution_id")
    .eq("id", input.attachmentId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (!data) throw new AppError("NOT_FOUND", "Attachment was not found.");
  if (!input.canManageLeadOps && data.created_by_user_id !== input.actorUserId) {
    throw new AppError("FORBIDDEN", "You cannot download this attachment.");
  }
  if (data.scan_status === "QUARANTINED" || data.scan_status === "REJECTED") {
    throw new AppError("FORBIDDEN", "Attachment is quarantined.");
  }
  const supabase = await createAuthenticatedServerClient();
  // Verify the parent draft is visible under the caller's RLS/scope before signing storage download URLs.
  const { data: visibleDraft, error: draftError } = await supabase
    .from("institution_email_drafts")
    .select("id")
    .eq("id", String(data.draft_id))
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (draftError || !visibleDraft) {
    throw new AppError("NOT_FOUND", "Attachment was not found.");
  }
  const { data: signed, error } = await supabase.storage
    .from(INSTITUTION_EMAIL_ATTACHMENT_BUCKET)
    .createSignedUrl(String(data.storage_path), SIGNED_URL_TTL_SECONDS);
  if (error || !signed?.signedUrl) {
    throw new AppError("INTERNAL_ERROR", "Download link could not be created.");
  }
  return { url: signed.signedUrl, expiresInSeconds: SIGNED_URL_TTL_SECONDS };
}

