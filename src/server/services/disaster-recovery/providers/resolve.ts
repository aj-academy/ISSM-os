import "server-only";

import { createGoogleDriveProvider } from "@/server/services/disaster-recovery/providers/google-drive";
import { createLocalStagingProvider } from "@/server/services/disaster-recovery/providers/local-staging";
import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";
import { createS3CompatibleProvider } from "@/server/services/disaster-recovery/providers/s3-compatible";
import type { OffsiteBackupProvider } from "@/server/services/disaster-recovery/providers/types";

/**
 * Resolve offsite provider. Prefer explicit ISSM_BACKUP_OFFSITE_PROVIDER.
 * Default: NOT_CONFIGURED (fail closed). Never assume Drive credentials.
 */
export function resolveOffsiteBackupProvider(): OffsiteBackupProvider {
  const preferred = (process.env.ISSM_BACKUP_OFFSITE_PROVIDER ?? "")
    .trim()
    .toUpperCase();

  if (preferred === "LOCAL_STAGING") {
    const dir = (process.env.ISSM_BACKUP_LOCAL_STAGING_DIR ?? "").trim();
    return createLocalStagingProvider(dir);
  }
  if (preferred === "S3_COMPATIBLE") {
    return createS3CompatibleProvider();
  }
  if (preferred === "GOOGLE_DRIVE") {
    return createGoogleDriveProvider();
  }
  if (preferred === "NOT_CONFIGURED" || !preferred) {
    return createNotConfiguredProvider("NOT_CONFIGURED");
  }
  return createNotConfiguredProvider("NOT_CONFIGURED");
}
