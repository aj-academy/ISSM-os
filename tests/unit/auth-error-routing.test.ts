import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { decidePostLoginLanding, destinationForModuleRole } from "@/lib/auth/post-login-landing";
import {
  ACCESS_DENIED_PATH,
  GLOBAL_LOGIN,
  MODULE_LOGIN,
  SMART_LOGIN,
  VENDOR_LOGIN,
  loginHrefWithReturn,
  loginPathForNext,
  safeAppPath,
  safeReturnPath,
} from "@/lib/modules/paths";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const LEGACY_SELECTOR = "Choose an authorized module to continue.";

describe("auth error routing", () => {
  it("keeps invalid credentials on the login action as a generic inline error", () => {
    const action = read("src/server/auth/actions.ts");
    const form = read("src/components/auth/login-form.tsx");
    const vendor = read("src/components/vendor-portal/vendor-login-form.tsx");
    expect(action).toContain('message: "Invalid email or password."');
    expect(action).not.toContain('redirect("/")');
    expect(form).toContain('role="alert"');
    expect(vendor).toContain('role="alert"');
  });

  it("maps each module context to its current login and a safe return URL", () => {
    expect(loginHrefWithReturn("/academics/admin/timetable?week=2026-11-13")).toBe(
      `${MODULE_LOGIN.ACADEMICS}?next=${encodeURIComponent("/academics/admin/timetable?week=2026-11-13")}`,
    );
    expect(loginHrefWithReturn("/admissions/leads")).toBe(
      `${MODULE_LOGIN.ADMISSIONS}?next=${encodeURIComponent("/admissions/leads")}`,
    );
    expect(loginHrefWithReturn("/placements/companies")).toBe(
      `${MODULE_LOGIN.PLACEMENTS}?next=${encodeURIComponent("/placements/companies")}`,
    );
    expect(loginHrefWithReturn("/faculty/documents")).toBe(
      `${MODULE_LOGIN.ACADEMICS}?next=${encodeURIComponent("/faculty/documents")}`,
    );
    expect(loginHrefWithReturn("/student/timetable")).toBe(
      `${MODULE_LOGIN.ACADEMICS}?next=${encodeURIComponent("/student/timetable")}`,
    );
    expect(loginHrefWithReturn("/super-admin/users")).toBe(
      `${GLOBAL_LOGIN}?next=${encodeURIComponent("/super-admin/users")}`,
    );
    expect(loginHrefWithReturn("/vendor/dashboard")).toBe(
      `${VENDOR_LOGIN}?next=${encodeURIComponent("/vendor/dashboard")}`,
    );
    expect(loginPathForNext(null)).toBe(SMART_LOGIN);
  });

  it("rejects open redirects and does not loop through login or the retired home", () => {
    expect(safeAppPath("//evil.example")).toBe("/");
    expect(safeAppPath("https://evil.example")).toBe("/");
    expect(safeReturnPath("//evil.example")).toBe("");
    expect(safeReturnPath("https://evil.example/academics")).toBe("");
    expect(safeReturnPath("/\\evil")).toBe("");
    expect(safeReturnPath("/academics/admin?token=abc&week=1")).toBe("/academics/admin?week=1");
    expect(loginHrefWithReturn("//evil.example")).toBe(SMART_LOGIN);
    expect(loginHrefWithReturn("/academics/login?next=https://evil.example")).toBe(MODULE_LOGIN.ACADEMICS);
    expect(loginHrefWithReturn("/")).toBe(SMART_LOGIN);
    expect(loginHrefWithReturn(ACCESS_DENIED_PATH)).toBe(SMART_LOGIN);
  });

  it("sends a signed-in multi-module user to a workspace, never the three-module home", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ADMISSIONS", "PLACEMENTS"],
      destinations: [
        destinationForModuleRole("ADMISSIONS", "MODULE_ADMIN"),
        destinationForModuleRole("PLACEMENTS", "PLACEMENT_COORDINATOR"),
      ],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/admissions/admin",
      reason: "preferred-module",
    });
    expect(decision.kind === "redirect" ? decision.path : "").not.toBe("/");
  });

  it("does not turn data failures into a login or access-denied redirect", () => {
    const settle = read("src/server/authz/settle-auth-failure.ts");
    expect(settle).toContain('error.code === "INTERNAL_ERROR"');
    expect(settle).toContain("throw error");
    expect(settle).toContain("UNAUTHENTICATED");
    expect(settle).toContain("loginHrefWithReturn");
    const layout = read("src/app/(protected)/layout.tsx");
    expect(layout).not.toContain('redirect("/")');
    expect(layout).toContain('settleRouteAuthFailure(error, "SMART")');
  });

  it("removes the legacy three-module selector from home, denied, and login screens", () => {
    const files = [
      "src/app/page.tsx",
      "src/app/unauthorized/page.tsx",
      "src/app/modules/denied/page.tsx",
      "src/app/not-found.tsx",
      "src/app/error.tsx",
      "src/components/auth/module-login-page.tsx",
      "src/app/(auth)/vendor/login/page.tsx",
      "src/app/(auth)/access-pending/page.tsx",
      "src/components/layout/issm-app-shell.tsx",
    ];
    for (const file of files) {
      const source = read(file);
      expect(source, file).not.toContain(LEGACY_SELECTOR);
      expect(source, file).not.toContain("Back to Module Selection");
      expect(source, file).not.toContain("Enter Academics");
    }
    expect(read("src/app/not-found.tsx")).toContain("Page not found");
    expect(read("src/app/error.tsx")).toContain("Retry");
    expect(read("src/app/unauthorized/page.tsx")).toContain("Access denied");
    expect(read("src/components/layout/issm-app-shell.tsx")).not.toContain('href="/"');
  });

  it("preserves role checks while classifying permission failures separately from data failures", () => {
    const guard = read("src/server/authz/guard-route.ts");
    const vendor = read("src/server/authz/vendor-portal.ts");
    expect(guard).toContain("requireModule");
    expect(guard).toContain("requireGlobalSuperAdmin");
    expect(vendor).toContain('settleRouteAuthFailure(error, "VENDOR")');
    expect(vendor).not.toContain('redirect("/vendor/login")');
    const internal = new AppError("INTERNAL_ERROR");
    expect(internal.code).toBe("INTERNAL_ERROR");
    expect(internal.safeMessage).not.toMatch(/token|password|select \*/i);
  });
});
