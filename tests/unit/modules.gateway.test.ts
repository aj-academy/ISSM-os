import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  deepLinkForRole,
  safeCtaPath,
  timetableCtaPath,
} from "@/lib/notifications/cta";
import { OS_MODULES } from "@/lib/modules/catalog";
import {
  loginPathForNext,
  MODULE_LOGIN,
  rewriteLegacyAcademicPath,
  safeAppPath,
} from "@/lib/modules/paths";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const loginAction = read("src/server/auth/actions.ts");
const academicsLogin = read("src/app/(auth)/academics/login/page.tsx");
const admissionsLogin = read("src/app/(auth)/admissions/login/page.tsx");
const placementsLogin = read("src/app/(auth)/placements/login/page.tsx");
const moduleLogin = read("src/components/auth/module-login-page.tsx");
const loginForm = read("src/components/auth/login-form.tsx");
const guardRoute = read("src/server/authz/guard-route.ts");
const modulesAuthz = read("src/server/authz/modules.ts");
const proxy = read("src/proxy.ts");
const switcher = read("src/components/layout/module-switcher.tsx");
const provision = read("src/server/services/user-provisioning/provision.ts");
const publicEnv = read("src/lib/env/public.ts");
const authenticatedClient = read("src/server/db/authenticated-client.ts");
const serviceRole = read("src/server/db/service-role-client.ts");

describe("College OS module gateway contracts", () => {
  it("MOD-05 all three module logins reuse the same Supabase Auth action", () => {
    expect(academicsLogin).toContain('module="ACADEMICS"');
    expect(admissionsLogin).toContain('module="ADMISSIONS"');
    expect(placementsLogin).toContain('module="PLACEMENTS"');
    expect(moduleLogin).toContain("LoginForm");
    expect(loginForm).toContain("loginAction");
    expect(loginAction).toContain("signInWithResolvedPassword");
    expect(read("src/server/auth/password-sign-in.ts")).toContain("supabase.auth.signInWithPassword");
    expect(loginAction).toContain("resolvePostLoginLanding");
    expect(loginAction).not.toMatch(/from\(["']credentials["']\)/);
    expect(loginAction).not.toMatch(/create table.*passwords/i);
  });

  it("MOD-12 timetable notification CTAs enter the Academic namespace", () => {
    expect(timetableCtaPath("STUDENT", "2026-09-14")).toBe(
      "/academics/student/timetable?week=2026-09-14",
    );
    expect(deepLinkForRole("TIMETABLE_UPDATED", "STUDENT", "2026-09-14")).toBe(
      "/academics/student/timetable?week=2026-09-14",
    );
    expect(safeCtaPath("/student/timetable")).toBe("/academics/student/timetable");
    expect(rewriteLegacyAcademicPath("/faculty/timetable")).toBe("/academics/faculty/timetable");
  });

  it("MOD-10 unauthenticated protected paths map to the matching module login", () => {
    expect(loginPathForNext("/academics/student/timetable")).toBe(MODULE_LOGIN.ACADEMICS);
    expect(loginPathForNext("/admissions/dashboard")).toBe(MODULE_LOGIN.ADMISSIONS);
    expect(loginPathForNext("/placements/dashboard")).toBe(MODULE_LOGIN.PLACEMENTS);
    expect(loginPathForNext(null)).toBe("/login");
    expect(proxy).toContain("loginPathForNext");
    expect(proxy).toContain("isProtectedModulePath");
  });

  it("SEC-MOD-01 / SEC-MOD-02 module URL and browser module value are not authorization", () => {
    expect(guardRoute).toContain("requireModule");
    expect(guardRoute).toContain("requireAcademicRole");
    expect(modulesAuthz).toContain("user_module_access");
    expect(loginAction).toContain("resolvePostLoginLanding");
    expect(loginAction).toContain("entryModule");
    expect(loginForm).toContain('name="module"');
    expect(loginForm).not.toContain("requestedRole");
    expect(loginAction).not.toContain("trust");
  });

  it("SEC-MOD-03 students are not auto-granted Admissions or Placements", () => {
    expect(provision).toContain('module: "ACADEMICS"');
    expect(provision).not.toContain('module: "ADMISSIONS"');
    expect(provision).not.toContain('module: "PLACEMENTS"');
  });

  it("SEC-MOD-04 secret key stays off authenticated and public clients", () => {
    expect(publicEnv).not.toContain("process.env.SUPABASE_SECRET_KEY");
    expect(authenticatedClient).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    expect(authenticatedClient).not.toContain("SUPABASE_SECRET_KEY");
    expect(serviceRole).toContain('import "server-only"');
  });

  it("MOD-09 switcher renders only authorized modules passed from the server", () => {
    expect(switcher).toContain("modules.filter");
    expect(switcher).toContain("MODULE_DASHBOARD");
    expect(OS_MODULES).toEqual(["ACADEMICS", "ADMISSIONS", "PLACEMENTS"]);
  });

  it("MOD-14 does not introduce a second student identity table", () => {
    expect(safeAppPath("//evil.example", "/")).toBe("/");
    const migration = read("supabase/migrations/20260915160000_phase08c_module_gateway.sql");
    expect(migration).toContain("user_module_access");
    expect(migration).not.toMatch(/create table public\.admissions_students/i);
    expect(migration).not.toMatch(/create table public\.placement_students/i);
    expect(migration).not.toMatch(/create table public\.students\b/i);
  });
});
