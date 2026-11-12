/**
 * S3-compatible offsite provider (R2 / MinIO / AWS S3).
 * Activates only when ISSM_BACKUP_S3_* credentials are present AND
 * ISSM_BACKUP_OFFSITE_PROVIDER=S3_COMPATIBLE.
 * Never deletes remote objects. Least-privilege: Put / Head / Get only.
 */

import { sha256Hex } from "@/lib/disaster-recovery/backup-encryption";
import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";
import {
  loadS3ConfigFromEnv,
  s3GetObject,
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
    /**
     * Streaming file upload is intentionally omitted.
     * SigV4 single-PUT currently requires a full payload hash/body Buffer; pretending
     * uploadEncryptedArtifactFromFile works would reintroduce full-file buffering.
     * Streaming database mode therefore stays unavailable for S3_COMPATIBLE until a
     * true streaming/multipart signed upload is owner-approved.
     */
    async uploadEncryptedArtifact(input) {
      const key = remoteKey(input.jobId, input.artifactName);
      const put = await s3PutObject(cfg, key, input.encryptedBytes);
      if (!put.ok) {
        return {
          code: "FAILED",
          provider: "S3_COMPATIBLE",
          message: `S3 PutObject failed (${put.status}): ${put.message}`,
        };
      }
      const actual = sha256Hex(input.encryptedBytes);
      if (actual !== input.sha256) {
        return {
          code: "FAILED",
          provider: "S3_COMPATIBLE",
          message: "Local ciphertext SHA256 mismatch before upload.",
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
    async listArtifacts(prefix) {
      // ListObjectsV2 intentionally omitted until least-privilege list IAM is approved.
      // Inventory is tracked in data_protection_backup_artifacts metadata.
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
    },
  };
}
