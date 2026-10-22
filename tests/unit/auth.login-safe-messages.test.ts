import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { workspaceForModuleRole } from "@/lib/auth/login-roles";
import {
  ISOLATED_DEV_PROJECT_REF,
  PRODUCTION_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "../../scripts/lib/isolated-dev-write-target.mjs";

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

  it("ships identity audit and repair scripts that redact secrets and refuse production writes", () => {
    expect(audit).toContain("Never prints passwords");
    expect(repair).toContain("Never prints passwords");
    expect(repair).toContain("password=[REDACTED]");

    const guard = read("scripts/lib/isolated-dev-write-target.mjs");
    expect(guard).toContain(PRODUCTION_PROJECT_REF);
    expect(guard).toContain(ISOLATED_DEV_PROJECT_REF);

    for (const source of [audit, repair]) {
      const guardAt = source.indexOf("assertIsolatedDevDatabaseWrite(");
      const clientAt = source.indexOf("createClient(");
      expect(guardAt).toBeGreaterThanOrEqual(0);
      expect(clientAt).toBeGreaterThan(guardAt);
      expect(source).not.toContain("ISSM_ALLOW_DEV_PROVISION");
    }

    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [`https://${PRODUCTION_PROJECT_REF}.supabase.co`],
      }),
    ).toThrow(/production project/);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [
          `postgresql://postgres.${PRODUCTION_PROJECT_REF}:secret-token@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres`,
        ],
      }),
    ).toThrow(/production project/);
    expect(() =>
      assertIsolatedDevDatabaseWrite({
        verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
        targets: [`https://${ISOLATED_DEV_PROJECT_REF}.supabase.co`],
      }),
    ).not.toThrow();
  });
});
