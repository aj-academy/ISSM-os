/**
 * Diagnose QA Auth identities for premium UI gate (no password prints, no resets).
 * Target: wfjfqrhrvfxhtehipnwv only.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";

function load(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

const local = load(path.join(ROOT, ".env.local"));
const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const qaLogins = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || storage.NEXT_PUBLIC_SUPABASE_URL || "";
const anon =
  local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";
const secret = local.SUPABASE_SECRET_KEY || storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";

if (!url.includes(QA) || url.includes(PROD)) {
  console.error("REFUSED_NOT_QA");
  process.exit(1);
}
if (qaLogins.ISSM_QA_PROJECT_REF && qaLogins.ISSM_QA_PROJECT_REF !== QA) {
  console.error("REFUSED_LOGIN_FILE_REF");
  process.exit(1);
}

const labels = [
  "QA_GSA",
  "QA_ADMISSIONS_ADMIN",
  "QA_ADMISSIONS_MANAGER",
  "QA_ADMISSIONS_OFFICER",
  "QA_ACADEMICS_ADMIN",
];

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = secret
  ? createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

let byEmail = new Map();
if (admin) {
  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listed.error) {
    console.log("ADMIN_LIST=FAIL");
  } else {
    console.log("ADMIN_LIST=OK COUNT=" + (listed.data.users?.length ?? 0));
    byEmail = new Map((listed.data.users || []).map((u) => [String(u.email || "").toLowerCase(), u]));
  }
} else {
  console.log("ADMIN_LIST=SKIPPED_NO_SECRET");
}

for (const label of labels) {
  const email = String(qaLogins[`${label}_EMAIL`] || "").toLowerCase();
  const password = String(qaLogins[`${label}_PASSWORD`] || "");
  if (!email || !password) {
    console.log(`${label}=MISSING_LOCAL_KEYS`);
    continue;
  }
  const user = byEmail.get(email);
  const exists = Boolean(user);
  const confirmed = user?.email_confirmed_at ? "yes" : "no";
  const banned = user?.banned_until ? "yes" : "no";
  const { data, error } = await pub.auth.signInWithPassword({ email, password });
  const authOk = !error && Boolean(data.session);
  console.log(
    `${label}=EXISTS_${exists ? "yes" : "no"} CONFIRMED_${confirmed} BANNED_${banned} AUTH_${authOk ? "ok" : "fail"} STATUS_${error?.status || "ok"} CODE_${error?.code || "none"}`,
  );
  if (data.session) await pub.auth.signOut();
}

console.log("QA_REF=" + QA);
console.log("PROD_REFUSED=true");
