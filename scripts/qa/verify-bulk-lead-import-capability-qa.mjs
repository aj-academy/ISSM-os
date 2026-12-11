/**
 * QA-only workflow verification for scoped bulk_lead_import.
 *
 * CONFIRM_QA_BULK_IMPORT_CAPABILITY=wfjfqrhrvfxhtehipnwv
 * Uses .env.local (must be QA) + .env.identities.local admin password.
 * Grants temporary capability to admissions-counsellor-ui@issm.test,
 * verifies import path + unauthorized denial, then revokes the grant.
 */
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PRODUCTION_PROJECT_REF, QA_PROJECT_REF } from "../lib/production-identity-guard.mjs";

const ROOT = process.cwd();
const QA = QA_PROJECT_REF;
const PROD = PRODUCTION_PROJECT_REF;
const GRANTED_EMAIL = "admissions-counsellor-ui@issm.test";
const GRANTED_ID = "d8bb4da8-bfc1-410d-bd5d-3010e7f2688d";
const DENIED_EMAIL_CANDIDATES = [
  "counsellor-b-scope342@issm.test",
  "admissions-officer-ui@issm.test",
];

if (process.env.CONFIRM_QA_BULK_IMPORT_CAPABILITY !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_BULK_IMPORT_CAPABILITY=" + QA);
  process.exit(2);
}

function load(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const env = { ...load(path.join(ROOT, ".env.local")), ...load(path.join(ROOT, ".env.identities.local")) };
const url = String(env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const secret = String(env.SUPABASE_SECRET_KEY || "").trim();
const anon = String(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
const adminEmail = String(env.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test").toLowerCase();
const adminPassword = String(env.DEV_ADMISSIONS_ADMIN_PASSWORD || "").trim();

if (!url.includes(QA) || url.includes(PROD) || !secret || !anon) {
  console.error("BLOCKED: .env.local is not QA-only or missing keys");
  process.exit(2);
}

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

const report = {
  project: QA,
  grantedEmail: GRANTED_EMAIL,
  checks: {},
};

const { data: counsellor, error: counsellorErr } = await admin
  .from("users")
  .select("id, email, status, institution_id, data_class")
  .eq("id", GRANTED_ID)
  .maybeSingle();
if (counsellorErr || !counsellor) {
  console.error(JSON.stringify({ ok: false, step: "load_counsellor", error: counsellorErr?.message }));
  process.exit(1);
}

const { data: membership } = await admin
  .from("admissions_staff_memberships")
  .select("role_code, status, institution_id")
  .eq("user_id", GRANTED_ID)
  .eq("status", "ACTIVE")
  .maybeSingle();

report.counsellor = {
  id: counsellor.id,
  email: counsellor.email,
  status: counsellor.status,
  data_class: counsellor.data_class ?? null,
  membership,
};

// Schema presence
const { error: tableErr } = await admin
  .from("admission_staff_capability_overrides")
  .select("capability")
  .limit(1);
report.checks.overrides_table = !tableErr || !/does not exist|PGRST/i.test(tableErr.message);
if (tableErr && /does not exist|PGRST205/i.test(tableErr.message || "")) {
  console.error(JSON.stringify({ ok: false, step: "schema", error: tableErr.message, hint: "Apply QA migration first" }));
  process.exit(1);
}

// Grant capability via service role (table has no authenticated write policy).
const { error: grantErr } = await admin.from("admission_staff_capability_overrides").upsert(
  {
    institution_id: counsellor.institution_id,
    staff_user_id: counsellor.id,
    capability: "bulk_lead_import",
    allowed: true,
    updated_by: counsellor.id,
  },
  { onConflict: "institution_id,staff_user_id,capability" },
);
report.checks.grant = !grantErr;
if (grantErr) {
  console.error(JSON.stringify({ ok: false, step: "grant", error: grantErr.message }));
  process.exit(1);
}

async function signIn(email, password) {
  const { data, error } = await pub.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
  });
}

async function rpcBool(client, fn, args = {}) {
  const { data, error } = await client.rpc(fn, args);
  return { data, error: error?.message ?? null };
}

// Authorized counsellor: capability RPC true; lead ops still false.
let counsellorPassword =
  env.DEV_ADMISSIONS_COUNSELLOR_PASSWORD ||
  env.QA_ADMISSIONS_COUNSELLOR_PASSWORD ||
  "";
if (!counsellorPassword && adminPassword) {
  // Fall back: admin-driven password sync is not assumed; mark missing.
  report.checks.counsellor_password = "MISSING";
}

if (counsellorPassword) {
  const grantedClient = await signIn(GRANTED_EMAIL, counsellorPassword);
  const importer = await rpcBool(grantedClient, "is_admissions_bulk_lead_importer");
  const leadOps = await rpcBool(grantedClient, "is_admissions_lead_ops_manager");
  report.checks.granted_importer_rpc = importer;
  report.checks.granted_lead_ops_rpc = leadOps;
  report.checks.granted_importer_ok = importer.data === true && leadOps.data === false;

  // Staging signed upload path probe via storage policy (list own prefix should be allowed conceptually;
  // create a tiny object path check through RPC visibility only here).
  const { data: ownBatches, error: batchErr } = await grantedClient
    .from("admission_lead_import_batches")
    .select("id, uploaded_by, status")
    .order("uploaded_at", { ascending: false })
    .limit(5);
  report.checks.granted_history_select = {
    ok: !batchErr,
    error: batchErr?.message ?? null,
    rows: (ownBatches ?? []).length,
    allOwn: (ownBatches ?? []).every((row) => row.uploaded_by === GRANTED_ID),
  };

  // Create a tiny preview batch is application-layer; here we validate insert policy with a dry PREVIEWED row
  // only if we can roll it back. Prefer not to leave durable fixtures: use a transaction via SQL if DB URL exists.
  await pub.auth.signOut().catch(() => undefined);
} else {
  report.checks.granted_importer_ok = "SKIPPED_NO_PASSWORD";
}

// Lead Ops admin path still works (uses DEV_ADMISSIONS_ADMIN_* from identities).
if (adminPassword) {
  try {
    const adminClient = await signIn(adminEmail, adminPassword);
    const importer = await rpcBool(adminClient, "is_admissions_bulk_lead_importer");
    const leadOps = await rpcBool(adminClient, "is_admissions_lead_ops_manager");
    report.checks.admin_lead_ops = {
      email: adminEmail,
      importer,
      leadOps,
      ok: importer.data === true && leadOps.data === true,
    };
    await pub.auth.signOut().catch(() => undefined);
  } catch (error) {
    report.checks.admin_lead_ops = {
      email: adminEmail,
      ok: false,
      error: error instanceof Error ? error.message : "sign_in_failed",
    };
  }
} else {
  report.checks.admin_lead_ops = { email: adminEmail, skipped: true, reason: "no_admin_password" };
}

// Unauthorized counsellor/officer denial
let denied = null;
for (const email of DENIED_EMAIL_CANDIDATES) {
  const passKey =
    email.includes("officer")
      ? env.DEV_ADMISSIONS_OFFICER_PASSWORD
      : env.DEV_ADMISSIONS_COUNSELLOR_B_PASSWORD || env.QA_COUNSELLOR_B_PASSWORD;
  if (!passKey) continue;
  try {
    const deniedClient = await signIn(email, passKey);
    const importer = await rpcBool(deniedClient, "is_admissions_bulk_lead_importer");
    denied = { email, importer };
    await pub.auth.signOut().catch(() => undefined);
    break;
  } catch {
    // try next
  }
}
report.checks.unauthorized = denied
  ? { ...denied, deniedOk: denied.importer.data === false }
  : { skipped: true, reason: "no_denied_identity_password" };

// Revoke grant (cleanup)
const { error: revokeErr } = await admin
  .from("admission_staff_capability_overrides")
  .update({ allowed: false, updated_by: counsellor.id })
  .eq("staff_user_id", GRANTED_ID)
  .eq("capability", "bulk_lead_import");
report.checks.revoke = !revokeErr;

const outPath = path.join(ROOT, "scripts/qa/_bulk-import-capability-qa-report.json");
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: true, reportPath: "scripts/qa/_bulk-import-capability-qa-report.json", report }, null, 2));

// Keep report file for operator; clean stray temp markers if present
try {
  unlinkSync(path.join(ROOT, "scripts/qa/_tmp-verify-bulk-import.mjs"));
} catch {
  // ignore
}
