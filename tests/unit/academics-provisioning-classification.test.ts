import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { planInvitedUserDataClassAlignment } from "@/lib/identity/data-class";
import { planPlatformInviteDataClassAlignment } from "@/server/services/global-admin/invite";

const ROOT = resolve(__dirname, "../..");

describe("Academics REAL and TEST user provisioning classification", () => {
  describe("planInvitedUserDataClassAlignment (Academics staff policy)", () => {
    it("classifies newly provisioned UNKNOWN faculty invited by REAL Academics Admin as REAL", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "REAL",
        targetDataClass: "UNKNOWN",
        targetEmail: "kabilan.issm@gmail.com",
        newlyProvisioned: true,
        onlyPromoteNewlyProvisioned: true,
        realReason: "Academics Admin provisioned institutional staff account.",
      });
      expect(plan).toEqual({
        kind: "classify",
        dataClass: "REAL",
        evidence: "USER_PROVISIONING",
        reason: "Academics Admin provisioned institutional staff account.",
      });
    });

    it("rejects synthetic test email addresses from REAL Academics Admin", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "REAL",
        targetDataClass: "UNKNOWN",
        targetEmail: "qa.faculty@issm.test",
        newlyProvisioned: true,
        onlyPromoteNewlyProvisioned: true,
      });
      expect(plan.kind).toBe("reject");
      if (plan.kind === "reject") {
        expect(plan.code).toBe("VALIDATION_ERROR");
      }
    });

    it("refuses linking existing TEST accounts from REAL Academics Admin", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "REAL",
        targetDataClass: "TEST",
        targetEmail: "dev.faculty@gmail.com",
        newlyProvisioned: false,
        onlyPromoteNewlyProvisioned: true,
      });
      expect(plan.kind).toBe("reject");
      if (plan.kind === "reject") {
        expect(plan.code).toBe("FORBIDDEN");
      }
    });

    it("does NOT automatically promote pre-existing unrelated UNKNOWN users to REAL", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "REAL",
        targetDataClass: "UNKNOWN",
        targetEmail: "unrelated.legacy@gmail.com",
        newlyProvisioned: false,
        onlyPromoteNewlyProvisioned: true,
      });
      expect(plan).toEqual({ kind: "noop" });
    });

    it("is idempotent (noop) when retrying provisioning for an already REAL faculty account", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "REAL",
        targetDataClass: "REAL",
        targetEmail: "angeline.issm2026@gmail.com",
        newlyProvisioned: false,
        onlyPromoteNewlyProvisioned: true,
      });
      expect(plan).toEqual({ kind: "noop" });
    });

    it("classifies newly provisioned UNKNOWN faculty invited by TEST Academics Admin as TEST", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "TEST",
        targetDataClass: "UNKNOWN",
        targetEmail: "dev.faculty.qa@gmail.com",
        newlyProvisioned: true,
        onlyPromoteNewlyProvisioned: true,
        testReason: "TEST Academics Admin provisioned test staff account.",
      });
      expect(plan).toEqual({
        kind: "classify",
        dataClass: "TEST",
        evidence: "ADMIN_VERIFIED",
        reason: "TEST Academics Admin provisioned test staff account.",
      });
    });

    it("blocks TEST Academics Admin from modifying protected REAL accounts", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "TEST",
        targetDataClass: "REAL",
        targetEmail: "baipallinikhilesh@gmail.com",
        newlyProvisioned: false,
        onlyPromoteNewlyProvisioned: true,
      });
      expect(plan.kind).toBe("reject");
      if (plan.kind === "reject") {
        expect(plan.code).toBe("FORBIDDEN");
      }
    });

    it("blocks TEST Academics Admin from claiming pre-existing UNKNOWN accounts", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "TEST",
        targetDataClass: "UNKNOWN",
        targetEmail: "legacy.unknown@gmail.com",
        newlyProvisioned: false,
        onlyPromoteNewlyProvisioned: true,
      });
      expect(plan.kind).toBe("reject");
      if (plan.kind === "reject") {
        expect(plan.code).toBe("FORBIDDEN");
      }
    });

    it("is idempotent (noop) when retrying provisioning for an already TEST faculty account", () => {
      const plan = planInvitedUserDataClassAlignment({
        actorDataClass: "TEST",
        targetDataClass: "TEST",
        targetEmail: "dev.faculty.qa@gmail.com",
        newlyProvisioned: false,
        onlyPromoteNewlyProvisioned: true,
      });
      expect(plan).toEqual({ kind: "noop" });
    });

    it("never auto-promotes when actor is UNKNOWN, while still refusing TEST targets", () => {
      expect(
        planInvitedUserDataClassAlignment({
          actorDataClass: "UNKNOWN",
          targetDataClass: "UNKNOWN",
          targetEmail: "someone@issm.in",
          newlyProvisioned: true,
          onlyPromoteNewlyProvisioned: true,
        }),
      ).toEqual({ kind: "noop" });

      expect(
        planInvitedUserDataClassAlignment({
          actorDataClass: "UNKNOWN",
          targetDataClass: "TEST",
          targetEmail: "qa@issm.test",
          newlyProvisioned: false,
          onlyPromoteNewlyProvisioned: true,
        }).kind,
      ).toBe("reject");
    });

    it("keeps Global Super Admin planner aligned with the shared planner (PR #408 preserved)", () => {
      const gsaPlan = planPlatformInviteDataClassAlignment({
        actorDataClass: "REAL",
        targetDataClass: "UNKNOWN",
        targetEmail: "faculty@issm.in",
      });
      expect(gsaPlan).toEqual({
        kind: "classify",
        dataClass: "REAL",
        evidence: "USER_PROVISIONING",
        reason: "Global Super Admin provisioned institutional platform user.",
      });
    });
  });

  describe("Provisioning sequence and scope safety invariants", () => {
    it("classifies newly provisioned staff BEFORE assignRole and grantAcademicsModule in provisionAuthUser", () => {
      const provisionSrc = readFileSync(
        resolve(ROOT, "src/server/services/user-provisioning/provision.ts"),
        "utf8",
      );
      const fnStart = provisionSrc.indexOf("export async function provisionAuthUser(");
      expect(fnStart).toBeGreaterThan(-1);
      const fnBody = provisionSrc.slice(fnStart, fnStart + 2500);

      const alignIdx = fnBody.indexOf("alignProvisionedUserDataClass(");
      const assignRoleIdx = fnBody.indexOf("await assignRole(");
      const grantAcademicsIdx = fnBody.indexOf("await grantAcademicsModule(");

      expect(alignIdx).toBeGreaterThan(-1);
      expect(assignRoleIdx).toBeGreaterThan(alignIdx);
      expect(grantAcademicsIdx).toBeGreaterThan(alignIdx);
      expect(provisionSrc).toContain('supabase.rpc("classify_user_data_class"');
      expect(provisionSrc).toContain('.eq("kind", "TEST")');
    });

    it("guards synthetic emails before calling provisionAuthUser and passes actorScopeIds in inviteAcademicsStaff", () => {
      const staffInviteSrc = readFileSync(
        resolve(ROOT, "src/server/services/academic-mapping/staff-invite.ts"),
        "utf8",
      );
      const fnStart = staffInviteSrc.indexOf("export async function inviteAcademicsStaff(");
      expect(fnStart).toBeGreaterThan(-1);
      const fnBody = staffInviteSrc.slice(fnStart, fnStart + 7500);

      const syntheticGuardIdx = fnBody.indexOf("isSyntheticIdentityEmail(email)");
      const provisionCallIdx = fnBody.indexOf("provisionAuthUser(");
      const postScopeCheckIdx = fnBody.indexOf("isUserDataClassVisibleToActor(scopeCtx, userId");

      expect(syntheticGuardIdx).toBeGreaterThan(-1);
      expect(provisionCallIdx).toBeGreaterThan(syntheticGuardIdx);
      expect(postScopeCheckIdx).toBeGreaterThan(provisionCallIdx);
      expect(fnBody).toContain("actorScopeIds: scopeCtx.actorScopeIds");
      expect(fnBody).toContain("validateExistingIdentity:");
    });

    it("reuses shared planInvitedUserDataClassAlignment in Global Super Admin invite without duplication", () => {
      const gsaInviteSrc = readFileSync(
        resolve(ROOT, "src/server/services/global-admin/invite.ts"),
        "utf8",
      );
      expect(gsaInviteSrc).toContain("planInvitedUserDataClassAlignment");
    });
  });
});
