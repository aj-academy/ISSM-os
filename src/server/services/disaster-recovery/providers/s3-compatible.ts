import "server-only";

import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

/**
 * S3-compatible object storage adapter (Phase 6A interface).
 * Requires ISSM_BACKUP_S3_ENDPOINT + bucket + credentials for future activation.
 * Fail closed when missing. No production upload in Phase 6A.
 */
export function createS3CompatibleProvider(): OffsiteBackupProvider {
  const endpoint = (process.env.ISSM_BACKUP_S3_ENDPOINT ?? "").trim();
  const bucket = (process.env.ISSM_BACKUP_S3_BUCKET ?? "").trim();
  const accessKey = (process.env.ISSM_BACKUP_S3_ACCESS_KEY_ID ?? "").trim();
  const secretKey = (process.env.ISSM_BACKUP_S3_SECRET_ACCESS_KEY ?? "").trim();
  if (!endpoint || !bucket || !accessKey || !secretKey) {
    return createNotConfiguredProvider("S3_COMPATIBLE");
  }
  return {
    kind: "S3_COMPATIBLE",
    isConfigured: () => false,
    async uploadEncryptedArtifact() {
      return {
        code: "NOT_CONFIGURED",
        provider: "S3_COMPATIBLE",
        message:
          "S3 credentials are present but S3 upload is not activated in Phase 6A.",
      };
    },
    async listArtifacts() {
      return {
        code: "NOT_CONFIGURED",
        message: "S3 listing is not activated in Phase 6A.",
      };
    },
    async verifyArtifact() {
      return {
        code: "NOT_CONFIGURED",
        message: "S3 verification is not activated in Phase 6A.",
      };
    },
  };
}
