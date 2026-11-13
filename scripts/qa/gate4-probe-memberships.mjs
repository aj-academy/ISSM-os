/**
 * Probe memberships for Gate 4 recovered identities (no secrets printed).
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
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return env;
}

const local = load(path.join(ROOT, ".env.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED");
  process.exit(1);
}

const targets = [
  "QA_GSA",
  "QA_ADMISSIONS_ADMIN",
  "QA_ADMISSIONS_OFFICER",
  "QA_ADMISSIONS_MANAGER",
  "QA_ACADEMICS_ADMIN",
];

for (const label of targets) {
  const email = qa[`${label}_EMAIL`];
  const password = qa[`${label}_PASSWORD`];
  const c = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) {
    console.log(JSON.stringify({ label, auth: "FAIL", code: error.code }));
    continue;
  }
  const uid = data.user.id;
  const info = { label, uid_prefix: uid.slice(0, 8) };
  for (const table of ["admissions_staff_memberships", "user_roles", "user_module_access", "roles"]) {
    if (table === "roles") {
      const ur = await c
        .from("user_roles")
        .select("status, roles(code, name)")
        .eq("user_id", uid)
        .limit(8);
      info.user_roles_join = ur.error
        ? `ERR:${ur.error.code || ur.error.message}`
        : (ur.data || []).map((row) => ({
            status: row.status,
            code: row.roles?.code ?? row.roles?.[0]?.code ?? null,
          }));
      continue;
    }
    const r = await c.from(table).select("*").eq("user_id", uid).limit(8);
    info[table] = r.error
      ? `ERR:${r.error.code || r.error.message}`
      : (r.data || []).map((row) => ({
          role_code: row.role_code ?? null,
          status: row.status ?? null,
          module: row.module ?? null,
          institution_id: row.institution_id ? String(row.institution_id).slice(0, 8) : null,
        }));
  }
  console.log(JSON.stringify(info));
  await c.auth.signOut();
}
