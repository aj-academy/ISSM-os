import "server-only";

import {
  RETENTION_GOVERNANCE_FLAG_ENV,
  parseRetentionGovernanceEnabledFlag,
} from "@/lib/data-protection/retention-governance-flag";
import { AppError } from "@/lib/errors/app-error";

/** True only when ISSM_RETENTION_GOVERNANCE_ENABLED is an explicit reviewed TRUE. */
export function isRetentionGovernanceEnabled(): boolean {
  return parseRetentionGovernanceEnabledFlag(process.env[RETENTION_GOVERNANCE_FLAG_ENV]);
}

/**
 * Blocks Phase 5A retention / legal-hold / eligibility entry points when the
 * rollout flag is off. Fails before any database mutation or eligibility RPC.
 */
export function assertRetentionGovernanceEnabled(): void {
  if (!isRetentionGovernanceEnabled()) {
    throw new AppError(
      "FORBIDDEN",
      "Retention governance is not enabled on this environment.",
    );
  }
}
