import "server-only";

import {
  DOCUMENT_RECOVERY_FLAG_ENV,
  parseDocumentRecoveryEnabledFlag,
} from "@/lib/data-protection/document-recovery-flag";
import { AppError } from "@/lib/errors/app-error";

/** True only when ISSM_DOCUMENT_RECOVERY_ENABLED is an explicit reviewed TRUE. */
export function isDocumentRecoveryEnabled(): boolean {
  return parseDocumentRecoveryEnabledFlag(process.env[DOCUMENT_RECOVERY_FLAG_ENV]);
}

/**
 * Blocks Phase 4 quarantine / restore / Storage mutation entry points when the
 * rollout flag is off. Fails before any Storage or database mutation.
 */
export function assertDocumentRecoveryEnabled(): void {
  if (!isDocumentRecoveryEnabled()) {
    throw new AppError(
      "FORBIDDEN",
      "Document Recovery is not enabled on this environment.",
    );
  }
}
