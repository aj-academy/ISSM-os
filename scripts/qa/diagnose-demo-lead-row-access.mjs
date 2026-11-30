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

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: sign, error } = await pub.auth.signInWithPassword({
  email: String(ids.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test").toLowerCase(),
  password: ids.DEV_ADMISSIONS_ADMIN_PASSWORD,
});
if (error) throw error;

const user = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${sign.session.access_token}` } },
});

const { data: demoRows } = await admin
  .from("admission_leads")
  .select(
    "id,institution_id,lead_number,assigned_to_user_id,deleted_at,status,source,created_by,enquiry_summary",
  )
  .ilike("enquiry_summary", "DEMO_PERF_5K%")
  .is("deleted_at", null)
  .limit(5);

const probes = [];
for (const row of demoRows ?? []) {
  const { data, error: e } = await user
    .from("admission_leads")
    .select("id,lead_number")
    .eq("id", row.id)
    .maybeSingle();
  const { data: idVisible, error: idVisErr } = await user.rpc("admissions_lead_id_visible", {
    p_lead_id: row.id,
  });
  probes.push({
    id: row.id,
    lead_number: row.lead_number,
    assigned_to_user_id: row.assigned_to_user_id,
    institution_id: row.institution_id,
    source: row.source,
    created_by: row.created_by,
    userCanSelect: Boolean(data?.id),
    selectError: e?.message ?? null,
    idVisible,
    idVisErr: idVisErr?.message ?? null,
  });
}

const { data: visibleOne } = await user
  .from("admission_leads")
  .select("id,lead_number,enquiry_summary,assigned_to_user_id,institution_id")
  .is("deleted_at", null)
  .limit(5);

await pub.auth.signOut().catch(() => {});

console.log(
  JSON.stringify(
    {
      demoSample: (demoRows ?? []).map((r) => ({
        id: r.id,
        lead_number: r.lead_number,
        assigned_to_user_id: r.assigned_to_user_id,
        institution_id: r.institution_id,
        source: r.source,
        created_by: r.created_by,
        tag: String(r.enquiry_summary || "").slice(0, 24),
      })),
      probes,
      currentlyVisibleRows: visibleOne,
      note: "If probes.userCanSelect is false while idVisible true, SELECT policy differs from helper.",
    },
    null,
    2,
  ),
);
