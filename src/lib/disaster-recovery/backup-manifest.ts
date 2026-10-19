import { sha256Hex } from "@/lib/disaster-recovery/backup-encryption";
import type { BackupManifestV1, BackupType } from "@/lib/disaster-recovery/backup-types";

export function buildBackupManifest(input: {
  jobId: string;
  backupType: BackupType;
  keyVersion: string;
  artifacts: BackupManifestV1["artifacts"];
  storageObjectCount?: number | null;
  storageMissingCount?: number | null;
  databaseIncluded: boolean;
  notes?: string[];
}): BackupManifestV1 {
  return {
    version: 1,
    jobId: input.jobId,
    backupType: input.backupType,
    createdAt: new Date().toISOString(),
    keyVersion: input.keyVersion,
    artifacts: input.artifacts,
    storageObjectCount: input.storageObjectCount ?? null,
    storageMissingCount: input.storageMissingCount ?? null,
    databaseIncluded: input.databaseIncluded,
    physicalPurgeAuthorized: false,
    notes: input.notes ?? [],
  };
}

export function manifestSha256(manifest: BackupManifestV1): string {
  const canonical = JSON.stringify(manifest);
  return sha256Hex(canonical);
}

export function assertManifestIntegrity(
  manifest: BackupManifestV1,
  expectedSha256: string,
): void {
  const actual = manifestSha256(manifest);
  if (actual !== expectedSha256) {
    throw new Error("BACKUP_MANIFEST_MISMATCH");
  }
  if (manifest.physicalPurgeAuthorized !== false) {
    throw new Error("BACKUP_MANIFEST_INVALID: purge must be false");
  }
}
