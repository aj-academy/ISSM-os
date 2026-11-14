/**
 * Gate 4 preflight: identify exactly four approved QA Auth users (no password print/reset).
 * Target: wfjfqrhrvfxhtehipnwv only.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const TARGET_LABELS = [
  "QA_GSA",
  "QA_ADMISSIONS_ADMIN",
  "QA_ADMISSIONS_OFFICER",
  "QA_ACADEMICS_ADMIN",
];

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

function maskEmail(email) {
  const e = String(email || "");
  const at = e.indexOf("@");
  if (at < 1) return "(invalid)";
  return `${e.slice(0, 2)}***${e.slice(at)}`;
}

const local = load(path.join(ROOT, ".env.local"));
const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || storage.NEXT_PUBLIC_SUPABASE_URL || "";
const secret =
  local.SUPABASE_SECRET_KEY || storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";
const anon =
  local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

if (!url.includes(QA) || url.includes(PROD)) {
  console.error("REFUSED_NOT_QA");
  process.exit(1);
}
if (qa.ISSM_QA_PROJECT_REF && qa.ISSM_QA_PROJECT_REF !== QA) {
  console.error("REFUSED_LOGIN_FILE_REF");
  process.exit(1);
}
if (!secret || !anon) {
  console.error("REFUSED_MISSING_KEYS");
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listed.error) {
  console.error("LIST_FAILED");
  process.exit(1);
}
const byEmail = new Map((listed.data.users || []).map((u) => [String(u.email || "").toLowerCase(), u]));

const managerEmail = String(qa.QA_ADMISSIONS_MANAGER_EMAIL || "").toLowerCase();
const rows = [];
const emails = [];

for (const label of TARGET_LABELS) {
  const email = String(qa[`${label}_EMAIL`] || "").toLowerCase();
  const password = String(qa[`${label}_PASSWORD`] || "");
  const user = email ? byEmail.get(email) : null;
  const exists = Boolean(user);
  const confirmed = Boolean(user?.email_confirmed_at);
  const banned = Boolean(user?.banned_until);
  const passOk = password.length >= 16;
  const eligible =
    exists && confirmed && !banned && passOk && email && email !== managerEmail && email.endsWith("@issm.test");
  if (email) emails.push(email);
  rows.push({
    role: label,
    auth_user_id: user?.id ?? null,
    email_masked: maskEmail(email),
    email_domain_ok: email.endsWith("@issm.test"),
    exists,
    confirmed,
    banned,
    providers: (user?.app_metadata?.providers || user?.identities?.map((i) => i.provider) || []).slice(0, 4),
    local_password_present_ge16: passOk,
    is_manager: email === managerEmail,
    reset_eligible: eligible,
  });
}

const unique = new Set(emails);
console.log(
  JSON.stringify(
    {
      qa_project: QA,
      prod_refused: true,
      targets_count: rows.length,
      unique_emails: unique.size,
      manager_excluded: rows.every((r) => !r.is_manager),
      all_eligible: rows.every((r) => r.reset_eligible),
      rows,
    },
    null,
    2,
  ),
);
