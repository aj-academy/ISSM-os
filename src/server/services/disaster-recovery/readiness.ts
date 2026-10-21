import "server-only";

import {
  BACKUP_COVERAGE_CATALOG,
  type BackupAlertSummary,
  type BackupJobSummary,
  type DrCenterReadiness,
  type RestoreDrillSummary,
} from "@/lib/disaster-recovery/backup-types";
import {
  formatDurationMs,
  loadRpoRtoTargets,
  measureRpoRto,
} from "@/lib/disaster-recovery/rpo-rto";
import { createDatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import { createStorageBackupAdapter } from "@/server/services/disaster-recovery/adapters/storage-backup";
import { isDrCenterEnabled } from "@/server/services/disaster-recovery/dr-center-gate";
import {
  isBackupEncryptionConfigured,
  loadBackupEncryptionKey,
} from "@/server/services/disaster-recovery/keystore";
import { resolveOffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/resolve";
import { S3_SINGLE_PUT_MAX_BYTES } from "@/server/services/disaster-recovery/providers/s3-sigv4";
import { DEFAULT_WORKER_STALE_MS } from "@/server/services/disaster-recovery/worker/heartbeat";

function parseBoolFlag(raw: string | undefined): boolean {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

function isOffsiteVerifiedJob(j: BackupJobSummary): boolean {
  return (
    j.status === "COMPLETED" &&
    j.offsiteVerified === true &&
    (j.verificationStatus === "OFFSITE_VERIFIED" ||
      j.verificationStatus === "RESTORE_TESTED" ||
      j.verificationStatus == null)
  );
}

/**
 * Readiness snapshot for DR Center UI.
 * Never invents production backup health. Never exposes secrets.
 * BACKUP COMPLETED ≠ OFFSITE VERIFIED ≠ RESTORE TESTED.
 */
export function getDrCenterReadiness(input?: {
  recentJobs?: BackupJobSummary[];
  recentRestoreDrills?: RestoreDrillSummary[];
  openAlerts?: BackupAlertSummary[];
  workerHeartbeatAt?: string | null;
  measuredRestoreDurationMs?: number | null;
  now?: Date;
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
  const recentRestoreDrills = input?.recentRestoreDrills ?? [];
  const openAlerts = input?.openAlerts ?? [];
  const now = input?.now ?? new Date();
  const targets = loadRpoRtoTargets();

  const lastSuccessful = recentJobs.find(isOffsiteVerifiedJob) ?? null;
  const lastDb = recentJobs.find(
    (j) =>
      isOffsiteVerifiedJob(j) &&
      (j.backupType === "DATABASE" || j.backupType === "COMBINED"),
  );
  const lastRestore = recentRestoreDrills.find((d) => d.status === "PASSED") ?? null;
  const measuredRestore =
    input?.measuredRestoreDurationMs ?? lastRestore?.durationMs ?? null;

  const rpoRto = measureRpoRto({
    lastSuccessfulBackupAt: lastSuccessful?.completedAt ?? null,
    measuredRestoreDurationMs: measuredRestore,
    targets,
    now,
  });

  const failedJobCount = recentJobs.filter((j) => j.status === "FAILED").length;
  const overdueJobCount =
    lastSuccessful?.completedAt && rpoRto.rpoWithinTarget === false ? 1 : 0;

  let storageByteCoverage: DrCenterReadiness["storageByteCoverage"] = "NOT_CONFIGURED";
  if (storageAdapter.isConfigured()) {
    const storageJobs = recentJobs.filter(
      (j) => j.backupType === "STORAGE_OBJECTS" || j.backupType === "COMBINED",
    );
    if (storageJobs.some((j) => j.storageExportStatus === "OK" && isOffsiteVerifiedJob(j))) {
      storageByteCoverage = "FULL";
    } else if (
      storageJobs.some(
        (j) => j.storageExportStatus === "PARTIAL" || j.storageExportStatus === "OK",
      )
    ) {
      storageByteCoverage = "PARTIAL";
    } else {
      storageByteCoverage = "NONE";
    }
  }

  const offsiteVerificationHistoryCount = recentJobs.filter(
    (j) => j.offsiteVerified === true || j.verificationStatus === "OFFSITE_VERIFIED",
  ).length;

  const coverageExclusions = BACKUP_COVERAGE_CATALOG.filter(
    (e) => e.level === "UNSUPPORTED" || e.level === "PARTIAL",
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
  warnings.push(
    `S3 single-PUT limit ${S3_SINGLE_PUT_MAX_BYTES} bytes — oversized artifacts fail closed unless segmented upload is owner-enabled.`,
  );
  warnings.push(
    `RPO target ${formatDurationMs(targets.targetRpoMs)}; RTO target ${formatDurationMs(targets.targetRtoMs)}. Lab measurements are not a production SLA.`,
  );
  if (
    input?.workerHeartbeatAt &&
    now.getTime() - Date.parse(input.workerHeartbeatAt) > DEFAULT_WORKER_STALE_MS
  ) {
    warnings.push("Worker heartbeat is stale.");
  }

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
    lastSuccessfulDatabaseBackupAt: lastDb?.completedAt ?? null,
    lastRestoreTestAt: lastRestore?.completedAt ?? null,
    lastRestoreTestStatus: lastRestore?.verificationStatus ?? null,
    workerHeartbeatAt: input?.workerHeartbeatAt ?? null,
    backupFreshnessMs: rpoRto.recoveryPointAgeMs,
    overdueJobCount,
    failedJobCount,
    storageByteCoverage,
    offsiteVerificationHistoryCount,
    rpoRto: {
      targetRpoMs: rpoRto.targetRpoMs,
      targetRtoMs: rpoRto.targetRtoMs,
      recoveryPointAgeMs: rpoRto.recoveryPointAgeMs,
      measuredRestoreDurationMs: rpoRto.measuredRestoreDurationMs,
      rpoWithinTarget: rpoRto.rpoWithinTarget,
      rtoWithinTarget: rpoRto.rtoWithinTarget,
      notes: rpoRto.notes,
    },
    openAlertCount: openAlerts.filter((a) => !a.acknowledged).length,
    recentJobs,
    recentRestoreDrills,
    openAlerts,
    coverage: [...BACKUP_COVERAGE_CATALOG],
    coverageExclusions,
    warnings,
  };
}
