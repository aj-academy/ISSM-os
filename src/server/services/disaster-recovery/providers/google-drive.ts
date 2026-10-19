import "server-only";

import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

/**
 * Google Drive offsite adapter (Phase 6A interface only).
 * Consumer Drive OAuth credentials are not assumed available to CI.
 * Without ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON → NOT_CONFIGURED.
 * Does not modify existing Drive backups. No production upload.
 */
export function createGoogleDriveProvider(): OffsiteBackupProvider {
  const raw = (process.env.ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON ?? "").trim();
  if (!raw) {
    return createNotConfiguredProvider("GOOGLE_DRIVE");
  }
  // Phase 6A: credentials present but Drive client not activated — fail closed.
  // Phase 6B will wire authorized Drive API upload with separate owner approval.
  return {
    kind: "GOOGLE_DRIVE",
    isConfigured: () => false,
    async uploadEncryptedArtifact() {
      return {
        code: "NOT_CONFIGURED",
        provider: "GOOGLE_DRIVE",
        message:
          "Google Drive service account is present but Drive upload is not activated in Phase 6A.",
      };
    },
    async listArtifacts() {
      return {
        code: "NOT_CONFIGURED",
        message: "Google Drive listing is not activated in Phase 6A.",
      };
    },
    async verifyArtifact() {
      return {
        code: "NOT_CONFIGURED",
        message: "Google Drive verification is not activated in Phase 6A.",
      };
    },
  };
}
