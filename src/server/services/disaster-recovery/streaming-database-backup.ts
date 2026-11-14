/**
 * Disk-backed dump → streaming AES-GCM → manifest → plaintext cleanup.
 * Bounded memory path for large PostgreSQL custom-format dumps.
 * Production host deny-list is enforced inside createDiskBackedPgDump.
 */

import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import type { BackupKeyMaterial } from "@/lib/disaster-recovery/backup-encryption";
import { backupArtifactAad } from "@/lib/disaster-recovery/backup-encryption";
import {
  BACKUP_STREAM_FORMAT,
  bestEffortUnlinkPlaintext,
  encryptBackupFileStream,
  writeStreamingArtifactManifest,
  type StreamingEncryptResult,
} from "@/lib/disaster-recovery/streaming-file-encryption";
import { createDiskBackedPgDump } from "@/server/services/disaster-recovery/adapters/pg-dump-worker";

export type StreamingDatabaseBackupResult =
  | {
      code: "OK";
      format: typeof BACKUP_STREAM_FORMAT;
      dumpPath: string;
      encryptedPath: string;
      manifestPath: string;
      encrypt: StreamingEncryptResult;
      plaintextCleanup: { removed: boolean; limitation: string };
      notes: string[];
    }
  | { code: "DENIED_HOST" | "NOT_CONFIGURED" | "FAILED"; message: string };

/**
 * Full streaming database backup stage (synthetic/lab/authorized worker only).
 * Writes under stagingDir; never loads the dump into a single Buffer.
 */
export async function runStreamingDatabaseBackupStage(input: {
  stagingDir: string;
  jobId: string;
  keyMaterial: BackupKeyMaterial;
  databaseUrl?: string | null;
  timeoutMs?: number;
  /** When set, skip pg_dump and encrypt this existing synthetic/lab dump file. */
  plaintextDumpPath?: string;
}): Promise<StreamingDatabaseBackupResult> {
  await mkdir(input.stagingDir, { recursive: true });
  const dumpPath = path.join(input.stagingDir, "database.dump");
  const encryptedPath = path.join(input.stagingDir, "database.dump.enc");
  const manifestPath = path.join(input.stagingDir, "database.dump.enc.manifest.json");

  let dumpNotes: string[] = [];

  if (input.plaintextDumpPath) {
    await copyFile(input.plaintextDumpPath, dumpPath);
    dumpNotes = ["synthetic/lab plaintext dump supplied (pg_dump skipped)"];
  } else {
    const dump = await createDiskBackedPgDump({
      dumpPath,
      databaseUrl: input.databaseUrl,
      timeoutMs: input.timeoutMs,
    });
    if (dump.code !== "OK") {
      return { code: dump.code, message: dump.message };
    }
    dumpNotes = dump.notes;
  }

  try {
    const aad = backupArtifactAad(input.jobId, "database.dump");
    const encrypt = await encryptBackupFileStream({
      plaintextPath: dumpPath,
      outputPath: encryptedPath,
      keyMaterial: input.keyMaterial,
      aad,
    });
    await writeStreamingArtifactManifest({
      manifestPath,
      encryptResult: encrypt,
      jobId: input.jobId,
      sourcePlaintextPath: dumpPath,
    });
    const plaintextCleanup = await bestEffortUnlinkPlaintext(dumpPath);
    return {
      code: "OK",
      format: BACKUP_STREAM_FORMAT,
      dumpPath,
      encryptedPath,
      manifestPath,
      encrypt,
      plaintextCleanup,
      notes: [
        ...dumpNotes,
        "streaming AES-256-GCM (issm-bak-stream-v1)",
        plaintextCleanup.limitation,
      ],
    };
  } catch (error) {
    const { unlink } = await import("node:fs/promises");
    await unlink(`${encryptedPath}.partial`).catch(() => undefined);
    await unlink(encryptedPath).catch(() => undefined);
    await unlink(dumpPath).catch(() => undefined);
    return {
      code: "FAILED",
      message: error instanceof Error ? error.message : "Streaming database backup failed.",
    };
  }
}
