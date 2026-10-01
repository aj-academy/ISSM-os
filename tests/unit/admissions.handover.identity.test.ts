import { describe, expect, it } from "vitest";
import {
  decideIdentityResolution,
  normalizeIdentityEmail,
  normalizeIdentityPhone,
  phonesMatch,
  admissionNumberToRegisterNumber,
} from "@/lib/admissions/student-identity-match";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions handover identity helpers", () => {
  it("normalizes email and phone for matching", () => {
    expect(normalizeIdentityEmail("  Ada@Example.COM ")).toBe("ada@example.com");
    expect(normalizeIdentityPhone("+91 (987) 654-3210")).toBe("+919876543210");
    expect(phonesMatch("+91 98765 43210", "+919876543210")).toBe(true);
    expect(phonesMatch("98765", "12345")).toBe(false);
  });

  it("returns LINKED when applicant already has same-institution user_id", () => {
    const result = decideIdentityResolution({
      linkedUserId: "u1",
      linkedUser: {
        id: "u1",
        institutionId: "inst",
        email: "a@x.com",
        status: "ACTIVE",
      },
      applicantInstitutionId: "inst",
      applicantEmail: "a@x.com",
      candidates: [],
    });
    expect(result.status).toBe("LINKED");
    expect(result.matchedBy).toBe("USER_LINK");
  });

  it("returns NEW_USER_REQUIRED when no email/phone matches", () => {
    const result = decideIdentityResolution({
      linkedUserId: null,
      linkedUser: null,
      applicantInstitutionId: "inst",
      applicantEmail: "new@x.com",
      candidates: [],
    });
    expect(result.status).toBe("NEW_USER_REQUIRED");
    expect(result.notes.some((n) => /name-only/i.test(n))).toBe(true);
  });

  it("returns UNIQUE_MATCH for a single email match", () => {
    const result = decideIdentityResolution({
      linkedUserId: null,
      linkedUser: null,
      applicantInstitutionId: "inst",
      applicantEmail: "a@x.com",
      candidates: [
        {
          userId: "u2",
          email: "a@x.com",
          phone: null,
          institutionId: "inst",
          status: "ACTIVE",
          matchedByEmail: true,
          matchedByPhone: false,
        },
      ],
    });
    expect(result.status).toBe("UNIQUE_MATCH");
    expect(result.userId).toBe("u2");
  });

  it("returns AMBIGUOUS for multiple matches", () => {
    const result = decideIdentityResolution({
      linkedUserId: null,
      linkedUser: null,
      applicantInstitutionId: "inst",
      applicantEmail: "a@x.com",
      candidates: [
        {
          userId: "u1",
          email: "a@x.com",
          phone: null,
          institutionId: "inst",
          status: "ACTIVE",
          matchedByEmail: true,
          matchedByPhone: false,
        },
        {
          userId: "u2",
          email: "other@x.com",
          phone: "999",
          institutionId: "inst",
          status: "ACTIVE",
          matchedByEmail: false,
          matchedByPhone: true,
        },
      ],
    });
    expect(result.status).toBe("AMBIGUOUS");
    expect(result.candidateUserIds).toHaveLength(2);
  });

  it("returns CONFLICT when phone match email differs", () => {
    const result = decideIdentityResolution({
      linkedUserId: null,
      linkedUser: null,
      applicantInstitutionId: "inst",
      applicantEmail: "applicant@x.com",
      candidates: [
        {
          userId: "u1",
          email: "other@x.com",
          phone: "999",
          institutionId: "inst",
          status: "ACTIVE",
          matchedByEmail: false,
          matchedByPhone: true,
        },
      ],
    });
    expect(result.status).toBe("CONFLICT");
  });

  it("maps admission number to register number", () => {
    expect(admissionNumberToRegisterNumber("ISSM-ADMNO-2026-0001")).toBe(
      "ISSM-REG-2026-0001",
    );
  });

  it("never matches by name in identity service source", () => {
    const source = read("src/server/services/admissions/student-identity.ts");
    const helpers = read("src/lib/admissions/student-identity-match.ts");
    expect(helpers).toMatch(/Never matches by name/i);
    expect(source).not.toMatch(/\.ilike\(\s*["']full_name["']/);
    expect(source).not.toMatch(/\.eq\(\s*["']full_name["']/);
    expect(source).not.toMatch(/first_name.*match/i);
  });

  it("verifies applicant user_id via service role when authenticated users RLS hides the student", () => {
    const source = read("src/server/services/admissions/student-identity.ts");
    expect(source).toContain("createServiceRoleClient");
    expect(source).toContain("isServiceRoleConfigured");
    expect(source).toContain("false-flag IDENTITY_CONFLICT");
  });
});
