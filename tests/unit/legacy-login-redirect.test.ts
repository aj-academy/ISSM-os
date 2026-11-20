import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  decidePostLoginLanding,
  destinationForModuleRole,
} from "@/lib/auth/post-login-landing";
import { loginPathForNext, safeAppPath } from "@/lib/modules/paths";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function landing(
  role: Parameters<typeof destinationForModuleRole>[1],
  module: Parameters<typeof destinationForModuleRole>[0] = "ACADEMICS",
) {
  return decidePostLoginLanding({
    isGlobalSuperAdmin: false,
    authorizedModules: [module],
    destinations: [destinationForModuleRole(module, role)],
    nextPath: null,
    entryModule: "SMART",
  });
}

describe("legacy module selector cannot be a login destination", () => {
  const root = read("src/app/page.tsx");
  const layout = read("src/app/(protected)/layout.tsx");
  const login = read("src/server/auth/actions.ts");
  const denied = read("src/app/modules/denied/page.tsx");
  const signOut = read("src/components/layout/sign-out-button.tsx");

  it("sends a student to the student workspace, not the academic admin dashboard", () => {
    expect(landing("STUDENT")).toEqual({
      kind: "redirect",
      path: "/academics/student",
      reason: "single-module",
    });
  });

  it("sends faculty, academic admin, admissions, placements, and GSA to their existing homes", () => {
    expect(landing("FACULTY").kind === "redirect" && landing("FACULTY")).toMatchObject({
      path: "/academics/faculty",
    });
    expect(landing("MODULE_ADMIN")).toMatchObject({
      kind: "redirect",
      path: "/academics/admin",
    });
    expect(landing("ADMISSIONS_ADMIN", "ADMISSIONS")).toMatchObject({
      path: "/admissions/dashboard",
    });
    expect(landing("MODULE_ADMIN", "ADMISSIONS")).toMatchObject({
      path: "/admissions/admin",
    });
    expect(landing("MODULE_ADMIN", "PLACEMENTS")).toMatchObject({
      path: "/placements/dashboard",
    });
    expect(landing("STUDENT", "PLACEMENTS")).toMatchObject({
      path: "/placements/my-drives",
    });
    const gsa = decidePostLoginLanding({
      isGlobalSuperAdmin: true,
      authorizedModules: ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"],
      destinations: [],
      nextPath: null,
      entryModule: "GLOBAL",
    });
    expect(gsa).toMatchObject({ path: "/super-admin/dashboard" });
  });

  it("sends a dual-grant student (Academics + Placements) on SMART login to the two-module chooser", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["PLACEMENTS", "ACADEMICS"],
      destinations: [
        destinationForModuleRole("PLACEMENTS", "STUDENT"),
        destinationForModuleRole("ACADEMICS", "STUDENT"),
      ],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/modules/select",
      reason: "student-module-choice",
    });
  });

  it("honors an authorized deep link and rejects an open redirect", () => {
    const deepLink = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "STUDENT")],
      nextPath: "/academics/student/timetable",
      entryModule: "SMART",
    });
    expect(deepLink).toMatchObject({ path: "/academics/student/timetable" });
    expect(safeAppPath("https://evil.example")).toBe("/");
    expect(safeAppPath("//evil.example")).toBe("/");
    expect(safeAppPath("/academics/student")).toBe("/academics/student");
  });

  it("never chooses the retired root gateway", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("PLACEMENTS", "MODULE_ADMIN"),
        destinationForModuleRole("ADMISSIONS", "MODULE_ADMIN"),
        destinationForModuleRole("ACADEMICS", "FACULTY"),
      ],
      nextPath: "/",
      entryModule: "SMART",
    });
    expect(decision.kind).toBe("redirect");
    if (decision.kind === "redirect") {
      expect(decision.path).not.toBe("/");
      expect(decision.path.startsWith("/?")).toBe(false);
    }
  });

  it("root, sign-out, and access denied do not render the three module cards", () => {
    expect(root).not.toContain("Choose an authorized module");
    expect(root).not.toContain("Academic Operations");
    expect(root).not.toContain("Enter Academics");
    expect(root).toContain("SMART_LOGIN");
    expect(root).toContain("resolvePostLoginLanding");
    expect(denied).not.toContain("Back to Module Selection");
    expect(denied).toContain("AccessRecovery");
    // Explicit logout carries a safe reason code; must not bounce to the legacy module chooser.
    expect(signOut).toContain('router.replace("/login?reason=signed_out")');
    expect(signOut).not.toContain('router.replace("/")');
    expect(signOut).not.toMatch(/router\.replace\("\/login"\)\s*;/);
  });

  it("invalid credentials stay on the login action and missing access is not a module chooser", () => {
    expect(login).toContain('message: "Invalid email or password."');
    expect(login).toContain("resolvePostLoginLanding");
    expect(login).not.toContain('redirect("/")');
  });

  it("session expiry uses the module login and a same-origin return path", () => {
    expect(loginPathForNext("/academics/student/timetable")).toBe("/academics/login");
    expect(loginPathForNext("/placements/dashboard")).toBe("/placements/login");
    expect(loginPathForNext("/super-admin/users")).toBe("/super-admin/login");
    expect(layout).toContain('settleRouteAuthFailure(error, "SMART")');
    expect(layout).not.toContain('redirect("/")');
    expect(layout).not.toContain("Choose an authorized module");
  });

  it("assessment data errors do not mention the module selector", () => {
    const errorPage = read("src/app/(protected)/academics/admin/assessments/error.tsx");
    expect(errorPage).not.toContain("Choose an authorized module");
    expect(errorPage).not.toContain("Academic Operations");
    expect(errorPage).toContain("AssessmentRouteError");
  });
});
