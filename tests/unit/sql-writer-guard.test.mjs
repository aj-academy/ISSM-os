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
  resolveSqlTarget,
} from "../../scripts/lib/sql-writer-guard.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATION = readdirSync(path.join(ROOT, "supabase/migrations")).find((name) => name.endsWith(".sql"));
const PRODUCTION_URL = "https://" + PRODUCTION_PROJECT_REF + ".supabase.co";
const QA_URL = "https://" + QA_PROJECT_REF + ".supabase.co";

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
  DEV_ACADEMICS_STUDENT_EMAIL: "",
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

function assertRefused(result, pattern) {
  const output = outputOf(result);
  assert.notEqual(result.status, 0, output);
  assert.match(output, pattern);
  assert.doesNotMatch(output, /NETWORK_FORBIDDEN/);
  assert.doesNotMatch(output, /sbp_|sb_secret_|eyJ/);
  return output;
}

function confirmed(ref, extra = {}) {
  return {
    ISSM_SQL_PROJECT_REF: ref,
    ISSM_SQL_PROJECT_CONFIRMATION: ref,
    ...extra,
  };
}

test("a migration file exists for the offline writer checks", () => {
  assert.equal(typeof MIGRATION, "string");
});

test("production apply-one is refused without approval and does not open the network", () => {
  assertRefused(
    run("scripts/apply-migration-file.mjs", confirmed(PRODUCTION_PROJECT_REF), ["supabase/migrations/" + MIGRATION]),
    /refused: production migration approval missing/,
  );
  assertRefused(
    run(
      "scripts/apply-remote-migrations.mjs",
      confirmed(PRODUCTION_PROJECT_REF),
      ["apply-one", MIGRATION],
    ),
    /refused: production migration approval missing/,
  );
});

test("production approval without an allowlist entry is refused offline", () => {
  assertRefused(
    run(
      "scripts/apply-migration-file.mjs",
      confirmed(PRODUCTION_PROJECT_REF, { CONFIRM_PRODUCTION_MIGRATION: PRODUCTION_PROJECT_REF }),
      ["supabase/migrations/" + MIGRATION],
    ),
    /refused: production migration is not on the reviewed allowlist/,
  );
});

test("QA apply-one passes the guard and is stopped before a real request", () => {
  const result = run(
    "scripts/apply-migration-file.mjs",
    confirmed(QA_PROJECT_REF, { SUPABASE_ACCESS_TOKEN: "sbp_offline_test_token" }),
    ["supabase/migrations/" + MIGRATION],
  );
  const output = outputOf(result);
  assert.equal(result.status, 97, output);
  assert.match(output, /NETWORK_FORBIDDEN/);
  assert.doesNotMatch(output, /sbp_offline_test_token/);
});

test("a mismatched confirmation is refused before any database call", () => {
  assertRefused(
    run(
      "scripts/apply-remote-migrations.mjs",
      {
        ISSM_SQL_PROJECT_REF: QA_PROJECT_REF,
        ISSM_SQL_PROJECT_CONFIRMATION: PRODUCTION_PROJECT_REF,
      },
      ["list"],
    ),
    /refused: project confirmation must exactly match the target project ref/,
  );
});

test("missing project ref is refused before any database call", () => {
  assertRefused(
    run("scripts/apply-remote-migrations.mjs", {}, ["list"]),
    /refused: explicit Supabase project ref is required before any database call/,
  );
});

test("bulk apply is refused for QA and for production", () => {
  assertRefused(
    run("scripts/apply-remote-migrations.mjs", confirmed(QA_PROJECT_REF), ["apply"]),
    /refused: pending migrations are not applied automatically/,
  );
  assertRefused(
    run("scripts/apply-remote-migrations.mjs", confirmed(PRODUCTION_PROJECT_REF), ["apply"]),
    /refused: pending migrations are not applied automatically/,
  );
});

test("bypass flags and contradictory aliases are refused", () => {
  for (const flag of ["ALLOW_PRODUCTION", "SKIP_SQL_GUARD", "FORCE_PRODUCTION", "CONFIRM_PRODUCTION"]) {
    assertRefused(
      run("scripts/apply-remote-migrations.mjs", confirmed(QA_PROJECT_REF, { [flag]: "1" }), ["list"]),
      /refused: SQL writer bypass flags are not accepted/,
    );
  }
  assertRefused(
    run(
      "scripts/apply-migration-file.mjs",
      confirmed(QA_PROJECT_REF, { DATABASE_URL: "postgresql://db." + PRODUCTION_PROJECT_REF + ".supabase.co/postgres" }),
      ["supabase/migrations/" + MIGRATION],
    ),
    /refused: project alias does not match the confirmed project ref/,
  );
  assert.throws(
    () =>
      resolveSqlTarget(
        {
          ISSM_SQL_PROJECT_REF: QA_PROJECT_REF,
          ISSM_SQL_PROJECT_CONFIRMATION: QA_PROJECT_REF,
          SUPABASE_URL: PRODUCTION_URL,
        },
        { mode: "list", root: ROOT },
      ),
    /refused: project alias does not match the confirmed project ref/,
  );
});

test("demo scope cannot target production and QA demo is stopped at the network boundary", () => {
  assertRefused(
    run("scripts/_e4-demo-scope.mjs", confirmed(PRODUCTION_PROJECT_REF, { NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })),
    /refused: demo scope writes cannot target production project/,
  );
  const result = run(
    "scripts/_e4-demo-scope.mjs",
    confirmed(QA_PROJECT_REF, {
      NEXT_PUBLIC_SUPABASE_URL: QA_URL,
      SUPABASE_ACCESS_TOKEN: "sbp_offline_test_token",
      DEV_ACADEMICS_STUDENT_EMAIL: "qa-student@example.test",
    }),
  );
  const output = outputOf(result);
  assert.equal(result.status, 97, output);
  assert.match(output, /NETWORK_FORBIDDEN/);
  assert.doesNotMatch(output, /sbp_offline_test_token/);
});

test("read-only production diagnostics stay available after exact confirmation", () => {
  const decision = evaluateSqlOperation({
    projectRef: PRODUCTION_PROJECT_REF,
    confirmation: PRODUCTION_PROJECT_REF,
    mode: "list",
    allowlist: [],
  });
  assert.equal(decision.access, "read");
  const result = run(
    "scripts/apply-remote-migrations.mjs",
    confirmed(PRODUCTION_PROJECT_REF, { SUPABASE_ACCESS_TOKEN: "sbp_offline_test_token" }),
    ["list"],
  );
  const output = outputOf(result);
  assert.equal(result.status, 97, output);
  assert.match(output, /NETWORK_FORBIDDEN/);
});

test("QA operations do not load credentials from a production-linked .env.local", () => {
  assertRefused(
    run(
      "scripts/apply-migration-file.mjs",
      confirmed(QA_PROJECT_REF, { ISSM_SKIP_QA_ENV_FILE: "1" }),
      ["supabase/migrations/" + MIGRATION],
    ),
    /SUPABASE_ACCESS_TOKEN missing/,
  );
  assertRefused(
    run(
      "scripts/apply-remote-migrations.mjs",
      confirmed(QA_PROJECT_REF, { ISSM_SKIP_QA_ENV_FILE: "1" }),
      ["list"],
    ),
    /status=MISSING_PAT/,
  );
});

test("CONFIRM_PRODUCTION_MIGRATION does not authorize a different project", () => {
  const decision = evaluateSqlOperation({
    projectRef: QA_PROJECT_REF,
    confirmation: QA_PROJECT_REF,
    mode: "apply-one",
    migrationNames: ["reviewed.sql"],
    productionApproval: PRODUCTION_PROJECT_REF,
    allowlist: ["reviewed.sql"],
  });
  assert.equal(decision.access, "non-production-write");
});
