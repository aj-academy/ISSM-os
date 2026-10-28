import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateSqlOperation,
  readProductionMigrationAllowlist,
  resolveSqlTarget,
} from "../../scripts/lib/sql-writer-guard.mjs";
import {
  PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE,
  PRODUCTION_BLOCKED_MIGRATION_VERSIONS,
  PRODUCTION_PROJECT_REF,
  assertProductionBlockedMigrationsRefused,
  findProductionBlockedMigrationVersions,
  migrationVersionFromName,
} from "../../scripts/lib/refuse-production-blocked-migrations.mjs";
import { QA_PROJECT_REF } from "../../scripts/lib/production-identity-guard.mjs";

const ROOT = process.cwd();
const BLOCKED_FILES = readdirSync(path.join(ROOT, "supabase/migrations"))
  .filter((name) => PRODUCTION_BLOCKED_MIGRATION_VERSIONS.some((version) => name.startsWith(version)))
  .sort();

describe("production blocked migration guard", () => {
  it("keeps both historical-equivalence migration files in the repository", () => {
    expect(BLOCKED_FILES.map((name) => migrationVersionFromName(name))).toEqual([
      ...PRODUCTION_BLOCKED_MIGRATION_VERSIONS,
    ]);
    expect(PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE["20261030170000"].priorEffect.length).toBeGreaterThan(
      20,
    );
    expect(PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE["20261030180000"].priorEffect.length).toBeGreaterThan(
      20,
    );
  });

  it("refuses production execution of blocked versions with no override", () => {
    expect(() =>
      assertProductionBlockedMigrationsRefused({
        projectRef: PRODUCTION_PROJECT_REF,
        versions: ["20261030170000_placement_opportunity_list_read_only.sql"],
      }),
    ).toThrow(/20261030170000/);
    expect(() =>
      assertProductionBlockedMigrationsRefused({
        projectRef: PRODUCTION_PROJECT_REF,
        versions: ["20261030180000_admissions_intake_service_role_grants.sql"],
      }),
    ).toThrow(/20261030180000/);
  });

  it("allows DEV/QA targets for the same versions", () => {
    expect(() =>
      assertProductionBlockedMigrationsRefused({
        projectRef: QA_PROJECT_REF,
        versions: BLOCKED_FILES,
      }),
    ).not.toThrow();
    expect(findProductionBlockedMigrationVersions(BLOCKED_FILES)).toEqual([
      ...PRODUCTION_BLOCKED_MIGRATION_VERSIONS,
    ]);
  });

  it("refuses production apply-one even when approval and allowlist are present", () => {
    for (const file of BLOCKED_FILES) {
      expect(() =>
        evaluateSqlOperation({
          projectRef: PRODUCTION_PROJECT_REF,
          confirmation: PRODUCTION_PROJECT_REF,
          mode: "apply-one",
          migrationNames: [file],
          productionApproval: PRODUCTION_PROJECT_REF,
          allowlist: [file],
        }),
      ).toThrow(/must not execute migration version/);
    }
  });

  it("keeps QA apply-one functional for blocked versions", () => {
    const decision = evaluateSqlOperation({
      projectRef: QA_PROJECT_REF,
      confirmation: QA_PROJECT_REF,
      mode: "apply-one",
      migrationNames: [BLOCKED_FILES[0]],
      allowlist: [],
    });
    expect(decision.access).toBe("non-production-write");
  });

  it("keeps the production allowlist free of blocked filenames", () => {
    const allowlist = readProductionMigrationAllowlist(ROOT);
    for (const file of BLOCKED_FILES) {
      expect(allowlist).not.toContain(file);
    }
    expect(
      resolveSqlTarget(
        {
          ISSM_SQL_PROJECT_REF: QA_PROJECT_REF,
          ISSM_SQL_PROJECT_CONFIRMATION: QA_PROJECT_REF,
        },
        { mode: "list", root: ROOT },
      ).access,
    ).toBe("read");
  });
});
