/**
 * Probe exact My Work PostgREST selects used by the app (QA only).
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

function sanitize(error) {
  if (!error) return null;
  return {
    code: error.code ?? null,
    message: String(error.message || "").slice(0, 300),
    details: error.details ? String(error.details).slice(0, 300) : null,
    hint: error.hint ? String(error.hint).slice(0, 200) : null,
  };
}

const local = load(path.join(ROOT, ".env.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED_ENV");
  process.exit(1);
}

const base = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: auth, error: authErr } = await base.auth.signInWithPassword({
  email: qa.QA_ADMISSIONS_MANAGER_EMAIL,
  password: qa.QA_ADMISSIONS_MANAGER_PASSWORD,
});
if (authErr || !auth?.session) {
  console.log(JSON.stringify({ auth: "FAIL", error: sanitize(authErr) }));
  process.exit(1);
}

const c = createClient(url, anon, {
  global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});

const TASK_WORK_QUEUE_SELECT = `
  *,
  users!admission_crm_tasks_assigned_to_user_id_fkey ( full_name, email ),
  admission_leads!admission_crm_tasks_lead_fkey ( lead_number, first_name, middle_name, last_name, deleted_at )
`;

const FOLLOWUP_SELECT_APP = `
  *,
  admission_leads!admission_lead_followups_lead_id_fkey!inner (
    lead_number, first_name, middle_name, last_name, assigned_to_user_id, programme_id, deleted_at,
    programmes!admission_leads_programme_id_fkey ( code, name )
  )
`;

const FOLLOWUP_SELECT_MIGRATION_NAME = `
  *,
  admission_leads!admission_lead_followups_lead_institution_fkey!inner (
    lead_number, first_name, middle_name, last_name, assigned_to_user_id, programme_id, deleted_at,
    programmes!admission_leads_programme_id_fkey ( code, name )
  )
`;

const FOLLOWUP_SELECT_NO_PROGRAMME = `
  *,
  admission_leads!admission_lead_followups_lead_institution_fkey!inner (
    lead_number, first_name, middle_name, last_name, assigned_to_user_id, programme_id, deleted_at
  )
`;

const probes = [
  ["tasks_work_queue_select", () => c.from("admission_crm_tasks").select(TASK_WORK_QUEUE_SELECT).limit(5)],
  ["tasks_users_only", () => c.from("admission_crm_tasks").select("*, users!admission_crm_tasks_assigned_to_user_id_fkey ( full_name, email )").limit(5)],
  ["followups_app_hint", () => c.from("admission_lead_followups").select(FOLLOWUP_SELECT_APP).limit(5)],
  ["followups_migration_hint", () => c.from("admission_lead_followups").select(FOLLOWUP_SELECT_MIGRATION_NAME).limit(5)],
  ["followups_no_programme", () => c.from("admission_lead_followups").select(FOLLOWUP_SELECT_NO_PROGRAMME).limit(5)],
  [
    "task_count_or_filter",
    () =>
      c
        .from("admission_crm_tasks")
        .select("id, admission_leads!admission_crm_tasks_lead_fkey ( deleted_at )", { count: "exact", head: true })
        .or("lead_id.is.null,admission_leads.deleted_at.is.null"),
  ],
];

const out = {};
for (const [name, run] of probes) {
  const res = await run();
  out[name] = {
    rows: res.data?.length ?? 0,
    count: res.count ?? null,
    error: sanitize(res.error),
  };
}

console.log(JSON.stringify(out, null, 2));
