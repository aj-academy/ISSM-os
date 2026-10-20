/**
 * Phase 5A retention / legal-hold rollout gate.
 * Server-only configuration name: ISSM_RETENTION_GOVERNANCE_ENABLED
 * Default / unset / any value other than an explicit true → disabled.
 *
 * Keeps production code deploys safe while Phase 5A SQL remains unapplied.
 */

export const RETENTION_GOVERNANCE_FLAG_ENV = "ISSM_RETENTION_GOVERNANCE_ENABLED";

/** Pure parser for tests and server gate. Never reads browser-exposed env. */
export function parseRetentionGovernanceEnabledFlag(
  raw: string | undefined | null,
): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}
