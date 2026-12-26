import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assertPlacementJdStorageTarget,
  buildPlacementJdStoragePath,
  sanitizePlacementJdFileName,
  validatePlacementJdPdfUpload,
} from "@/lib/placement/jd-pdf";
import { assertCanManagePlacementDrives } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  assertScopeVisibleToActor,
  loadActorScopeContext,
  selectWithOptionalScope,
} from "@/server/identity/service-scope";
import { listStudentEligibleOpenDrives } from "@/server/services/placement/registrations";
import {
  PLACEMENT_DOCUMENTS_BUCKET,
  PLACEMENT_JD_PDF_MIME,
  PLACEMENT_JD_SIGNED_URL_TTL_SECONDS,
  type PlacementDrive,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function loadDriveForOperator(driveId: string) {
  const session = await requirePlacementOperator();
  assertCanManagePlacementDrives(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_drives")
    .select(
      "id, institution_id, status, jd_source, jd_pdf_storage_bucket, jd_pdf_storage_path, jd_pdf_file_name, jd_pdf_mime_type, jd_pdf_size_bytes, job_description, application_method, company_application_url",
    )
    .eq("id", driveId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Placement JD drive load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  return { session, drive: data as PlacementDrive, supabase };
}

export async function attachPlacementJdPdf(input: {
  driveId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  bytes: Uint8Array;
}) {
  requireConfigured();
  const validation = validatePlacementJdPdfUpload({
    fileName: input.fileName,
    mimeType: input.mimeType,
    byteSize: input.byteSize,
  });
  if (!validation.ok) {
    throw new AppError("VALIDATION_ERROR", validation.message, {
      fieldErrors: { jdPdf: validation.message },
    });
  }

  const { session, drive, supabase } = await loadDriveForOperator(input.driveId);
  const safeName = sanitizePlacementJdFileName(input.fileName);
  const path = buildPlacementJdStoragePath({
    institutionId: session.user.institution_id,
    driveId: drive.id,
    fileName: `${Date.now()}-${safeName}`,
  });
  assertPlacementJdStorageTarget({
    bucket: PLACEMENT_DOCUMENTS_BUCKET,
    path,
    institutionId: session.user.institution_id,
    driveId: drive.id,
  });

  const previousPath =
    drive.jd_pdf_storage_bucket === PLACEMENT_DOCUMENTS_BUCKET && drive.jd_pdf_storage_path
      ? drive.jd_pdf_storage_path
      : null;

  const { error: uploadError } = await supabase.storage
    .from(PLACEMENT_DOCUMENTS_BUCKET)
    .upload(path, input.bytes, {
      contentType: PLACEMENT_JD_PDF_MIME,
      upsert: false,
    });
  if (uploadError) {
    logger.error("Placement JD PDF upload failed", { message: uploadError.message });
    throw new AppError("INTERNAL_ERROR", "The JD PDF could not be uploaded.");
  }

  const { error: updateError } = await supabase
    .from("placement_drives")
    .update({
      jd_source: "PDF",
      jd_pdf_storage_bucket: PLACEMENT_DOCUMENTS_BUCKET,
      jd_pdf_storage_path: path,
      jd_pdf_file_name: safeName,
      jd_pdf_mime_type: PLACEMENT_JD_PDF_MIME,
      jd_pdf_size_bytes: input.byteSize,
      updated_by: session.user.id,
    })
    .eq("id", drive.id)
    .eq("institution_id", session.user.institution_id);
  if (updateError) {
    await supabase.storage.from(PLACEMENT_DOCUMENTS_BUCKET).remove([path]).catch(() => undefined);
    logger.error("Placement JD PDF metadata update failed", { code: updateError.code });
    throw new AppError("INTERNAL_ERROR", "The JD PDF could not be saved.");
  }

  if (previousPath && previousPath !== path) {
    try {
      const service = createServiceRoleClient();
      await service.storage.from(PLACEMENT_DOCUMENTS_BUCKET).remove([previousPath]);
    } catch {
      logger.warn("Placement JD previous PDF cleanup skipped");
    }
  }

  return {
    bucket: PLACEMENT_DOCUMENTS_BUCKET,
    path,
    fileName: safeName,
    mimeType: PLACEMENT_JD_PDF_MIME,
    sizeBytes: input.byteSize,
  };
}

export async function clearPlacementJdPdf(driveId: string) {
  requireConfigured();
  const { session, drive, supabase } = await loadDriveForOperator(driveId);
  const previousPath =
    drive.jd_pdf_storage_bucket === PLACEMENT_DOCUMENTS_BUCKET && drive.jd_pdf_storage_path
      ? drive.jd_pdf_storage_path
      : null;

  const { error } = await supabase
    .from("placement_drives")
    .update({
      jd_source: "TYPED",
      jd_pdf_storage_bucket: null,
      jd_pdf_storage_path: null,
      jd_pdf_file_name: null,
      jd_pdf_mime_type: null,
      jd_pdf_size_bytes: null,
      updated_by: session.user.id,
    })
    .eq("id", drive.id)
    .eq("institution_id", session.user.institution_id);
  if (error) {
    logger.error("Placement JD PDF clear failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Could not switch to typed JD.");
  }

  if (previousPath) {
    try {
      const service = createServiceRoleClient();
      await service.storage.from(PLACEMENT_DOCUMENTS_BUCKET).remove([previousPath]);
    } catch {
      logger.warn("Placement JD orphan PDF cleanup skipped");
    }
  }
}

async function signedUrlForPath(path: string) {
  const service = createServiceRoleClient();
  const { data, error } = await service.storage
    .from(PLACEMENT_DOCUMENTS_BUCKET)
    .createSignedUrl(path, PLACEMENT_JD_SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) {
    logger.error("Placement JD signed URL failed", { message: error?.message });
    throw new AppError("INTERNAL_ERROR", "The JD PDF could not be opened.");
  }
  return {
    url: data.signedUrl,
    expiresInSeconds: PLACEMENT_JD_SIGNED_URL_TTL_SECONDS,
  };
}

export async function getStaffPlacementJdPdfSignedUrl(driveId: string) {
  requireConfigured();
  const { drive } = await loadDriveForOperator(driveId);
  if (drive.jd_source !== "PDF" || !drive.jd_pdf_storage_path) {
    throw new AppError("NOT_FOUND", "No JD PDF is attached to this requirement.");
  }
  if (drive.jd_pdf_storage_bucket !== PLACEMENT_DOCUMENTS_BUCKET) {
    throw new AppError("INTERNAL_ERROR", "The JD PDF storage location is invalid.");
  }
  return signedUrlForPath(drive.jd_pdf_storage_path);
}

export async function getStudentPlacementJdPdfSignedUrl(driveId: string) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  const opportunities = await listStudentEligibleOpenDrives();
  const allowed = opportunities.some((row) => row.drive_id === driveId);
  if (!allowed) {
    throw new AppError("FORBIDDEN", "You cannot view this opportunity.");
  }

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(session.user.id, service);
  const { data: drive, error } = await selectWithOptionalScope(
    (cols) =>
      service
        .from("placement_drives")
        .select(cols)
        .eq("id", driveId)
        .eq("institution_id", session.user.institution_id)
        .maybeSingle(),
    "id, jd_source, jd_pdf_storage_bucket, jd_pdf_storage_path, institution_id",
  );
  if (error) {
    logger.error("Student JD drive load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const driveRow = drive as unknown as
    | ({
        id: string;
        jd_source?: string | null;
        jd_pdf_storage_bucket?: string | null;
        jd_pdf_storage_path?: string | null;
        scope_id?: string | null;
      })
    | null;
  if (driveRow) {
    assertScopeVisibleToActor(scopeCtx, driveRow.scope_id);
  }
  if (!driveRow || driveRow.jd_source !== "PDF" || !driveRow.jd_pdf_storage_path) {
    throw new AppError("NOT_FOUND", "No JD PDF is available for this opportunity.");
  }
  if (driveRow.jd_pdf_storage_bucket !== PLACEMENT_DOCUMENTS_BUCKET) {
    throw new AppError("INTERNAL_ERROR", "The JD PDF storage location is invalid.");
  }
  return signedUrlForPath(String(driveRow.jd_pdf_storage_path));
}
