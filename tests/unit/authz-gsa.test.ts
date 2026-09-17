import { describe, expect, it } from "vitest";
import {
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
  isModuleAdminRole,
  pickLandingPath,
  satisfiesAdminRole,
} from "@/types/roles";

describe("AUTH-GSA role helpers", () => {
  it("treats GLOBAL_SUPER_ADMIN and legacy SUPER_ADMIN as global platform admins", () => {
    expect(isGlobalSuperAdminRole(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(isGlobalSuperAdminRole(["SUPER_ADMIN"])).toBe(true);
    expect(isGlobalSuperAdminRole(["MODULE_ADMIN"])).toBe(false);
    expect(isGlobalSuperAdminRole(["FACULTY"])).toBe(false);
  });

  it("detects MODULE_ADMIN in session roles", () => {
    expect(isModuleAdminRole(["MODULE_ADMIN"])).toBe(true);
    expect(isModuleAdminRole(["GLOBAL_SUPER_ADMIN"])).toBe(false);
  });

  it("scopes module admin assignments per module", () => {
    const moduleRoles = [
      { module: "ACADEMICS", role: "MODULE_ADMIN" },
      { module: "PLACEMENTS", role: "MODULE_ADMIN" },
    ];
    expect(hasModuleAdminFor(moduleRoles, "ACADEMICS")).toBe(true);
    expect(hasModuleAdminFor(moduleRoles, "ADMISSIONS")).toBe(false);
    expect(hasModuleAdminFor(moduleRoles, "placements")).toBe(true);
  });

  it("lands GLOBAL_SUPER_ADMIN on the platform console", () => {
    expect(pickLandingPath(["GLOBAL_SUPER_ADMIN"])).toBe("/super-admin/dashboard");
    expect(pickLandingPath(["SUPER_ADMIN"])).toBe("/academics/admin");
    expect(pickLandingPath(["MODULE_ADMIN"])).toBe("/academics/admin");
  });

  it("lets GSA and module admins satisfy legacy SUPER_ADMIN checks", () => {
    expect(
      satisfiesAdminRole(["GLOBAL_SUPER_ADMIN"], ["SUPER_ADMIN"], [], "ACADEMICS"),
    ).toBe(true);
    expect(
      satisfiesAdminRole(
        ["MODULE_ADMIN"],
        ["SUPER_ADMIN"],
        [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }],
        "PLACEMENTS",
      ),
    ).toBe(true);
    expect(
      satisfiesAdminRole(
        ["MODULE_ADMIN"],
        ["SUPER_ADMIN"],
        [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }],
        "ACADEMICS",
      ),
    ).toBe(false);
    expect(satisfiesAdminRole(["STUDENT"], ["SUPER_ADMIN"], [], "ACADEMICS")).toBe(false);
  });

  it("does not elevate faculty or student into admin privilege", () => {
    expect(isGlobalSuperAdminRole(["FACULTY", "STUDENT"])).toBe(false);
    expect(
      satisfiesAdminRole(
        ["FACULTY"],
        ["MODULE_ADMIN", "SUPER_ADMIN"],
        [{ module: "ACADEMICS", role: "FACULTY" }],
        "ACADEMICS",
      ),
    ).toBe(false);
  });
});
