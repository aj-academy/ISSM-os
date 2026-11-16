import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isModuleLoginPath,
  isProtectedModulePath,
  MODULE_LOGIN,
} from "@/lib/modules/paths";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Public module login pages", () => {
  const proxy = read("src/proxy.ts");
  const authActions = read("src/server/auth/actions.ts");
  const academicsLogin = read("src/app/(auth)/academics/login/page.tsx");
  const admissionsLogin = read("src/app/(auth)/admissions/login/page.tsx");
  const placementsLogin = read("src/app/(auth)/placements/login/page.tsx");
  const superAdminLogin = read("src/app/(auth)/super-admin/login/page.tsx");
  const protectedLayout = read("src/app/(protected)/layout.tsx");

  it("LOGIN-PUBLIC-01 all four module login routes are classified as public", () => {
    expect(isModuleLoginPath("/academics/login")).toBe(true);
    expect(isModuleLoginPath("/admissions/login")).toBe(true);
    expect(isModuleLoginPath("/placements/login")).toBe(true);
    expect(isModuleLoginPath("/super-admin/login")).toBe(true);
    expect(isProtectedModulePath("/academics/login")).toBe(false);
    expect(isProtectedModulePath("/admissions/login")).toBe(false);
    expect(isProtectedModulePath("/placements/login")).toBe(false);
    expect(isProtectedModulePath("/super-admin/login")).toBe(false);
    expect(MODULE_LOGIN.ACADEMICS).toBe("/academics/login");
    expect(MODULE_LOGIN.ADMISSIONS).toBe("/admissions/login");
    expect(MODULE_LOGIN.PLACEMENTS).toBe("/placements/login");
  });

  it("LOGIN-PUBLIC-02 proxy never redirects authenticated users off login pages", () => {
    expect(proxy).toContain("isProtectedModulePath");
    expect(proxy).toContain("loginPathForNext");
    expect(proxy).toContain("redirectWithSessionCookies");
    // Authenticated session on a login URL must still render the login page.
    expect(proxy).not.toContain("isModuleLoginPath");
    expect(proxy).not.toContain("MODULE_DASHBOARD");
    expect(proxy).not.toMatch(/user\s*&&\s*isModuleLoginPath/);
  });

  it("LOGIN-PUBLIC-03 login pages live outside the protected layout tree", () => {
    expect(academicsLogin).toContain("ModuleLoginPage");
    expect(admissionsLogin).toContain("ModuleLoginPage");
    expect(placementsLogin).toContain("ModuleLoginPage");
    expect(superAdminLogin).toContain("ModuleLoginPage");
    expect(protectedLayout).toContain("requireActiveUser");
    expect(protectedLayout).not.toContain("academics/login");
    expect(protectedLayout).not.toContain("admissions/login");
  });

  it("LOGIN-PUBLIC-04 protected dashboards still require auth redirect via proxy", () => {
    expect(isProtectedModulePath("/academics/admin")).toBe(true);
    expect(isProtectedModulePath("/admissions/dashboard")).toBe(true);
    expect(isProtectedModulePath("/placements/admin")).toBe(true);
    expect(isProtectedModulePath("/super-admin/dashboard")).toBe(true);
    expect(proxy).toContain("isProtectedModulePath(pathname) && missingSession");
    expect(proxy).toContain('authProbe !== "unreachable"');
  });

  it("LOGIN-PUBLIC-05 post-auth module denial stays on login with generic wording", () => {
    expect(authActions).toContain("Invalid email or password.");
    expect(authActions).toContain(
      "Invalid credentials or you do not have access to this module.",
    );
    expect(authActions).toContain("resolvePostLoginLanding");
    expect(authActions).toContain("signOut");
  });
});
