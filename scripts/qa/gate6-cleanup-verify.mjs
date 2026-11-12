/**
 * Gate 6 — confirm GATE5_MYWORK_ live markers are retired after soft-cleanup.
 * QA only. Read-only.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const INST = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
const MARKER = "GATE5_MYWORK_";
const RETIRED = `${MARKER}RETIRED_`;

const TITLES = [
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
const SUMMARIES = [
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

const local = load(path.join(ROOT, ".env.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon) {
  console.error("REFUSED_ENV");
  process.exit(1);
}

const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: auth, error } = await pub.auth.signInWithPassword({
  email: qa.QA_ADMISSIONS_MANAGER_EMAIL,
  password: qa.QA_ADMISSIONS_MANAGER_PASSWORD,
});
if (error) {
  console.error("AUTH_FAIL");
  process.exit(1);
}
const c = createClient(url, anon, {
  global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } },
  auth: { persistSession: false, autoRefreshToken: false },
});

const liveTasks = await c
  .from("admission_crm_tasks")
  .select("id, title, status")
  .eq("institution_id", INST)
  .in("title", TITLES);
const liveFu = await c
  .from("admission_lead_followups")
  .select("id, summary, status")
  .eq("institution_id", INST)
  .in("summary", SUMMARIES);
const retiredTasks = await c
  .from("admission_crm_tasks")
  .select("id, title, status", { count: "exact" })
  .eq("institution_id", INST)
  .like("title", `${RETIRED}%`);
const retiredFu = await c
  .from("admission_lead_followups")
  .select("id, summary, status", { count: "exact" })
  .eq("institution_id", INST)
  .like("summary", `${RETIRED}%`);
const leads = await c
  .from("admission_leads")
  .select("id, status, deleted_at")
  .in("id", [
    "dfaf30d8-98b6-4169-970b-de1c3d2024af",
    "cc9ded5f-dac2-4c68-8f18-8ae0beee4032",
    "0b4d7340-d5d1-448e-8190-f58612618f0c",
  ]);

await pub.auth.signOut();

const report = {
  live_planned_tasks: liveTasks.data?.length ?? 0,
  live_planned_followups: liveFu.data?.length ?? 0,
  retired_tasks: retiredTasks.count ?? retiredTasks.data?.length ?? 0,
  retired_followups: retiredFu.count ?? retiredFu.data?.length ?? 0,
  retired_task_statuses: [...new Set((retiredTasks.data || []).map((r) => r.status))],
  retired_fu_statuses: [...new Set((retiredFu.data || []).map((r) => r.status))],
  leads_unchanged_sample: (leads.data || []).map((l) => ({
    id_prefix: String(l.id).slice(0, 8),
    status: l.status,
    deleted: Boolean(l.deleted_at),
  })),
};

const ok =
  report.live_planned_tasks === 0 &&
  report.live_planned_followups === 0 &&
  report.retired_tasks === 17 &&
  report.retired_followups === 3 &&
  report.retired_task_statuses.every((s) => s === "CANCELLED") &&
  report.retired_fu_statuses.every((s) => s === "CANCELLED");

console.log(JSON.stringify({ ...report, CLEANUP_VERIFY_PASS: ok }, null, 2));
process.exit(ok ? 0 : 1);
