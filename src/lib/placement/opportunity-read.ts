export type PlacementOpportunityFailureKind = "forbidden" | "unavailable";

const FORBIDDEN_SQLSTATES = new Set(["42501", "28000", "PGRST301", "PGRST302"]);

/**
 * Classifies a failed opportunity-list RPC.
 * SQLSTATE 25006 is a function failure during rollout, not an empty drive list.
 */
export function classifyPlacementOpportunityFailure(
  code: string | null | undefined,
): PlacementOpportunityFailureKind {
  if (code && FORBIDDEN_SQLSTATES.has(code)) return "forbidden";
  return "unavailable";
}

export function placementOpportunityFailureMessage(kind: PlacementOpportunityFailureKind): string {
  if (kind === "forbidden") {
    return "You do not have access to placement opportunities.";
  }
  return "Opportunities could not be loaded. Please try again.";
}

export const PLACEMENT_IDENTITY_UNINITIALIZED_NOTICE =
  "Your placement profile is not set up yet. Open opportunities are still shown here. Responding to a drive will set it up.";

export function placementIdentityNotice(state: string | null | undefined): string | null {
  return state === "UNINITIALIZED" ? PLACEMENT_IDENTITY_UNINITIALIZED_NOTICE : null;
}

/** True when the database has not yet deployed the named function. */
export function isMissingPlacementRpc(code: string | null | undefined): boolean {
  return code === "PGRST202" || code === "42883";
}
