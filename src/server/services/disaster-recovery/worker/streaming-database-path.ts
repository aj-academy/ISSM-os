/**
 * Bounded-memory database backup path for the Phase 6B worker.
 * Produces issm-bak-stream-v1 artifacts under an approved staging root.
 */

import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import type { BackupKeyMaterial } from "@/lib/disaster-recovery/backup-encryption";
import {
  BACKUP_STREAM_FORMAT,
  bestEffortUnlinkPlaintext,
  encryptBackupFileStream,
  writeStreamingArtifactManifest,
} from "@/lib/disaster-recovery/streaming-file-encryption";
import { backupArtifactAad } from "@/lib/disaster-recovery/backup-encryption";
import type { DatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import { createDiskBackedPgDump } from "@/server/services/disaster-recovery/adapters/pg-dump-worker";
import {
  assertPathInsideStagingRoot,
  jobStreamingStagingDir,
  resolveApprovedStagingRoot,
} from "@/server/services/disaster-recovery/worker/staging-paths";

export type StreamingDatabasePlaintext =
  | {
      code: "OK";
      stagingDir: string;
      plaintextPath: string;
      notes: string[];
    }
  | { code: "DENIED_HOST" | "NOT_CONFIGURED" | "FAILED"; message: string };

export type StreamingDatabaseEncrypted =
  | {
      code: "OK";
      format: typeof BACKUP_STREAM_FORMAT;
      artifactName: string;
      encryptedPath: string;
      manifestPath: string;
      artifactSha256: string;
      encryptedBytes: number;
      plainSha256: string;
      notes: string[];
      stagingDir: string;
    }
  | { code: "FAILED"; message: string };

export function isStreamingDatabaseBackupEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const raw = (env.ISSM_BACKUP_STREAMING_DATABASE ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/** DATABASE_EXPORT phase: write plaintext dump under approved staging (disk-backed preferred). */
export async function prepareStreamingDatabasePlaintext(input: {
  jobId: string;
  stagingRoot: string;
  databaseAdapter: DatabaseBackupAdapter;
  preferDiskBackedDump?: boolean;
  databaseUrl?: string | null;
  timeoutMs?: number;
}): Promise<StreamingDatabasePlaintext> {
  const root = resolveApprovedStagingRoot(input.stagingRoot);
  const stagingDir = jobStreamingStagingDir(root, input.jobId);
  await mkdir(stagingDir, { recursive: true });
  const plaintextPath = assertPathInsideStagingRoot(
    root,
    path.join(stagingDir, "database.dump"),
  );

  const preferDisk = input.preferDiskBackedDump !== false;
  if (preferDisk) {
    const disk = await createDiskBackedPgDump({
      dumpPath: plaintextPath,
      databaseUrl: input.databaseUrl,
      timeoutMs: input.timeoutMs,
    });
    if (disk.code === "OK") {
      return {
        code: "OK",
        stagingDir,
        plaintextPath,
        notes: disk.notes,
      };
    }
    if (disk.code !== "NOT_CONFIGURED") {
      return { code: disk.code, message: disk.message };
    }
  }

  if (!input.databaseAdapter.isConfigured()) {
    return {
      code: "NOT_CONFIGURED",
      message: "Database adapter not configured for streaming backup.",
    };
  }

  const dump = await input.databaseAdapter.createLogicalDump({
    jobId: input.jobId,
    databaseUrl:
      input.databaseUrl ?? (process.env.ISSM_BACKUP_DATABASE_URL?.trim() || null),
  });
  if (dump.code !== "OK") {
    return {
      code: dump.code === "NOT_CONFIGURED" ? "NOT_CONFIGURED" : "FAILED",
      message: dump.message,
    };
  }

  await writeFile(plaintextPath, dump.bytes);
  dump.bytes.fill(0);
  return {
    code: "OK",
    stagingDir,
    plaintextPath,
    notes: [...dump.notes, "adapter buffer written to staging for streaming encrypt"],
  };
}

/** ENCRYPT phase: stream AES-GCM encrypt + side manifest; unlink plaintext. */
export async function encryptStreamingDatabasePlaintext(input: {
  jobId: string;
  stagingRoot: string;
  stagingDir: string;
  plaintextPath: string;
  keyMaterial: BackupKeyMaterial;
  priorNotes?: string[];
}): Promise<StreamingDatabaseEncrypted> {
  const root = resolveApprovedStagingRoot(input.stagingRoot);
  const stagingDir = assertPathInsideStagingRoot(root, input.stagingDir);
  const plaintextPath = assertPathInsideStagingRoot(root, input.plaintextPath);
  const encryptedPath = assertPathInsideStagingRoot(
    root,
    path.join(stagingDir, "database.dump.enc"),
  );
  const manifestPath = assertPathInsideStagingRoot(
    root,
    path.join(stagingDir, "database.dump.enc.manifest.json"),
  );

  try {
    const aad = backupArtifactAad(input.jobId, "database.dump");
    const encrypt = await encryptBackupFileStream({
      plaintextPath,
      outputPath: encryptedPath,
      keyMaterial: input.keyMaterial,
      aad,
    });
    await writeStreamingArtifactManifest({
      manifestPath,
      encryptResult: encrypt,
      jobId: input.jobId,
      sourcePlaintextPath: plaintextPath,
    });
    const cleanup = await bestEffortUnlinkPlaintext(plaintextPath);
    return {
      code: "OK",
      format: BACKUP_STREAM_FORMAT,
      artifactName: "database.dump.enc",
      encryptedPath,
      manifestPath,
      artifactSha256: encrypt.artifactSha256,
      encryptedBytes: encrypt.encryptedBytes,
      plainSha256: encrypt.header.plainSha256,
      notes: [
        ...(input.priorNotes ?? []),
        "streaming AES-256-GCM (issm-bak-stream-v1)",
        cleanup.limitation,
      ],
      stagingDir,
    };
  } catch (error) {
    await unlink(`${encryptedPath}.partial`).catch(() => undefined);
    await unlink(encryptedPath).catch(() => undefined);
    await unlink(plaintextPath).catch(() => undefined);
    return {
      code: "FAILED",
      message: error instanceof Error ? error.message : "Streaming encrypt failed.",
    };
  }
}
