import "server-only";

import {
  isBackupJobStatus,
  type BackupJobSummary,
  type BackupType,
  type OffsiteProviderKind,
} from "@/lib/disaster-recovery/backup-types";
import { AppError } from "@/lib/errors/app-error";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { assertDrCenterEnabled } from "@/server/services/disaster-recovery/dr-center-gate";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseJobRow(row: Record<string, unknown>): BackupJobSummary | null {
  const id = typeof row.id === "string" ? row.id : null;
  const statusRaw = typeof row.status === "string" ? row.status : null;
  const typeRaw = typeof row.backup_type === "string" ? row.backup_type : null;
  if (!id || !statusRaw || !isBackupJobStatus(statusRaw) || !typeRaw) return null;

  const restoreRaw =
    typeof row.restore_readiness === "string" ? row.restore_readiness : "UNKNOWN";
  const restoreReadiness =
    restoreRaw === "READY" ||
    restoreRaw === "NOT_READY" ||
    restoreRaw === "NOT_CONFIGURED" ||
    restoreRaw === "UNKNOWN"
      ? restoreRaw
      : "UNKNOWN";

  const verificationRaw =
    typeof row.verification_status === "string" ? row.verification_status : null;
  const verificationStatus =
    verificationRaw === "BACKUP_COMPLETED" ||
    verificationRaw === "OFFSITE_VERIFIED" ||
    verificationRaw === "RESTORE_TESTED" ||
    verificationRaw === "NOT_VERIFIED"
      ? verificationRaw
      : null;

  return {
    id,
    backupType: typeRaw as BackupType,
    status: statusRaw,
    startedAt: typeof row.started_at === "string" ? row.started_at : null,
    completedAt: typeof row.completed_at === "string" ? row.completed_at : null,
    keyVersion: typeof row.key_version === "string" ? row.key_version : null,
    offsiteProvider: (typeof row.offsite_provider === "string"
      ? row.offsite_provider
      : "NOT_CONFIGURED") as OffsiteProviderKind,
    offsiteVerified:
      row.offsite_verified === true ? true : row.offsite_verified === false ? false : null,
    restoreReadiness,
    errorClass: typeof row.error_class === "string" ? row.error_class : null,
    artifactCount:
      typeof row.artifact_count === "number" && Number.isFinite(row.artifact_count)
        ? row.artifact_count
        : 0,
    coverageNotes: Array.isArray(row.coverage_notes)
      ? row.coverage_notes.filter((n): n is string => typeof n === "string")
      : [],
    verificationStatus,
    pipelinePhase: typeof row.pipeline_phase === "string" ? row.pipeline_phase : null,
    databaseExportStatus:
      typeof row.database_export_status === "string" ? row.database_export_status : null,
    storageExportStatus:
      typeof row.storage_export_status === "string" ? row.storage_export_status : null,
    encryptedBytesTotal:
      typeof row.encrypted_bytes_total === "number" && Number.isFinite(row.encrypted_bytes_total)
        ? row.encrypted_bytes_total
        : null,
    durationMs:
      typeof row.duration_ms === "number" && Number.isFinite(row.duration_ms)
        ? row.duration_ms
        : null,
    lastVerifiedAt: typeof row.last_verified_at === "string" ? row.last_verified_at : null,
    workerId: typeof row.worker_id === "string" ? row.worker_id : null,
    failureClassification:
      typeof row.failure_classification === "string" ? row.failure_classification : null,
  };
}

/**
 * List recent backup jobs for GSA. Fail soft when Phase 6A SQL is not applied.
 * Never returns secrets or ciphertext.
 */
export async function listRecentBackupJobs(limit = 25): Promise<{
  code: "OK" | "UNAVAILABLE";
  items: BackupJobSummary[];
  message: string | null;
}> {
  assertDrCenterEnabled();
  await requireCanonicalGlobalSuperAdmin();

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_data_protection_backup_jobs", {
    p_limit: Math.min(Math.max(limit, 1), 100),
  });

  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      return {
        code: "UNAVAILABLE",
        items: [],
        message: "Backup inventory requires the Phase 6A migration.",
      };
    }
    throw new AppError("INTERNAL_ERROR", "Backup inventory could not be loaded.");
  }

  const root = asRecord(data);
  const itemsRaw = Array.isArray(root?.items) ? root.items : [];
  const items = itemsRaw
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map(parseJobRow)
    .filter((row): row is BackupJobSummary => Boolean(row));

  return { code: "OK", items, message: null };
}
