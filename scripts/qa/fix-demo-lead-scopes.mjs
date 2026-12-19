/**
 * Attach QA TEST scope_id to DEMO_PERF_5K leads so TEST admissions users can see them.
 * QA only (wfjfqrhrvfxhtehipnwv). Never Production. Never prints secrets.
 *
 *   CONFIRM_QA_DEMO_SCOPE_FIX=wfjfqrhrvfxhtehipnwv node scripts/qa/fix-demo-lead-scopes.mjs
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PRODUCTION_PROJECT_REF, QA_PROJECT_REF } from "../lib/production-identity-guard.mjs";

const TAG = "DEMO_PERF_5K";
const ROOT = process.cwd();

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

if (process.env.CONFIRM_QA_DEMO_SCOPE_FIX !== QA_PROJECT_REF) {
  console.error(`REFUSED: set CONFIRM_QA_DEMO_SCOPE_FIX=${QA_PROJECT_REF}`);
  process.exit(1);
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

const { data: sign, error: signErr } = await pub.auth.signInWithPassword({
  email: String(ids.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test").toLowerCase(),
  password: ids.DEV_ADMISSIONS_ADMIN_PASSWORD,
});
if (signErr) throw signErr;

const user = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${sign.session.access_token}` } },
});

const { data: scopeId, error: scopeErr } = await user.rpc("current_app_user_default_scope_id");
if (scopeErr || !scopeId) {
  throw new Error(`default scope missing: ${scopeErr?.message ?? "null"}`);
}

const { count: beforeNull } = await admin
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null)
  .is("scope_id", null);

const { count: beforeVisible } = await user
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null);

// Batch update null-scoped demo leads.
let updated = 0;
for (;;) {
  const { data: batch, error: listErr } = await admin
    .from("admission_leads")
    .select("id")
    .ilike("enquiry_summary", `${TAG}%`)
    .is("deleted_at", null)
    .is("scope_id", null)
    .limit(500);
  if (listErr) throw listErr;
  if (!batch?.length) break;
  const idsBatch = batch.map((r) => r.id);
  const { error: updErr } = await admin
    .from("admission_leads")
    .update({ scope_id: scopeId })
    .in("id", idsBatch);
  if (updErr) throw updErr;
  updated += idsBatch.length;
  console.log(JSON.stringify({ progressUpdated: updated }));
}

const { count: afterNull } = await admin
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null)
  .is("scope_id", null);

const { count: afterVisible } = await user
  .from("admission_leads")
  .select("id", { count: "exact", head: true })
  .ilike("enquiry_summary", `${TAG}%`)
  .is("deleted_at", null);

await pub.auth.signOut().catch(() => {});

console.log(
  JSON.stringify(
    {
      ok: true,
      qaRef: QA_PROJECT_REF,
      scopeId,
      beforeNull,
      beforeVisible,
      updated,
      afterNull,
      afterVisible,
    },
    null,
    2,
  ),
);
