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
if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF)) throw new Error("not QA");

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: sign } = await pub.auth.signInWithPassword({
  email: String(ids.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test").toLowerCase(),
  password: ids.DEV_ADMISSIONS_ADMIN_PASSWORD,
});
const user = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${sign.session.access_token}` } },
});

const { data: appUser } = await admin
  .from("users")
  .select("id,email,data_class,institution_id")
  .eq("id", sign.user.id)
  .maybeSingle();

const { data: dataClass } = await user.rpc("current_app_user_data_class");
const { data: defaultScope } = await user.rpc("current_app_user_default_scope_id");
const { data: nullScopeVisible } = await user.rpc("operational_scope_visible", {
  target_scope: null,
});
const { data: defaultScopeVisible } = await user.rpc("operational_scope_visible", {
  target_scope: defaultScope,
});
const { data: knownScopeVisible } = await user.rpc("operational_scope_visible", {
  target_scope: "ccaacc2a-d929-4206-823a-bfcc8c26b2e8",
});

const { data: memberships } = await admin
  .from("data_scope_memberships")
  .select("scope_id, data_scopes(id,code,label,institution_id)")
  .eq("user_id", sign.user.id);

await pub.auth.signOut().catch(() => {});
console.log(
  JSON.stringify(
    {
      appUser,
      dataClass,
      defaultScope,
      nullScopeVisible,
      defaultScopeVisible,
      knownScopeVisible,
      memberships,
    },
    null,
    2,
  ),
);
