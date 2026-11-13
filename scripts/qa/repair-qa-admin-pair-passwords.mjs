/**
 * Owner-approved QA password recovery for EXACTLY two identities:
 *   QA_ADMISSIONS_ADMIN, QA_ACADEMICS_ADMIN
 *
 * Project: wfjfqrhrvfxhtehipnwv only. Production forbidden.
 * Does NOT reset Manager, Officer, GSA, or any other user.
 * Does NOT change emails, roles, or memberships.
 *
 * Generates strong unique passwords, updates Auth Admin API,
 * writes only those two password keys into gitignored
 * `.env.qa-pr301-logins.local`. Never prints secrets.
 *
 * Usage:
 *   set CONFIRM_QA_PASSWORD_REPAIR=YES
 *   set CONFIRM_QA_ADMIN_PAIR_ONLY=YES
 *   node --use-system-ca scripts/qa/repair-qa-admin-pair-passwords.mjs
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
    label: "QA_ADMISSIONS_ADMIN",
    emailKey: "QA_ADMISSIONS_ADMIN_EMAIL",
    passKey: "QA_ADMISSIONS_ADMIN_PASSWORD",
    authUserId: "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a",
  },
  {
    label: "QA_ACADEMICS_ADMIN",
    emailKey: "QA_ACADEMICS_ADMIN_EMAIL",
    passKey: "QA_ACADEMICS_ADMIN_PASSWORD",
    authUserId: "d802b7e3-a63e-480a-b5db-e98765f12b98",
  },
];

const FORBIDDEN = new Set([
  "QA_GSA",
  "QA_ADMISSIONS_OFFICER",
  "QA_ADMISSIONS_MANAGER",
  "6d88e4cc-e755-4117-9a03-c30bbe51b9b9",
  "df024234-4bb1-4791-b651-06e02b696a0c",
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
  // URL-safe high-entropy secret; length >= 32.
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
  // Preserve trailing newline.
  const body = next.join("\n").replace(/\n*$/, "\n");
  writeFileSync(file, body, { encoding: "utf8", mode: 0o600 });
}

if (process.env.CONFIRM_QA_PASSWORD_REPAIR !== "YES") {
  console.error("REFUSED: set CONFIRM_QA_PASSWORD_REPAIR=YES after explicit owner approval");
  process.exit(1);
}
if (process.env.CONFIRM_QA_ADMIN_PAIR_ONLY !== "YES") {
  console.error("REFUSED: set CONFIRM_QA_ADMIN_PAIR_ONLY=YES (Admin+Academics only)");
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
const results = [];
let updates = 0;

// Preflight diagnosis for the two targets using CURRENT local secrets.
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

  let pre = "NO_LOCAL_PASSWORD";
  if (currentPassword) {
    const existing = await pub.auth.signInWithPassword({
      email,
      password: currentPassword,
    });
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

// Apply new passwords for drifted (or all) targets — always rotate when not ALREADY_OK.
for (const target of ALLOWLIST) {
  const email = String(creds[target.emailKey] || "").toLowerCase();
  const currentPassword = String(creds[target.passKey] || "");

  if (currentPassword) {
    const existing = await pub.auth.signInWithPassword({
      email,
      password: currentPassword,
    });
    if (!existing.error && existing.data?.session) {
      await pub.auth.signOut();
      console.log(`${target.label}=ALREADY_OK skip_update auth_user_id=${target.authUserId}`);
      results.push({ label: target.label, status: "ALREADY_OK" });
      // Keep existing fingerprint uniqueness check if we skip.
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
    if (managerPassword && fingerprint(managerPassword) === fp) continue;
    password = candidate;
    passwordFingerprints.add(fp);
    break;
  }
  if (!password) {
    console.error(`${target.label}=REFUSED_PASSWORD_GENERATION`);
    process.exit(1);
  }

  // Persist locally first so a later Auth failure never leaves an unknown password.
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

// Manager must remain unchanged and still authenticate.
if (!managerEmail || !managerPassword) {
  console.error("QA_ADMISSIONS_MANAGER=MISSING_LOCAL_CREDS");
  process.exit(1);
}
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

// Officer/GSA investigation only — no reset.
async function investigate(label, emailKey, passKey) {
  const email = String(creds[emailKey] || "").toLowerCase();
  const password = String(creds[passKey] || "");
  if (!email || !password) {
    console.log(`${label}=INVESTIGATE missing_local_creds`);
    return { label, status: "MISSING_LOCAL" };
  }
  const user = byEmail.get(email);
  if (!user) {
    console.log(`${label}=INVESTIGATE user_not_found_on_project`);
    return { label, status: "USER_NOT_FOUND" };
  }
  const attempt = await pub.auth.signInWithPassword({ email, password });
  if (!attempt.error && attempt.data?.session) {
    await pub.auth.signOut();
    console.log(`${label}=INVESTIGATE SIGNIN_OK`);
    return { label, status: "SIGNIN_OK" };
  }
  await pub.auth.signOut().catch(() => {});
  console.log(
    `${label}=INVESTIGATE SIGNIN_FAIL code=${attempt.error?.code || "n/a"} confirmed=${Boolean(
      user.email_confirmed_at,
    )} banned=${Boolean(user.banned_until)}`,
  );
  return {
    label,
    status: "SIGNIN_FAIL",
    code: attempt.error?.code || null,
    confirmed: Boolean(user.email_confirmed_at),
    banned: Boolean(user.banned_until),
  };
}

const investigation = [
  await investigate("QA_GSA", "QA_GSA_EMAIL", "QA_GSA_PASSWORD"),
  await investigate("QA_ADMISSIONS_OFFICER", "QA_ADMISSIONS_OFFICER_EMAIL", "QA_ADMISSIONS_OFFICER_PASSWORD"),
];

console.log(
  JSON.stringify({
    PASSWORD_REPAIR_STATUS: "APPLIED_AND_VERIFIED",
    qa_project: QA,
    prod_changes: "NONE",
    scope: ["QA_ADMISSIONS_ADMIN", "QA_ACADEMICS_ADMIN"],
    updates,
    max_updates: MAX_UPDATES,
    other_accounts_modified: 0,
    secret_store: ".env.qa-pr301-logins.local",
    results,
    officer_gsa_investigation: investigation,
  }),
);
