/**
 * Gate 5 — QA Officer role correction PLANNER / executor (default: dry-run).
 *
 * APPROVAL REQUIRED before execute / rollback.
 *
 * Intended correction:
 *   admissions_staff_memberships.id = 7d704052-f6b8-479c-8985-35a7b63bede7
 *   user_id = df024234-4bb1-4791-b651-06e02b696a0c  (QA_ADMISSIONS_OFFICER)
 *   role_code: ADMISSIONS_ADMIN → COUNSELLOR
 *
 * There is no ADMISSIONS_OFFICER enum value. COUNSELLOR is the supported
 * narrow CRM writer role (no lead-ops / selection). Uses existing RPC
 * update_admissions_staff_membership_role via GSA session
 * (SQL requires is_admissions_super_admin / is_admissions_module_admin).
 *
 * Usage:
 *   node scripts/qa/gate5-officer-role-correction.plan.mjs
 *   CONFIRM_QA_OFFICER_ROLE_FIX=YES node --use-system-ca scripts/qa/gate5-officer-role-correction.plan.mjs --execute
 *   CONFIRM_QA_OFFICER_ROLE_ROLLBACK=YES node --use-system-ca scripts/qa/gate5-officer-role-correction.plan.mjs --rollback
 *
 * Target project: wfjfqrhrvfxhtehipnwv only. Production refused.
 * Does not create users, change emails/passwords, or touch Manager/Admin memberships.
 * Does not print credential values.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const TARGET = {
  membershipId: "7d704052-f6b8-479c-8985-35a7b63bede7",
  userId: "df024234-4bb1-4791-b651-06e02b696a0c",
  institutionId: "6131c818-b55b-4ca1-9c48-0d885c32bc8d",
  fromRole: "ADMISSIONS_ADMIN",
  toRole: "COUNSELLOR",
};

function load(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return env;
}

const execute = process.argv.includes("--execute");
const rollback = process.argv.includes("--rollback");
if (execute && rollback) {
  console.error("REFUSED: pass only one of --execute or --rollback");
  process.exit(1);
}
// Never mutate from CI/CD or the production Next.js runtime.
if (
  (execute || rollback) &&
  (process.env.CI === "true" ||
    process.env.GITHUB_ACTIONS === "true" ||
    process.env.VERCEL === "1" ||
    process.env.NEXT_RUNTIME)
) {
  console.error("REFUSED: mutating modes blocked in CI/Vercel/Next runtime");
  process.exit(1);
}

const local = load(path.join(ROOT, ".env.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED_ENV");
  process.exit(1);
}

const desiredRole = rollback ? TARGET.fromRole : TARGET.toRole;
const expectedBefore = rollback ? TARGET.toRole : TARGET.fromRole;

const plan = {
  mode: rollback ? "ROLLBACK" : execute ? "EXECUTE" : "DRY_RUN",
  qa_project: QA,
  production_refused: PROD,
  target: TARGET,
  rpc: "update_admissions_staff_membership_role",
  rpc_args: { p_membership_id: TARGET.membershipId, p_role_code: desiredRole },
  actor: "QA_GSA (is_admissions_super_admin required by RPC)",
  expected_before: expectedBefore,
  expected_after: desiredRole,
  rollback: {
    command:
      "CONFIRM_QA_OFFICER_ROLE_ROLLBACK=YES node --use-system-ca scripts/qa/gate5-officer-role-correction.plan.mjs --rollback",
    rpc: "update_admissions_staff_membership_role",
    args: { p_membership_id: TARGET.membershipId, p_role_code: TARGET.fromRole },
  },
  security_impact:
    "Downgrades QA Officer from lead-ops Admin to Counsellor CRM writer. Admin identity retains ADMISSIONS_ADMIN + MODULE_ADMIN so last-admin guard should allow this.",
  scope_limits: [
    "single membership id only",
    "role_code field only",
    "no email/password/user create",
    "no Manager/Admin membership mutation",
  ],
};

console.log(JSON.stringify(plan, null, 2));

if (!execute && !rollback) {
  console.log("STATUS=DRY_RUN_ONLY");
  process.exit(0);
}

if (execute && process.env.CONFIRM_QA_OFFICER_ROLE_FIX !== "YES") {
  console.error("REFUSED: CONFIRM_QA_OFFICER_ROLE_FIX=YES required for execute");
  process.exit(1);
}
if (rollback && process.env.CONFIRM_QA_OFFICER_ROLE_ROLLBACK !== "YES") {
  console.error("REFUSED: CONFIRM_QA_OFFICER_ROLE_ROLLBACK=YES required for rollback");
  process.exit(1);
}

if (!qa.QA_GSA_EMAIL || !qa.QA_GSA_PASSWORD) {
  console.error("REFUSED: QA_GSA credentials missing from local secrets file");
  process.exit(1);
}

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: auth, error: authErr } = await pub.auth.signInWithPassword({
  email: qa.QA_GSA_EMAIL,
  password: qa.QA_GSA_PASSWORD,
});
if (authErr || !auth.session) {
  console.error("GSA_AUTH_FAIL");
  process.exit(1);
}
const c = createClient(url, anon, {
  global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});

const before = await c
  .from("admissions_staff_memberships")
  .select("id, user_id, role_code, status, institution_id")
  .eq("id", TARGET.membershipId)
  .maybeSingle();
if (before.error || !before.data) {
  console.error("MEMBERSHIP_READ_FAIL");
  await pub.auth.signOut();
  process.exit(1);
}
if (
  before.data.user_id !== TARGET.userId ||
  before.data.institution_id !== TARGET.institutionId ||
  before.data.status !== "ACTIVE"
) {
  console.error("MEMBERSHIP_PRECONDITION_FAIL");
  console.log(JSON.stringify({ before: { id: before.data.id, role_code: before.data.role_code, status: before.data.status } }));
  await pub.auth.signOut();
  process.exit(1);
}

if (before.data.role_code === desiredRole) {
  console.log(JSON.stringify({ STATUS: "ALREADY_AT_TARGET", role_code: before.data.role_code }));
  await pub.auth.signOut();
  process.exit(0);
}

if (before.data.role_code !== expectedBefore) {
  console.error("MEMBERSHIP_UNEXPECTED_ROLE");
  console.log(JSON.stringify({ before_role: before.data.role_code, expected_before: expectedBefore }));
  await pub.auth.signOut();
  process.exit(1);
}

const { data, error } = await c.rpc("update_admissions_staff_membership_role", {
  p_membership_id: TARGET.membershipId,
  p_role_code: desiredRole,
});
if (error) {
  console.error("RPC_FAIL", error.code || error.message);
  await pub.auth.signOut();
  process.exit(1);
}

const after = await c
  .from("admissions_staff_memberships")
  .select("id, user_id, role_code, status, institution_id")
  .eq("id", TARGET.membershipId)
  .maybeSingle();

const ok =
  after.data &&
  after.data.role_code === desiredRole &&
  after.data.user_id === TARGET.userId &&
  after.data.institution_id === TARGET.institutionId;

console.log(
  JSON.stringify({
    STATUS: ok ? (rollback ? "ROLLED_BACK" : "APPLIED") : "POSTCHECK_FAIL",
    result_present: Boolean(data),
    after_role: after.data?.role_code ?? null,
  }),
);
await pub.auth.signOut();
process.exit(ok ? 0 : 1);
