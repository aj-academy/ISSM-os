import "server-only";

import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

/**
 * Google Drive offsite adapter — intentionally NOT_CONFIGURED for unattended use.
 *
 * Unattended credential requirements (owner setup; not assumed from manual Drive access):
 * 1. Google Cloud project with Drive API enabled
 * 2. Service account JSON with domain-wide delegation OR a Shared Drive membership
 * 3. Dedicated private backup folder shared to that service account (writer)
 * 4. Env: ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON + folder id
 * 5. No interactive OAuth user sessions on the worker host
 *
 * Limitations:
 * - Consumer @gmail.com Drive is a poor fit for unattended service accounts
 * - Manual owner Drive access does NOT grant the worker API access
 * - Rate limits / resumable upload complexity exceed Phase 6B least-privilege S3 path
 * - Soft-delete / retention semantics differ from object-lock S3 buckets
 *
 * Phase 6B: prefer S3-compatible private backup bucket. Drive remains documented-only
 * until a secure non-interactive adapter is owner-approved.
 */
export function createGoogleDriveProvider(): OffsiteBackupProvider {
  const raw = (process.env.ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON ?? "").trim();
  if (!raw) {
    return createNotConfiguredProvider("GOOGLE_DRIVE");
  }
  return {
    kind: "GOOGLE_DRIVE",
    isConfigured: () => false,
    async uploadEncryptedArtifact() {
      return {
        code: "NOT_CONFIGURED",
        provider: "GOOGLE_DRIVE",
        message:
          "Google Drive unattended upload is not activated. Prefer S3_COMPATIBLE. Manual Drive access does not grant worker API credentials.",
      };
    },
    async listArtifacts() {
      return {
        code: "NOT_CONFIGURED",
        message: "Google Drive listing is not activated.",
      };
    },
    async verifyArtifact() {
      return {
        code: "NOT_CONFIGURED",
        message: "Google Drive verification is not activated.",
      };
    },
  };
}
