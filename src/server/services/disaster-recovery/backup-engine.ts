/**
 * Backup orchestration engine (Node-safe, no Next.js request path).
 * Intended for dedicated workers / unit tests — not Vercel request handlers.
 */

import {
  backupArtifactAad,
  encryptBackupBytes,
  sha256Hex,
  type BackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";
import {
  assertManifestIntegrity,
  buildBackupManifest,
  manifestSha256,
} from "@/lib/disaster-recovery/backup-manifest";
import { transitionBackupStatus } from "@/lib/disaster-recovery/backup-state-machine";
import type {
  BackupJobStatus,
  BackupType,
  OffsiteProviderKind,
} from "@/lib/disaster-recovery/backup-types";
import type { DatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import type { StorageBackupAdapter } from "@/server/services/disaster-recovery/adapters/storage-backup";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

export type { BackupKeyMaterial };

export type InMemoryBackupJob = {
  id: string;
  backupType: BackupType;
  status: BackupJobStatus;
  idempotencyKey: string;
  keyVersion: string | null;
  offsiteProvider: OffsiteProviderKind;
  offsiteVerified: boolean | null;
  errorClass: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  manifestSha256: string | null;
  artifacts: Array<{
    name: string;
    sha256: string;
    bytes: number;
    remotePath: string | null;
  }>;
};

export type BackupEngineDeps = {
  keyMaterial: BackupKeyMaterial | null;
  databaseAdapter: DatabaseBackupAdapter;
  storageAdapter: StorageBackupAdapter;
  offsiteProvider: OffsiteBackupProvider;
  now?: () => Date;
  /** Prevent concurrent runs for the same idempotency key. */
  activeLocks?: Set<string>;
};

function failJob(job: InMemoryBackupJob, errorClass: string, message: string) {
  if (job.status === "PENDING") {
    job.status = transitionBackupStatus("PENDING", "RUNNING");
  }
  if (job.status === "RUNNING") {
    job.status = transitionBackupStatus("RUNNING", "FAILED");
  } else if (job.status === "VERIFYING") {
    job.status = transitionBackupStatus("VERIFYING", "FAILED");
  } else if (job.status !== "FAILED" && job.status !== "CANCELLED" && job.status !== "COMPLETED") {
    job.status = "FAILED";
  }
  job.errorClass = errorClass;
  job.errorMessage = message;
  job.completedAt = new Date().toISOString();
  job.offsiteVerified = false;
}

/**
 * Pure orchestration engine for Phase 6A.
 * Never reports COMPLETED unless VERIFYING succeeds.
 * Never stores plaintext secrets in job metadata.
 */
export async function runBackupJob(input: {
  jobId: string;
  backupType: BackupType;
  idempotencyKey: string;
  bucketId?: string;
  deps: BackupEngineDeps;
  /** Existing job for idempotent retry of a PENDING job. */
  existing?: InMemoryBackupJob | null;
}): Promise<InMemoryBackupJob> {
  const now = input.deps.now ?? (() => new Date());
  const locks = input.deps.activeLocks ?? new Set<string>();

  if (locks.has(input.idempotencyKey)) {
    const blocked: InMemoryBackupJob = {
      id: input.jobId,
      backupType: input.backupType,
      status: "FAILED",
      idempotencyKey: input.idempotencyKey,
      keyVersion: null,
      offsiteProvider: input.deps.offsiteProvider.kind,
      offsiteVerified: false,
      errorClass: "CONCURRENT_JOB",
      errorMessage: "Another backup with this idempotency key is already running.",
      startedAt: now().toISOString(),
      completedAt: now().toISOString(),
      manifestSha256: null,
      artifacts: [],
    };
    return blocked;
  }

  const job: InMemoryBackupJob =
    input.existing ??
    ({
      id: input.jobId,
      backupType: input.backupType,
      status: "PENDING",
      idempotencyKey: input.idempotencyKey,
      keyVersion: null,
      offsiteProvider: input.deps.offsiteProvider.kind,
      offsiteVerified: null,
      errorClass: null,
      errorMessage: null,
      startedAt: null,
      completedAt: null,
      manifestSha256: null,
      artifacts: [],
    } satisfies InMemoryBackupJob);

  locks.add(input.idempotencyKey);
  try {
    if (job.status !== "PENDING") {
      job.errorClass = "IDEMPOTENCY";
      job.errorMessage = `Job is not PENDING (status=${job.status}).`;
      return job;
    }

    job.status = transitionBackupStatus("PENDING", "RUNNING");
    job.startedAt = now().toISOString();

    const key = input.deps.keyMaterial;
    if (!key) {
      failJob(job, "ENCRYPTION_NOT_CONFIGURED", "Backup encryption key is not configured.");
      return job;
    }
    job.keyVersion = key.keyVersion;

    const plaintextParts: Array<{ name: string; bytes: Buffer; coverage: "FULL" | "PARTIAL" }> =
      [];

    if (input.backupType === "DATABASE" || input.backupType === "COMBINED") {
      if (!input.deps.databaseAdapter.isConfigured()) {
        failJob(job, "DATABASE_ADAPTER_NOT_CONFIGURED", "Database backup adapter is not configured.");
        return job;
      }
      const dump = await input.deps.databaseAdapter.createLogicalDump({
        jobId: job.id,
        databaseUrl: process.env.ISSM_BACKUP_DATABASE_URL?.trim() || null,
      });
      if (dump.code !== "OK") {
        failJob(job, dump.code, dump.message);
        return job;
      }
      plaintextParts.push({
        name: "database.dump",
        bytes: dump.bytes,
        coverage: "FULL",
      });
    }

    if (input.backupType === "STORAGE_OBJECTS" || input.backupType === "COMBINED") {
      if (!input.deps.storageAdapter.isConfigured()) {
        failJob(job, "STORAGE_ADAPTER_NOT_CONFIGURED", "Storage backup adapter is not configured.");
        return job;
      }
      const bucketId = input.bucketId ?? "documents";
      const storage = await input.deps.storageAdapter.backupBucket({
        jobId: job.id,
        bucketId,
        maxObjects: 10_000,
      });
      if (storage.code !== "OK") {
        failJob(job, storage.code, storage.message);
        return job;
      }
      const indexJson = Buffer.from(JSON.stringify(storage.index), "utf8");
      plaintextParts.push({
        name: "storage-index.json",
        bytes: indexJson,
        coverage: "FULL",
      });
      for (const obj of storage.objectBytes) {
        plaintextParts.push({
          name: `objects/${obj.path}`,
          bytes: obj.bytes,
          coverage: "FULL",
        });
      }
    }

    if (plaintextParts.length === 0) {
      failJob(job, "EMPTY_BACKUP", "No backup artifacts were produced.");
      return job;
    }

    const artifactMeta: Array<{
      name: string;
      sha256: string;
      bytes: number;
      coverage: "FULL" | "PARTIAL" | "UNSUPPORTED";
      contentType: string;
    }> = [];

    for (const part of plaintextParts) {
      const aad = backupArtifactAad(job.id, part.name);
      const envelope = encryptBackupBytes(part.bytes, key.key, aad);
      const encrypted = Buffer.from(JSON.stringify(envelope), "utf8");
      const digest = sha256Hex(encrypted);

      const upload = await input.deps.offsiteProvider.uploadEncryptedArtifact({
        jobId: job.id,
        artifactName: `${part.name}.enc.json`,
        encryptedBytes: encrypted,
        sha256: digest,
      });
      if (upload.code === "NOT_CONFIGURED") {
        failJob(job, "OFFSITE_NOT_CONFIGURED", upload.message);
        return job;
      }
      if (upload.code !== "OK") {
        failJob(job, "OFFSITE_UPLOAD_FAILED", upload.message);
        return job;
      }

      artifactMeta.push({
        name: `${part.name}.enc.json`,
        sha256: digest,
        bytes: encrypted.byteLength,
        coverage: part.coverage,
        contentType: "application/json",
      });
      job.artifacts.push({
        name: `${part.name}.enc.json`,
        sha256: digest,
        bytes: encrypted.byteLength,
        remotePath: upload.remotePath,
      });
    }

    job.status = transitionBackupStatus("RUNNING", "VERIFYING");

    const manifest = buildBackupManifest({
      jobId: job.id,
      backupType: input.backupType,
      keyVersion: key.keyVersion,
      artifacts: artifactMeta,
      databaseIncluded:
        input.backupType === "DATABASE" || input.backupType === "COMBINED",
      storageObjectCount:
        input.backupType === "STORAGE_OBJECTS" || input.backupType === "COMBINED"
          ? plaintextParts.filter((p) => p.name.startsWith("objects/")).length
          : null,
      notes: ["Phase 6A encrypted backup. Physical purge not authorized."],
    });
    const mSha = manifestSha256(manifest);
    assertManifestIntegrity(manifest, mSha);

    for (const artifact of job.artifacts) {
      if (!artifact.remotePath) {
        failJob(job, "VERIFY_FAILED", "Missing remote path for artifact.");
        return job;
      }
      const verified = await input.deps.offsiteProvider.verifyArtifact({
        remotePath: artifact.remotePath,
        expectedSha256: artifact.sha256,
      });
      if (verified.code !== "OK") {
        failJob(
          job,
          "OFFSITE_VERIFY_FAILED",
          verified.message ?? `Verification failed for ${artifact.name}`,
        );
        return job;
      }
    }

    job.manifestSha256 = mSha;
    job.offsiteVerified = true;
    job.status = transitionBackupStatus("VERIFYING", "COMPLETED");
    job.completedAt = now().toISOString();
    return job;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown backup failure.";
    if (job.status === "PENDING") {
      job.status = transitionBackupStatus("PENDING", "RUNNING");
    }
    if (job.status === "RUNNING" || job.status === "VERIFYING") {
      job.status = transitionBackupStatus(job.status, "FAILED");
    } else if (job.status !== "FAILED") {
      job.status = "FAILED";
    }
    job.errorClass = "ENGINE_EXCEPTION";
    job.errorMessage = message.slice(0, 500);
    job.completedAt = now().toISOString();
    job.offsiteVerified = false;
    return job;
  } finally {
    locks.delete(input.idempotencyKey);
  }
}
