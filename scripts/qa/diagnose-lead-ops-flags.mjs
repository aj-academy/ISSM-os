import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PRODUCTION_PROJECT_REF, QA_PROJECT_REF } from "../lib/production-identity-guard.mjs";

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

const ROOT = process.cwd();
const qa = load(path.join(ROOT, ".env.qa.local"));
const ids = load(path.join(ROOT, ".env.identities.local"));
const url = String(qa.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const secret = String(qa.SUPABASE_SECRET_KEY || "").trim();
const anon = String(qa.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF)) {
  throw new Error("not QA");
}

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const email = String(ids.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test").toLowerCase();
const { data: sign, error } = await pub.auth.signInWithPassword({
  email,
  password: ids.DEV_ADMISSIONS_ADMIN_PASSWORD,
});
if (error) throw error;

const user = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${sign.session.access_token}` } },
});

const checks = {};
for (const fn of [
  "is_admissions_leads_reader",
  "is_admissions_lead_ops_manager",
  "is_admissions_module_admin",
  "current_app_user_institution_id",
  "current_app_user_is_active",
]) {
  const { data, error: e } = await user.rpc(fn);
  checks[fn] = e ? { error: e.message } : { data };
}

const { data: visNull, error: visNullErr } = await user.rpc("admissions_lead_row_visible", {
  p_assigned_to_user_id: null,
});
const { data: visSelf, error: visSelfErr } = await user.rpc("admissions_lead_row_visible", {
  p_assigned_to_user_id: sign.user.id,
});

const { count: unassignedVisible } = await user
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .is("deleted_at", null)
  .is("assigned_to_user_id", null);

const { count: assignedVisible } = await user
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .is("deleted_at", null)
  .eq("assigned_to_user_id", sign.user.id);

const { data: roles } = await admin
  .from("user_roles")
  .select("status, roles(code)")
  .eq("user_id", sign.user.id);

const { count: unassignedDemoService } = await admin
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .ilike("enquiry_summary", "DEMO_PERF_5K%")
  .is("deleted_at", null)
  .is("assigned_to_user_id", null);

await pub.auth.signOut().catch(() => {});

console.log(
  JSON.stringify(
    {
      uid: sign.user.id,
      checks,
      visNull,
      visNullErr: visNullErr?.message ?? null,
      visSelf,
      visSelfErr: visSelfErr?.message ?? null,
      unassignedVisible,
      assignedVisible,
      unassignedDemoService,
      roles,
    },
    null,
    2,
  ),
);
