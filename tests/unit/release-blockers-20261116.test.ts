import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyInstitutionalUserScope } from "@/lib/identity/data-class";
import { liveDeliveryDecision } from "@/lib/identity/live-delivery";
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
    expect(
      liveDeliveryDecision({
        creator: null,
        recipient: null,
        triggerSource: "AUTOMATION",
      }).deliver,
    ).toBe(true);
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
    applyInstitutionalUserScope(query, { storedDataClass: true });
    expect(calls).toContain("data_class:REAL");
  });
});
