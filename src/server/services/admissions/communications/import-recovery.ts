import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { ADMISSION_IMPORT_STALE_MINUTES } from "@/lib/admissions/communications/policy";
import { AppError } from "@/lib/errors/app-error";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { AdmissionLeadImportBatch } from "@/types/admissions";

/**
 * Mark IMPORTING batches older than the threshold as FAILED / STALE_IMPORTING.
 * Idempotent — already-stale batches are left alone by the SQL UPDATE filter.
 */
export async function markStaleImportBatches(
  staleMinutes: number = ADMISSION_IMPORT_STALE_MINUTES,
): Promise<number> {
  if (!isPublicSupabaseConfigured()) return 0;
  const service = createServiceRoleClient();
  const { data, error } = await service.rpc("admissions_mark_stale_import_batches", {
    p_stale_minutes: staleMinutes,
  });
  if (error) throw new Error(`STALE_IMPORT_MARK_FAILED:${error.code ?? "UNKNOWN"}`);
  return typeof data === "number" ? data : Number(data ?? 0);
}

/**
 * Resume a FAILED batch with failure_message STALE_IMPORTING when VALID rows remain.
 * Resets to PREVIEWED then reuses confirmLeadImport.
 */
export async function resumeStaleImportBatch(batchId: string): Promise<AdmissionLeadImportBatch> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: batch, error } = await supabase
    .from("admission_lead_import_batches")
    .select("*")
    .eq("id", batchId)
    .eq("institution_id", institutionId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!batch) throw new AppError("NOT_FOUND", "Import batch was not found.");
  if (batch.status !== "FAILED" || batch.failure_message !== "STALE_IMPORTING") {
    throw new AppError("CONFLICT", "Only stale FAILED imports can be resumed.");
  }

  const { count } = await supabase
    .from("admission_lead_import_rows")
    .select("id", { count: "exact", head: true })
    .eq("batch_id", batchId)
    .eq("institution_id", institutionId)
    .eq("status", "VALID");
  if (!count || count < 1) {
    throw new AppError("CONFLICT", "No VALID rows remain to import.");
  }

  const { data: reset, error: resetError } = await supabase
    .from("admission_lead_import_batches")
    .update({
      status: "PREVIEWED",
      failure_message: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", batchId)
    .eq("institution_id", institutionId)
    .eq("status", "FAILED")
    .eq("failure_message", "STALE_IMPORTING")
    .is("archived_at", null)
    .select("id");
  if (resetError) throw new AppError("INTERNAL_ERROR");
  if (!reset || reset.length === 0) {
    throw new AppError("CONFLICT", "Import batch could not be resumed.");
  }

  const { confirmLeadImport } = await import("@/server/services/admissions/lead-import");
  return confirmLeadImport({ batchId });
}
