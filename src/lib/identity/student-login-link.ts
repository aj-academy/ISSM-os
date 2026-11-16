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
