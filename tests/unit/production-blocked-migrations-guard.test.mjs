import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  evaluateSqlOperation,
  readProductionMigrationAllowlist,
  resolveSqlTarget,
} from "../../scripts/lib/sql-writer-guard.mjs";
import {
  PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE,
  PRODUCTION_BLOCKED_MIGRATION_VERSIONS,
  assertProductionBlockedMigrationsRefused,
  findProductionBlockedMigrationVersions,
  migrationVersionFromName,
} from "../../scripts/lib/refuse-production-blocked-migrations.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BLOCKED_FILES = readdirSync(path.join(ROOT, "supabase/migrations"))
  .filter((name) => PRODUCTION_BLOCKED_MIGRATION_VERSIONS.some((version) => name.startsWith(version)))
  .sort();

const CLEARED = {
  ISSM_SQL_PROJECT_REF: "",
  ISSM_SQL_PROJECT_CONFIRMATION: "",
  CONFIRM_PRODUCTION_MIGRATION: "",
  NEXT_PUBLIC_SUPABASE_URL: "",
  SUPABASE_URL: "",
  DATABASE_URL: "",
  ISSM_QA_DATABASE_URL: "",
  ALLOW_PRODUCTION: "",
  ALLOW_PRODUCTION_WRITE: "",
  ISSM_ALLOW_PRODUCTION: "",
  ISSM_ALLOW_DEV_PROVISION: "",
  SKIP_SQL_GUARD: "",
  FORCE_PRODUCTION: "",
  CONFIRM_PRODUCTION: "",
  SUPABASE_ACCESS_TOKEN: "",
};

function run(script, env, args = []) {
  return spawnSync(process.execPath, ["--import", "./tests/helpers/forbid-network.mjs", script, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...CLEARED, ...env },
  });
}

function outputOf(result) {
  return result.stdout + "\n" + result.stderr;
}

test("blocked historical-equivalence versions are present as repository migration files", () => {
  assert.deepEqual(
    BLOCKED_FILES.map((name) => migrationVersionFromName(name)),
    [...PRODUCTION_BLOCKED_MIGRATION_VERSIONS],
  );
  for (const version of PRODUCTION_BLOCKED_MIGRATION_VERSIONS) {
    assert.equal(typeof PRODUCTION_BLOCKED_MIGRATION_EQUIVALENCE[version].priorEffect, "string");
  }
});

test("production is refused when a blocked version is in scope", () => {
  assert.throws(
    () =>
      assertProductionBlockedMigrationsRefused({
        projectRef: PRODUCTION_PROJECT_REF,
        versions: ["20261030170000_placement_opportunity_list_read_only.sql"],
      }),
    /20261030170000/,
  );
  assert.throws(
    () =>
      assertProductionBlockedMigrationsRefused({
        projectRef: PRODUCTION_PROJECT_REF,
        databaseUrl: `postgresql://postgres.${PRODUCTION_PROJECT_REF}@db.example/postgres`,
        versions: ["20261030180000_admissions_intake_service_role_grants.sql"],
      }),
    /20261030180000/,
  );
});

test("DEV and QA may still target blocked versions", () => {
  assert.doesNotThrow(() =>
    assertProductionBlockedMigrationsRefused({
      projectRef: QA_PROJECT_REF,
      versions: BLOCKED_FILES,
    }),
  );
  assert.deepEqual(findProductionBlockedMigrationVersions(BLOCKED_FILES), [
    ...PRODUCTION_BLOCKED_MIGRATION_VERSIONS,
  ]);
});

test("production apply-one refuses blocked versions even with approval and allowlist", () => {
  for (const file of BLOCKED_FILES) {
    assert.throws(
      () =>
        evaluateSqlOperation({
          projectRef: PRODUCTION_PROJECT_REF,
          confirmation: PRODUCTION_PROJECT_REF,
          mode: "apply-one",
          migrationNames: [file],
          productionApproval: PRODUCTION_PROJECT_REF,
          allowlist: [file],
        }),
      /must not execute migration version/,
    );
  }
});

test("QA apply-one for a blocked version still passes the writer guard", () => {
  const decision = evaluateSqlOperation({
    projectRef: QA_PROJECT_REF,
    confirmation: QA_PROJECT_REF,
    mode: "apply-one",
    migrationNames: [BLOCKED_FILES[0]],
    allowlist: [],
  });
  assert.equal(decision.access, "non-production-write");
});

test("QA list mode stays available and production allowlist omits blocked names", () => {
  assert.equal(
    resolveSqlTarget(
      {
        ISSM_SQL_PROJECT_REF: QA_PROJECT_REF,
        ISSM_SQL_PROJECT_CONFIRMATION: QA_PROJECT_REF,
      },
      { mode: "list", root: ROOT },
    ).access,
    "read",
  );
  const allowlist = readProductionMigrationAllowlist(ROOT);
  for (const file of BLOCKED_FILES) {
    assert.equal(allowlist.includes(file), false, file);
  }
});

test("offline apply scripts refuse blocked production apply-one before network", () => {
  for (const file of BLOCKED_FILES) {
    const result = run(
      "scripts/apply-migration-file.mjs",
      {
        ISSM_SQL_PROJECT_REF: PRODUCTION_PROJECT_REF,
        ISSM_SQL_PROJECT_CONFIRMATION: PRODUCTION_PROJECT_REF,
        CONFIRM_PRODUCTION_MIGRATION: PRODUCTION_PROJECT_REF,
      },
      [`supabase/migrations/${file}`],
    );
    const output = outputOf(result);
    assert.notEqual(result.status, 0, output);
    assert.match(output, /must not execute migration version|not on the reviewed allowlist/);
    assert.doesNotMatch(output, /NETWORK_FORBIDDEN/);
  }
});

test("check-production-blocked-migrations refuses production and allows QA", () => {
  const refused = run(
    "scripts/check-production-blocked-migrations.mjs",
    { ISSM_SQL_PROJECT_REF: PRODUCTION_PROJECT_REF },
    BLOCKED_FILES,
  );
  assert.notEqual(refused.status, 0, outputOf(refused));
  assert.match(outputOf(refused), /must not execute migration version/);

  const allowed = run(
    "scripts/check-production-blocked-migrations.mjs",
    { ISSM_SQL_PROJECT_REF: QA_PROJECT_REF },
    BLOCKED_FILES,
  );
  assert.equal(allowed.status, 0, outputOf(allowed));
  assert.match(outputOf(allowed), /production_refused=false/);
});
