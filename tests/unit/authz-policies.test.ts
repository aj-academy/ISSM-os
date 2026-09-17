import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertActiveStatus,
  assertHasRole,
  canAccessRoleRoute,
} from "@/server/authz/policies";
import { pickLandingPath } from "@/types/roles";

describe("AUTH-F02 to AUTH-F06 authorization policies", () => {
  it("AUTH-F02 / AUTH-F03: student cannot open staff dashboards", () => {
    expect(canAccessRoleRoute(["STUDENT"], ["SUPER_ADMIN"])).toBe(false);
    expect(canAccessRoleRoute(["STUDENT"], ["FACULTY"])).toBe(false);
    expect(() => assertHasRole(["STUDENT"], ["SUPER_ADMIN"])).toThrow(AppError);
    expect(() => assertHasRole(["STUDENT"], ["FACULTY"])).toThrow(AppError);
  });

  it("AUTH-F04: faculty cannot open super admin", () => {
    expect(canAccessRoleRoute(["FACULTY"], ["SUPER_ADMIN"])).toBe(false);
  });

  it("AUTH-F05: coordinator cannot open super admin unless they also hold that role", () => {
    expect(canAccessRoleRoute(["FACULTY_COORDINATOR"], ["SUPER_ADMIN"])).toBe(false);
    expect(
      canAccessRoleRoute(["FACULTY_COORDINATOR", "SUPER_ADMIN"], ["SUPER_ADMIN"]),
    ).toBe(true);
  });

  it("AUTH-F06: inactive and suspended accounts are denied", () => {
    expect(() => assertActiveStatus("INACTIVE")).toThrow(AppError);
    expect(() => assertActiveStatus("SUSPENDED")).toThrow(AppError);
    expect(() => assertActiveStatus("ACTIVE")).not.toThrow();
  });

  it("sends each role to its own landing path", () => {
    expect(pickLandingPath(["STUDENT"])).toBe("/academics/student");
    expect(pickLandingPath(["FACULTY"])).toBe("/academics/faculty");
    expect(pickLandingPath(["FACULTY_COORDINATOR"])).toBe("/academics/coordinator");
    expect(pickLandingPath(["SUPER_ADMIN"])).toBe("/academics/admin");
    expect(pickLandingPath(["GLOBAL_SUPER_ADMIN"])).toBe("/super-admin/dashboard");
    expect(pickLandingPath(["MODULE_ADMIN"])).toBe("/academics/admin");
    expect(pickLandingPath(["FACULTY", "FACULTY_COORDINATOR"])).toBe("/academics/coordinator");
  });
});
