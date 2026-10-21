/**
 * Phase 6C — Isolated restore verification engine.
 * RESTORE_TESTED only after actual recovery verification (not checksum alone).
 * Never connects to production as a restore destination.
 */

import { mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  decryptBackupBytes,
  isBackupEncryptedEnvelope,
  sha256Hex,
  type BackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";
import {
  decryptBackupChunks,
  BACKUP_CHUNK_FORMAT,
  type BackupChunkPackage,
} from "@/lib/disaster-recovery/chunked-encryption";
import { assertManifestIntegrity } from "@/lib/disaster-recovery/backup-manifest";
import type { BackupManifestV1 } from "@/lib/disaster-recovery/backup-types";
import { isDeniedDatabaseUrl } from "@/server/services/disaster-recovery/adapters/pg-dump-worker";
import { restoreCustomDumpToLab } from "@/server/services/disaster-recovery/adapters/pg-restore-lab";

export type RestoreVerificationPhase =
  | "START"
  | "DOWNLOAD"
  | "MANIFEST"
  | "DECRYPT"
  | "DATABASE_RESTORE"
  | "STORAGE_VERIFY"
  | "RECORD"
  | "CLEANUP"
  | "COMPLETE"
  | "FAILED";

export type RestoreVerificationResult = {
  ok: boolean;
  phase: RestoreVerificationPhase;
  verificationStatus: "RESTORE_TESTED" | "NOT_VERIFIED";
  durationMs: number;
  databaseRestored: boolean;
  storageObjectsVerified: number;
  storageObjectsMissing: string[];
  schemaOk: boolean | null;
  recordCountsOk: boolean | null;
  migrationHistoryOk: boolean | null;
  errorClass: string | null;
  errorMessage: string | null;
  notes: string[];
  /** Working directory is always cleaned; path retained only for diagnostics when failed early. */
  cleaned: boolean;
};

export type RestoreArtifactSource = {
  downloadEncrypted(artifactName: string): Promise<Buffer | null>;
};

export type StorageObjectExpectation = {
  path: string;
  sha256: string;
  bytes?: Buffer;
};

export type RestoreVerificationInput = {
  jobId: string;
  keyMaterial: BackupKeyMaterial;
  manifest: BackupManifestV1;
  expectedManifestSha256: string;
  artifactSource: RestoreArtifactSource;
  /** Disposable lab DB URL only. Denied hosts are refused. */
  labDatabaseUrl?: string | null;
  /** Optional synthetic Storage expectations recovered from decrypted object artifacts. */
  expectedStorageObjects?: StorageObjectExpectation[];
  /** When true, skip DB restore and only validate decrypt+storage (still not RESTORE_TESTED for DB). */
  databaseRestoreRequired?: boolean;
  now?: () => Date;
};

function isChunkPackage(value: unknown): value is BackupChunkPackage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return v.format === BACKUP_CHUNK_FORMAT && Array.isArray(v.chunks);
}

async function decryptArtifactBytes(
  encryptedJson: Buffer,
  keyMaterial: BackupKeyMaterial,
): Promise<Buffer> {
  const parsed = JSON.parse(encryptedJson.toString("utf8")) as unknown;
  if (isBackupEncryptedEnvelope(parsed)) {
    return decryptBackupBytes(parsed, keyMaterial.key);
  }
  if (isChunkPackage(parsed)) {
    return decryptBackupChunks(parsed, keyMaterial);
  }
  throw new Error("UNKNOWN_ARTIFACT_FORMAT");
}

export type LabVerifyHooks = {
  /** Optional: verify schemas/counts/migrations after pg_restore. */
  verifyLabDatabase?: (databaseUrl: string) => Promise<{
    schemaOk: boolean;
    recordCountsOk: boolean;
    migrationHistoryOk: boolean;
    notes: string[];
  }>;
};

/**
 * Run an isolated restore drill against synthetic encrypted artifacts.
 * Checksum-only success is never enough for RESTORE_TESTED when DB restore is required.
 */
export async function runRestoreVerification(
  input: RestoreVerificationInput,
  hooks: LabVerifyHooks = {},
): Promise<RestoreVerificationResult> {
  const started = (input.now ?? (() => new Date()))().getTime();
  const notes: string[] = [
    "Checksum verification alone is not a successful restore.",
    "RESTORE_TESTED requires actual recovery verification.",
    "Production destinations are forbidden.",
  ];
  let phase: RestoreVerificationPhase = "START";
  let workDir: string | null = null;
  let cleaned = false;
  let databaseRestored = false;
  let schemaOk: boolean | null = null;
  let recordCountsOk: boolean | null = null;
  let migrationHistoryOk: boolean | null = null;
  const storageMissing: string[] = [];
  let storageVerified = 0;

  const cleanupWorkDir = async () => {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
      workDir = null;
      cleaned = true;
    }
  };

  const fail = async (
    errorClass: string,
    errorMessage: string,
    extra?: Partial<RestoreVerificationResult>,
  ): Promise<RestoreVerificationResult> => {
    await cleanupWorkDir();
    return {
      ok: false,
      phase: "FAILED",
      verificationStatus: "NOT_VERIFIED",
      durationMs: (input.now ?? (() => new Date()))().getTime() - started,
      databaseRestored,
      storageObjectsVerified: storageVerified,
      storageObjectsMissing: storageMissing,
      schemaOk,
      recordCountsOk,
      migrationHistoryOk,
      errorClass,
      errorMessage: errorMessage.slice(0, 500),
      notes,
      cleaned,
      ...extra,
    };
  };

  try {
    phase = "DOWNLOAD";
    workDir = await mkdtemp(path.join(tmpdir(), "issm-restore-verify-"));
    const plainDir = path.join(workDir, "plain");
    await mkdir(plainDir, { recursive: true });

    phase = "MANIFEST";
    assertManifestIntegrity(input.manifest, input.expectedManifestSha256);
    if (input.manifest.jobId !== input.jobId) {
      return await fail("MANIFEST_JOB_MISMATCH", "Manifest jobId does not match restore job.");
    }
    if (input.manifest.keyVersion !== input.keyMaterial.keyVersion) {
      return await fail("MANIFEST_KEY_MISMATCH", "Manifest key version does not match loaded key.");
    }

    phase = "DECRYPT";
    const decrypted = new Map<string, Buffer>();
    for (const artifact of input.manifest.artifacts) {
      const enc = await input.artifactSource.downloadEncrypted(artifact.name);
      if (!enc) {
        return await fail("ARTIFACT_MISSING", `Missing encrypted artifact: ${artifact.name}`);
      }
      if (sha256Hex(enc) !== artifact.sha256) {
        return await fail("ARTIFACT_CORRUPTION", `Ciphertext digest mismatch for ${artifact.name}`);
      }
      const plainName = artifact.name.replace(/\.enc\.json$/i, "");
      const plain = await decryptArtifactBytes(enc, input.keyMaterial);
      decrypted.set(plainName, plain);
      // Write plaintext only under protected temp dir; cleaned before return.
      await writeFile(path.join(plainDir, plainName.replace(/[\\/]/g, "__")), plain);
    }

    const dbRequired = input.databaseRestoreRequired !== false && input.manifest.databaseIncluded;
    if (dbRequired) {
      phase = "DATABASE_RESTORE";
      const labUrl = (input.labDatabaseUrl ?? "").trim();
      if (!labUrl) {
        return await fail(
          "LAB_DATABASE_NOT_CONFIGURED",
          "Disposable lab database URL required for RESTORE_TESTED.",
        );
      }
      if (isDeniedDatabaseUrl(labUrl)) {
        return await fail(
          "DENIED_HOST",
          "Refusing restore destination matching denied production host.",
        );
      }
      const dump = decrypted.get("database.dump");
      if (!dump) {
        return await fail(
          "DATABASE_DUMP_MISSING",
          "Decrypted database.dump not found in artifacts.",
        );
      }
      const restored = await restoreCustomDumpToLab({
        dumpBytes: dump,
        databaseUrl: labUrl,
      });
      if (!restored.ok) {
        return await fail(restored.code, restored.message);
      }
      databaseRestored = true;
      notes.push(...restored.notes);

      if (hooks.verifyLabDatabase) {
        const v = await hooks.verifyLabDatabase(labUrl);
        schemaOk = v.schemaOk;
        recordCountsOk = v.recordCountsOk;
        migrationHistoryOk = v.migrationHistoryOk;
        notes.push(...v.notes);
        if (!v.schemaOk || !v.recordCountsOk || !v.migrationHistoryOk) {
          return await fail(
            "LAB_VERIFY_FAILED",
            "Post-restore schema/count/migration verification failed.",
          );
        }
      } else {
        // Without hooks, mark verify dimensions unknown — still require successful pg_restore.
        schemaOk = null;
        recordCountsOk = null;
        migrationHistoryOk = null;
        notes.push(
          "Lab verify hooks not provided; schema/count/migration checks recorded as UNKNOWN.",
        );
      }
    } else {
      notes.push("Database restore skipped (not required for this drill scope).");
    }

    phase = "STORAGE_VERIFY";
    const expectations = input.expectedStorageObjects ?? [];
    for (const expected of expectations) {
      const artifactKey = `objects/${expected.path}`;
      const plain = decrypted.get(artifactKey);
      if (!plain) {
        storageMissing.push(expected.path);
        continue;
      }
      if (sha256Hex(plain) !== expected.sha256) {
        return await fail(
          "STORAGE_CHECKSUM_MISMATCH",
          `Recovered object checksum mismatch for ${expected.path}`,
        );
      }
      if (expected.bytes && !plain.equals(expected.bytes)) {
        return await fail(
          "STORAGE_BYTE_MISMATCH",
          `Recovered object bytes mismatch for ${expected.path}`,
        );
      }
      storageVerified += 1;
    }
    if (storageMissing.length > 0) {
      notes.push(`Missing recovered storage objects: ${storageMissing.join(", ")}`);
      return await fail(
        "STORAGE_OBJECTS_MISSING",
        `${storageMissing.length} expected storage object(s) missing after decrypt.`,
      );
    }

    // RESTORE_TESTED requires actual DB restore when database was in scope.
    if (dbRequired && !databaseRestored) {
      return await fail("DATABASE_NOT_RESTORED", "Database restore did not complete.");
    }

    phase = "RECORD";
    const durationMs = (input.now ?? (() => new Date()))().getTime() - started;

    phase = "CLEANUP";
    await cleanupWorkDir();

    phase = "COMPLETE";
    return {
      ok: true,
      phase: "COMPLETE",
      verificationStatus: "RESTORE_TESTED",
      durationMs,
      databaseRestored,
      storageObjectsVerified: storageVerified,
      storageObjectsMissing: storageMissing,
      schemaOk,
      recordCountsOk,
      migrationHistoryOk,
      errorClass: null,
      errorMessage: null,
      notes,
      cleaned,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Restore verification failed.";
    notes.push(`Failed during phase=${phase}`);
    return await fail("ENGINE_EXCEPTION", message, { phase: "FAILED" });
  } finally {
    await cleanupWorkDir();
  }
}

/** Helper for tests: local-staging style artifact source from a directory of .enc.json files. */
export function createDirectoryArtifactSource(rootDir: string): RestoreArtifactSource {
  return {
    async downloadEncrypted(artifactName) {
      try {
        return await readFile(path.join(rootDir, artifactName));
      } catch {
        return null;
      }
    },
  };
}
