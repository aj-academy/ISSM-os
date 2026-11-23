import { describe, expect, it } from "vitest";
import {
  assertCanAssignLeads,
  assertCanReassignLeads,
  canAssignOrReassignAdmissionsLeads,
  canManageAdmissionsLeadOps,
} from "@/lib/admissions/access";
import { AppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLES } from "@/types/admissions";

describe("lead assign / reassign permission matrix", () => {
  it("allows Super Admin, module admin, and Admissions Admin only", () => {
    expect(canAssignOrReassignAdmissionsLeads(["SUPER_ADMIN"], true)).toBe(true);
    expect(
      canAssignOrReassignAdmissionsLeads(
        ["MODULE_ADMIN"],
        true,
        [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }],
      ),
    ).toBe(true);
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "ADMISSIONS_ADMIN")).toBe(true);
  });

  it("denies Manager, Counsellor, and other non-admin staff roles", () => {
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "ADMISSIONS_MANAGER")).toBe(false);
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "COUNSELLOR")).toBe(false);
    for (const role of ADMISSIONS_STAFF_ROLES) {
      if (role === "ADMISSIONS_ADMIN") continue;
      expect(canAssignOrReassignAdmissionsLeads([], true, [], role)).toBe(false);
    }
  });

  it("keeps Manager on lead-ops (visibility/import) while denying assign", () => {
    expect(canManageAdmissionsLeadOps([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "ADMISSIONS_MANAGER")).toBe(false);
  });

  it("assert helpers use Admin-only copy", () => {
    expect(() => assertCanAssignLeads(false)).toThrow(AppError);
    expect(() => assertCanAssignLeads(false)).toThrow(
      "Only a Global Super Admin or Admissions Admin can assign or reassign leads.",
    );
    expect(() => assertCanReassignLeads(false)).toThrow(
      "Only a Global Super Admin or Admissions Admin can assign or reassign leads.",
    );
  });
});
