/**
 * Gate 4 — QA Auth password recovery for exactly four approved identities.
 *
 * Scope (owner-approved):
 *   QA_GSA, QA_ADMISSIONS_ADMIN, QA_ADMISSIONS_OFFICER, QA_ACADEMICS_ADMIN
 * Project: wfjfqrhrvfxhtehipnwv only. Production ulfpefapjpglqrqbmgxp forbidden.
 *
 * Behaviour:
 *   - Syncs Auth passwords to values already stored in gitignored
 *     `.env.qa-pr301-logins.local` (secure owner handoff; never printed).
 *   - Does not create users, change emails, memberships, or Manager.
 *   - Skips an account if local password already authenticates (no re-rotation).
 *   - Maximum four updates.
 *
 * Usage:
 *   set CONFIRM_QA_PASSWORD_REPAIR=YES
 *   node --use-system-ca scripts/qa/gate4-qa-password-repair.mjs
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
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
const MAX_UPDATES = 4;

/** Frozen allowlist from Gate 4 preflight (Auth user IDs + labels). */
const ALLOWLIST = [
  {
    label: "QA_GSA",
    emailKey: "QA_GSA_EMAIL",
    passKey: "QA_GSA_PASSWORD",
    authUserId: "6d88e4cc-e755-4117-9a03-c30bbe51b9b9",
  },
  {
    label: "QA_ADMISSIONS_ADMIN",
    emailKey: "QA_ADMISSIONS_ADMIN_EMAIL",
    passKey: "QA_ADMISSIONS_ADMIN_PASSWORD",
    authUserId: "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a",
  },
  {
    label: "QA_ADMISSIONS_OFFICER",
    emailKey: "QA_ADMISSIONS_OFFICER_EMAIL",
    passKey: "QA_ADMISSIONS_OFFICER_PASSWORD",
    authUserId: "df024234-4bb1-4791-b651-06e02b696a0c",
  },
  {
    label: "QA_ACADEMICS_ADMIN",
    emailKey: "QA_ACADEMICS_ADMIN_EMAIL",
    passKey: "QA_ACADEMICS_ADMIN_PASSWORD",
    authUserId: "d802b7e3-a63e-480a-b5db-e98765f12b98",
  },
];

const FORBIDDEN_MANAGER_ID_HINT = "ffde43c1-1476-4298-829c-adcb0c2b236a";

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

if (process.env.CONFIRM_QA_PASSWORD_REPAIR !== "YES") {
  console.error("REFUSED: set CONFIRM_QA_PASSWORD_REPAIR=YES after explicit owner approval");
  process.exit(1);
}

if (ALLOWLIST.length !== MAX_UPDATES) {
  console.error("REFUSED: allowlist size must equal MAX_UPDATES");
  process.exit(1);
}

const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const local = load(path.join(ROOT, ".env.local"));
const creds = load(path.join(ROOT, ".env.qa-pr301-logins.local"));

const url = local.NEXT_PUBLIC_SUPABASE_URL || storage.NEXT_PUBLIC_SUPABASE_URL || "";
const secret =
  local.SUPABASE_SECRET_KEY || storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";
const anon =
  local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

if (!url.includes(QA) || url.includes(PROD)) {
  console.error("REFUSED: QA project mismatch or production detected");
  process.exit(1);
}
if (creds.ISSM_QA_PROJECT_REF && creds.ISSM_QA_PROJECT_REF !== QA) {
  console.error("REFUSED: login file project ref mismatch");
  process.exit(1);
}
if (!secret || !anon) {
  console.error("REFUSED: missing QA secret or publishable key");
  process.exit(1);
}

const managerEmail = String(creds.QA_ADMISSIONS_MANAGER_EMAIL || "").toLowerCase();
const managerPassword = String(creds.QA_ADMISSIONS_MANAGER_PASSWORD || "");

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listed.error) {
  console.error("LIST_FAILED");
  process.exit(1);
}
const byId = new Map((listed.data.users || []).map((u) => [u.id, u]));
const byEmail = new Map((listed.data.users || []).map((u) => [String(u.email || "").toLowerCase(), u]));

const passwordFingerprints = new Set();
let updates = 0;
let alreadyOk = 0;
const results = [];

for (const target of ALLOWLIST) {
  const email = String(creds[target.emailKey] || "").toLowerCase();
  const password = String(creds[target.passKey] || "");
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
  if (email === managerEmail || target.authUserId === FORBIDDEN_MANAGER_ID_HINT) {
    console.error(`${target.label}=REFUSED_MANAGER_IN_SCOPE`);
    process.exit(1);
  }
  if (!email.endsWith("@issm.test") || !password || password.length < 16) {
    console.error(`${target.label}=REFUSED_BAD_TARGET_OR_PASSWORD`);
    process.exit(1);
  }
  if (!user.email_confirmed_at || user.banned_until) {
    console.error(`${target.label}=REFUSED_UNCONFIRMED_OR_BANNED`);
    process.exit(1);
  }

  const fp = fingerprint(password);
  if (passwordFingerprints.has(fp)) {
    console.error(`${target.label}=REFUSED_PASSWORD_REUSED_ACROSS_ROLES`);
    process.exit(1);
  }
  passwordFingerprints.add(fp);

  // Idempotent guard: do not re-rotate if local secret already works.
  const existing = await pub.auth.signInWithPassword({ email, password });
  if (!existing.error && existing.data?.session) {
    await pub.auth.signOut();
    console.log(`${target.label}=ALREADY_OK skip_update auth_user_id=${target.authUserId}`);
    results.push({ label: target.label, status: "ALREADY_OK" });
    alreadyOk += 1;
    continue;
  }

  if (updates >= MAX_UPDATES) {
    console.error("REFUSED: MAX_UPDATES exceeded");
    process.exit(1);
  }

  const nonce = randomBytes(8).toString("hex");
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
  console.log(
    `${target.label}=PASS updated=yes verify=ok auth_user_id=${target.authUserId} nonce=${nonce}`,
  );
  results.push({ label: target.label, status: "UPDATED_AND_VERIFIED" });
}

// Manager must remain unchanged and still authenticate.
if (managerEmail && managerPassword) {
  const mgr = await pub.auth.signInWithPassword({
    email: managerEmail,
    password: managerPassword,
  });
  if (mgr.error || !mgr.data?.session) {
    console.error("QA_ADMISSIONS_MANAGER=VERIFY_FAIL_AFTER_RECOVERY");
    process.exit(1);
  }
  await pub.auth.signOut();
  console.log("QA_ADMISSIONS_MANAGER=UNCHANGED_AUTH_OK");
}

console.log(
  JSON.stringify({
    PASSWORD_REPAIR_STATUS: "APPLIED_AND_VERIFIED",
    qa_project: QA,
    prod_changes: "NONE",
    updates,
    already_ok: alreadyOk,
    max_updates: MAX_UPDATES,
    other_accounts_modified: 0,
    results,
  }),
);
