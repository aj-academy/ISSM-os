/**
 * Gate 5 read-only QA inspection: institutions, leads, followups/tasks schema signals.
 * No writes. Target wfjfqrhrvfxhtehipnwv only.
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
const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const secret =
  local.SUPABASE_SECRET_KEY || storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED");
  process.exit(1);
}

const admin = secret
  ? createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;
const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

const mgr = await pub.auth.signInWithPassword({
  email: qa.QA_ADMISSIONS_MANAGER_EMAIL,
  password: qa.QA_ADMISSIONS_MANAGER_PASSWORD,
});
if (mgr.error) {
  console.error("MANAGER_AUTH_FAIL");
  process.exit(1);
}
const c = createClient(url, anon, {
  global: { headers: { Authorization: `Bearer ${mgr.data.session.access_token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});

const institutions = await c.from("institutions").select("id, name").limit(20);
let institutionRows = institutions.error ? null : institutions.data;
let institutionError = institutions.error?.code || institutions.error?.message || null;
if (admin) {
  const adminInst = await admin.from("institutions").select("id, name").limit(20);
  if (!adminInst.error) {
    institutionRows = adminInst.data;
    institutionError = null;
  } else if (!institutionRows) {
    institutionError = adminInst.error.code || adminInst.error.message;
  }
}
const leads = await c
  .from("admission_leads")
  .select("id, institution_id, status, deleted_at, assigned_to_user_id, lead_number")
  .is("deleted_at", null)
  .limit(20);
const archived = await c
  .from("admission_leads")
  .select("id, institution_id, status, deleted_at, lead_number")
  .not("deleted_at", "is", null)
  .limit(10);
const apps = await c.from("admission_applications").select("id, status, institution_id").limit(20);
const followups = await c.from("admission_lead_followups").select("id, status, due_at, lead_id").limit(5);
const tasks = await c
  .from("admission_crm_tasks")
  .select("id, status, due_at, lead_id, assigned_to_user_id")
  .limit(5);
const distinctLeadInstitutions = [
  ...new Set([
    ...((leads.data ?? []).map((r) => r.institution_id).filter(Boolean)),
    ...((archived.data ?? []).map((r) => r.institution_id).filter(Boolean)),
    ...((apps.data ?? []).map((r) => r.institution_id).filter(Boolean)),
  ]),
];

let officerMembership = null;
if (admin) {
  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const officer = (listed.data?.users || []).find(
    (u) => String(u.email || "").toLowerCase() === String(qa.QA_ADMISSIONS_OFFICER_EMAIL || "").toLowerCase(),
  );
  if (officer) {
    // service role may be denied; try manager JWT first via known table
    const m = await c
      .from("admissions_staff_memberships")
      .select("id, user_id, institution_id, role_code, status, updated_at")
      .eq("user_id", officer.id)
      .limit(5);
    officerMembership = m.error
      ? { error: m.error.code || m.error.message }
      : m.data;
  }
}

console.log(
  JSON.stringify(
    {
      qa: QA,
      institutions: institutionError ? { error: institutionError } : institutionRows,
      distinct_active_lead_institution_ids: distinctLeadInstitutions,
      active_leads_sample: leads.error ? { error: leads.error.message } : leads.data,
      archived_leads_sample: archived.error ? { error: archived.error.message } : archived.data,
      apps_sample: apps.error ? { error: apps.error.message } : apps.data,
      followups: followups.error
        ? { error: followups.error.code || followups.error.message }
        : { count: followups.data?.length ?? 0, rows: followups.data },
      tasks: tasks.error
        ? { error: tasks.error.code || tasks.error.message }
        : { count: tasks.data?.length ?? 0, rows: tasks.data },
      officer_membership: officerMembership,
      manager_user_id: mgr.data.user.id,
    },
    null,
    2,
  ),
);
await pub.auth.signOut();
