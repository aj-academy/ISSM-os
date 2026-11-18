import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateWhatsAppSendGate } from "@/lib/admissions/communications/whatsapp-security";
import { externalSideEffectsAllowed } from "@/lib/email/outbound-recipient-policy";
import { canReadScopedRecord, canWriteScopedRecord } from "@/lib/identity/scope-access";
import {
  planStudentLoginConfirmation,
  planStudentLoginLink,
} from "@/lib/identity/student-login-link";

const REAL = "real-scope";
const TEST_A = "test-a";
const TEST_B = "test-b";

describe("scoped record access", () => {
  it("keeps REAL and TEST records apart, including two TEST scopes", () => {
    expect(
      canReadScopedRecord({
        actorKind: "REAL",
        actorScopeIds: [REAL],
        recordScopeId: TEST_A,
        recordKind: "TEST",
      }),
    ).toBe(false);
    expect(
      canReadScopedRecord({
        actorKind: "TEST",
        actorScopeIds: [TEST_A],
        recordScopeId: REAL,
        recordKind: "REAL",
      }),
    ).toBe(false);
    expect(
      canReadScopedRecord({
        actorKind: "TEST",
        actorScopeIds: [TEST_A],
        recordScopeId: TEST_B,
        recordKind: "TEST",
      }),
    ).toBe(false);
    expect(
      canReadScopedRecord({
        actorKind: "TEST",
        actorScopeIds: [TEST_A],
        recordScopeId: TEST_A,
        recordKind: "TEST",
      }),
    ).toBe(true);
  });

  it("lets REAL and UNKNOWN actors read unclassified rows and stops TEST actors from writing them", () => {
    expect(
      canReadScopedRecord({
        actorKind: "REAL",
        actorScopeIds: [REAL],
        recordScopeId: null,
        recordKind: null,
      }),
    ).toBe(true);
    expect(
      canReadScopedRecord({
        actorKind: "UNKNOWN",
        actorScopeIds: [],
        recordScopeId: null,
        recordKind: null,
      }),
    ).toBe(true);
    expect(
      canReadScopedRecord({
        actorKind: "UNKNOWN",
        actorScopeIds: [],
        recordScopeId: REAL,
        recordKind: "REAL",
      }),
    ).toBe(true);
    expect(
      canReadScopedRecord({
        actorKind: "UNKNOWN",
        actorScopeIds: [],
        recordScopeId: TEST_A,
        recordKind: "TEST",
      }),
    ).toBe(false);
    expect(
      canWriteScopedRecord({
        actorKind: "TEST",
        actorScopeIds: [TEST_A],
        recordScopeId: null,
        recordKind: null,
      }).ok,
    ).toBe(false);
  });

  it("rejects a forged scope id", () => {
    const decision = canWriteScopedRecord({
      actorKind: "TEST",
      actorScopeIds: [TEST_A],
      recordScopeId: TEST_A,
      recordKind: "TEST",
      requestedScopeId: TEST_B,
    });
    expect(decision.ok).toBe(false);
  });
});

describe("external side effects", () => {
  it("blocks TEST email and WhatsApp, including a diagnostic send", () => {
    expect(externalSideEffectsAllowed("TEST")).toBe(false);
    expect(externalSideEffectsAllowed("REAL")).toBe(true);
    expect(externalSideEffectsAllowed(null)).toBe(true);
    expect(externalSideEffectsAllowed("UNKNOWN")).toBe(false);
    const gate = evaluateWhatsAppSendGate({
      channelEnabled: true,
      liveEnabled: true,
      consentStatus: "GRANTED",
      hasAccessToken: true,
      hasPhoneNumberId: true,
      diagnosticExplicitConsent: true,
      dataClass: "TEST",
    });
    expect(gate).toMatchObject({ allowed: false, reason: "TEST_SCOPE_BLOCKED" });
  });
});

describe("student login link review", () => {
  it("stores a proposal only for the same scope, campus, and register number", () => {
    expect(
      planStudentLoginLink({
        sameInstitution: true,
        sameCampus: true,
        sameRegisterNumber: true,
        sameDataClass: true,
      }),
    ).toEqual({ action: "insert" });
    expect(
      planStudentLoginLink({
        sameInstitution: true,
        sameCampus: true,
        sameRegisterNumber: true,
        sameDataClass: false,
      }).action,
    ).toBe("reject");
    expect(
      planStudentLoginLink({
        sameInstitution: true,
        sameCampus: false,
        sameRegisterNumber: true,
        sameDataClass: true,
      }).action,
    ).toBe("reject");
    expect(
      planStudentLoginLink({
        sameInstitution: true,
        sameCampus: true,
        sameRegisterNumber: true,
        sameDataClass: true,
        existingStatus: "PROPOSED",
      }).action,
    ).toBe("reject");
    expect(
      planStudentLoginLink({
        sameInstitution: true,
        sameCampus: true,
        sameRegisterNumber: true,
        sameDataClass: true,
        existingStatus: "REJECTED",
      }),
    ).toEqual({ action: "reopen" });
  });

  it("confirms a link by granting Placements without changing Auth users", () => {
    expect(planStudentLoginConfirmation()).toEqual({
      status: "CONFIRMED",
      accessGrant: "RELEASED",
      module: "PLACEMENTS",
      changesAuthUser: false,
      deletesLegacyUser: false,
      grantsModuleAccess: true,
      reversible: true,
    });
    const source = readFileSync(
      path.resolve(process.cwd(), "src/server/services/student-management/login-links.ts"),
      "utf8",
    );
    expect(source).not.toContain("auth.admin");
    expect(source).not.toContain("deleteUser");
    expect(source).toContain("access_grant_status: \"REVOKED\"");
  });
});
