/**
 * One-off migration: encrypt legacy plaintext Admissions integration secrets
 * (admission_integration_secrets.secret_payload) with AES-256-GCM.
 *
 * Usage (operator, never in CI):
 *   node scripts/admissions-encrypt-integration-secrets.mjs                                 # dry run (default)
 *   node scripts/admissions-encrypt-integration-secrets.mjs --apply --confirm-project=<ref> # write envelopes
 *
 * --apply requires --confirm-project to equal the Supabase project ref in
 * NEXT_PUBLIC_SUPABASE_URL, so a write can never hit an unintended project.
 * Before any row is read, an encrypt → decrypt round trip (and an AAD
 * mismatch rejection) must succeed with the configured key.
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and
 * ADMISSIONS_SECRETS_ENCRYPTION_KEY from the environment or .env.local.
 * Envelope format must match src/lib/admissions/secret-encryption.ts.
 *
 * Safety: prints only row ids and counts, never secret names or values.
 * Each row is verified by decrypting the new envelope before the update, and
 * the update is conditional on the exact updated_at that was read, so a
 * concurrent save is never overwritten and a failure leaves the original row.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const apply = process.argv.includes("--apply");

function loadEnv() {
  const env = { ...process.env };
  const file = path.resolve(".env.local");
  if (!existsSync(file)) return env;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const name = line.slice(0, i).trim();
    if (env[name]) continue;
    env[name] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return env;
}

const env = loadEnv();
const url = env.NEXT_PUBLIC_SUPABASE_URL || "";
const serviceKey = env.SUPABASE_SECRET_KEY || "";
const rawKey = (env.ADMISSIONS_SECRETS_ENCRYPTION_KEY || "").trim();
const key = rawKey ? Buffer.from(rawKey, "base64") : null;

if (!url.startsWith("https://") || !serviceKey) {
  console.log("status=BLOCKED reason=SUPABASE_NOT_CONFIGURED");
  process.exit(1);
}

const projectRef = (() => {
  try {
    return new URL(url).hostname.split(".")[0] ?? "";
  } catch {
    return "";
  }
})();
const confirmArg = process.argv.find((arg) => arg.startsWith("--confirm-project="));
const confirmedRef = confirmArg ? confirmArg.slice("--confirm-project=".length) : "";
if (apply && (!projectRef || confirmedRef !== projectRef)) {
  console.log(`status=BLOCKED reason=APPLY_REQUIRES_CONFIRM_PROJECT project=${projectRef || "UNKNOWN"}`);
  process.exit(1);
}
if (!key || key.length !== 32) {
  console.log("status=BLOCKED reason=ADMISSIONS_SECRETS_ENCRYPTION_KEY_MISSING_OR_INVALID");
  process.exit(1);
}

const kid = createHash("sha256").update(key).digest("hex").slice(0, 12);
const aadFor = (institutionId, integrationId) =>
  `admissions-integration-secrets:${institutionId}:${integrationId}`;

function isEnvelope(value) {
  return (
    value &&
    typeof value === "object" &&
    value.__issm_enc === "v1" &&
    typeof value.iv === "string" &&
    typeof value.tag === "string" &&
    typeof value.ct === "string"
  );
}

function plaintextStrings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out = {};
  for (const [k, v] of Object.entries(value)) if (typeof v === "string") out[k] = v;
  return out;
}

function encrypt(payload, aad) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return {
    __issm_enc: "v1",
    kid,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
}

function decrypt(envelope, aad) {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  return JSON.parse(
    Buffer.concat([decipher.update(Buffer.from(envelope.ct, "base64")), decipher.final()]).toString("utf8"),
  );
}

function samePayload(a, b) {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
}

function selfTestPasses() {
  try {
    const probe = { probe: randomBytes(8).toString("hex") };
    const aad = aadFor("self-test", "self-test");
    if (!samePayload(decrypt(encrypt(probe, aad), aad), probe)) return false;
    try {
      decrypt(encrypt(probe, aad), aadFor("self-test", "other-integration"));
      return false;
    } catch {
      return true;
    }
  } catch {
    return false;
  }
}

if (!selfTestPasses()) {
  console.log("status=BLOCKED reason=ENCRYPTION_SELF_TEST_FAILED");
  process.exit(1);
}

assertIsolatedDevDatabaseWrite({
  verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
  targets: [url, env.SUPABASE_DB_URL].filter((value) => typeof value === "string" && value.trim() !== ""),
});

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: rows, error } = await admin
  .from("admission_integration_secrets")
  .select("integration_id, institution_id, secret_payload, updated_at");
if (error) {
  console.log(`status=FAILED reason=SELECT_ERROR code=${error.code ?? "UNKNOWN"}`);
  process.exit(1);
}

const counts = {
  rowsDetected: rows.length,
  alreadyEncrypted: 0,
  eligible: 0,
  wouldMigrate: 0,
  migrated: 0,
  empty: 0,
  skipped: 0,
  errors: 0,
};
for (const row of rows) {
  const aad = aadFor(row.institution_id, row.integration_id);
  if (isEnvelope(row.secret_payload)) {
    counts.alreadyEncrypted += 1;
    try {
      decrypt(row.secret_payload, aad);
    } catch {
      counts.errors += 1;
      console.log(`integration=${row.integration_id} status=ENCRYPTED_UNREADABLE_WITH_CURRENT_KEY`);
    }
    continue;
  }
  const plain = plaintextStrings(row.secret_payload);
  if (!plain || Object.keys(plain).length === 0) {
    counts.empty += 1;
    continue;
  }
  counts.eligible += 1;
  if (!apply) {
    counts.wouldMigrate += 1;
    console.log(`integration=${row.integration_id} status=WOULD_ENCRYPT`);
    continue;
  }
  const envelope = encrypt(plain, aad);
  if (!samePayload(decrypt(envelope, aad), plain)) {
    counts.errors += 1;
    console.log(`integration=${row.integration_id} status=VERIFY_FAILED`);
    continue;
  }
  let query = admin
    .from("admission_integration_secrets")
    .update({ secret_payload: envelope })
    .eq("integration_id", row.integration_id)
    .eq("institution_id", row.institution_id);
  query = row.updated_at === null ? query.is("updated_at", null) : query.eq("updated_at", row.updated_at);
  const { data: updated, error: updateError } = await query.select("integration_id");
  if (updateError) {
    counts.errors += 1;
    console.log(`integration=${row.integration_id} status=UPDATE_FAILED code=${updateError.code ?? "UNKNOWN"}`);
  } else if (!updated || updated.length === 0) {
    counts.skipped += 1;
    console.log(`integration=${row.integration_id} status=SKIPPED_CONCURRENT_CHANGE`);
  } else {
    counts.migrated += 1;
    console.log(`integration=${row.integration_id} status=ENCRYPTED`);
  }
}

console.log(
  `mode=${apply ? "APPLY" : "DRY_RUN"} ` +
    Object.entries(counts)
      .map(([k, v]) => `${k}=${v}`)
      .join(" "),
);
process.exit(counts.errors > 0 ? 2 : 0);
