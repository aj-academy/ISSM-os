import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanManageAdmissionsTeam,
  canAccessAdmissionsStaff,
  canManageAdmissionsTeam,
} from "@/lib/admissions/access";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";

describe("admissions authorization", () => {
  it("allows Global Super Admin or Admissions Admin with ADMISSIONS module access to manage the team", () => {
    expect(canManageAdmissionsTeam(["SUPER_ADMIN"], true)).toBe(true);
    expect(canManageAdmissionsTeam(["GLOBAL_SUPER_ADMIN"], true)).toBe(true);
    expect(
      canManageAdmissionsTeam(["MODULE_ADMIN"], true, [
        { module: "ADMISSIONS", role: "MODULE_ADMIN" },
      ]),
    ).toBe(true);
    expect(() => assertCanManageAdmissionsTeam(true)).not.toThrow();
  });

  it("denies Super Admin without ADMISSIONS module access", () => {
    expect(canManageAdmissionsTeam(["SUPER_ADMIN"], false)).toBe(false);
    expect(canManageAdmissionsTeam(["GLOBAL_SUPER_ADMIN"], false)).toBe(false);
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: false,
        isSuperAdmin: true,
        membershipStatus: null,
        membershipInstitutionId: null,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
  });

  it("allows an active Admissions member with module access", () => {
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: "ACTIVE",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(true);
  });

  it("denies membership without module access", () => {
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: false,
        isSuperAdmin: false,
        membershipStatus: "ACTIVE",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
  });

  it("denies module access without an active membership for non-Super-Admin", () => {
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: null,
        membershipInstitutionId: null,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
  });

  it("denies INACTIVE and SUSPENDED memberships", () => {
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: "INACTIVE",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: "SUSPENDED",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
  });

  it("denies a membership from another institution", () => {
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: "ACTIVE",
        membershipInstitutionId: INST_B,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
  });

  it("denies Academic-only and Placement-only users", () => {
    expect(canManageAdmissionsTeam(["FACULTY"], true)).toBe(false);
    expect(canManageAdmissionsTeam(["STUDENT"], true)).toBe(false);
    expect(canManageAdmissionsTeam(["FACULTY_COORDINATOR"], true)).toBe(false);
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: false,
        isSuperAdmin: false,
        membershipStatus: null,
        membershipInstitutionId: null,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
  });

  it("rejects a browser-supplied institution id that does not match the session", () => {
    expect(() => resolveInstitutionId(INST_A, INST_B)).toThrow(AppError);
    expect(resolveInstitutionId(INST_A, INST_A)).toBe(INST_A);
    expect(resolveInstitutionId(INST_A, "")).toBe(INST_A);
  });

  it("does not treat Admissions staff as Super Admin", () => {
    expect(canManageAdmissionsTeam(["STUDENT"], true)).toBe(false);
    expect(() => assertCanManageAdmissionsTeam(false)).toThrow(AppError);
  });

  it("explains that staff Admissions Admin cannot manage Team Access", () => {
    expect(() => assertCanManageAdmissionsTeam(false)).toThrow(
      /Admissions Module Admin|cannot invite or manage team members/i,
    );
  });
});
