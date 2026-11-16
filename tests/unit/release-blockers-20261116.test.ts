import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyInstitutionalUserScope } from "@/lib/identity/data-class";
import { combineParentReads, liveDeliveryDecision } from "@/lib/identity/live-delivery";
import { linkedPlacementIdentityForCaller } from "@/lib/identity/student-login-link";

const caller = "student-a";
const other = "student-b";
const institution = "inst-1";

describe("live delivery scope", () => {
  it("sends to a stored REAL recipient and blocks TEST", () => {
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: { readable: true, dataClass: "REAL" },
      }).deliver,
    ).toBe(true);
    expect(
      liveDeliveryDecision({
        creator: { present: true, readable: true, dataClass: "TEST" },
        recipient: { readable: true, dataClass: "REAL" },
      }).code,
    ).toBe("TEST_SCOPE");
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: { readable: true, dataClass: "REAL" },
        recordClass: "TEST",
      }).code,
    ).toBe("TEST_SCOPE");
  });

  it("does not treat a missing creator or an unknown class as REAL", () => {
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: null,
        triggerSource: "MANUAL",
      }).code,
    ).toBe("AMBIGUOUS_SCOPE");
    expect(
      liveDeliveryDecision({
        creator: { present: true, readable: true, dataClass: null },
        recipient: null,
        triggerSource: "MANUAL",
      }).code,
    ).toBe("AMBIGUOUS_SCOPE");
    for (const triggerSource of ["AUTOMATION", "REMINDER"]) {
      expect(
        liveDeliveryDecision({
          creator: null,
          recipient: null,
          triggerSource,
        }).code,
      ).toBe("AMBIGUOUS_SCOPE");
    }
  });

  it("sends automation only from a verified REAL parent and rejects forged scope", () => {
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: null,
        parent: { readable: true, dataClass: "REAL" },
        triggerSource: "AUTOMATION",
      }).deliver,
    ).toBe(true);
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: null,
        parent: { readable: true, dataClass: "TEST" },
        triggerSource: "REMINDER",
      }).code,
    ).toBe("TEST_SCOPE");
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: null,
        parent: { readable: true, dataClass: null },
        triggerSource: "AUTOMATION",
      }).code,
    ).toBe("AMBIGUOUS_SCOPE");
    expect(
      liveDeliveryDecision({
        creator: { present: true, readable: true, dataClass: "REAL" },
        recipient: null,
        parent: { readable: true, dataClass: null },
        triggerSource: "MANUAL",
      }).deliver,
    ).toBe(true);
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: null,
        parent: { readable: false, dataClass: null },
        triggerSource: "AUTOMATION",
      }).code,
    ).toBe("AMBIGUOUS_SCOPE");
    expect(
      liveDeliveryDecision({
        creator: { present: true, readable: true, dataClass: "REAL" },
        recipient: null,
        parent: { readable: true, dataClass: "REAL" },
        recordClass: "TEST",
        triggerSource: "AUTOMATION",
      }).code,
    ).toBe("TEST_SCOPE");
    expect(
      combineParentReads([
        { readable: true, dataClass: "REAL" },
        null,
      ])?.dataClass,
    ).toBe("REAL");
    expect(
      combineParentReads([
        { readable: true, dataClass: "REAL" },
        { readable: true, dataClass: "TEST" },
      ])?.dataClass,
    ).toBe("TEST");
    expect(combineParentReads([null, null])).toBeNull();
  });

  it("keeps current mail working when the data_class column is absent", () => {
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: { readable: false, dataClass: null },
      }).deliver,
    ).toBe(true);
  });
});

describe("student login release", () => {
  it("returns only the signed-in student's linked placement identity", () => {
    const link = {
      canonicalUserId: caller,
      institutionId: institution,
      status: "CONFIRMED",
      accessGrant: "RELEASED",
      placementIdentityId: "legacy-identity",
    };
    expect(
      linkedPlacementIdentityForCaller({
        callerUserId: caller,
        callerInstitutionId: institution,
        ownProfileId: "academic-profile",
        ownJourneyIdentityId: null,
        link,
      }),
    ).toBe("legacy-identity");
    expect(
      linkedPlacementIdentityForCaller({
        callerUserId: other,
        callerInstitutionId: institution,
        ownProfileId: "other-profile",
        ownJourneyIdentityId: null,
        link,
      }),
    ).toBe("other-profile");
  });

  it("prepares a reversible grant and does not delete Auth users", () => {
    const migration = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261116212000_student_link_release.sql"),
      "utf8",
    );
    expect(migration).toContain("canonical_user_id = auth.uid()");
    expect(migration).toContain("'REVOKED'");
    expect(migration.toLowerCase()).not.toContain("delete from");
    const scopeGuard = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261116220000_operational_scope_guard.sql"),
      "utf8",
    );
    expect(scopeGuard).toContain("operational_scope_visible");
    expect(scopeGuard.toLowerCase()).not.toContain("update public.admission_leads");
    expect(scopeGuard.toLowerCase()).not.toContain("update public.placement_");
    const worker = readFileSync(
      path.resolve(process.cwd(), "src/server/services/admissions/communications/worker.ts"),
      "utf8",
    );
    const deliveryScope = readFileSync(
      path.resolve(process.cwd(), "src/server/services/admissions/communications/delivery-scope.ts"),
      "utf8",
    );
    expect(worker).toContain("communicationDeliveryDecision");
    expect(deliveryScope).toContain('readParentScope(service, "admission_leads"');
    expect(deliveryScope).toContain('readParentScope(service, "admission_applications"');
    const service = readFileSync(
      path.resolve(process.cwd(), "src/server/services/student-management/login-links.ts"),
      "utf8",
    );
    expect(service).not.toContain("auth.admin");
    expect(service).not.toContain("deleteUser");
  });
});

describe("institutional counts", () => {
  it("adds stored REAL membership only when the column is available", () => {
    const calls: string[] = [];
    const query = {
      not() {
        calls.push("not");
        return this;
      },
      eq(column: string, value: string) {
        calls.push(`${column}:${value}`);
        return this;
      },
    };
    applyInstitutionalUserScope(query, { storedDataClass: false });
    expect(calls).not.toContain("data_class:REAL");
    expect(calls).toContain("not");
    const storedCalls: string[] = [];
    const storedQuery = {
      not() {
        storedCalls.push("not");
        return this;
      },
      eq(column: string, value: string) {
        storedCalls.push(`${column}:${value}`);
        return this;
      },
    };
    applyInstitutionalUserScope(storedQuery, { storedDataClass: true });
    expect(storedCalls).toEqual(["data_class:REAL"]);
  });
});
