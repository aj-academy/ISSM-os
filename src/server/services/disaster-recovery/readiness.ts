import "server-only";

import {
  BACKUP_COVERAGE_CATALOG,
  type BackupJobSummary,
  type DrCenterReadiness,
} from "@/lib/disaster-recovery/backup-types";
import { createDatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import { createStorageBackupAdapter } from "@/server/services/disaster-recovery/adapters/storage-backup";
import { isDrCenterEnabled } from "@/server/services/disaster-recovery/dr-center-gate";
import {
  isBackupEncryptionConfigured,
  loadBackupEncryptionKey,
} from "@/server/services/disaster-recovery/keystore";
import { resolveOffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/resolve";

function parseBoolFlag(raw: string | undefined): boolean {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

/**
 * Readiness snapshot for DR Center UI.
 * Never invents production backup health. Never exposes secrets.
 * BACKUP COMPLETED ≠ OFFSITE VERIFIED ≠ RESTORE TESTED.
 */
export function getDrCenterReadiness(input?: {
  recentJobs?: BackupJobSummary[];
}): DrCenterReadiness {
  const enabled = isDrCenterEnabled();
  const encryptionConfigured = isBackupEncryptionConfigured();
  const key = loadBackupEncryptionKey();
  const offsite = resolveOffsiteBackupProvider();
  const databaseAdapter = createDatabaseBackupAdapter();
  const storageAdapter = createStorageBackupAdapter();
  const scheduleEnabled = parseBoolFlag(process.env.ISSM_BACKUP_SCHEDULE_ENABLED);
  const workerEnabled = parseBoolFlag(process.env.ISSM_BACKUP_WORKER_ENABLED);
  const recentJobs = input?.recentJobs ?? [];

  const lastSuccessful = recentJobs.find(
    (j) =>
      j.status === "COMPLETED" &&
      j.offsiteVerified === true &&
      (j.verificationStatus === "OFFSITE_VERIFIED" ||
        j.verificationStatus === "RESTORE_TESTED" ||
        j.verificationStatus == null),
  );

  const warnings: string[] = [];
  if (!encryptionConfigured) {
    warnings.push(
      "Backup encryption key is NOT CONFIGURED. Set the server-only 32-byte base64 backup encryption secret.",
    );
  }
  if (!workerEnabled) {
    warnings.push("Backup worker enable flag is OFF (default). Dedicated worker will not run.");
  }
  if (!offsite.isConfigured()) {
    warnings.push(`Offsite provider is NOT CONFIGURED (${offsite.kind}).`);
  }
  if (!databaseAdapter.isConfigured()) {
    warnings.push("Database backup adapter is NOT CONFIGURED.");
  }
  if (!storageAdapter.isConfigured()) {
    warnings.push("Storage object backup adapter is NOT CONFIGURED.");
  }
  if (scheduleEnabled) {
    warnings.push(
      "Backup schedule enable flag is true — ensure a dedicated worker is authorized before relying on schedules.",
    );
  } else {
    warnings.push("Backup scheduling is disabled by default.");
  }
  warnings.push(
    "pg_dump alone is not a complete Supabase platform backup. Storage bytes require the storage adapter.",
  );
  warnings.push(
    "Statuses are distinct: BACKUP_COMPLETED ≠ OFFSITE_VERIFIED ≠ RESTORE_TESTED. Do not treat job COMPLETED alone as restore-ready.",
  );
  warnings.push("Losing the backup encryption key makes ciphertext permanently unrecoverable.");
  warnings.push("No live restore button is available from this UI.");

  const code: DrCenterReadiness["code"] = !enabled
    ? "NOT_CONFIGURED"
    : encryptionConfigured && offsite.isConfigured()
      ? "OK"
      : "NOT_CONFIGURED";

  return {
    code,
    drCenterEnabled: enabled,
    encryptionConfigured,
    encryptionKeyVersion: key?.keyVersion ?? null,
    offsiteProvider: offsite.kind,
    scheduleEnabled,
    workerEnabled,
    databaseAdapterConfigured: databaseAdapter.isConfigured(),
    storageAdapterConfigured: storageAdapter.isConfigured(),
    lastSuccessfulBackupAt: lastSuccessful?.completedAt ?? null,
    workerHeartbeatAt: null,
    recentJobs,
    coverage: [...BACKUP_COVERAGE_CATALOG],
    warnings,
  };
}
