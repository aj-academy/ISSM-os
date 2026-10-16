/**
 * Phase 4 document recovery rollout gate.
 * Server-only configuration name: ISSM_DOCUMENT_RECOVERY_ENABLED
 * Default / unset / any value other than an explicit true → disabled.
 */

export const DOCUMENT_RECOVERY_FLAG_ENV = "ISSM_DOCUMENT_RECOVERY_ENABLED";

/** Pure parser for tests and server gate. Never reads browser-exposed env. */
export function parseDocumentRecoveryEnabledFlag(
  raw: string | undefined | null,
): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}
