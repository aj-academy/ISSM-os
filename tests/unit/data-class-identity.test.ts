import { describe, expect, it } from "vitest";
import {
  applyExcludeSyntheticEmails,
  evaluateAccountClassification,
  evaluateFirstRealAdminBootstrap,
  isIdentityVisibleToActor,
  isRealDataClass,
  isSyntheticIdentityEmail,
  isTestDataClass,
  isUnknownDataClass,
  resolveDataClass,
  resolveStoredDataClass,
  sameDataClass,
} from "@/lib/identity/data-class";

describe("data-class identity helpers", () => {
  it("classifies @issm.test emails as synthetic", () => {
    expect(isSyntheticIdentityEmail("dev.gsa@issm.test")).toBe(true);
    expect(isSyntheticIdentityEmail("student@college.edu")).toBe(false);
    expect(isSyntheticIdentityEmail("x@sub.issm.test")).toBe(true);
  });

  it("prefers stored data_class over email heuristic and preserves UNKNOWN", () => {
    expect(resolveDataClass({ dataClass: "REAL", email: "dev@issm.test" })).toBe("REAL");
    expect(resolveDataClass({ dataClass: "TEST", email: "real@college.edu" })).toBe("TEST");
    expect(resolveDataClass({ dataClass: "UNKNOWN", email: "dean@college.edu" })).toBe("UNKNOWN");
    expect(resolveDataClass({ email: "dev@issm.test" })).toBe("TEST");
    expect(isRealDataClass({ email: "dean@college.edu" })).toBe(true);
    expect(isTestDataClass({ email: "qa@issm.test" })).toBe(true);
    expect(resolveStoredDataClass(undefined)).toBe("UNKNOWN");
    expect(resolveStoredDataClass("UNKNOWN")).toBe("UNKNOWN");
    expect(isUnknownDataClass({ dataClass: null })).toBe(true);
  });

  it("requires provenance evidence to classify an account as REAL or TEST", () => {
    expect(evaluateAccountClassification({ proposedClass: "UNKNOWN" })).toEqual({
      ok: true,
      dataClass: "UNKNOWN",
      evidence: null,
    });
    expect(evaluateAccountClassification({ proposedClass: "REAL" }).ok).toBe(false);
    expect(evaluateAccountClassification({ proposedClass: "TEST" }).ok).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "REAL",
        evidence: "PROVISION_MANIFEST",
      }).ok,
    ).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "REAL",
        evidence: "ADMIN_VERIFIED",
        email: "gsa-ui@issm.test",
      }).ok,
    ).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "TEST",
        evidence: "INSTITUTIONAL_ROSTER",
      }).ok,
    ).toBe(false);
    expect(
      evaluateAccountClassification({
        proposedClass: "REAL",
        evidence: "INSTITUTIONAL_ROSTER",
        email: "dean@issm.edu.in",
      }),
    ).toEqual({
      ok: true,
      dataClass: "REAL",
      evidence: "INSTITUTIONAL_ROSTER",
    });
    expect(
      evaluateAccountClassification({
        proposedClass: "TEST",
        evidence: "PROVISION_MANIFEST",
      }),
    ).toEqual({
      ok: true,
      dataClass: "TEST",
      evidence: "PROVISION_MANIFEST",
    });
  });

  it("enforces one-time privileged bootstrap rules for the first REAL Global Super Admin", () => {
    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: false,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "owner@issm.edu.in",
        evidence: "INSTITUTIONAL_ROSTER",
        reason: "Owner-approved initial GSA bootstrap",
      }),
    ).toMatchObject({ ok: false, code: "BOOTSTRAP_PRIVILEGED_CONTEXT_REQUIRED" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 1,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "owner2@issm.edu.in",
        evidence: "INSTITUTIONAL_ROSTER",
        reason: "Owner-approved initial GSA bootstrap",
      }),
    ).toMatchObject({ ok: false, code: "BOOTSTRAP_ALREADY_COMPLETED" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "gsa-ui@issm.test",
        evidence: "ADMIN_VERIFIED",
        reason: "Attempt to bootstrap synthetic GSA",
      }),
    ).toMatchObject({ ok: false, code: "SYNTHETIC_EMAIL_CANNOT_BE_REAL" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "TEST",
        targetHasGsaRole: true,
        targetEmail: "owner@issm.edu.in",
        evidence: "ADMIN_VERIFIED",
        reason: "Attempt to bootstrap TEST account",
      }),
    ).toMatchObject({ ok: false, code: "BOOTSTRAP_TARGET_MUST_BE_UNKNOWN" });

    expect(
      evaluateFirstRealAdminBootstrap({
        privilegedContext: true,
        existingRealGsaCount: 0,
        targetStatus: "ACTIVE",
        targetCurrentClass: "UNKNOWN",
        targetHasGsaRole: true,
        targetEmail: "owner@issm.edu.in",
        evidence: "INSTITUTIONAL_ROSTER",
        reason: "Owner-approved initial GSA bootstrap",
      }),
    ).toEqual({
      ok: true,
      dataClass: "REAL",
      evidence: "INSTITUTIONAL_ROSTER",
    });
  });

  it("does not treat UNKNOWN as verified REAL or TEST, while keeping non-TEST identities visible to non-TEST sessions", () => {
    expect(sameDataClass("UNKNOWN", "REAL")).toBe(false);
    expect(sameDataClass("REAL", "UNKNOWN")).toBe(false);
    expect(sameDataClass("UNKNOWN", "UNKNOWN")).toBe(false);
    expect(isIdentityVisibleToActor("REAL", "UNKNOWN")).toBe(true);
    expect(isIdentityVisibleToActor("UNKNOWN", "REAL")).toBe(true);
    expect(isIdentityVisibleToActor("REAL", "TEST")).toBe(false);
    expect(isIdentityVisibleToActor("UNKNOWN", "TEST")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "REAL")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "UNKNOWN")).toBe(false);
    expect(isIdentityVisibleToActor("TEST", "TEST")).toBe(true);
    expect(isIdentityVisibleToActor("TEST", "REAL", true)).toBe(true);
  });

  it("applyExcludeSyntheticEmails chains .not for @issm.test", () => {
    const calls: Array<[string, string, string]> = [];
    const query = {
      not(column: string, operator: string, value: string) {
        calls.push([column, operator, value]);
        return this;
      },
    };
    applyExcludeSyntheticEmails(query);
    expect(calls).toEqual([
      ["email", "ilike", "%@issm.test"],
      ["email", "ilike", "%.issm.test"],
      ["email", "ilike", "%@issm.example"],
      ["email", "ilike", "%@pending-email.issm.invalid"],
    ]);
  });
});
