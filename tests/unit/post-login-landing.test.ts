import { describe, expect, it } from "vitest";
import {
  decidePostLoginLanding,
  destinationForModuleRole,
  pickBestLoginRole,
} from "@/lib/auth/post-login-landing";
import { safeAppPath } from "@/lib/modules/paths";

describe("decidePostLoginLanding", () => {
  it("CASE A — Global Super Admin lands on GSA dashboard", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: true,
      authorizedModules: ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("ACADEMICS", "MODULE_ADMIN"),
        destinationForModuleRole("ADMISSIONS", "MODULE_ADMIN"),
      ],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/super-admin/dashboard",
      reason: "gsa-dashboard",
    });
  });

  it("CASE A — GSA preserves authorized deep links", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: true,
      authorizedModules: ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"],
      destinations: [],
      nextPath: "/super-admin/users",
      entryModule: "GLOBAL",
    });
    expect(decision.kind).toBe("redirect");
    if (decision.kind === "redirect") {
      expect(decision.path).toBe("/super-admin/users");
      expect(decision.reason).toBe("gsa-deep-link");
    }
  });

  it("CASE B — single module opens role workspace", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "FACULTY")],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/academics/faculty",
      reason: "single-module",
    });
  });

  it("CASE C — admissions officer lands on admissions dashboard", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ADMISSIONS"],
      destinations: [destinationForModuleRole("ADMISSIONS", "ADMISSIONS_ADMIN")],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/admissions/dashboard",
      reason: "single-module",
    });
  });

  it("CASE D — multi-module uses Academics before Admissions and Placements", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("PLACEMENTS", "PLACEMENT_COORDINATOR"),
        destinationForModuleRole("ACADEMICS", "MODULE_ADMIN"),
      ],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/academics/admin",
      reason: "preferred-module",
    });
    expect(decision.kind === "redirect" ? decision.path : "").not.toBe("/");
  });

  it("CASE G — no assignments → access-pending", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: [],
      destinations: [],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/access-pending",
      reason: "no-assignments",
    });
  });

  it("CASE I — authorized deep link wins over module chooser", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "ADMISSIONS"],
      destinations: [
        destinationForModuleRole("ACADEMICS", "MODULE_ADMIN"),
        destinationForModuleRole("ADMISSIONS", "MODULE_ADMIN"),
      ],
      nextPath: "/admissions/leads",
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/admissions/leads",
      reason: "authorized-deep-link",
    });
  });

  it("CASE I — unauthorized deep link falls back to the permitted workspace with notice", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "STUDENT")],
      nextPath: "/admissions/admin",
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/academics/student?notice=resume-unavailable",
      reason: "unauthorized-deep-link-fallback",
    });
  });

  it("module login preference is honored when authorized", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("ACADEMICS", "MODULE_ADMIN"),
        destinationForModuleRole("PLACEMENTS", "MODULE_ADMIN"),
      ],
      nextPath: null,
      entryModule: "PLACEMENTS",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/placements/dashboard",
      reason: "module-login-preference",
    });
  });

  it("module login without access is denied", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "MODULE_ADMIN")],
      nextPath: null,
      entryModule: "ADMISSIONS",
    });
    expect(decision.kind).toBe("deny");
  });

  it("GLOBAL login without GSA is denied", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "MODULE_ADMIN")],
      nextPath: null,
      entryModule: "GLOBAL",
    });
    expect(decision.kind).toBe("deny");
  });

  it("rejects open redirects via safeAppPath", () => {
    expect(safeAppPath("https://evil.example", "/")).toBe("/");
    expect(safeAppPath("//evil.example", "/")).toBe("/");
    expect(safeAppPath("/academics/admin", "/")).toBe("/academics/admin");
  });
});

describe("pickBestLoginRole", () => {
  it("prefers MODULE_ADMIN over subordinate academics roles", () => {
    expect(
      pickBestLoginRole(
        "ACADEMICS",
        new Set(["STUDENT", "FACULTY", "MODULE_ADMIN"]),
      ),
    ).toBe("MODULE_ADMIN");
  });

  it("prefers placement coordinator over student", () => {
    expect(
      pickBestLoginRole(
        "PLACEMENTS",
        new Set(["STUDENT", "PLACEMENT_COORDINATOR"]),
      ),
    ).toBe("PLACEMENT_COORDINATOR");
  });

  it("does not invent roles the user does not hold", () => {
    expect(pickBestLoginRole("ADMISSIONS", new Set(["COUNSELLOR"]))).toBe("COUNSELLOR");
    expect(pickBestLoginRole("ADMISSIONS", new Set(["FACULTY"]))).toBeNull();
  });
});

describe("single-grant vs dual-grant student post-login landing", () => {
  it("single-grant Academics student goes straight to /academics/student", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "STUDENT")],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/academics/student",
      reason: "single-module",
    });
  });

  it("single-grant Placements student goes straight to /placements/my-drives", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["PLACEMENTS"],
      destinations: [destinationForModuleRole("PLACEMENTS", "STUDENT")],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/placements/my-drives",
      reason: "single-module",
    });
  });

  it("dual-grant student (ACADEMICS + PLACEMENTS) on SMART login goes to /modules/select", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("ACADEMICS", "STUDENT"),
        destinationForModuleRole("PLACEMENTS", "STUDENT"),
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

  it("dual-grant student honors direct module login preference (/placements/login)", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("ACADEMICS", "STUDENT"),
        destinationForModuleRole("PLACEMENTS", "STUDENT"),
      ],
      nextPath: null,
      entryModule: "PLACEMENTS",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/placements/my-drives",
      reason: "module-login-preference",
    });
  });

  it("dual-grant student honors authorized deep link inside Placements", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("ACADEMICS", "STUDENT"),
        destinationForModuleRole("PLACEMENTS", "STUDENT"),
      ],
      nextPath: "/placements/my-offers",
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/placements/my-offers",
      reason: "authorized-deep-link",
    });
  });
});
