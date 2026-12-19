/**
 * Diagnose why DEMO_PERF_5K leads may be invisible to admissions-admin on QA.
 * Never prints secrets.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PRODUCTION_PROJECT_REF, QA_PROJECT_REF } from "../lib/production-identity-guard.mjs";

const ROOT = process.cwd();
const TAG = "DEMO_PERF_5K";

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

const qa = load(path.join(ROOT, ".env.qa.local"));
const ids = load(path.join(ROOT, ".env.identities.local"));
const url = String(qa.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const secret = String(qa.SUPABASE_SECRET_KEY || "").trim();
const anon = String(qa.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();

if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF)) {
  console.error("REFUSED: not QA");
  process.exit(1);
}

const admin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const pub = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const email = String(ids.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test")
  .trim()
  .toLowerCase();
const password = String(ids.DEV_ADMISSIONS_ADMIN_PASSWORD || "").trim();

const { data: institutions } = await admin.from("institutions").select("id,name").limit(10);
const { count: demoAll } = await admin
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null);

const { data: demoByInst } = await admin
  .from("admission_leads")
  .select("institution_id")
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null)
  .limit(5000);

const demoInstCounts = {};
for (const row of demoByInst ?? []) {
  demoInstCounts[row.institution_id] = (demoInstCounts[row.institution_id] || 0) + 1;
}

const { data: sign, error: signErr } = await pub.auth.signInWithPassword({ email, password });
if (signErr || !sign?.user) {
  console.log(JSON.stringify({ ok: false, reason: "signin_failed", code: signErr?.code }, null, 2));
  process.exit(1);
}

const uid = sign.user.id;
const { data: appUser } = await admin
  .from("users")
  .select("id,email,status,institution_id")
  .eq("id", uid)
  .maybeSingle();

const { data: memberships } = await admin
  .from("admissions_staff_memberships")
  .select("institution_id,role_code,status")
  .eq("user_id", uid);

const { data: moduleAccess } = await admin
  .from("user_module_access")
  .select("module,status")
  .eq("user_id", uid);

const userClient = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${sign.session.access_token}` } },
});

const { count: visibleDemo, error: visErr } = await userClient
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null);

const { count: visibleTotal, error: totErr } = await userClient
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .is("deleted_at", null);

const { count: demoOnUserInst } = await admin
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .eq("institution_id", appUser?.institution_id)
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null);

await pub.auth.signOut().catch(() => {});

console.log(
  JSON.stringify(
    {
      email,
      uid,
      appUser,
      memberships,
      moduleAccess,
      institutions,
      demoAllServiceRole: demoAll,
      demoInstCounts,
      demoOnUserInstitution: demoOnUserInst,
      visibleDemoAsUser: visibleDemo,
      visibleTotalAsUser: visibleTotal,
      visibilityError: visErr?.message || totErr?.message || null,
      diagnosis:
        demoAll > 0 && (demoOnUserInst ?? 0) === 0
          ? "INSTITUTION_MISMATCH: demo leads are on a different institution than the logged-in user"
          : visibleDemo === 0 && (demoOnUserInst ?? 0) > 0
            ? "RLS_OR_SCOPE: leads exist on user institution but RLS hides them"
            : (visibleDemo ?? 0) > 0
              ? "DATA_VISIBLE_VIA_RLS: UI filter or wrong URL may be the issue"
              : "UNKNOWN",
    },
    null,
    2,
  ),
);
