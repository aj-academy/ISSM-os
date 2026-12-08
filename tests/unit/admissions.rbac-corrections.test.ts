import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  canAssignLeads,
  canReassignLeads,
  canAccessAdmissionsDeletionRequests,
  assertCanAssignLeads,
  assertCanReassignLeads,
  assertCanAccessAdmissionsDeletionRequests,
} from "@/lib/admissions/access";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";
import type { AdmissionsStaffRole } from "@/types/admissions";

describe("Admissions RBAC Corrections - Task 1: Deletion Requests Access Control", () => {
  describe("Navigation visibility (getAdmissionsNavLinks)", () => {
    it("ALLOW: displays Deletion Requests navigation ONLY for Super Admin / Global Super Admin", () => {
      const superAdminLinks = getAdmissionsNavLinks(true, true, "Super Admin");
      expect(superAdminLinks.some((l) => l.href === "/admissions/deletion-requests")).toBe(true);

      const globalSuperAdminLinks = getAdmissionsNavLinks(true, true, "Global Super Admin");
      expect(globalSuperAdminLinks.some((l) => l.href === "/admissions/deletion-requests")).toBe(true);
    });

    it("DENY: completely hides Deletion Requests navigation for Admissions Admin", () => {
      const links = getAdmissionsNavLinks(true, true, "Admissions Admin");
      expect(links.some((l) => l.href === "/admissions/deletion-requests")).toBe(false);
    });

    it("DENY: completely hides Deletion Requests navigation for Admissions Manager", () => {
      const links = getAdmissionsNavLinks(false, true, "Admissions Manager");
      expect(links.some((l) => l.href === "/admissions/deletion-requests")).toBe(false);
    });

    it("DENY: completely hides Deletion Requests navigation for Admissions Officer / Staff", () => {
      const links = getAdmissionsNavLinks(false, false, "Admissions Officer");
      expect(links.some((l) => l.href === "/admissions/deletion-requests")).toBe(false);
    });

    it("DENY: completely hides Deletion Requests navigation for Counsellor", () => {
      const links = getAdmissionsNavLinks(false, false, "Counsellor");
      expect(links.some((l) => l.href === "/admissions/deletion-requests")).toBe(false);
    });

    it("DENY: completely hides Deletion Requests navigation for other roles (Vendor User, Application Reviewer, etc.)", () => {
      expect(getAdmissionsNavLinks(false, false, "Vendor User").some((l) => l.href === "/admissions/deletion-requests")).toBe(false);
      expect(getAdmissionsNavLinks(false, false, "Application Reviewer").some((l) => l.href === "/admissions/deletion-requests")).toBe(false);
      expect(getAdmissionsNavLinks(false, false, undefined).some((l) => l.href === "/admissions/deletion-requests")).toBe(false);
    });
  });

  describe("Access helpers (canAccessAdmissionsDeletionRequests & assertCanAccessAdmissionsDeletionRequests)", () => {
    it("ALLOW: permits Super Admin and Global Super Admin", () => {
      expect(canAccessAdmissionsDeletionRequests(["SUPER_ADMIN"])).toBe(true);
      expect(canAccessAdmissionsDeletionRequests(["GLOBAL_SUPER_ADMIN"])).toBe(true);
      expect(canAccessAdmissionsDeletionRequests(["STUDENT", "SUPER_ADMIN"])).toBe(true);

      expect(() => assertCanAccessAdmissionsDeletionRequests(["SUPER_ADMIN"])).not.toThrow();
      expect(() => assertCanAccessAdmissionsDeletionRequests(["GLOBAL_SUPER_ADMIN"])).not.toThrow();
      expect(() => assertCanAccessAdmissionsDeletionRequests(true)).not.toThrow();
    });

    it("DENY: rejects non-Super-Admin roles", () => {
      const nonSuperAdminRoles: (RoleCode[] | undefined)[] = [
        ["MODULE_ADMIN"],
        ["FACULTY_COORDINATOR"],
        ["FACULTY"],
        ["STUDENT"],
        ["PLACEMENT_COORDINATOR"],
        [],
        undefined,
      ];

      for (const roles of nonSuperAdminRoles) {
        expect(canAccessAdmissionsDeletionRequests(roles)).toBe(false);
        expect(() => assertCanAccessAdmissionsDeletionRequests(roles!)).toThrow(AppError);
        expect(() => assertCanAccessAdmissionsDeletionRequests(roles!)).toThrowError(
          /Only a Super Admin can access or review admissions deletion requests/i,
        );
      }
      expect(() => assertCanAccessAdmissionsDeletionRequests(false)).toThrow(AppError);
    });
  });
});

describe("Admissions RBAC Corrections - Task 2: Lead Assign / Reassign Access Control", () => {
  describe("Access helpers (canAssignLeads & canReassignLeads)", () => {
    it("ALLOW: permits Super Admin", () => {
      expect(canAssignLeads(["SUPER_ADMIN"], true)).toBe(true);
      expect(canAssignLeads(["GLOBAL_SUPER_ADMIN"], true)).toBe(true);
      expect(canReassignLeads(["SUPER_ADMIN"], true)).toBe(true);
      expect(canReassignLeads(["GLOBAL_SUPER_ADMIN"], true)).toBe(true);
    });

    it("ALLOW: permits Admissions Admin (via staff role or module admin)", () => {
      // Staff role ADMISSIONS_ADMIN
      expect(canAssignLeads([], true, [], "ADMISSIONS_ADMIN")).toBe(true);
      expect(canReassignLeads([], true, [], "ADMISSIONS_ADMIN")).toBe(true);

      // Module admin for Admissions
      expect(
        canAssignLeads(["MODULE_ADMIN"], true, [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
      ).toBe(true);
      expect(
        canReassignLeads(["MODULE_ADMIN"], true, [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
      ).toBe(true);
    });

    it("ALLOW: permits Admissions Manager", () => {
      expect(canAssignLeads([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
      expect(canReassignLeads([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    });

    it("DENY: forbids Admissions Counsellor", () => {
      expect(canAssignLeads([], true, [], "COUNSELLOR")).toBe(false);
      expect(canReassignLeads([], true, [], "COUNSELLOR")).toBe(false);
    });

    it("DENY: forbids Application Reviewer, Panel Member, and other staff roles", () => {
      expect(canAssignLeads([], true, [], "APPLICATION_REVIEWER")).toBe(false);
      expect(canReassignLeads([], true, [], "PANEL_MEMBER")).toBe(false);
    });

    it("DENY: forbids other platform roles without Admissions Admin assignment", () => {
      expect(canAssignLeads(["STUDENT"], true)).toBe(false);
      expect(canAssignLeads(["FACULTY"], true)).toBe(false);
      expect(canAssignLeads([], true)).toBe(false);
      expect(canAssignLeads(undefined, true)).toBe(false);

      expect(canReassignLeads(["STUDENT"], true)).toBe(false);
      expect(canReassignLeads(["FACULTY"], true)).toBe(false);
      expect(canReassignLeads([], true)).toBe(false);
      expect(canReassignLeads(undefined, true)).toBe(false);
    });

    it("DENY: denies all roles if hasAdmissionsModule is false", () => {
      expect(canAssignLeads(["SUPER_ADMIN"], false)).toBe(false);
      expect(canAssignLeads([], false, [], "ADMISSIONS_ADMIN")).toBe(false);
      expect(canReassignLeads(["SUPER_ADMIN"], false)).toBe(false);
      expect(canReassignLeads([], false, [], "ADMISSIONS_ADMIN")).toBe(false);
    });
  });

  describe("Assertion helpers (assertCanAssignLeads & assertCanReassignLeads)", () => {
    it("ALLOW: does not throw when canAssign / canReassign is true", () => {
      expect(() => assertCanAssignLeads(true)).not.toThrow();
      expect(() => assertCanReassignLeads(true)).not.toThrow();
    });

    it("DENY: throws 403 AppError when canAssign / canReassign is false", () => {
      expect(() => assertCanAssignLeads(false)).toThrow(AppError);
      expect(() => assertCanAssignLeads(false)).toThrowError(
        /Only a Super Admin, Admissions Admin, or Admissions Manager can assign leads/i,
      );

      expect(() => assertCanReassignLeads(false)).toThrow(AppError);
      expect(() => assertCanReassignLeads(false)).toThrowError(
        /Only a Super Admin, Admissions Admin, or Admissions Manager can reassign leads/i,
      );
    });
  });
});

describe("Admissions RBAC Corrections - Task 5: QA Verification Matrix", () => {
  interface QaTestCase {
    role: string;
    roles: RoleCode[];
    roleLabel: string;
    canManageTeam: boolean;
    moduleRoles: ModuleRoleAssignment[];
    staffRole: AdmissionsStaffRole | null;
    expectedDeletionRequests: boolean;
    expectedAssign: boolean;
    expectedReassign: boolean;
    expectedBulkAssign: boolean;
  }

  const QA_MATRIX: QaTestCase[] = [
    {
      role: "Super Admin",
      roles: ["SUPER_ADMIN"],
      roleLabel: "Super Admin",
      canManageTeam: true,
      moduleRoles: [],
      staffRole: null,
      expectedDeletionRequests: true,
      expectedAssign: true,
      expectedReassign: true,
      expectedBulkAssign: true,
    },
    {
      role: "Global Super Admin",
      roles: ["GLOBAL_SUPER_ADMIN"],
      roleLabel: "Global Super Admin",
      canManageTeam: true,
      moduleRoles: [],
      staffRole: null,
      expectedDeletionRequests: true,
      expectedAssign: true,
      expectedReassign: true,
      expectedBulkAssign: true,
    },
    {
      role: "Admissions Admin",
      roles: ["MODULE_ADMIN"],
      roleLabel: "Admissions Admin",
      canManageTeam: true,
      moduleRoles: [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }],
      staffRole: "ADMISSIONS_ADMIN",
      expectedDeletionRequests: false,
      expectedAssign: true,
      expectedReassign: true,
      expectedBulkAssign: true,
    },
    {
      role: "Admissions Manager",
      roles: [],
      roleLabel: "Admissions Manager",
      canManageTeam: false,
      moduleRoles: [],
      staffRole: "ADMISSIONS_MANAGER",
      expectedDeletionRequests: false,
      expectedAssign: true,
      expectedReassign: true,
      expectedBulkAssign: true,
    },
    {
      role: "Admissions Officer",
      roles: [],
      roleLabel: "Admissions Officer",
      canManageTeam: false,
      moduleRoles: [],
      staffRole: "APPLICATION_REVIEWER",
      expectedDeletionRequests: false,
      expectedAssign: false,
      expectedReassign: false,
      expectedBulkAssign: false,
    },
    {
      role: "Admissions Counsellor",
      roles: [],
      roleLabel: "Counsellor",
      canManageTeam: false,
      moduleRoles: [],
      staffRole: "COUNSELLOR",
      expectedDeletionRequests: false,
      expectedAssign: false,
      expectedReassign: false,
      expectedBulkAssign: false,
    },
    {
      role: "Other roles (e.g. Student / Vendor User)",
      roles: ["STUDENT"],
      roleLabel: "Student",
      canManageTeam: false,
      moduleRoles: [],
      staffRole: null,
      expectedDeletionRequests: false,
      expectedAssign: false,
      expectedReassign: false,
      expectedBulkAssign: false,
    },
  ];

  QA_MATRIX.forEach((testCase) => {
    it(`verifies permissions matrix for role: ${testCase.role}`, () => {
      // 1. Deletion Requests navigation in sidebar
      const navLinks = getAdmissionsNavLinks(
        testCase.canManageTeam,
        testCase.canManageTeam,
        testCase.roleLabel,
      );
      const hasDeletionNav = navLinks.some((l) => l.href === "/admissions/deletion-requests");
      expect(hasDeletionNav).toBe(testCase.expectedDeletionRequests);

      // 2. Deletion Requests access
      const canAccessDeletions = canAccessAdmissionsDeletionRequests(testCase.roles);
      expect(canAccessDeletions).toBe(testCase.expectedDeletionRequests);

      // 3. Lead Assign access
      const canAssign = canAssignLeads(
        testCase.roles,
        true,
        testCase.moduleRoles,
        testCase.staffRole,
      );
      expect(canAssign).toBe(testCase.expectedAssign);

      // 4. Lead Reassign access
      const canReassign = canReassignLeads(
        testCase.roles,
        true,
        testCase.moduleRoles,
        testCase.staffRole,
      );
      expect(canReassign).toBe(testCase.expectedReassign);

      // 5. Bulk Assign access (bound to canAssignLeads)
      expect(canAssign).toBe(testCase.expectedBulkAssign);
    });
  });
});
