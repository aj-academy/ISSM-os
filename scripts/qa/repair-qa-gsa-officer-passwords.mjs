/**
 * Owner-approved QA password recovery for EXACTLY two identities:
 *   QA_GSA, QA_ADMISSIONS_OFFICER
 *
 * Project: wfjfqrhrvfxhtehipnwv only. Production forbidden.
 * Does NOT reset Manager, Admissions Admin, Academics Admin, or any other user.
 * Does NOT change emails, roles, or memberships.
 *
 * Generates strong unique passwords, updates Auth Admin API,
 * writes only those two password keys into gitignored
 * `.env.qa-pr301-logins.local`. Never prints secrets.
 *
 * Usage:
 *   set CONFIRM_QA_PASSWORD_REPAIR=YES
 *   set CONFIRM_QA_GSA_OFFICER_PAIR_ONLY=YES
 *   node --use-system-ca scripts/qa/repair-qa-gsa-officer-passwords.mjs
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "../../package.json"),
);
const { createClient } = require("@supabase/supabase-js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const CREDS_FILE = path.join(ROOT, ".env.qa-pr301-logins.local");
const MAX_UPDATES = 2;

const ALLOWLIST = [
  {
    label: "QA_GSA",
    emailKey: "QA_GSA_EMAIL",
    passKey: "QA_GSA_PASSWORD",
    authUserId: "6d88e4cc-e755-4117-9a03-c30bbe51b9b9",
  },
  {
    label: "QA_ADMISSIONS_OFFICER",
    emailKey: "QA_ADMISSIONS_OFFICER_EMAIL",
    passKey: "QA_ADMISSIONS_OFFICER_PASSWORD",
    authUserId: "df024234-4bb1-4791-b651-06e02b696a0c",
  },
];

const FORBIDDEN = new Set([
  "QA_ADMISSIONS_ADMIN",
  "QA_ACADEMICS_ADMIN",
  "QA_ADMISSIONS_MANAGER",
  "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a",
  "d802b7e3-a63e-480a-b5db-e98765f12b98",
  "ffde43c1-1476-4298-829c-adcb0c2b236a",
]);

function load(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    map[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function fingerprint(value) {
  return createHash("sha256").update(String(value)).digest("hex").slice(0, 12);
}

function strongPassword() {
  return randomBytes(24).toString("base64url");
}

function upsertEnvPassword(file, passKey, password) {
  const raw = existsSync(file) ? readFileSync(file, "utf8") : "";
  const lines = raw.split(/\r?\n/);
  let found = false;
  const next = lines.map((line) => {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) return line;
    const i = t.indexOf("=");
    const key = t.slice(0, i).trim();
    if (key !== passKey) return line;
    found = true;
    return `${passKey}=${password}`;
  });
  if (!found) next.push(`${passKey}=${password}`);
  const body = next.join("\n").replace(/\n*$/, "\n");
  writeFileSync(file, body, { encoding: "utf8", mode: 0o600 });
}

async function membershipSnapshot(adminClient, userId, label) {
  const out = { label, auth_user_id: userId };
  const staff = await adminClient
    .from("admissions_staff_memberships")
    .select("role_code,status,institution_id")
    .eq("user_id", userId)
    .limit(8);
  out.admissions_staff_memberships = staff.error
    ? `ERR:${staff.error.code || staff.error.message}`
    : (staff.data || []).map((row) => ({
        role_code: row.role_code ?? null,
        status: row.status ?? null,
        institution_id: row.institution_id ? String(row.institution_id).slice(0, 8) : null,
      }));

  const roles = await adminClient
    .from("user_roles")
    .select("status, roles(code)")
    .eq("user_id", userId)
    .limit(8);
  out.user_roles = roles.error
    ? `ERR:${roles.error.code || roles.error.message}`
    : (roles.data || []).map((row) => ({
        status: row.status ?? null,
        code: row.roles?.code ?? null,
      }));

  const modules = await adminClient
    .from("user_module_access")
    .select("module,status,institution_id")
    .eq("user_id", userId)
    .limit(8);
  out.user_module_access = modules.error
    ? `ERR:${modules.error.code || modules.error.message}`
    : (modules.data || []).map((row) => ({
        module: row.module ?? null,
        status: row.status ?? null,
        institution_id: row.institution_id ? String(row.institution_id).slice(0, 8) : null,
      }));
  return out;
}

if (process.env.CONFIRM_QA_PASSWORD_REPAIR !== "YES") {
  console.error("REFUSED: set CONFIRM_QA_PASSWORD_REPAIR=YES after explicit owner approval");
  process.exit(1);
}
if (process.env.CONFIRM_QA_GSA_OFFICER_PAIR_ONLY !== "YES") {
  console.error("REFUSED: set CONFIRM_QA_GSA_OFFICER_PAIR_ONLY=YES (GSA+Officer only)");
  process.exit(1);
}
if (ALLOWLIST.length !== MAX_UPDATES) {
  console.error("REFUSED: allowlist size must equal MAX_UPDATES");
  process.exit(1);
}

const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const local = load(path.join(ROOT, ".env.local"));
const creds = load(CREDS_FILE);

if (!existsSync(CREDS_FILE)) {
  console.error("REFUSED: missing approved secret store .env.qa-pr301-logins.local");
  process.exit(1);
}
if (creds.ISSM_QA_PROJECT_REF && creds.ISSM_QA_PROJECT_REF !== QA) {
  console.error("REFUSED: login file project ref mismatch");
  process.exit(1);
}

const url = local.NEXT_PUBLIC_SUPABASE_URL || storage.NEXT_PUBLIC_SUPABASE_URL || "";
const secret =
  local.SUPABASE_SECRET_KEY ||
  storage.SUPABASE_SECRET_KEY ||
  storage.SUPABASE_SERVICE_ROLE_KEY ||
  "";
const anon =
  local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

if (!url.includes(QA) || url.includes(PROD)) {
  console.error("REFUSED: QA project mismatch or production detected");
  process.exit(1);
}
if (!secret || !anon) {
  console.error("REFUSED: missing QA secret or publishable key");
  process.exit(1);
}

const managerEmail = String(creds.QA_ADMISSIONS_MANAGER_EMAIL || "").toLowerCase();
const managerPassword = String(creds.QA_ADMISSIONS_MANAGER_PASSWORD || "");
const adminEmail = String(creds.QA_ADMISSIONS_ADMIN_EMAIL || "").toLowerCase();
const adminPassword = String(creds.QA_ADMISSIONS_ADMIN_PASSWORD || "");
const academicsEmail = String(creds.QA_ACADEMICS_ADMIN_EMAIL || "").toLowerCase();
const academicsPassword = String(creds.QA_ACADEMICS_ADMIN_PASSWORD || "");

const admin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const pub = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listed.error) {
  console.error("LIST_FAILED");
  process.exit(1);
}
const byId = new Map((listed.data.users || []).map((u) => [u.id, u]));
const byEmail = new Map(
  (listed.data.users || []).map((u) => [String(u.email || "").toLowerCase(), u]),
);

const passwordFingerprints = new Set();
// Keep previously repaired role fingerprints unique across the secret store.
for (const key of [
  "QA_ADMISSIONS_ADMIN_PASSWORD",
  "QA_ACADEMICS_ADMIN_PASSWORD",
  "QA_ADMISSIONS_MANAGER_PASSWORD",
]) {
  if (creds[key]) passwordFingerprints.add(fingerprint(creds[key]));
}

const results = [];
const membershipBefore = [];
let updates = 0;

for (const target of ALLOWLIST) {
  const email = String(creds[target.emailKey] || "").toLowerCase();
  const currentPassword = String(creds[target.passKey] || "");
  const user = byId.get(target.authUserId);
  if (!user) {
    console.error(`${target.label}=USER_MISSING_BY_ID`);
    process.exit(1);
  }
  if (String(user.email || "").toLowerCase() !== email) {
    console.error(`${target.label}=EMAIL_MISMATCH_VS_ALLOWLIST`);
    process.exit(1);
  }
  if (byEmail.get(email)?.id !== target.authUserId) {
    console.error(`${target.label}=EMAIL_ID_INCONSISTENT`);
    process.exit(1);
  }
  if (FORBIDDEN.has(target.label) || FORBIDDEN.has(target.authUserId)) {
    console.error(`${target.label}=REFUSED_FORBIDDEN_TARGET`);
    process.exit(1);
  }
  if (email === managerEmail || target.authUserId === "ffde43c1-1476-4298-829c-adcb0c2b236a") {
    console.error(`${target.label}=REFUSED_MANAGER_IN_SCOPE`);
    process.exit(1);
  }
  if (!email.endsWith("@issm.test")) {
    console.error(`${target.label}=REFUSED_BAD_EMAIL_DOMAIN`);
    process.exit(1);
  }
  if (!user.email_confirmed_at || user.banned_until) {
    console.error(`${target.label}=REFUSED_UNCONFIRMED_OR_BANNED`);
    process.exit(1);
  }

  membershipBefore.push(await membershipSnapshot(admin, target.authUserId, target.label));

  let pre = "NO_LOCAL_PASSWORD";
  if (currentPassword) {
    const existing = await pub.auth.signInWithPassword({ email, password: currentPassword });
    if (!existing.error && existing.data?.session) {
      await pub.auth.signOut();
      pre = "LOCAL_ALREADY_OK";
    } else {
      pre = `LOCAL_DRIFT:${existing.error?.code || "signin_fail"}`;
      await pub.auth.signOut().catch(() => {});
    }
  }
  console.log(`${target.label}=PREFLIGHT ${pre} auth_user_id=${target.authUserId}`);
}

for (const snap of membershipBefore) {
  console.log(`MEMBERSHIP_BEFORE=${JSON.stringify(snap)}`);
}

for (const target of ALLOWLIST) {
  const email = String(creds[target.emailKey] || "").toLowerCase();
  const currentPassword = String(creds[target.passKey] || "");

  if (currentPassword) {
    const existing = await pub.auth.signInWithPassword({ email, password: currentPassword });
    if (!existing.error && existing.data?.session) {
      await pub.auth.signOut();
      console.log(`${target.label}=ALREADY_OK skip_update auth_user_id=${target.authUserId}`);
      results.push({ label: target.label, status: "ALREADY_OK" });
      passwordFingerprints.add(fingerprint(currentPassword));
      continue;
    }
    await pub.auth.signOut().catch(() => {});
  }

  if (updates >= MAX_UPDATES) {
    console.error("REFUSED: MAX_UPDATES exceeded");
    process.exit(1);
  }

  let password = "";
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = strongPassword();
    const fp = fingerprint(candidate);
    if (candidate.length < 24) continue;
    if (passwordFingerprints.has(fp)) continue;
    password = candidate;
    passwordFingerprints.add(fp);
    break;
  }
  if (!password) {
    console.error(`${target.label}=REFUSED_PASSWORD_GENERATION`);
    process.exit(1);
  }

  upsertEnvPassword(CREDS_FILE, target.passKey, password);

  const upd = await admin.auth.admin.updateUserById(target.authUserId, { password });
  if (upd.error) {
    console.error(`${target.label}=UPDATE_FAIL`);
    process.exit(1);
  }
  updates += 1;

  const verify = await pub.auth.signInWithPassword({ email, password });
  if (verify.error || !verify.data?.session) {
    console.error(`${target.label}=VERIFY_FAIL`);
    process.exit(1);
  }
  if (verify.data.user?.id !== target.authUserId) {
    console.error(`${target.label}=VERIFY_USER_MISMATCH`);
    process.exit(1);
  }
  await pub.auth.signOut();
  const nonce = randomBytes(4).toString("hex");
  console.log(
    `${target.label}=PASS updated=yes verify=ok secret_store=updated auth_user_id=${target.authUserId} nonce=${nonce}`,
  );
  results.push({ label: target.label, status: "UPDATED_AND_VERIFIED" });
}

const membershipAfter = [];
for (const target of ALLOWLIST) {
  membershipAfter.push(await membershipSnapshot(admin, target.authUserId, target.label));
}
for (const snap of membershipAfter) {
  console.log(`MEMBERSHIP_AFTER=${JSON.stringify(snap)}`);
}

async function confirmUnchanged(label, email, password) {
  if (!email || !password) {
    console.error(`${label}=MISSING_LOCAL_CREDS`);
    process.exit(1);
  }
  const attempt = await pub.auth.signInWithPassword({ email, password });
  if (attempt.error || !attempt.data?.session) {
    console.error(`${label}=VERIFY_FAIL_AFTER_RECOVERY`);
    process.exit(1);
  }
  await pub.auth.signOut();
  console.log(`${label}=UNCHANGED_AUTH_OK`);
}

await confirmUnchanged("QA_ADMISSIONS_MANAGER", managerEmail, managerPassword);
await confirmUnchanged("QA_ADMISSIONS_ADMIN", adminEmail, adminPassword);
await confirmUnchanged("QA_ACADEMICS_ADMIN", academicsEmail, academicsPassword);

console.log(
  JSON.stringify({
    PASSWORD_REPAIR_STATUS: "APPLIED_AND_VERIFIED",
    qa_project: QA,
    prod_changes: "NONE",
    scope: ["QA_GSA", "QA_ADMISSIONS_OFFICER"],
    updates,
    max_updates: MAX_UPDATES,
    other_accounts_modified: 0,
    secret_store: ".env.qa-pr301-logins.local",
    results,
    memberships_unchanged_check: "logged_before_after",
  }),
);
