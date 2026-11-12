/**
 * Gate 5 — Non-empty My Work QA fixture PLANNER / executor (default: dry-run).
 *
 * APPROVAL REQUIRED before --execute / --cleanup.
 *
 * Inserts deterministic CRM tasks + follow-ups into QA project only:
 *   wfjfqrhrvfxhtehipnwv / institution 6131c818-b55b-4ca1-9c48-0d885c32bc8d
 *
 * Uses existing active/archived leads (lead rows are not updated).
 * Titles/summaries prefixed GATE5_MYWORK_ (unique per key).
 * No emails/WhatsApp/notifications — follow_up_type is CRM logging only
 * (see admission_lead_followups table comment: no messaging integrations).
 *
 * Authenticated grants are select/insert/update only (no DELETE). Cleanup
 * therefore soft-cancels marker rows and retires titles/summaries so a later
 * --execute can re-insert without duplicates.
 *
 * Usage:
 *   node scripts/qa/gate5-mywork-fixtures.plan.mjs
 *   CONFIRM_QA_MYWORK_FIXTURES=YES node --use-system-ca scripts/qa/gate5-mywork-fixtures.plan.mjs --execute
 * Cleanup:
 *   CONFIRM_QA_MYWORK_FIXTURES_CLEANUP=YES node --use-system-ca scripts/qa/gate5-mywork-fixtures.plan.mjs --cleanup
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
const ACTIVE_LEAD = "dfaf30d8-98b6-4169-970b-de1c3d2024af"; // NEW unassigned
const ACTIVE_LEAD_2 = "cc9ded5f-dac2-4c68-8f18-8ae0beee4032"; // NEW
const ARCHIVED_LEAD = "0b4d7340-d5d1-448e-8190-f58612618f0c";
const MARKER = "GATE5_MYWORK_";
const RETIRED = `${MARKER}RETIRED_`;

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

function isoDaysFromNow(days, hourUtc = 12) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
}

const execute = process.argv.includes("--execute");
const cleanup = process.argv.includes("--cleanup");
if (execute && cleanup) {
  console.error("REFUSED: pass only one of --execute or --cleanup");
  process.exit(1);
}
// Never mutate from CI/CD or the production Next.js runtime.
if (
  (execute || cleanup) &&
  (process.env.CI === "true" ||
    process.env.GITHUB_ACTIONS === "true" ||
    process.env.VERCEL === "1" ||
    process.env.NEXT_RUNTIME)
) {
  console.error("REFUSED: mutating modes blocked in CI/Vercel/Next runtime");
  process.exit(1);
}

const local = load(path.join(ROOT, ".env.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED_ENV");
  process.exit(1);
}

/** Deterministic planned rows (ids assigned on insert; matched by marker title/summary). */
const TASK_PLAN = [
  {
    key: "mgr_overdue",
    title: `${MARKER}MGR_OVERDUE`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: ACTIVE_LEAD,
    status: "OPEN",
    due_at: isoDaysFromNow(-2),
  },
  {
    key: "mgr_today",
    title: `${MARKER}MGR_TODAY`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: ACTIVE_LEAD,
    status: "OPEN",
    due_at: isoDaysFromNow(0),
  },
  {
    key: "mgr_upcoming",
    title: `${MARKER}MGR_UPCOMING`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: ACTIVE_LEAD_2,
    status: "OPEN",
    due_at: isoDaysFromNow(3),
  },
  {
    key: "mgr_completed",
    title: `${MARKER}MGR_COMPLETED`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: ACTIVE_LEAD_2,
    status: "COMPLETED",
    due_at: isoDaysFromNow(-1),
    completed_at: isoDaysFromNow(-1, 15),
  },
  {
    key: "officer_today",
    title: `${MARKER}OFFICER_TODAY`,
    assigned_to_user_id: OFFICER_ID,
    lead_id: ACTIVE_LEAD,
    status: "OPEN",
    due_at: isoDaysFromNow(0, 14),
  },
  {
    key: "orphan_today",
    title: `${MARKER}ORPHAN_NO_LEAD`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: null,
    status: "OPEN",
    due_at: isoDaysFromNow(0, 16),
  },
  {
    key: "archived_lead_task",
    title: `${MARKER}ARCHIVED_LEAD_SHOULD_HIDE`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: ARCHIVED_LEAD,
    status: "OPEN",
    due_at: isoDaysFromNow(0, 10),
  },
  {
    key: "tie_a",
    title: `${MARKER}TIE_A`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: ACTIVE_LEAD,
    status: "OPEN",
    due_at: isoDaysFromNow(1, 9),
  },
  {
    key: "tie_b",
    title: `${MARKER}TIE_B`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: ACTIVE_LEAD_2,
    status: "OPEN",
    due_at: isoDaysFromNow(1, 9),
  },
  ...Array.from({ length: 8 }, (_, i) => ({
    key: `page_${i}`,
    title: `${MARKER}PAGE_${String(i).padStart(2, "0")}`,
    assigned_to_user_id: MANAGER_ID,
    lead_id: i % 2 === 0 ? ACTIVE_LEAD : ACTIVE_LEAD_2,
    status: "OPEN",
    due_at: isoDaysFromNow(5 + i, 11),
  })),
];

const FOLLOWUP_PLAN = [
  {
    key: "fu_active_today",
    summary: `${MARKER}FU_ACTIVE_TODAY`,
    lead_id: ACTIVE_LEAD,
    follow_up_type: "CALL",
    status: "OPEN",
    due_at: isoDaysFromNow(0, 13),
    occurred_at: isoDaysFromNow(0, 8),
  },
  {
    key: "fu_overdue",
    summary: `${MARKER}FU_OVERDUE`,
    lead_id: ACTIVE_LEAD_2,
    follow_up_type: "WHATSAPP",
    status: "OPEN",
    due_at: isoDaysFromNow(-3, 10),
    occurred_at: isoDaysFromNow(-3, 9),
  },
  {
    key: "fu_archived_lead",
    summary: `${MARKER}FU_ARCHIVED_LEAD`,
    lead_id: ARCHIVED_LEAD,
    follow_up_type: "EMAIL",
    status: "OPEN",
    due_at: isoDaysFromNow(0, 11),
    occurred_at: isoDaysFromNow(0, 7),
    note: "Archived lead status is NEW (not terminal); insert should succeed. Work queues exclude deleted_at leads via !inner.",
  },
];

if (TASK_PLAN.length !== 17 || FOLLOWUP_PLAN.length !== 3) {
  console.error("PLAN_COUNT_MISMATCH");
  process.exit(1);
}

const expected = {
  tasks_planned: TASK_PLAN.length,
  followups_planned: FOLLOWUP_PLAN.length,
  visible_today_min: 3,
  hidden_archived_lead_tasks: 1,
  officer_owned: 1,
  orphan_tasks: 1,
  notification_side_effects: "NONE — direct table inserts; follow_up_type is logging enum only",
  cleanup_mode: "soft-cancel + retire marker titles/summaries (no DELETE grant on authenticated)",
  idempotency: "insert only missing exact marker titles/summaries; skip existing live markers",
};

console.log(
  JSON.stringify(
    {
      mode: cleanup ? "CLEANUP" : execute ? "EXECUTE" : "DRY_RUN",
      qa_project: QA,
      production_refused: PROD,
      institution_id: INST,
      marker: MARKER,
      expected,
      task_keys: TASK_PLAN.map((t) => t.key),
      followup_keys: FOLLOWUP_PLAN.map((f) => f.key),
      leads_touched: "FK only — no admission_leads UPDATE",
      approval_env: cleanup ? "CONFIRM_QA_MYWORK_FIXTURES_CLEANUP=YES" : "CONFIRM_QA_MYWORK_FIXTURES=YES",
    },
    null,
    2,
  ),
);

if (!execute && !cleanup) {
  console.log("STATUS=DRY_RUN_ONLY");
  process.exit(0);
}

if (execute && process.env.CONFIRM_QA_MYWORK_FIXTURES !== "YES") {
  console.error("REFUSED: CONFIRM_QA_MYWORK_FIXTURES=YES required");
  process.exit(1);
}
if (cleanup && process.env.CONFIRM_QA_MYWORK_FIXTURES_CLEANUP !== "YES") {
  console.error("REFUSED: CONFIRM_QA_MYWORK_FIXTURES_CLEANUP=YES required");
  process.exit(1);
}

if (!qa.QA_ADMISSIONS_MANAGER_EMAIL || !qa.QA_ADMISSIONS_MANAGER_PASSWORD) {
  console.error("REFUSED: Manager credentials missing from local secrets file");
  process.exit(1);
}

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: auth, error: authErr } = await pub.auth.signInWithPassword({
  email: qa.QA_ADMISSIONS_MANAGER_EMAIL,
  password: qa.QA_ADMISSIONS_MANAGER_PASSWORD,
});
if (authErr || !auth.session) {
  console.error("MANAGER_AUTH_FAIL");
  process.exit(1);
}
const c = createClient(url, anon, {
  global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});
const actor = auth.user.id;
if (actor !== MANAGER_ID) {
  console.error("MANAGER_IDENTITY_MISMATCH");
  await pub.auth.signOut();
  process.exit(1);
}

const plannedTitles = TASK_PLAN.map((t) => t.title);
const plannedSummaries = FOLLOWUP_PLAN.map((f) => f.summary);

if (cleanup) {
  const stamp = Date.now();
  // Soft-cancel live marker tasks (authenticated has no DELETE).
  const existingTasks = await c
    .from("admission_crm_tasks")
    .select("id, title, status")
    .eq("institution_id", INST)
    .in("title", plannedTitles);
  if (existingTasks.error) {
    console.error("CLEANUP_TASK_LIST_FAIL", existingTasks.error.code || existingTasks.error.message);
    await pub.auth.signOut();
    process.exit(1);
  }
  let tasksUpdated = 0;
  for (const row of existingTasks.data ?? []) {
    const { error } = await c
      .from("admission_crm_tasks")
      .update({
        status: "CANCELLED",
        completed_at: null,
        completed_by: null,
        title: `${RETIRED}${stamp}_${row.title}`,
        updated_by: actor,
      })
      .eq("id", row.id)
      .eq("institution_id", INST);
    if (error) {
      console.error("CLEANUP_TASK_UPDATE_FAIL", error.code || error.message);
      await pub.auth.signOut();
      process.exit(1);
    }
    tasksUpdated += 1;
  }

  const existingFu = await c
    .from("admission_lead_followups")
    .select("id, summary, status")
    .eq("institution_id", INST)
    .in("summary", plannedSummaries);
  if (existingFu.error) {
    console.error("CLEANUP_FU_LIST_FAIL", existingFu.error.code || existingFu.error.message);
    await pub.auth.signOut();
    process.exit(1);
  }
  let fuUpdated = 0;
  for (const row of existingFu.data ?? []) {
    const { error } = await c
      .from("admission_lead_followups")
      .update({
        status: "CANCELLED",
        cancelled_at: new Date().toISOString(),
        cancelled_by: actor,
        completed_at: null,
        summary: `${RETIRED}${stamp}_${row.summary}`,
        updated_by: actor,
      })
      .eq("id", row.id)
      .eq("institution_id", INST);
    if (error) {
      console.error("CLEANUP_FU_UPDATE_FAIL", error.code || error.message);
      await pub.auth.signOut();
      process.exit(1);
    }
    fuUpdated += 1;
  }

  console.log(
    JSON.stringify({
      STATUS: "CLEANUP_SOFT_CANCELLED",
      tasks_retired: tasksUpdated,
      followups_retired: fuUpdated,
      note: "Only exact planned GATE5_MYWORK_ titles/summaries were touched; leads unchanged",
    }),
  );
  await pub.auth.signOut();
  process.exit(0);
}

// --- execute (idempotent insert of missing markers only) ---
const leadCheck = await c
  .from("admission_leads")
  .select("id, deleted_at, status, institution_id")
  .in("id", [ACTIVE_LEAD, ACTIVE_LEAD_2, ARCHIVED_LEAD]);
if (leadCheck.error || (leadCheck.data?.length ?? 0) < 3) {
  console.error("LEAD_PRECONDITION_FAIL");
  await pub.auth.signOut();
  process.exit(1);
}
for (const lead of leadCheck.data) {
  if (lead.institution_id !== INST) {
    console.error("LEAD_INSTITUTION_MISMATCH");
    await pub.auth.signOut();
    process.exit(1);
  }
}

const existingTasks = await c
  .from("admission_crm_tasks")
  .select("id, title")
  .eq("institution_id", INST)
  .in("title", plannedTitles);
if (existingTasks.error) {
  console.error("EXISTING_TASK_LOOKUP_FAIL", existingTasks.error.code || existingTasks.error.message);
  await pub.auth.signOut();
  process.exit(1);
}
const existingTitles = new Set((existingTasks.data ?? []).map((r) => r.title));
const tasksToInsert = TASK_PLAN.filter((t) => !existingTitles.has(t.title));

const existingFu = await c
  .from("admission_lead_followups")
  .select("id, summary")
  .eq("institution_id", INST)
  .in("summary", plannedSummaries);
if (existingFu.error) {
  console.error("EXISTING_FU_LOOKUP_FAIL", existingFu.error.code || existingFu.error.message);
  await pub.auth.signOut();
  process.exit(1);
}
const existingSummaries = new Set((existingFu.data ?? []).map((r) => r.summary));
const fusToInsert = FOLLOWUP_PLAN.filter((f) => !existingSummaries.has(f.summary));

const taskRows = tasksToInsert.map((t) => ({
  institution_id: INST,
  lead_id: t.lead_id,
  title: t.title,
  description: "Gate5 QA fixture — safe synthetic task",
  assigned_to_user_id: t.assigned_to_user_id,
  due_at: t.due_at,
  status: t.status,
  completed_at: t.completed_at ?? null,
  completed_by: t.status === "COMPLETED" ? actor : null,
  created_by: actor,
  updated_by: actor,
}));

const fuRows = fusToInsert.map((f) => ({
  institution_id: INST,
  lead_id: f.lead_id,
  follow_up_type: f.follow_up_type,
  summary: f.summary,
  status: f.status,
  due_at: f.due_at,
  occurred_at: f.occurred_at,
  created_by: actor,
  updated_by: actor,
}));

let taskInsert = { data: [], error: null };
let fuInsert = { data: [], error: null };

if (taskRows.length > 0) {
  taskInsert = await c.from("admission_crm_tasks").insert(taskRows).select("id, title");
}
if (!taskInsert.error && fuRows.length > 0) {
  fuInsert = await c.from("admission_lead_followups").insert(fuRows).select("id, summary");
}

const summary = {
  STATUS: taskInsert.error || fuInsert.error ? "EXECUTE_PARTIAL_OR_FAIL" : "EXECUTE_OK",
  tasks_already_present: existingTitles.size,
  tasks_inserted: taskInsert.data?.length ?? 0,
  tasks_error: taskInsert.error?.code || taskInsert.error?.message || null,
  followups_already_present: existingSummaries.size,
  followups_inserted: fuInsert.data?.length ?? 0,
  followups_error: fuInsert.error?.code || fuInsert.error?.message || null,
  recovery:
    "On partial failure run --cleanup (soft-cancel) then re-run --execute. Does not modify admission_leads.",
};

console.log(JSON.stringify(summary));
await pub.auth.signOut();
if (taskInsert.error || fuInsert.error) process.exit(1);
