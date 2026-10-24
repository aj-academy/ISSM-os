import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  PASSWORD_ROTATION_CONFIRMATION,
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  assertNoSilentPasswordReplacement,
  assertQaScriptDoesNotReadProductionCredentials,
  evaluateProductionAccountRecovery,
  refuseProductionIdentityWrite,
} from "../../scripts/lib/production-identity-guard.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PRODUCTION_URL = "https://" + PRODUCTION_PROJECT_REF + ".supabase.co";
const QA_URL = "https://" + QA_PROJECT_REF + ".supabase.co";

const WRITERS = [
  "scripts/provision-dev-identities.mjs",
  "scripts/provision-must-campus-qa.mjs",
  "scripts/provision-admissions-uat-identities.mjs",
  "scripts/repair-dev-auth-identity.mjs",
  "scripts/reset-compromised-dev-identities.mjs",
  "scripts/seed-placement-demo-data.mjs",
  "scripts/seed-admissions-uat-data.mjs",
  "scripts/seed-academics-client-review-demo.mjs",
  "scripts/academics-final-closure-seed-demo.mjs",
];

const NPM_ALIASES = {
  "identities:dry-run": "scripts/reset-compromised-dev-identities.mjs",
  "identities:reset": "scripts/reset-compromised-dev-identities.mjs",
  "identities:provision": "scripts/provision-dev-identities.mjs",
  "identities:provision-must": "scripts/provision-must-campus-qa.mjs",
  "provision:dev": "scripts/provision-dev-identities.mjs",
  "placements:demo-seed": "scripts/seed-placement-demo-data.mjs",
  "admissions:provision-uat": "scripts/provision-admissions-uat-identities.mjs",
  "admissions:seed-uat": "scripts/seed-admissions-uat-data.mjs",
  "auth:repair-dev-identity": "scripts/repair-dev-auth-identity.mjs",
};

function runNode(script, env, args = []) {
  return spawnSync(process.execPath, ["--import", "./tests/helpers/forbid-network.mjs", script, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
  });
}

function assertRefusedOffline(result) {
  const output = `${result.stdout}\n${result.stderr}`;
  assert.notEqual(result.status, 0, output);
  assert.match(output, /refused: production identity write is blocked/);
  assert.doesNotMatch(output, /NETWORK_FORBIDDEN/);
  assert.doesNotMatch(output, /sb_secret_|sbp_|eyJ/);
  return output;
}

test("production and QA project ids are distinct", () => {
  assert.notEqual(PRODUCTION_PROJECT_REF, QA_PROJECT_REF);
  assert.equal(PRODUCTION_PROJECT_REF, "ulfpefapjpglqrqbmgxp");
  assert.equal(QA_PROJECT_REF, "wfjfqrhrvfxhtehipnwv");
});

test("production project ref is refused with no override", () => {
  assert.throws(
    () => refuseProductionIdentityWrite({ projectRef: PRODUCTION_PROJECT_REF, targets: [QA_URL] }),
    /refused: production identity write is blocked/,
  );
  assert.throws(
    () => refuseProductionIdentityWrite({ projectRef: QA_PROJECT_REF, targets: [PRODUCTION_URL] }),
    /refused: production identity write is blocked/,
  );
  assert.doesNotThrow(() =>
    refuseProductionIdentityWrite({ projectRef: QA_PROJECT_REF, targets: [QA_URL] }),
  );
});

test("QA scripts cannot read production credential files", () => {
  assert.throws(
    () => assertQaScriptDoesNotReadProductionCredentials(["E:/somewhere/.env.local"]),
    /cannot read production credential file \.env\.local/,
  );
  assert.throws(
    () => assertQaScriptDoesNotReadProductionCredentials([".env.identities.local"]),
    /cannot read production credential file \.env\.identities\.local/,
  );
  assert.throws(
    () => assertQaScriptDoesNotReadProductionCredentials([".env.production.local"]),
    /cannot read production credential file \.env\.production\.local/,
  );
  assert.doesNotThrow(() =>
    assertQaScriptDoesNotReadProductionCredentials([".env.storage-qa.local", ".env.qa-identities.local"]),
  );
});

test("existing demo passwords are not silently replaced", () => {
  assert.throws(
    () =>
      assertNoSilentPasswordReplacement({
        existingPasswordKeys: ["DEV_ACADEMICS_ADMIN_PASSWORD"],
        rotationConfirmation: "",
      }),
    /existing demo passwords would be replaced/,
  );
  assert.throws(
    () =>
      assertNoSilentPasswordReplacement({
        existingPasswordKeys: ["DEV_ACADEMICS_ADMIN_PASSWORD"],
        rotationConfirmation: "yes",
      }),
    /existing demo passwords would be replaced/,
  );
  assert.doesNotThrow(() =>
    assertNoSilentPasswordReplacement({
      existingPasswordKeys: ["DEV_ACADEMICS_ADMIN_PASSWORD"],
      rotationConfirmation: PASSWORD_ROTATION_CONFIRMATION,
    }),
  );
  assert.doesNotThrow(() => assertNoSilentPasswordReplacement({ existingPasswordKeys: [] }));
});

test("production recovery accepts only the exact synthetic allowlist", () => {
  const email = "academics-admin-ui@issm.test";
  assert.throws(
    () => evaluateProductionAccountRecovery({ confirmation: "", allowlist: [email], requested: [email] }),
    /exact project confirmation/,
  );
  assert.throws(
    () => evaluateProductionAccountRecovery({ confirmation: QA_PROJECT_REF, allowlist: [email], requested: [email] }),
    /exact project confirmation/,
  );
  assert.throws(
    () =>
      evaluateProductionAccountRecovery({
        confirmation: PRODUCTION_PROJECT_REF,
        allowlist: [email],
        requested: ["admissions-admin-ui@issm.test"],
      }),
    /not on the allowlist/,
  );
  assert.throws(
    () =>
      evaluateProductionAccountRecovery({
        confirmation: PRODUCTION_PROJECT_REF,
        allowlist: [email, email],
        requested: [email, email],
      }),
    /duplicates/,
  );
  assert.throws(
    () =>
      evaluateProductionAccountRecovery({
        confirmation: PRODUCTION_PROJECT_REF,
        allowlist: [email, "admissions-admin-ui@issm.test"],
        requested: [email],
      }),
    /does not match the allowlist/,
  );
  assert.throws(
    () =>
      evaluateProductionAccountRecovery({
        confirmation: PRODUCTION_PROJECT_REF,
        allowlist: ["dean@issm.in"],
        requested: ["dean@issm.in"],
      }),
    /synthetic @issm\.test/,
  );
  assert.deepEqual(
    evaluateProductionAccountRecovery({
      confirmation: PRODUCTION_PROJECT_REF,
      allowlist: [email],
      requested: [email],
    }),
    [email],
  );
});

test("production recovery does not contact Auth without an exact authorized list", () => {
  const result = runNode("scripts/recover-production-demo-accounts.mjs", {
    CONFIRM_PRODUCTION_ACCOUNT_RECOVERY: PRODUCTION_PROJECT_REF,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /exact account allowlist/);
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /NETWORK_FORBIDDEN/);
});

test("production recovery execute stays offline and cannot add an account", () => {
  const email = "academics-admin-ui@issm.test";
  const missing = runNode(
    "scripts/recover-production-demo-accounts.mjs",
    { CONFIRM_PRODUCTION_ACCOUNT_RECOVERY: PRODUCTION_PROJECT_REF, SUPABASE_SECRET_KEY: "test-only-not-a-secret" },
    ["--allow", email, "--account", "admissions-admin-ui@issm.test", "--execute"],
  );
  assert.notEqual(missing.status, 0);
  assert.match(`${missing.stdout}\n${missing.stderr}`, /not on the allowlist/);
  assert.doesNotMatch(`${missing.stdout}\n${missing.stderr}`, /NETWORK_FORBIDDEN|test-only-not-a-secret/);

  const authorized = runNode(
    "scripts/recover-production-demo-accounts.mjs",
    { CONFIRM_PRODUCTION_ACCOUNT_RECOVERY: PRODUCTION_PROJECT_REF },
    ["--allow", email, "--account", email, "--execute"],
  );
  assert.notEqual(authorized.status, 0);
  assert.match(authorized.stderr, /--execute is not wired to Auth/);
  assert.doesNotMatch(`${authorized.stdout}\n${authorized.stderr}`, /NETWORK_FORBIDDEN/);
});

test("missing academics demo configuration fails closed before network", () => {
  const result = runNode("scripts/seed-academics-client-review-demo.mjs", {
    NEXT_PUBLIC_SUPABASE_URL: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    SUPABASE_SECRET_KEY: "",
  });
  const output = `${result.stdout}\n${result.stderr}`;
  assert.notEqual(result.status, 0, output);
  assert.match(output, /Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(output, /NETWORK_FORBIDDEN/);
});

test("QA academics demo target is not mistaken for production", () => {
  const result = runNode("scripts/seed-academics-client-review-demo.mjs", {
    NEXT_PUBLIC_SUPABASE_URL: QA_URL,
    SUPABASE_SERVICE_ROLE_KEY: "test-only-not-a-secret",
    SUPABASE_SECRET_KEY: "test-only-not-a-secret",
  });
  const output = `${result.stdout}\n${result.stderr}`;
  assert.notEqual(result.status, 0, output);
  assert.doesNotMatch(output, /production identity write is blocked/);
  assert.doesNotMatch(output, /test-only-not-a-secret/);
});

test("hardcoded writers still refuse when the URL is the QA project", () => {
  const result = runNode("scripts/provision-dev-identities.mjs", {
    NEXT_PUBLIC_SUPABASE_URL: QA_URL,
    SUPABASE_SECRET_KEY: "test-only-not-a-secret",
    SUPABASE_SERVICE_ROLE_KEY: "test-only-not-a-secret",
    SUPABASE_ACCESS_TOKEN: "test-only-not-a-secret",
    ISSM_ALLOW_DEV_PROVISION: "1",
  });
  assertRefusedOffline(result);
});

test("npm aliases invoke the guarded entrypoints and have no bypass flag", () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  for (const [name, script] of Object.entries(NPM_ALIASES)) {
    assert.match(pkg.scripts[name], new RegExp(script.replaceAll("/", "\\/")));
    const source = readFileSync(path.join(ROOT, script), "utf8");
    assert.match(source, /refuseProductionIdentityWrite/);
    assert.doesNotMatch(source, /ISSM_ALLOW_DEV_PROVISION === "1"/);
  }
});

for (const script of WRITERS) {
  test(script + " refuses production before any network call", () => {
    const result = runNode(script, {
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      SUPABASE_SECRET_KEY: "test-only-not-a-secret",
      SUPABASE_SERVICE_ROLE_KEY: "test-only-not-a-secret",
      SUPABASE_ACCESS_TOKEN: "test-only-not-a-secret",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-only-not-a-secret",
      ISSM_ALLOW_DEV_PROVISION: "1",
      CONFIRM_DEV_IDENTITY_RESET: "true",
      DRY_RUN: "0",
    });
    assertRefusedOffline(result);
  });
}
