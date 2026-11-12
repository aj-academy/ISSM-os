/**
 * S3-compatible offsite provider (R2 / MinIO / AWS S3).
 * Activates only when ISSM_BACKUP_S3_* credentials are present AND
 * ISSM_BACKUP_OFFSITE_PROVIDER=S3_COMPATIBLE.
 * Never deletes remote objects. Least-privilege: Put / Head / Get (+ multipart when enabled).
 */

import { sha256Hex } from "@/lib/disaster-recovery/backup-encryption";
import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";
import {
  downloadAndVerifyEncryptedArtifact,
  uploadEncryptedArtifactFromFileSafe,
} from "@/server/services/disaster-recovery/providers/s3-file-upload";
import {
  loadS3ConfigFromEnv,
  s3GetObject,
  s3GetObjectSha256,
  s3HeadObject,
  s3PutObject,
  type S3CompatibleConfig,
} from "@/server/services/disaster-recovery/providers/s3-sigv4";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

function remoteKey(jobId: string, artifactName: string): string {
  return `issm-backups/${jobId}/${artifactName}`.replace(/\\/g, "/");
}

export function createS3CompatibleProvider(
  cfgOverride?: S3CompatibleConfig | null,
): OffsiteBackupProvider {
  const cfg = cfgOverride === undefined ? loadS3ConfigFromEnv() : cfgOverride;
  if (!cfg) {
    return createNotConfiguredProvider("S3_COMPATIBLE");
  }

  return {
    kind: "S3_COMPATIBLE",
    isConfigured: () => true,
    async uploadEncryptedArtifact(input) {
      const key = remoteKey(input.jobId, input.artifactName);
      const actual = sha256Hex(input.encryptedBytes);
      if (actual !== input.sha256) {
        return {
          code: "FAILED",
          provider: "S3_COMPATIBLE",
          message: "Local ciphertext SHA256 mismatch before upload.",
        };
      }
      const put = await s3PutObject(cfg, key, input.encryptedBytes);
      if (!put.ok) {
        return {
          code: "FAILED",
          provider: "S3_COMPATIBLE",
          message: `S3 PutObject failed (${put.status}): ${put.message}`,
        };
      }
      const head = await s3HeadObject(cfg, key);
      if (!head.ok) {
        return {
          code: "FAILED",
          provider: "S3_COMPATIBLE",
          message: `Upload succeeded but HeadObject failed (${head.status}).`,
        };
      }
      if (
        head.contentLength !== null &&
        head.contentLength !== input.encryptedBytes.byteLength
      ) {
        return {
          code: "FAILED",
          provider: "S3_COMPATIBLE",
          message: `Remote size mismatch: expected ${input.encryptedBytes.byteLength}, got ${head.contentLength}`,
        };
      }
      return {
        code: "OK",
        provider: "S3_COMPATIBLE",
        remotePath: key,
        bytes: input.encryptedBytes.byteLength,
        sha256: actual,
      };
    },
    async uploadEncryptedArtifactFromFile(input) {
      const key = remoteKey(input.jobId, input.artifactName);
      const uploaded = await uploadEncryptedArtifactFromFileSafe({
        cfg,
        remoteKey: key,
        encryptedPath: input.encryptedPath,
        expectedSha256: input.sha256,
      });
      if (!uploaded.ok) {
        return {
          code: "FAILED",
          provider: "S3_COMPATIBLE",
          message: `${uploaded.code}: ${uploaded.message}`,
        };
      }
      return {
        code: "OK",
        provider: "S3_COMPATIBLE",
        remotePath: uploaded.remoteKey,
        bytes: uploaded.bytes,
        sha256: uploaded.sha256,
      };
    },
    async listArtifacts(prefix) {
      // ListObjectsV2 intentionally omitted until least-privilege list IAM is approved.
      void prefix;
      return {
        code: "OK",
        items: [],
      };
    },
    async verifyArtifact(input) {
      const head = await s3HeadObject(cfg, input.remotePath);
      if (!head.ok) {
        return {
          code: head.status === 404 ? "NOT_FOUND" : "MISMATCH",
          message: `HeadObject failed (${head.status})`,
        };
      }
      const hashed = await s3GetObjectSha256(cfg, input.remotePath);
      if (!hashed.ok) {
        // Fallback for environments that only stub full GetObject buffers in tests.
        const get = await s3GetObject(cfg, input.remotePath);
        if (!get.ok) {
          return {
            code: get.status === 404 ? "NOT_FOUND" : "MISMATCH",
            message: `GetObject failed (${get.status})`,
          };
        }
        const actual = sha256Hex(get.body);
        if (actual !== input.expectedSha256) {
          return { code: "MISMATCH", message: "Remote ciphertext SHA256 mismatch." };
        }
        return { code: "OK" };
      }
      if (hashed.sha256 !== input.expectedSha256) {
        return { code: "MISMATCH", message: "Remote ciphertext SHA256 mismatch." };
      }
      return { code: "OK" };
    },
  };
}

/** Recovery helper: download encrypted artifact to a local path with integrity checks. */
export async function downloadS3EncryptedArtifactToFile(input: {
  cfg: S3CompatibleConfig;
  remotePath: string;
  destinationPath: string;
  expectedSha256: string;
  expectedBytes?: number;
}) {
  return downloadAndVerifyEncryptedArtifact({
    cfg: input.cfg,
    remoteKey: input.remotePath,
    destinationPath: input.destinationPath,
    expectedSha256: input.expectedSha256,
    expectedBytes: input.expectedBytes,
  });
}
