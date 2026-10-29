import { describe, expect, it } from "vitest";
import { canManageAdmissionVendors } from "@/lib/admissions/access";
import { toVendorFacingMilestone, vendorFacingMilestoneLabel } from "@/lib/admissions/vendor-portal-status";
import { nextAdmissionVendorCode } from "@/lib/admissions/vendor-code";
import type { AdmissionsStaffMembership } from "@/types/admissions";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";

describe("vendor portal simplification", () => {
  describe("nextAdmissionVendorCode", () => {
    it("starts at VP-000001 when no vendors exist", () => {
      expect(nextAdmissionVendorCode([])).toBe("VP-000001");
    });

    it("increments from the highest VP-###### code", () => {
      expect(nextAdmissionVendorCode(["VP-UAT-SMOKE", "VP-000003", "VP-000001"])).toBe(
        "VP-000004",
      );
    });
  });

  describe("toVendorFacingMilestone", () => {
    it("maps internal statuses to the three vendor milestones", () => {
      expect(toVendorFacingMilestone("SUBMITTED")).toBe("LEAD_SUBMITTED");
      expect(toVendorFacingMilestone("APPLICATION_SUBMITTED")).toBe("LEAD_SUBMITTED");
      expect(toVendorFacingMilestone("SELECTED")).toBe("LEAD_SUBMITTED");
      expect(toVendorFacingMilestone("ADMITTED")).toBe("ADMISSION_CONFIRMED");
      expect(toVendorFacingMilestone("DUPLICATE")).toBe("DUPLICATE");
      expect(vendorFacingMilestoneLabel("DUPLICATE")).toBe("Duplicate");
    });
  });

  describe("canManageAdmissionVendors", () => {
    const hasAdmissions = true;
    const admissionsModuleAdmin: ModuleRoleAssignment[] = [
      { module: "ADMISSIONS", role: "MODULE_ADMIN" },
    ];

    it("allows global super admin", () => {
      const roles: RoleCode[] = ["GLOBAL_SUPER_ADMIN"];
      expect(canManageAdmissionVendors(roles, hasAdmissions, [], null)).toBe(true);
    });

    it("allows legacy SUPER_ADMIN with admissions module admin assignment", () => {
      const roles: RoleCode[] = ["SUPER_ADMIN"];
      expect(canManageAdmissionVendors(roles, hasAdmissions, admissionsModuleAdmin, null)).toBe(
        true,
      );
    });

    it("allows admissions MODULE_ADMIN path", () => {
      const roles: RoleCode[] = ["MODULE_ADMIN"];
      expect(canManageAdmissionVendors(roles, hasAdmissions, admissionsModuleAdmin, null)).toBe(
        true,
      );
    });

    it("allows ADMISSIONS_ADMIN staff role", () => {
      const roles: RoleCode[] = ["FACULTY"];
      expect(
        canManageAdmissionVendors(roles, hasAdmissions, [], "ADMISSIONS_ADMIN"),
      ).toBe(true);
    });

    it("denies ADMISSIONS_MANAGER", () => {
      expect(
        canManageAdmissionVendors(["FACULTY"], hasAdmissions, [], "ADMISSIONS_MANAGER"),
      ).toBe(false);
    });

    it("denies counsellor / lead writer roles", () => {
      expect(
        canManageAdmissionVendors(["FACULTY"], hasAdmissions, [], "ADMISSIONS_COUNSELLOR"),
      ).toBe(false);
    });

    it("AdmissionsStaffMembership includes role_code", () => {
      const sample: AdmissionsStaffMembership = {
        id: "m1",
        institution_id: "inst-1",
        user_id: "user-1",
        role_code: "ADMISSIONS_ADMIN",
        status: "ACTIVE",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        created_by: null,
        updated_by: null,
      };
      expect(sample.role_code).toBe("ADMISSIONS_ADMIN");
    });
  });
});
