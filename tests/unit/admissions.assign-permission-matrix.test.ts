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
  it("allows Super Admin, module admin, Admissions Admin, and Manager", () => {
    expect(canAssignOrReassignAdmissionsLeads(["SUPER_ADMIN"], true)).toBe(true);
    expect(
      canAssignOrReassignAdmissionsLeads(
        ["MODULE_ADMIN"],
        true,
        [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }],
      ),
    ).toBe(true);
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "ADMISSIONS_ADMIN")).toBe(true);
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
  });

  it("denies Counsellor and other non-portfolio staff roles", () => {
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "COUNSELLOR")).toBe(false);
    for (const role of ADMISSIONS_STAFF_ROLES) {
      if (role === "ADMISSIONS_ADMIN" || role === "ADMISSIONS_MANAGER") continue;
      expect(canAssignOrReassignAdmissionsLeads([], true, [], role)).toBe(false);
    }
  });

  it("keeps Manager on lead-ops with assign parity", () => {
    expect(canManageAdmissionsLeadOps([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    expect(canAssignOrReassignAdmissionsLeads([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
  });

  it("assert helpers mention Admin and Manager", () => {
    expect(() => assertCanAssignLeads(false)).toThrow(AppError);
    expect(() => assertCanAssignLeads(false)).toThrow(
      "Only a Super Admin, Admissions Admin, or Admissions Manager can assign leads.",
    );
    expect(() => assertCanReassignLeads(false)).toThrow(
      "Only a Super Admin, Admissions Admin, or Admissions Manager can reassign leads.",
    );
  });
});
