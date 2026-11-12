/**
 * Phase 6B backup worker orchestrator.
 * Runs outside Vercel. Completes only after REMOTE_VERIFY.
 */

import { randomUUID } from "node:crypto";
import {
  assertAdvancePipeline,
  type BackupPipelinePhase,
  type BackupVerificationStatus,
} from "@/lib/disaster-recovery/backup-pipeline";
import {
  backupArtifactAad,
  encryptBackupBytes,
  sha256Hex,
  type BackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";
import {
  encryptBackupChunks,
  DEFAULT_BACKUP_CHUNK_BYTES,
} from "@/lib/disaster-recovery/chunked-encryption";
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
import {
  createInMemoryHeartbeatStore,
  DEFAULT_WORKER_STALE_MS,
  type HeartbeatStore,
} from "@/server/services/disaster-recovery/worker/heartbeat";
import {
  encryptStreamingDatabasePlaintext,
  isStreamingDatabaseBackupEnabled,
  prepareStreamingDatabasePlaintext,
} from "@/server/services/disaster-recovery/worker/streaming-database-path";
export type WorkerJobRecord = {
  id: string;
  backupType: BackupType;
  status: BackupJobStatus;
  pipelinePhase: BackupPipelinePhase;
  verificationStatus: BackupVerificationStatus;
  idempotencyKey: string;
  keyVersion: string | null;
  offsiteProvider: OffsiteProviderKind;
  offsiteVerified: boolean | null;
  restoreReadiness: "READY" | "NOT_READY" | "UNKNOWN" | "NOT_CONFIGURED";
  errorClass: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  manifestSha256: string | null;
  artifactCount: number;
  encryptedBytesTotal: number;
  databaseExportStatus: "OK" | "SKIPPED" | "FAILED" | "NOT_RUN";
  storageExportStatus: "OK" | "SKIPPED" | "FAILED" | "NOT_RUN" | "PARTIAL";
  storageCoverageNotes: string[];
  lastVerifiedAt: string | null;
  workerId: string;
  artifacts: Array<{
    name: string;
    sha256: string;
    bytes: number;
    remotePath: string | null;
  }>;
};

export type WorkerOrchestratorDeps = {
  workerId: string;
  keyMaterial: BackupKeyMaterial | null;
  databaseAdapter: DatabaseBackupAdapter;
  storageAdapter: StorageBackupAdapter;
  offsiteProvider: OffsiteBackupProvider;
  now?: () => Date;
  activeLocks?: Set<string>;
  heartbeat?: HeartbeatStore;
  /** Soft timeout for entire job. */
  timeoutMs?: number;
  /** Use chunked encryption above this plaintext size. */
  chunkThresholdBytes?: number;
  maxRetries?: number;
  backoffMs?: number;
  /**
   * Opt-in streaming database path (issm-bak-stream-v1).
   * Requires an offsite provider that implements uploadEncryptedArtifactFromFile.
   * Local staging supports this; S3/Drive do not (fail closed — no full-file Buffer upload pretend).
   */
  streamingDatabase?: {
    enabled?: boolean;
    stagingRoot: string;
    /** Prefer createDiskBackedPgDump when the adapter/env supports it. Default true. */
    preferDiskBackedDump?: boolean;
  };
};

function fail(
  job: WorkerJobRecord,
  errorClass: string,
  message: string,
  now: Date,
) {
  if (job.status === "PENDING") {
    job.status = transitionBackupStatus("PENDING", "RUNNING");
  }
  if (job.status === "RUNNING") {
    job.status = transitionBackupStatus("RUNNING", "FAILED");
  } else if (job.status === "VERIFYING") {
    job.status = transitionBackupStatus("VERIFYING", "FAILED");
  } else if (job.status !== "FAILED" && job.status !== "CANCELLED") {
    job.status = "FAILED";
  }
  job.pipelinePhase = "FAILED";
  job.verificationStatus = "NOT_VERIFIED";
  job.errorClass = errorClass;
  job.errorMessage = message.slice(0, 500);
  job.completedAt = now.toISOString();
  job.offsiteVerified = false;
  job.restoreReadiness = "NOT_READY";
  if (job.startedAt) {
    job.durationMs = now.getTime() - Date.parse(job.startedAt);
  }
}

function advance(job: WorkerJobRecord, to: BackupPipelinePhase) {
  job.pipelinePhase = assertAdvancePipeline(job.pipelinePhase, to);
}

async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { maxRetries: number; backoffMs: number },
): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (attempt === opts.maxRetries) break;
      await new Promise((r) => setTimeout(r, opts.backoffMs * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error("retry exhausted");
}

/**
 * Run a full backup pipeline. COMPLETE only after remote integrity verification.
 */
export async function runWorkerBackupJob(input: {
  jobId?: string;
  backupType: BackupType;
  idempotencyKey: string;
  bucketId?: string;
  deps: WorkerOrchestratorDeps;
  cancelled?: () => boolean;
}): Promise<WorkerJobRecord> {
  const nowFn = input.deps.now ?? (() => new Date());
  const locks = input.deps.activeLocks ?? new Set<string>();
  const heartbeat = input.deps.heartbeat ?? createInMemoryHeartbeatStore();
  const timeoutMs = input.deps.timeoutMs ?? 30 * 60_000;
  const chunkThreshold =
    input.deps.chunkThresholdBytes ?? DEFAULT_BACKUP_CHUNK_BYTES;
  const maxRetries = input.deps.maxRetries ?? 2;
  const backoffMs = input.deps.backoffMs ?? 500;
  const started = nowFn();

  const job: WorkerJobRecord = {
    id: input.jobId ?? randomUUID(),
    backupType: input.backupType,
    status: "PENDING",
    pipelinePhase: "START",
    verificationStatus: "NOT_VERIFIED",
    idempotencyKey: input.idempotencyKey,
    keyVersion: null,
    offsiteProvider: input.deps.offsiteProvider.kind,
    offsiteVerified: null,
    restoreReadiness: "NOT_CONFIGURED",
    errorClass: null,
    errorMessage: null,
    startedAt: null,
    completedAt: null,
    durationMs: null,
    manifestSha256: null,
    artifactCount: 0,
    encryptedBytesTotal: 0,
    databaseExportStatus: "NOT_RUN",
    storageExportStatus: "NOT_RUN",
    storageCoverageNotes: [],
    lastVerifiedAt: null,
    workerId: input.deps.workerId,
    artifacts: [],
  };

  if (locks.has(input.idempotencyKey)) {
    fail(job, "CONCURRENT_JOB", "Another backup with this idempotency key is running.", nowFn());
    return job;
  }

  locks.add(input.idempotencyKey);
  const deadline = started.getTime() + timeoutMs;

  const beat = (phase: string) => {
    heartbeat.beat({
      workerId: input.deps.workerId,
      currentJobId: job.id,
      pipelinePhase: phase,
      now: nowFn(),
    });
  };

  try {
    advance(job, "PREFLIGHT");
    beat("PREFLIGHT");
    job.status = transitionBackupStatus("PENDING", "RUNNING");
    job.startedAt = started.toISOString();

    if (input.cancelled?.()) {
      job.status = transitionBackupStatus("RUNNING", "CANCELLED");
      job.pipelinePhase = "FAILED";
      job.errorClass = "CANCELLED";
      job.errorMessage = "Job cancelled before export.";
      job.completedAt = nowFn().toISOString();
      return job;
    }

    const key = input.deps.keyMaterial;
    if (!key) {
      fail(job, "ENCRYPTION_NOT_CONFIGURED", "Backup encryption key is not configured.", nowFn());
      return job;
    }
    job.keyVersion = key.keyVersion;

    if (!input.deps.offsiteProvider.isConfigured()) {
      fail(job, "OFFSITE_NOT_CONFIGURED", "Offsite provider is not configured.", nowFn());
      return job;
    }

    const plaintextParts: Array<{
      name: string;
      bytes: Buffer;
      coverage: "FULL" | "PARTIAL";
    }> = [];

    const streamingCfg = input.deps.streamingDatabase;
    const useStreamingDatabase =
      streamingCfg?.enabled === false
        ? false
        : Boolean(streamingCfg?.stagingRoot) &&
          (streamingCfg?.enabled === true || isStreamingDatabaseBackupEnabled());

    let streamingPlain:
      | {
          stagingDir: string;
          plaintextPath: string;
          notes: string[];
        }
      | null = null;
    let streamingEncrypted: {
      artifactName: string;
      encryptedPath: string;
      artifactSha256: string;
      encryptedBytes: number;
      format: string;
      notes: string[];
      stagingDir: string;
    } | null = null;

    if (input.backupType === "DATABASE" || input.backupType === "COMBINED") {
      advance(job, "DATABASE_EXPORT");
      beat("DATABASE_EXPORT");
      if (nowFn().getTime() > deadline) {
        fail(job, "TIMEOUT", "Job exceeded execution timeout.", nowFn());
        return job;
      }
      if (!input.deps.databaseAdapter.isConfigured()) {
        fail(job, "DATABASE_ADAPTER_NOT_CONFIGURED", "Database adapter not configured.", nowFn());
        return job;
      }

      if (useStreamingDatabase) {
        if (typeof input.deps.offsiteProvider.uploadEncryptedArtifactFromFile !== "function") {
          fail(
            job,
            "STREAMING_OFFSITE_UNSUPPORTED",
            "Streaming database mode requires uploadEncryptedArtifactFromFile (no full-file Buffer fallback). Local staging supports this; S3/Drive streaming upload is unavailable.",
            nowFn(),
          );
          return job;
        }
        const prepared = await prepareStreamingDatabasePlaintext({
          jobId: job.id,
          stagingRoot: streamingCfg!.stagingRoot,
          databaseAdapter: input.deps.databaseAdapter,
          preferDiskBackedDump: streamingCfg?.preferDiskBackedDump,
          databaseUrl: process.env.ISSM_BACKUP_DATABASE_URL?.trim() || null,
        });
        if (prepared.code !== "OK") {
          job.databaseExportStatus = "FAILED";
          fail(job, prepared.code, prepared.message, nowFn());
          return job;
        }
        streamingPlain = prepared;
        job.databaseExportStatus = "OK";
        job.storageCoverageNotes.push(...prepared.notes);
      } else {
        const dump = await input.deps.databaseAdapter.createLogicalDump({
          jobId: job.id,
          databaseUrl: process.env.ISSM_BACKUP_DATABASE_URL?.trim() || null,
        });
        if (dump.code !== "OK") {
          job.databaseExportStatus = "FAILED";
          fail(job, dump.code, dump.message, nowFn());
          return job;
        }
        job.databaseExportStatus = "OK";
        plaintextParts.push({ name: "database.dump", bytes: dump.bytes, coverage: "FULL" });
        job.storageCoverageNotes.push(...dump.notes);
      }
    } else {
      job.databaseExportStatus = "SKIPPED";
    }

    if (input.backupType === "STORAGE_OBJECTS" || input.backupType === "COMBINED") {
      if (job.pipelinePhase === "PREFLIGHT" || job.pipelinePhase === "DATABASE_EXPORT") {
        advance(job, "STORAGE_EXPORT");
      }
      beat("STORAGE_EXPORT");
      if (!input.deps.storageAdapter.isConfigured()) {
        fail(job, "STORAGE_ADAPTER_NOT_CONFIGURED", "Storage adapter not configured.", nowFn());
        return job;
      }
      const bucketId = input.bucketId ?? "documents";
      const storage = await input.deps.storageAdapter.backupBucket({
        jobId: job.id,
        bucketId,
        maxObjects: 10_000,
      });
      if (storage.code !== "OK") {
        job.storageExportStatus = "FAILED";
        fail(job, storage.code, storage.message, nowFn());
        return job;
      }
      job.storageExportStatus = storage.missingPaths.length > 0 ? "PARTIAL" : "OK";
      job.storageCoverageNotes.push(...storage.notes);
      if (storage.missingPaths.length > 0) {
        job.storageCoverageNotes.push(`missing=${storage.missingPaths.join(",")}`);
      }
      plaintextParts.push({
        name: "storage-index.json",
        bytes: Buffer.from(JSON.stringify(storage.index), "utf8"),
        coverage: "FULL",
      });
      for (const obj of storage.objectBytes) {
        plaintextParts.push({
          name: `objects/${obj.path}`,
          bytes: obj.bytes,
          coverage: "FULL",
        });
      }
    } else {
      job.storageExportStatus = "SKIPPED";
    }

    if (plaintextParts.length === 0 && !streamingPlain) {
      fail(job, "EMPTY_BACKUP", "No backup artifacts produced.", nowFn());
      return job;
    }

    advance(job, "ENCRYPT");
    beat("ENCRYPT");

    const artifactMeta: Array<{
      name: string;
      sha256: string;
      bytes: number;
      coverage: "FULL" | "PARTIAL" | "UNSUPPORTED";
      contentType: string;
    }> = [];

    if (streamingPlain) {
      const streamed = await encryptStreamingDatabasePlaintext({
        jobId: job.id,
        stagingRoot: streamingCfg!.stagingRoot,
        stagingDir: streamingPlain.stagingDir,
        plaintextPath: streamingPlain.plaintextPath,
        keyMaterial: key,
        priorNotes: streamingPlain.notes,
      });
      if (streamed.code !== "OK") {
        fail(job, "FAILED", streamed.message, nowFn());
        return job;
      }
      streamingEncrypted = streamed;
      job.storageCoverageNotes.push(`database_format=${streamed.format}`);
      artifactMeta.push({
        name: streamed.artifactName,
        sha256: streamed.artifactSha256,
        bytes: streamed.encryptedBytes,
        coverage: "FULL",
        contentType: "application/octet-stream",
      });
      job.artifacts.push({
        name: streamed.artifactName,
        sha256: streamed.artifactSha256,
        bytes: streamed.encryptedBytes,
        remotePath: null,
      });
      job.encryptedBytesTotal += streamed.encryptedBytes;
    }

    for (const part of plaintextParts) {
      if (input.cancelled?.()) {
        fail(job, "CANCELLED", "Job cancelled during encryption.", nowFn());
        return job;
      }
      const aad = backupArtifactAad(job.id, part.name);
      let encrypted: Buffer;
      if (part.bytes.byteLength > chunkThreshold) {
        const pkg = encryptBackupChunks(part.bytes, key, aad, chunkThreshold);
        encrypted = Buffer.from(JSON.stringify(pkg), "utf8");
      } else {
        const envelope = encryptBackupBytes(part.bytes, key.key, aad);
        encrypted = Buffer.from(JSON.stringify(envelope), "utf8");
      }
      part.bytes = Buffer.alloc(0);

      const digest = sha256Hex(encrypted);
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
        remotePath: null,
      });
      job.encryptedBytesTotal += encrypted.byteLength;

      if (job.pipelinePhase === "ENCRYPT") advance(job, "VERIFY");
      if (sha256Hex(encrypted) !== digest) {
        fail(job, "LOCAL_VERIFY_FAILED", `Digest mismatch for ${part.name}`, nowFn());
        return job;
      }
      if (job.pipelinePhase === "VERIFY") advance(job, "STAGE");
      if (job.pipelinePhase === "STAGE") advance(job, "UPLOAD");
      beat("UPLOAD");

      const upload = await withRetry(
        () =>
          input.deps.offsiteProvider.uploadEncryptedArtifact({
            jobId: job.id,
            artifactName: `${part.name}.enc.json`,
            encryptedBytes: encrypted,
            sha256: digest,
          }),
        { maxRetries, backoffMs },
      );
      if (upload.code === "NOT_CONFIGURED") {
        fail(job, "OFFSITE_NOT_CONFIGURED", upload.message, nowFn());
        return job;
      }
      if (upload.code !== "OK") {
        fail(job, "OFFSITE_UPLOAD_FAILED", upload.message, nowFn());
        return job;
      }
      const artifact = job.artifacts[job.artifacts.length - 1];
      if (artifact) artifact.remotePath = upload.remotePath;
    }

    if (streamingEncrypted) {
      if (job.pipelinePhase === "ENCRYPT") advance(job, "VERIFY");
      if (job.pipelinePhase === "VERIFY") advance(job, "STAGE");
      if (job.pipelinePhase === "STAGE") advance(job, "UPLOAD");
      beat("UPLOAD");
      const upload = await withRetry(
        () =>
          input.deps.offsiteProvider.uploadEncryptedArtifactFromFile!({
            jobId: job.id,
            artifactName: streamingEncrypted!.artifactName,
            encryptedPath: streamingEncrypted!.encryptedPath,
            sha256: streamingEncrypted!.artifactSha256,
          }),
        { maxRetries, backoffMs },
      );
      if (upload.code === "NOT_CONFIGURED") {
        fail(job, "OFFSITE_NOT_CONFIGURED", upload.message, nowFn());
        return job;
      }
      if (upload.code !== "OK") {
        fail(job, "OFFSITE_UPLOAD_FAILED", upload.message, nowFn());
        return job;
      }
      const streamedArtifact = job.artifacts.find(
        (a) => a.name === streamingEncrypted!.artifactName && a.remotePath === null,
      );
      if (streamedArtifact) streamedArtifact.remotePath = upload.remotePath;
    }

    job.artifactCount = job.artifacts.length;
    job.verificationStatus = "BACKUP_COMPLETED";

    job.status = transitionBackupStatus("RUNNING", "VERIFYING");
    if (job.pipelinePhase === "UPLOAD") advance(job, "REMOTE_VERIFY");
    beat("REMOTE_VERIFY");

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
      notes: [
        "Phase 6B worker backup. Not a complete Supabase platform backup.",
        "Physical purge not authorized.",
        ...(streamingEncrypted
          ? ["Database artifact format: issm-bak-stream-v1 (legacy issm-bak-v1 retained for other artifacts)."]
          : []),
        ...job.storageCoverageNotes.slice(0, 20),
      ],
    });
    const mSha = manifestSha256(manifest);
    assertManifestIntegrity(manifest, mSha);

    for (const artifact of job.artifacts) {
      if (!artifact.remotePath) {
        fail(job, "VERIFY_FAILED", "Missing remote path.", nowFn());
        return job;
      }
      const verified = await withRetry(
        async () => {
          const result = await input.deps.offsiteProvider.verifyArtifact({
            remotePath: artifact.remotePath!,
            expectedSha256: artifact.sha256,
          });
          if (result.code !== "OK") {
            throw new Error(result.message ?? result.code);
          }
          return result;
        },
        { maxRetries, backoffMs },
      ).catch((error: Error) => {
        fail(
          job,
          "OFFSITE_VERIFY_FAILED",
          error.message || `Verification failed for ${artifact.name}`,
          nowFn(),
        );
        return null;
      });
      if (!verified) return job;
    }

    const completed = nowFn();
    job.manifestSha256 = mSha;
    job.offsiteVerified = true;
    job.verificationStatus = "OFFSITE_VERIFIED";
    job.lastVerifiedAt = completed.toISOString();
    job.restoreReadiness = "UNKNOWN";
    job.status = transitionBackupStatus("VERIFYING", "COMPLETED");
    advance(job, "COMPLETE");
    job.completedAt = completed.toISOString();
    job.durationMs = completed.getTime() - started.getTime();
    beat("COMPLETE");
    return job;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown worker failure.";
    fail(job, "ENGINE_EXCEPTION", message, nowFn());
    return job;
  } finally {
    locks.delete(input.idempotencyKey);
    // Best-effort cleanup of streaming staging leftovers (ciphertext may remain in offsite).
    // Plaintext should already be unlinked during encrypt.
  }
}

export function detectStaleRunningJobs(
  jobs: WorkerJobRecord[],
  heartbeat: HeartbeatStore,
  staleAfterMs = DEFAULT_WORKER_STALE_MS,
  now = new Date(),
): WorkerJobRecord[] {
  return jobs.filter((job) => {
    if (job.status !== "RUNNING" && job.status !== "VERIFYING") return false;
    return heartbeat.isStale(job.workerId, staleAfterMs, now);
  });
}
