import { describe, expect, it } from "vitest";
import {
  canAssignOrReassignAdmissionsLeads,
  canManageAdmissionsLeadOps,
  canViewUnassignedAdmissionsLeads,
} from "@/lib/admissions/access";

describe("unassigned lead visibility capability matrix", () => {
  it("grants unassigned visibility to Admissions Admin, Manager, and GSA", () => {
    expect(
      canViewUnassignedAdmissionsLeads([], true, [], "ADMISSIONS_ADMIN"),
    ).toBe(true);
    expect(
      canViewUnassignedAdmissionsLeads(["GLOBAL_SUPER_ADMIN"], true, [], null),
    ).toBe(true);
    expect(
      canViewUnassignedAdmissionsLeads([], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);
    expect(
      canViewUnassignedAdmissionsLeads([], true, [], "COUNSELLOR"),
    ).toBe(false);
    expect(
      canViewUnassignedAdmissionsLeads([], true, [], "ADMISSIONS_OFFICER"),
    ).toBe(false);
  });

  it("gives Managers lead-ops plus assign and unassigned visibility", () => {
    expect(canManageAdmissionsLeadOps([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    expect(
      canAssignOrReassignAdmissionsLeads([], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);
    expect(
      canViewUnassignedAdmissionsLeads([], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);
  });
});
