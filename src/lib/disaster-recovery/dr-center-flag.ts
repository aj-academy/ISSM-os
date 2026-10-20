/**
 * Phase 6A Disaster Recovery Center rollout gate.
 * Server-only configuration name: ISSM_DR_CENTER_ENABLED
 * Default / unset / any value other than an explicit true → disabled.
 */

export const DR_CENTER_FLAG_ENV = "ISSM_DR_CENTER_ENABLED";

/** Pure parser for tests and server gate. Never reads browser-exposed env. */
export function parseDrCenterEnabledFlag(raw: string | undefined | null): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}
