import "server-only";

import type {
  BackupAlertSummary,
  RestoreDrillSummary,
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

function parseDrill(row: Record<string, unknown>): RestoreDrillSummary | null {
  const id = typeof row.id === "string" ? row.id : null;
  const statusRaw = typeof row.status === "string" ? row.status : null;
  if (
    !id ||
    !statusRaw ||
    !["PENDING", "RUNNING", "PASSED", "FAILED", "CANCELLED"].includes(statusRaw)
  ) {
    return null;
  }
  const verificationRaw =
    typeof row.verification_status === "string" ? row.verification_status : "NOT_VERIFIED";
  const verificationStatus =
    verificationRaw === "BACKUP_COMPLETED" ||
    verificationRaw === "OFFSITE_VERIFIED" ||
    verificationRaw === "RESTORE_TESTED" ||
    verificationRaw === "NOT_VERIFIED"
      ? verificationRaw
      : "NOT_VERIFIED";

  return {
    id,
    backupJobId: typeof row.backup_job_id === "string" ? row.backup_job_id : null,
    status: statusRaw as RestoreDrillSummary["status"],
    verificationStatus,
    durationMs:
      typeof row.duration_ms === "number" && Number.isFinite(row.duration_ms)
        ? row.duration_ms
        : null,
    databaseRestored: row.database_restored === true,
    storageObjectsVerified:
      typeof row.storage_objects_verified === "number" ? row.storage_objects_verified : 0,
    completedAt: typeof row.completed_at === "string" ? row.completed_at : null,
    errorClass: typeof row.error_class === "string" ? row.error_class : null,
  };
}

function parseAlert(row: Record<string, unknown>): BackupAlertSummary | null {
  const id = typeof row.id === "string" ? row.id : null;
  const kind = typeof row.kind === "string" ? row.kind : null;
  const severityRaw = typeof row.severity === "string" ? row.severity : null;
  if (!id || !kind || !severityRaw) return null;
  if (!["INFO", "WARNING", "CRITICAL"].includes(severityRaw)) return null;
  return {
    id,
    kind,
    severity: severityRaw as BackupAlertSummary["severity"],
    title: typeof row.title === "string" ? row.title : kind,
    message: typeof row.message === "string" ? row.message : "",
    acknowledged: row.acknowledged === true,
    deliveryStatus:
      typeof row.delivery_status === "string" ? row.delivery_status : "SUPPRESSED_DEV",
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
  };
}

async function listRpcItems(
  rpcName: string,
  unavailableMessage: string,
): Promise<{ code: "OK" | "UNAVAILABLE"; items: Record<string, unknown>[]; message: string | null }> {
  assertDrCenterEnabled();
  await requireCanonicalGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(rpcName, { p_limit: 25 });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      return { code: "UNAVAILABLE", items: [], message: unavailableMessage };
    }
    throw new AppError("INTERNAL_ERROR", "DR Center inventory could not be loaded.");
  }
  const root = asRecord(data);
  const itemsRaw = Array.isArray(root?.items) ? root.items : [];
  const items = itemsRaw
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => Boolean(row));
  return { code: "OK", items, message: null };
}

export async function listRecentRestoreDrills(): Promise<{
  code: "OK" | "UNAVAILABLE";
  items: RestoreDrillSummary[];
  message: string | null;
}> {
  const result = await listRpcItems(
    "list_data_protection_restore_drills",
    "Restore drills require the Phase 6C migration.",
  );
  return {
    code: result.code,
    message: result.message,
    items: result.items
      .map(parseDrill)
      .filter((row): row is RestoreDrillSummary => Boolean(row)),
  };
}

export async function listOpenBackupAlerts(): Promise<{
  code: "OK" | "UNAVAILABLE";
  items: BackupAlertSummary[];
  message: string | null;
}> {
  const result = await listRpcItems(
    "list_data_protection_backup_alerts",
    "Backup alerts require the Phase 6C migration.",
  );
  return {
    code: result.code,
    message: result.message,
    items: result.items
      .map(parseAlert)
      .filter((row): row is BackupAlertSummary => Boolean(row))
      .filter((a) => !a.acknowledged),
  };
}
