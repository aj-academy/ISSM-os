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

/**
 * Journey identity when one already exists. Otherwise the active profile id,
 * which is the primary key resolve_placement_journey_identity inserts.
 * Never substitutes a different student's id.
 */
export function placementListingStudentId(
  journeyIdentityId: string | null | undefined,
  activeProfileId: string | null | undefined,
): string | null {
  if (journeyIdentityId) return journeyIdentityId;
  if (activeProfileId) return activeProfileId;
  return null;
}

export type PlacementOpportunityCandidate = {
  driveStatus: string;
  applicationAudience: string | null;
  sameInstitution: boolean;
  registrationWindowOpen: boolean;
  listingStudentId: string | null;
  snapshotEligibleForListingStudent: boolean;
  includedForListingStudent: boolean;
};

/** Mirrors list_own_placement_opportunities visibility. Does not query the database. */
export function isPlacementOpportunityVisible(row: PlacementOpportunityCandidate): boolean {
  if (!row.listingStudentId || !row.sameInstitution) return false;
  if (row.driveStatus !== "OPEN" || !row.registrationWindowOpen) return false;
  if (row.applicationAudience === "OPEN") return true;
  return row.snapshotEligibleForListingStudent || row.includedForListingStudent;
}

export type PlacementIdentityEnsureOutcome = "continue" | "forbidden" | "unavailable";

/**
 * missing RPC: respond_to_placement_drive still resolves identity.
 * 23505: a concurrent insert already stored this student's identity.
 */
export function classifyPlacementIdentityEnsureFailure(input: {
  code?: string | null;
  message?: string | null;
}): PlacementIdentityEnsureOutcome {
  if (isMissingPlacementRpc(input.code) || input.code === "23505") return "continue";
  const message = input.message ?? "";
  if (
    message.includes("PLACEMENT_IDENTITY_FORBIDDEN") ||
    message.includes("PLACEMENT_IDENTITY_CROSS_INSTITUTION")
  ) {
    return "forbidden";
  }
  return "unavailable";
}

export function placementIdentityEnsureFailureMessage(
  outcome: Exclude<PlacementIdentityEnsureOutcome, "continue">,
): string {
  if (outcome === "forbidden") {
    return "You do not have access to placement opportunities.";
  }
  return "Your placement profile could not be prepared. Please try again.";
}
