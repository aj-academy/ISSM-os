/**
 * Gate 6 — read-only verification of GATE5_MYWORK_ fixtures + scope semantics.
 * QA only. No writes. No secrets printed.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const INST = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
const MANAGER_ID = "ffde43c1-1476-4298-829c-adcb0c2b236a";
const OFFICER_ID = "df024234-4bb1-4791-b651-06e02b696a0c";
const MARKER = "GATE5_MYWORK_";
const ARCHIVED_LEAD = "0b4d7340-d5d1-448e-8190-f58612618f0c";

const EXPECTED_TITLES = [
  `${MARKER}MGR_OVERDUE`,
  `${MARKER}MGR_TODAY`,
  `${MARKER}MGR_UPCOMING`,
  `${MARKER}MGR_COMPLETED`,
  `${MARKER}OFFICER_TODAY`,
  `${MARKER}ORPHAN_NO_LEAD`,
  `${MARKER}ARCHIVED_LEAD_SHOULD_HIDE`,
  `${MARKER}TIE_A`,
  `${MARKER}TIE_B`,
  ...Array.from({ length: 8 }, (_, i) => `${MARKER}PAGE_${String(i).padStart(2, "0")}`),
];
const EXPECTED_SUMMARIES = [
  `${MARKER}FU_ACTIVE_TODAY`,
  `${MARKER}FU_OVERDUE`,
  `${MARKER}FU_ARCHIVED_LEAD`,
];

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

function startOfDay(d = new Date()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
function endOfDay(d = new Date()) {
  return new Date(startOfDay(d).getTime() + 24 * 60 * 60 * 1000 - 1);
}

const local = load(path.join(ROOT, ".env.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED_ENV");
  process.exit(1);
}

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

async function clientFor(email, password) {
  const { data, error } = await pub.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`AUTH_FAIL:${error?.message || "no_session"}`);
  const c = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { c, userId: data.user.id, signOut: () => pub.auth.signOut() };
}

function isVisible(row) {
  if (row.lead_id == null) return true;
  const lead = Array.isArray(row.admission_leads) ? row.admission_leads[0] : row.admission_leads;
  return !lead?.deleted_at;
}

const mgr = await clientFor(qa.QA_ADMISSIONS_MANAGER_EMAIL, qa.QA_ADMISSIONS_MANAGER_PASSWORD);

const tasks = await mgr.c
  .from("admission_crm_tasks")
  .select(
    "id, title, status, due_at, lead_id, assigned_to_user_id, completed_at, admission_leads!admission_crm_tasks_lead_fkey ( deleted_at, status )",
  )
  .eq("institution_id", INST)
  .in("title", EXPECTED_TITLES);

const fus = await mgr.c
  .from("admission_lead_followups")
  .select("id, summary, status, due_at, lead_id, follow_up_type")
  .eq("institution_id", INST)
  .in("summary", EXPECTED_SUMMARIES);

const leadsBefore = await mgr.c
  .from("admission_leads")
  .select("id, status, deleted_at, updated_at")
  .in("id", [
    "dfaf30d8-98b6-4169-970b-de1c3d2024af",
    "cc9ded5f-dac2-4c68-8f18-8ae0beee4032",
    ARCHIVED_LEAD,
  ]);

await mgr.signOut();

const taskRows = tasks.data || [];
const fuRows = fus.data || [];
const titles = taskRows.map((t) => t.title).sort();
const summaries = fuRows.map((f) => f.summary).sort();

const now = new Date();
const todayStart = startOfDay(now);
const todayEnd = endOfDay(now);

const visible = taskRows.filter(isVisible);
const hiddenArchived = taskRows.filter((t) => t.title === `${MARKER}ARCHIVED_LEAD_SHOULD_HIDE`);
const officerOwned = taskRows.filter((t) => t.assigned_to_user_id === OFFICER_ID);
const managerOwned = taskRows.filter((t) => t.assigned_to_user_id === MANAGER_ID);
const orphan = taskRows.filter((t) => t.lead_id == null);
const completed = taskRows.filter((t) => t.status === "COMPLETED");
const overdue = visible.filter(
  (t) =>
    ["OPEN", "IN_PROGRESS"].includes(t.status) &&
    t.due_at &&
    new Date(t.due_at) < now,
);
const today = visible.filter(
  (t) =>
    ["OPEN", "IN_PROGRESS"].includes(t.status) &&
    t.due_at &&
    new Date(t.due_at) >= todayStart &&
    new Date(t.due_at) <= todayEnd,
);
const upcoming = visible.filter(
  (t) =>
    ["OPEN", "IN_PROGRESS"].includes(t.status) &&
    t.due_at &&
    new Date(t.due_at) > todayEnd,
);

// Officer scope probe
const off = await clientFor(qa.QA_ADMISSIONS_OFFICER_EMAIL, qa.QA_ADMISSIONS_OFFICER_PASSWORD);
const officerMembership = await off.c
  .from("admissions_staff_memberships")
  .select("role_code, status")
  .eq("user_id", OFFICER_ID)
  .maybeSingle();
const officerTasks = await off.c
  .from("admission_crm_tasks")
  .select("id, title, assigned_to_user_id, lead_id, admission_leads!admission_crm_tasks_lead_fkey ( deleted_at )")
  .eq("institution_id", INST)
  .eq("assigned_to_user_id", OFFICER_ID)
  .like("title", `${MARKER}%`);
const officerSeesManagerTask = await off.c
  .from("admission_crm_tasks")
  .select("id, title")
  .eq("institution_id", INST)
  .eq("title", `${MARKER}MGR_OVERDUE`)
  .maybeSingle();
const officerTeamLike = await off.c
  .from("admission_crm_tasks")
  .select("id, title, assigned_to_user_id")
  .eq("institution_id", INST)
  .in("title", EXPECTED_TITLES);
await off.signOut();

const officerVisibleMine = (officerTasks.data || []).filter(isVisible);
const officerCanSeeMgrOverdue = Boolean(officerSeesManagerTask.data?.id);
const officerListedAll = (officerTeamLike.data || []).map((r) => ({
  title: r.title,
  assigned_to_user_id: r.assigned_to_user_id,
}));

const duplicates =
  titles.length !== new Set(titles).size || summaries.length !== new Set(summaries).size;

const report = {
  qa: QA,
  tasks_expected: 17,
  tasks_found: taskRows.length,
  tasks_titles_match: EXPECTED_TITLES.slice().sort().join("|") === titles.join("|"),
  followups_expected: 3,
  followups_found: fuRows.length,
  followups_summaries_match:
    EXPECTED_SUMMARIES.slice().sort().join("|") === summaries.join("|"),
  duplicates,
  visible_count: visible.length,
  hidden_archived_count: hiddenArchived.length,
  archived_has_deleted_at: Boolean(
    (Array.isArray(hiddenArchived[0]?.admission_leads)
      ? hiddenArchived[0]?.admission_leads[0]
      : hiddenArchived[0]?.admission_leads
    )?.deleted_at,
  ),
  officer_owned: officerOwned.length,
  manager_owned: managerOwned.length,
  orphan: orphan.length,
  completed: completed.length,
  overdue_visible: overdue.length,
  today_visible: today.length,
  upcoming_visible: upcoming.length,
  officer_role: officerMembership.data?.role_code ?? null,
  officer_my_visible: officerVisibleMine.map((t) => t.title),
  officer_can_select_manager_overdue_row: officerCanSeeMgrOverdue,
  officer_listed_marker_titles: officerListedAll,
  leads_sample: (leadsBefore.data || []).map((l) => ({
    id_prefix: String(l.id).slice(0, 8),
    status: l.status,
    deleted_at: l.deleted_at,
  })),
  task_lookup_error: tasks.error?.code || tasks.error?.message || null,
  fu_lookup_error: fus.error?.code || fus.error?.message || null,
};

const ok =
  report.tasks_found === 17 &&
  report.followups_found === 3 &&
  report.tasks_titles_match &&
  report.followups_summaries_match &&
  !report.duplicates &&
  report.hidden_archived_count === 1 &&
  report.officer_owned === 1 &&
  report.orphan === 1 &&
  report.officer_role === "COUNSELLOR" &&
  report.officer_my_visible.includes(`${MARKER}OFFICER_TODAY`);

console.log(JSON.stringify({ ...report, VERIFY_PASS: ok }, null, 2));
process.exit(ok ? 0 : 1);
