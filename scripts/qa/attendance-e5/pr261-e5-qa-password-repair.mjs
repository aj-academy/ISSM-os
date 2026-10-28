/**
 * One-time QA Auth password repair for PR #261 Attendance E5.
 * Target project: wfjfqrhrvfxhtehipnwv only. Production ulfpefapjpglqrqbmgxp forbidden.
 *
 * Usage (after owner confirmation):
 *   set CONFIRM_QA_PASSWORD_REPAIR=YES
 *   node --use-system-ca scripts/qa/attendance-e5/pr261-e5-qa-password-repair.mjs
 *
 * Reads passwords from gitignored .env.qa-attendance-e5-logins.local
 * and server secret from .env.storage-qa.local.
 * Never prints passwords.
 */
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../package.json"));
const { createClient } = require("@supabase/supabase-js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const TARGETS = [
  { emailKey: "QA_CLASS_TEACHER_EMAIL", passKey: "QA_CLASS_TEACHER_PASSWORD", label: "CLASS_TEACHER" },
  { emailKey: "QA_ACADEMICS_ADMIN_EMAIL", passKey: "QA_ACADEMICS_ADMIN_PASSWORD", label: "ADMIN" },
  { emailKey: "QA_ACADEMICS_FACULTY_EMAIL", passKey: "QA_ACADEMICS_FACULTY_PASSWORD", label: "FACULTY" },
];
const ALLOWED = new Set([
  "academics-class-teacher-ui@issm.test",
  "academics-admin-ui@issm.test",
  "academics-faculty-ui@issm.test",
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

if (process.env.CONFIRM_QA_PASSWORD_REPAIR !== "YES") {
  console.error("REFUSED: set CONFIRM_QA_PASSWORD_REPAIR=YES after explicit owner approval");
  process.exit(1);
}

const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const creds = load(path.join(ROOT, ".env.qa-attendance-e5-logins.local"));
const url = storage.NEXT_PUBLIC_SUPABASE_URL || "";
const secret = storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";
const anon = storage.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || storage.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

if (!url.includes(QA) || url.includes(PROD) || (creds.ISSM_QA_PROJECT_REF && creds.ISSM_QA_PROJECT_REF !== QA)) {
  console.error("REFUSED: QA project mismatch or production detected");
  process.exit(1);
}
if (!secret || !anon) {
  console.error("REFUSED: missing QA secret or publishable key");
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listed.error) {
  console.error("LIST_FAILED");
  process.exit(1);
}
const byEmail = new Map((listed.data.users || []).map((u) => [String(u.email || "").toLowerCase(), u]));

let ok = 0;
for (const t of TARGETS) {
  const email = String(creds[t.emailKey] || "").toLowerCase();
  const password = String(creds[t.passKey] || "");
  if (!ALLOWED.has(email) || !password || password.length < 16) {
    console.error(t.label + "=REFUSED_BAD_TARGET_OR_PASSWORD");
    process.exit(1);
  }
  const user = byEmail.get(email);
  if (!user) {
    console.error(t.label + "=USER_MISSING");
    process.exit(1);
  }
  const upd = await admin.auth.admin.updateUserById(user.id, { password });
  if (upd.error) {
    console.error(t.label + "=UPDATE_FAIL");
    process.exit(1);
  }
  const { error } = await pub.auth.signInWithPassword({ email, password });
  if (error) {
    console.error(t.label + "=VERIFY_FAIL");
    process.exit(1);
  }
  await pub.auth.signOut();
  console.log(t.label + "=PASS");
  ok += 1;
}
console.log("PASSWORD_REPAIR_STATUS=APPLIED_AND_VERIFIED count=" + ok);
