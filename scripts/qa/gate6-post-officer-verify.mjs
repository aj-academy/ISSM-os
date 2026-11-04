/**
 * Gate 6 read-only verification after Officer role correction.
 * QA project only. No writes. Does not print secrets.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const OFFICER_MEMBERSHIP = "7d704052-f6b8-479c-8985-35a7b63bede7";
const OFFICER_USER = "df024234-4bb1-4791-b651-06e02b696a0c";
const ADMIN_USER = "73a3f720"; // prefix
const MANAGER_USER = "ffde43c1";
const INST = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";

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

async function asUser(email, password, label) {
  const { data, error } = await pub.auth.signInWithPassword({ email, password });
  if (error || !data.session) return { label, auth: "FAIL", error: error?.message || "no_session" };
  const c = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const membership = await c
    .from("admissions_staff_memberships")
    .select("id, user_id, role_code, status, institution_id")
    .eq("user_id", data.user.id)
    .maybeSingle();
  const teamList = await c
    .from("admissions_staff_memberships")
    .select("id, role_code, status")
    .eq("institution_id", INST)
    .limit(20);
  const leads = await c
    .from("admission_leads")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", INST)
    .is("deleted_at", null);
  await pub.auth.signOut();
  return {
    label,
    auth: "OK",
    user_prefix: String(data.user.id).slice(0, 8),
    own_membership: membership.error
      ? { error: membership.error.code || membership.error.message }
      : membership.data,
    can_list_team_count: teamList.error ? null : (teamList.data?.length ?? 0),
    team_list_error: teamList.error?.code || teamList.error?.message || null,
    active_leads_count: leads.error ? null : leads.count,
    leads_error: leads.error?.code || leads.error?.message || null,
  };
}

const gsa = await asUser(qa.QA_GSA_EMAIL, qa.QA_GSA_PASSWORD, "GSA");
// Re-auth GSA for staff dump
{
  const { data: auth } = await pub.auth.signInWithPassword({
    email: qa.QA_GSA_EMAIL,
    password: qa.QA_GSA_PASSWORD,
  });
  const c = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const staff = await c
    .from("admissions_staff_memberships")
    .select("id, user_id, role_code, status")
    .eq("institution_id", INST)
    .eq("status", "ACTIVE");
  const rows = (staff.data || []).map((r) => ({
    id: r.id,
    user_prefix: String(r.user_id).slice(0, 8),
    role_code: r.role_code,
    status: r.status,
    is_target: r.id === OFFICER_MEMBERSHIP,
  }));
  await pub.auth.signOut();
  var staffSnapshot = rows;
}

const officer = await asUser(qa.QA_ADMISSIONS_OFFICER_EMAIL, qa.QA_ADMISSIONS_OFFICER_PASSWORD, "OFFICER");
const admin = await asUser(qa.QA_ADMISSIONS_ADMIN_EMAIL, qa.QA_ADMISSIONS_ADMIN_PASSWORD, "ADMIN");
const manager = await asUser(qa.QA_ADMISSIONS_MANAGER_EMAIL, qa.QA_ADMISSIONS_MANAGER_PASSWORD, "MANAGER");

const officerOk =
  officer.own_membership?.id === OFFICER_MEMBERSHIP &&
  officer.own_membership?.user_id === OFFICER_USER &&
  officer.own_membership?.role_code === "COUNSELLOR" &&
  officer.own_membership?.status === "ACTIVE" &&
  officer.own_membership?.institution_id === INST;

const adminStill =
  (staffSnapshot || []).some(
    (r) => r.user_prefix === ADMIN_USER && r.role_code === "ADMISSIONS_ADMIN" && !r.is_target,
  ) ||
  admin.own_membership?.role_code === "ADMISSIONS_ADMIN";

const managerStill =
  manager.own_membership?.role_code === "ADMISSIONS_MANAGER" ||
  (staffSnapshot || []).some((r) => r.user_prefix === MANAGER_USER && r.role_code === "ADMISSIONS_MANAGER");

console.log(
  JSON.stringify(
    {
      qa: QA,
      officer_target: {
        membership_id: OFFICER_MEMBERSHIP,
        expected_role: "COUNSELLOR",
        verified: officerOk,
        membership: officer.own_membership,
      },
      active_staff_snapshot: staffSnapshot,
      sessions: { gsa_auth: gsa.auth, officer, admin: { auth: admin.auth, role: admin.own_membership?.role_code }, manager: { auth: manager.auth, role: manager.own_membership?.role_code } },
      other_memberships_unchanged: {
        admin_still_admin: Boolean(adminStill),
        manager_still_manager: Boolean(managerStill),
        only_one_target_counsellor: (staffSnapshot || []).filter((r) => r.role_code === "COUNSELLOR").length === 1,
      },
    },
    null,
    2,
  ),
);

process.exit(officerOk ? 0 : 1);
