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

function parseScheduleEnabled(): boolean {
  const raw = (process.env.ISSM_BACKUP_SCHEDULE_ENABLED ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/**
 * Readiness snapshot for DR Center UI.
 * Never invents production backup health. Never exposes secrets.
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
  const scheduleEnabled = parseScheduleEnabled();

  const warnings: string[] = [];
  if (!encryptionConfigured) {
    warnings.push("Backup encryption key is NOT CONFIGURED. Set ISSM_BACKUP_ENCRYPTION_KEY (32-byte base64).");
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
      "ISSM_BACKUP_SCHEDULE_ENABLED is true — ensure a dedicated worker is authorized before relying on schedules.",
    );
  } else {
    warnings.push("Backup scheduling is disabled by default.");
  }
  warnings.push(
    "pg_dump alone is not a complete Supabase platform backup. Storage bytes require the storage adapter.",
  );
  warnings.push("Losing the backup encryption key makes ciphertext permanently unrecoverable.");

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
    databaseAdapterConfigured: databaseAdapter.isConfigured(),
    storageAdapterConfigured: storageAdapter.isConfigured(),
    recentJobs: input?.recentJobs ?? [],
    coverage: [...BACKUP_COVERAGE_CATALOG],
    warnings,
  };
}
