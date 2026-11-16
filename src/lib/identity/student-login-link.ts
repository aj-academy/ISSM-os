/**
 * Evidence rules for linking a legacy Academics login to a legacy Placements login.
 * Name or email similarity is never sufficient. This module does not write Auth users.
 */

export const STUDENT_LINK_EVIDENCE = ["REGISTER_NUMBER"] as const;
export type StudentLinkEvidence = (typeof STUDENT_LINK_EVIDENCE)[number];

export type StudentLinkDecision = {
  allowed: false;
  reason: string;
} | {
  allowed: true;
  evidence: StudentLinkEvidence;
};

export function evaluateStudentLoginLink(input: {
  sameInstitution: boolean;
  sameRegisterNumber: boolean;
  sameName?: boolean;
  sameEmail?: boolean;
}): StudentLinkDecision {
  if (input.sameInstitution && input.sameRegisterNumber) {
    return { allowed: true, evidence: "REGISTER_NUMBER" };
  }
  if (input.sameName || input.sameEmail) {
    return {
      allowed: false,
      reason: "Name or email similarity is not enough to link student logins.",
    };
  }
  return {
    allowed: false,
    reason: "Linking requires the same institution and the same register number.",
  };
}

export type StudentLinkProposalStatus = "PROPOSED" | "CONFIRMED" | "REJECTED";

export type StudentLoginLinkRow = {
  id: string;
  canonical_user_id: string;
  legacy_user_id: string;
  student_profile_id: string | null;
  status: StudentLinkProposalStatus;
  evidence: string;
  access_grant_status: string;
  grant_created?: boolean;
  created_at: string;
};

export type StudentLinkPlan =
  | { action: "insert" }
  | { action: "reopen" }
  | { action: "reject"; reason: string };

/**
 * Decide whether a staff reviewer may store a proposal.
 * Confirmation of that proposal does not merge Auth users.
 */
export function planStudentLoginLink(input: {
  sameInstitution: boolean;
  sameCampus: boolean;
  sameRegisterNumber: boolean;
  sameDataClass: boolean;
  sameName?: boolean;
  sameEmail?: boolean;
  existingStatus?: StudentLinkProposalStatus | null;
}): StudentLinkPlan {
  const evidence = evaluateStudentLoginLink(input);
  if (!evidence.allowed) return { action: "reject", reason: evidence.reason };
  if (!input.sameDataClass) {
    return { action: "reject", reason: "The two logins are not in the same data scope." };
  }
  if (!input.sameCampus) {
    return { action: "reject", reason: "The two student profiles are on different campuses." };
  }
  if (input.existingStatus === "CONFIRMED") {
    return { action: "reject", reason: "This login already has a confirmed link." };
  }
  if (input.existingStatus === "PROPOSED") {
    return { action: "reject", reason: "A proposal for this login is already waiting for review." };
  }
  if (input.existingStatus === "REJECTED") return { action: "reopen" };
  return { action: "insert" };
}

/**
 * Confirmation grants Placements to the academic login.
 * It does not merge Auth users, reset passwords, or revoke sessions.
 * Withdraw can deactivate only a grant this workflow created.
 */
export function planStudentLoginConfirmation() {
  return {
    status: "CONFIRMED" as const,
    accessGrant: "RELEASED" as const,
    module: "PLACEMENTS" as const,
    changesAuthUser: false,
    deletesLegacyUser: false,
    grantsModuleAccess: true,
    reversible: true,
  };
}

/**
 * Same rule as placement_current_student_identity_id after the prepared release migration.
 * A caller never receives another student's linked identity.
 */
export function linkedPlacementIdentityForCaller(input: {
  callerUserId: string;
  callerInstitutionId: string;
  ownProfileId: string | null;
  ownJourneyIdentityId: string | null;
  link: {
    canonicalUserId: string;
    institutionId: string;
    status: string;
    accessGrant: string;
    placementIdentityId: string | null;
  } | null;
}): string | null {
  if (!input.ownProfileId) return null;
  if (input.ownJourneyIdentityId) return input.ownJourneyIdentityId;
  const link = input.link;
  if (
    link &&
    link.canonicalUserId === input.callerUserId &&
    link.institutionId === input.callerInstitutionId &&
    link.status === "CONFIRMED" &&
    link.accessGrant === "RELEASED" &&
    link.placementIdentityId
  ) {
    return link.placementIdentityId;
  }
  return input.ownProfileId;
}
