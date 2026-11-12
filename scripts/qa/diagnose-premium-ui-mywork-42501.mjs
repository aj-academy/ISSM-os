/**
 * Diagnose My Work follow-up/task permission failures on QA only.
 * Never prints secrets. Never writes. Target wfjfqrhrvfxhtehipnwv only.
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

function sanitizeErr(error) {
  if (!error) return null;
  return {
    code: error.code ?? null,
    message: String(error.message || "").slice(0, 240),
    details: error.details ? String(error.details).slice(0, 240) : null,
    hint: error.hint ? String(error.hint).slice(0, 240) : null,
  };
}

const local = load(path.join(ROOT, ".env.local"));
const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const secret =
  local.SUPABASE_SECRET_KEY ||
  storage.SUPABASE_SECRET_KEY ||
  storage.SUPABASE_SERVICE_ROLE_KEY ||
  "";

if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED_ENV");
  process.exit(1);
}

const email = qa.QA_ADMISSIONS_MANAGER_EMAIL;
const password = qa.QA_ADMISSIONS_MANAGER_PASSWORD;
if (!email || !password) {
  console.error("MANAGER_CREDS_MISSING");
  process.exit(1);
}

const userClient = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data: authData, error: authErr } = await userClient.auth.signInWithPassword({
  email,
  password,
});
if (authErr || !authData.session) {
  console.log(
    JSON.stringify({
      manager_auth: "FAIL",
      auth: sanitizeErr(authErr),
    }),
  );
  process.exit(1);
}

const authed = createClient(url, anon, {
  global: { headers: { Authorization: `Bearer ${authData.session.access_token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});

const admin = secret
  ? createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const tables = ["admission_lead_followups", "admission_crm_tasks", "admission_leads"];
const results = {
  qa_ref: QA,
  prod_refused: true,
  manager_auth: "OK",
  user_id: authData.user.id,
  role_claim: authData.session.user?.role ?? "authenticated?",
  queries: {},
};

for (const table of tables) {
  const userRes = await authed.from(table).select("id", { count: "exact", head: true });
  results.queries[`${table}__authenticated`] = {
    count: userRes.count ?? null,
    error: sanitizeErr(userRes.error),
  };
  if (admin) {
    const adminRes = await admin.from(table).select("id", { count: "exact", head: true });
    results.queries[`${table}__service_role`] = {
      count: adminRes.count ?? null,
      error: sanitizeErr(adminRes.error),
    };
  }
}

// Mirror work-queue select with lead join (as app does)
const followupJoin = await authed
  .from("admission_lead_followups")
  .select(
    "id, institution_id, lead_id, status, due_at, admission_leads!admission_lead_followups_lead_id_fkey!inner ( id, assigned_to_user_id, programme_id, deleted_at )",
    { count: "exact" },
  )
  .limit(3);
results.queries.followups_with_lead_join__authenticated = {
  count: followupJoin.count ?? null,
  rows: followupJoin.data?.length ?? 0,
  error: sanitizeErr(followupJoin.error),
};

const tasksJoin = await authed
  .from("admission_crm_tasks")
  .select(
    "id, institution_id, lead_id, status, due_at, admission_leads!admission_crm_tasks_lead_fkey ( id, assigned_to_user_id, programme_id, deleted_at )",
    { count: "exact" },
  )
  .limit(3);
results.queries.tasks_with_lead_join__authenticated = {
  count: tasksJoin.count ?? null,
  rows: tasksJoin.data?.length ?? 0,
  error: sanitizeErr(tasksJoin.error),
};

// Privilege introspection via SQL if exec RPC exists; otherwise skip
if (admin) {
  const rpcCandidates = ["exec_sql", "issm_qa_diagnose_grants"];
  for (const fn of rpcCandidates) {
    const probe = await admin.rpc(fn, {});
    if (!probe.error || probe.error.code !== "PGRST202") {
      results.rpc_probe = { fn, error: sanitizeErr(probe.error), hasData: Boolean(probe.data) };
      break;
    }
  }
}

console.log(JSON.stringify(results, null, 2));
await userClient.auth.signOut();
