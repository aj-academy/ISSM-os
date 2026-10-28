import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { workspaceForModuleRole } from "@/lib/auth/login-roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("auth login safety and landings", () => {
  const actions = read("src/server/auth/actions.ts");
  const audit = read("scripts/audit-auth-identities.mjs");
  const repair = read("scripts/repair-dev-auth-identity.mjs");

  it("never returns raw Supabase auth errors to the client", () => {
    expect(actions).toContain('message: "Invalid email or password."');
    expect(actions).toContain("Invalid credentials or you do not have access to this module.");
    expect(actions).toContain("logger.warn");
    expect(actions).not.toMatch(/return \{ ok: false, message: error\.message/);
  });

  it("maps module login roles to the expected workspaces", () => {
    expect(workspaceForModuleRole("ADMISSIONS", "MODULE_ADMIN")).toBe("/admissions/admin");
    expect(workspaceForModuleRole("ADMISSIONS", "ADMISSIONS_ADMIN")).toBe("/admissions/dashboard");
    expect(workspaceForModuleRole("ADMISSIONS", "COUNSELLOR")).toBe("/admissions/dashboard");
    expect(workspaceForModuleRole("ACADEMICS", "MODULE_ADMIN")).toBe("/academics/admin");
    expect(workspaceForModuleRole("PLACEMENTS", "STUDENT")).toBe("/placements/my-drives");
  });

  it("ships DEV-only identity audit/repair scripts that redact secrets", () => {
    expect(audit).toContain("Never prints passwords");
    expect(audit).toContain("ulfpefapjpglqrqbmgxp");
    const guard = read("scripts/lib/production-identity-guard.mjs");
    expect(repair).toContain("Never prints passwords");
    expect(repair).toContain("password=[REDACTED]");
    expect(repair).toContain("refuseProductionIdentityWrite");
    expect(repair).not.toMatch(/ISSM_ALLOW_DEV_PROVISION === "1"/);
    expect(guard).toContain("refused: production identity write is blocked");
  });
});
