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

    const transitionCalls: string[] = [];
    const transitionQuery = {
      not() {
        transitionCalls.push("not");
        return this;
      },
      neq(column: string, value: string) {
        transitionCalls.push(`neq:${column}:${value}`);
        return this;
      },
      eq(column: string, value: string) {
        transitionCalls.push(`${column}:${value}`);
        return this;
      },
    };
    applyInstitutionalUserScope(transitionQuery, {
      storedDataClass: false,
      columnPresent: true,
    });
    expect(transitionCalls).toContain("not");
    expect(transitionCalls).toContain("neq:data_class:TEST");
    expect(transitionCalls).not.toContain("data_class:REAL");
  });

  it("enforces evidence-based classification and FORCE RLS safety across migrations 180000, 190000, 210000, and 220000", () => {
    const m180 = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261116180000_data_class_and_faculty_self_profile.sql",
      ),
      "utf8",
    );
    expect(m180).toContain("default 'UNKNOWN'");
    expect(m180).toContain("check (data_class in ('REAL', 'TEST', 'UNKNOWN'))");
    expect(m180).toContain("users_data_class_evidence_check");
    expect(m180).toContain("classify_user_data_class");
    expect(m180).toContain("bootstrap_first_real_global_super_admin");
    expect(m180).toContain("BOOTSTRAP_ALREADY_COMPLETED");
    expect(m180).toContain("SYNTHETIC_EMAIL_CANNOT_BE_REAL");
    expect(m180).toContain("issm.data_class_write_target");
    expect(m180).toContain("CLASSIFY_USER_SELF_FORBIDDEN");
    expect(m180).toContain(
      "revoke all on function public.classify_user_data_class(uuid, text, text, text) from public, anon, authenticated",
    );
    expect(m180).toContain(
      "revoke all on function public.bootstrap_first_real_global_super_admin(uuid, text, text) from public, anon, authenticated",
    );
    expect(m180.toLowerCase()).not.toContain("set data_class = 'test'");

    const m190 = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261116190000_data_class_same_scope_rls.sql"),
      "utf8",
    );
    expect(m190).toContain("identity_data_class_visible");

    const m210 = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261116210000_data_scopes.sql"),
      "utf8",
    );
    expect(m210).toContain("data_scopes_select_visible");
    expect(m210).toContain("data_scope_memberships_select_own_or_gsa");
    expect(m210).toContain("where u.data_class = 'REAL'");
    expect(m210).not.toContain("coalesce(u.data_class, 'REAL') = 'REAL'");
    expect(m210).toContain("sync_user_data_scope_membership");

    const m220 = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261116220000_operational_scope_guard.sql"),
      "utf8",
    );
    expect(m220).toContain("_data_scope_idx");
    expect(m220).not.toContain("left(tbl || '_scope_idx'");
    expect(m220).toContain("operational_row_assign_and_guard_scope");
    expect(m220).toContain("current_app_user_default_scope_id");
    expect(m220).toContain("UNKNOWN actors cannot assign a verified scope_id");
    expect(m220).toContain("Cross-scope modification is forbidden");
    expect(m220).toContain("Cross-scope deletion is forbidden");
  });
});
