import type {
  AdmissionIdentityMatchedBy,
  AdmissionIdentityResolution,
  AdmissionIdentityResolutionStatus,
} from "@/types/admissions";

export function normalizeIdentityEmail(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/** Digits-only compare key so +91 98765 and 98765 can match when equal after trim. */
export function normalizeIdentityPhone(phone: string | null | undefined): string {
  return (phone ?? "").trim().replace(/[\s()-]/g, "");
}

export function phonesMatch(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const a = normalizeIdentityPhone(left);
  const b = normalizeIdentityPhone(right);
  if (!a || !b) return false;
  return a === b;
}

export function admissionNumberToRegisterNumber(admissionNumber: string): string {
  return admissionNumber.replace("ISSM-ADMNO-", "ISSM-REG-");
}

export type IdentityCandidate = {
  userId: string;
  email: string;
  phone: string | null;
  institutionId: string;
  status: string;
  matchedByEmail: boolean;
  matchedByPhone: boolean;
};

/**
 * Pure decision helper for identity matching.
 * Never matches by name. Name fields are intentionally unused.
 */
export function decideIdentityResolution(input: {
  linkedUserId: string | null;
  linkedUser: {
    id: string;
    institutionId: string;
    email: string;
    status: string;
  } | null;
  applicantInstitutionId: string;
  applicantEmail: string;
  candidates: IdentityCandidate[];
}): AdmissionIdentityResolution {
  const notes: string[] = [];

  if (input.linkedUserId) {
    if (!input.linkedUser) {
      return {
        status: "CONFLICT",
        userId: input.linkedUserId,
        matchedBy: "USER_LINK",
        candidateUserIds: [input.linkedUserId],
        notes: ["Linked user was not found."],
      };
    }
    if (input.linkedUser.institutionId !== input.applicantInstitutionId) {
      return {
        status: "CROSS_INSTITUTION",
        userId: input.linkedUser.id,
        matchedBy: "USER_LINK",
        candidateUserIds: [input.linkedUser.id],
        notes: ["Linked user belongs to a different institution."],
      };
    }
    notes.push("Applicant already linked to a canonical user.");
    return {
      status: "LINKED",
      userId: input.linkedUser.id,
      matchedBy: "USER_LINK",
      candidateUserIds: [input.linkedUser.id],
      notes,
    };
  }

  const byId = new Map<string, IdentityCandidate>();
  for (const candidate of input.candidates) {
    if (candidate.institutionId !== input.applicantInstitutionId) {
      return {
        status: "CROSS_INSTITUTION",
        userId: candidate.userId,
        matchedBy: candidate.matchedByEmail
          ? candidate.matchedByPhone
            ? "EMAIL_AND_PHONE"
            : "EMAIL"
          : "PHONE",
        candidateUserIds: [candidate.userId],
        notes: ["A matching user exists in another institution."],
      };
    }
    const existing = byId.get(candidate.userId);
    if (existing) {
      existing.matchedByEmail = existing.matchedByEmail || candidate.matchedByEmail;
      existing.matchedByPhone = existing.matchedByPhone || candidate.matchedByPhone;
    } else {
      byId.set(candidate.userId, { ...candidate });
    }
  }

  const unique = [...byId.values()];
  if (unique.length === 0) {
    notes.push("No institution user matched applicant email or mobile.");
    notes.push("Name-only matching is never used.");
    return {
      status: "NEW_USER_REQUIRED",
      userId: null,
      matchedBy: null,
      candidateUserIds: [],
      notes,
    };
  }

  if (unique.length > 1) {
    notes.push(
      `Multiple users matched email/mobile (${unique.length}); resolve manually.`,
    );
    notes.push("Name-only matching is never used.");
    return {
      status: "AMBIGUOUS",
      userId: null,
      matchedBy: null,
      candidateUserIds: unique.map((row) => row.userId),
      notes,
    };
  }

  const match = unique[0]!;
  const applicantEmail = normalizeIdentityEmail(input.applicantEmail);
  const userEmail = normalizeIdentityEmail(match.email);
  if (applicantEmail && userEmail && applicantEmail !== userEmail) {
    notes.push("Matched user email differs from applicant email.");
    return {
      status: "CONFLICT",
      userId: match.userId,
      matchedBy: match.matchedByPhone ? "PHONE" : "EMAIL",
      candidateUserIds: [match.userId],
      notes,
    };
  }

  let matchedBy: AdmissionIdentityMatchedBy = "EMAIL";
  if (match.matchedByEmail && match.matchedByPhone) matchedBy = "EMAIL_AND_PHONE";
  else if (match.matchedByPhone) matchedBy = "PHONE";
  else matchedBy = "EMAIL";

  notes.push(`Unique user match by ${matchedBy.replaceAll("_", " ").toLowerCase()}.`);
  notes.push("Name-only matching is never used.");
  return {
    status: "UNIQUE_MATCH" satisfies AdmissionIdentityResolutionStatus,
    userId: match.userId,
    matchedBy,
    candidateUserIds: [match.userId],
    notes,
  };
}
