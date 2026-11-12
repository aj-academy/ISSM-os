/**
 * Read-only: resolve QA Officer membership id via Officer JWT.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const OFFICER_AUTH_ID = "df024234-4bb1-4791-b651-06e02b696a0c";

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

const local = load(path.join(ROOT, ".env.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD)) {
  console.error("REFUSED");
  process.exit(1);
}

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await pub.auth.signInWithPassword({
  email: qa.QA_ADMISSIONS_OFFICER_EMAIL,
  password: qa.QA_ADMISSIONS_OFFICER_PASSWORD,
});
if (error) {
  console.error("AUTH_FAIL");
  process.exit(1);
}
const c = createClient(url, anon, {
  global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});
const m = await c
  .from("admissions_staff_memberships")
  .select("id, user_id, institution_id, role_code, status, updated_at, created_at")
  .eq("user_id", OFFICER_AUTH_ID);
const admins = await c
  .from("admissions_staff_memberships")
  .select("id, user_id, role_code, status")
  .eq("role_code", "ADMISSIONS_ADMIN")
  .eq("status", "ACTIVE");
const inst = await c.from("institutions").select("id, code, name").limit(20);

console.log(
  JSON.stringify(
    {
      officer_auth_id: OFFICER_AUTH_ID,
      memberships: m.error ? { error: m.error.code || m.error.message } : m.data,
      active_admins_visible: admins.error
        ? { error: admins.error.code || admins.error.message }
        : (admins.data || []).map((r) => ({
            id: r.id,
            user_prefix: String(r.user_id).slice(0, 8),
            role_code: r.role_code,
          })),
      institutions: inst.error ? { error: inst.error.code || inst.error.message } : inst.data,
    },
    null,
    2,
  ),
);
await pub.auth.signOut();
