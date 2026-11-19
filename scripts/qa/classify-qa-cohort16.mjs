/**
 * QA-only, fail-closed classification of the owner-selected 16-account TEST cohort
 * (QA Supabase wfjfqrhrvfxhtehipnwv, institution ISSM) plus the exact TEST scope memberships.
 *
 * Modes (exactly one):
 *   --preflight          (default) read-only checks + fresh logical snapshot written to .qa-snapshots/
 *   --simulate-rollback  applies the classification + memberships INSIDE a transaction that is always
 *                        rolled back, and reports the before/after authenticated access matrix
 *   --execute            REAL write. Requires --confirm-qa=wfjfqrhrvfxhtehipnwv and --snapshot=<file>
 *                        produced by --preflight (fresh, state digest must still match)
 *   --verify             read-only DB state checks + rolled-back authenticated access matrix
 *
 * Never touches Production (ulfpefapjpglqrqbmgxp), ignores .env.local, never prints tokens/secrets,
 * never applies Migration 8 or any operational backfill.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  parseEnvContent,
} from "../lib/qa-runtime-guard.mjs";

const ISSM_INSTITUTION_ID = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
const XINST_B_INSTITUTION_ID = "667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba";
const REAL_SCOPE_IDS = [
  "f06c92a4-7de9-44b2-ba4e-57843c0d80c2",
  "47014b5d-16f4-4120-b4e0-bde9e324cf63",
];
const SNAPSHOT_DIR = path.join(process.cwd(), ".qa-snapshots");
const SNAPSHOT_MAX_AGE_MS = 60 * 60 * 1000;
const SYNTHETIC_EMAIL = /@(issm\.test|issm-qa\.test|issm-dev\.test|issm\.dev|issm\.example|example\.test)$|@xinst-qa-[0-9]+\.test$/i;

/** 12 PROVISION_MANIFEST accounts (scripts/provision-dev-identities.mjs, provision-admissions-uat-identities.mjs). */
const MANIFEST = [
  ["gsa-ui@issm.test", "6d88e4cc-e755-4117-9a03-c30bbe51b9b9"],
  ["academics-admin-ui@issm.test", "d802b7e3-a63e-480a-b5db-e98765f12b98"],
  ["academics-coordinator-ui@issm.test", "b187c501-38ee-4a5c-ad49-ccb9a6f252b9"],
  ["academics-faculty-ui@issm.test", "abb3cdb0-c15e-4fa4-bc5a-2c607cd2279e"],
  ["academics-student-ui@issm.test", "6bd3ee13-7dec-40e6-9ad5-88bd635c6125"],
  ["admissions-admin-ui@issm.test", "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a"],
  ["admissions-counsellor-ui@issm.test", "d8bb4da8-bfc1-410d-bd5d-3010e7f2688d"],
  ["admissions-manager-ui@issm.test", "ffde43c1-1476-4298-829c-adcb0c2b236a"],
  ["admissions-officer-ui@issm.test", "df024234-4bb1-4791-b651-06e02b696a0c"],
  ["placements-admin-ui@issm.test", "35a14c77-3ced-43b6-9493-223dd69e7fbe"],
  ["placements-coordinator-ui@issm.test", "8c1fa4e5-c0a5-4e27-9082-3a08fa638c80"],
  ["placements-student-ui@issm.test", "0b030e93-56c5-4386-9ced-ae8a5a1f6e2f"],
];

/** 4 owner-verified QA fixtures (evidence ADMIN_VERIFIED, owner selection 2026-11-19). */
const ADMIN_VERIFIED = [
  ["academics-class-teacher-ui@issm.test", "beb3d61f-2441-4b3e-aeda-765af8867f63", "PR #261 E5 attendance QA fixture (scripts/qa/attendance-e5)"],
  ["p0.p010682301@issm-qa.test", "afd8c510-0b0d-4325-bf60-7d9cff2380da", "P0 audit QA student (issm-qa.test, ISSM-REG-2026-000009)"],
  ["pr301-confirm-gap-1793344586712@example.test", "d88d2f83-920d-4076-8b4e-28fd8ba12d52", "scripts/qa/pr301-qa-gap-acceptance.mjs generated student"],
  ["pr301-confirm-gap-1793344846231@example.test", "e177e56c-d6b4-460d-b08d-bccfc9b0e064", "scripts/qa/pr301-qa-gap-acceptance.mjs generated student"],
];

const COHORT = [
  ...MANIFEST.map(([email, id]) => ({ email, id, evidence: "PROVISION_MANIFEST", source: "provision manifest script" })),
  ...ADMIN_VERIFIED.map(([email, id, source]) => ({ email, id, evidence: "ADMIN_VERIFIED", source })),
];
const COHORT_IDS = COHORT.map((c) => c.id);
const CLASSIFY_REASON = "QA owner-approved cohort16 TEST classification 2026-11-19";

const MATRIX_ACTORS = [
  "academics-admin-ui@issm.test",
  "academics-faculty-ui@issm.test",
  "academics-coordinator-ui@issm.test",
  "academics-class-teacher-ui@issm.test",
  "academics-student-ui@issm.test",
  "placements-student-ui@issm.test",
  "admissions-admin-ui@issm.test",
  "placements-admin-ui@issm.test",
  "placements-coordinator-ui@issm.test",
  "gsa-ui@issm.test",
  "academics-student-qa@issm.test",
  "faculty-qa@issm.test",
  "xinst-b-student@xinst-qa-20261105.test",
];
const MATRIX_TABLES = [
  "users",
  "student_profiles",
  "faculty_profiles",
  "student_academic_enrolments",
  "academic_attendance_sessions",
  "academic_attendance_entries",
  "faculty_assignments",
  "section_class_teacher_assignments",
  "academic_assessments",
  "academic_assessment_marks",
  "academic_houses",
  "admission_leads",
  "admission_applicants",
  "admission_applications",
  "admission_confirmations",
  "admission_crm_tasks",
  "placement_companies",
  "placement_drives",
  "placement_student_identities",
  "placement_registrations",
  "placement_eligibility_snapshots",
  "user_module_access",
];

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const flagValue = (prefix) => argv.find((a) => a.startsWith(`${prefix}=`))?.slice(prefix.length + 1) ?? null;
const modes = ["--preflight", "--simulate-rollback", "--execute", "--verify"].filter(flag);
if (modes.length > 1) {
  console.error("REFUSED: choose exactly one mode.");
  process.exit(2);
}
const MODE = modes[0] ?? "--preflight";
for (const forbidden of ["--apply", "--commit", "--migration8", "--backfill"]) {
  if (flag(forbidden)) {
    console.error(`REFUSED: ${forbidden} is not supported. Migration 8 and backfill require a separate approval.`);
    process.exit(2);
  }
}

const ROOT = process.cwd();
const readEnv = (file) =>
  fs.existsSync(path.join(ROOT, file)) ? parseEnvContent(fs.readFileSync(path.join(ROOT, file), "utf8")) : {};
const qaEnv = readEnv(".env.qa.local");
const storageEnv = readEnv(".env.storage-qa.local");
const url = String(storageEnv.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const pat = String(storageEnv.SUPABASE_ACCESS_TOKEN || "").trim();
if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF) || !pat) {
  console.error("REFUSED: Missing QA credentials or non-QA target.");
  process.exit(2);
}
if (MODE === "--execute") {
  if (flagValue("--confirm-qa") !== QA_PROJECT_REF) {
    console.error(`REFUSED: --execute requires --confirm-qa=${QA_PROJECT_REF}.`);
    process.exit(2);
  }
  if (!flagValue("--snapshot")) {
    console.error("REFUSED: --execute requires --snapshot=<file from --preflight>.");
    process.exit(2);
  }
}

async function mgmt(query, { readOnly }) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pat}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, read_only: readOnly }),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}
async function readQuery(sql) {
  const res = await mgmt(sql, { readOnly: true });
  if (!res.ok) throw new Error(`QA read-only SQL failed HTTP ${res.status}: ${res.text.slice(0, 600)}`);
  return JSON.parse(res.text);
}
async function backups() {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/backups`, {
    headers: { Authorization: `Bearer ${pat}` },
  });
  if (!res.ok) throw new Error(`backups HTTP ${res.status}`);
  return res.json();
}
function extractReport(text, marker) {
  let message = text;
  try {
    const outer = JSON.parse(text);
    if (typeof outer?.message === "string") message = outer.message;
  } catch {
    /* raw text */
  }
  const idx = message.indexOf(marker);
  if (idx === -1) return null;
  const after = message.slice(idx + marker.length);
  const start = after.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < after.length; i += 1) {
    const ch = after[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(after.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const idList = COHORT_IDS.map((id) => `'${id}'`).join(", ");

async function loadState() {
  const [users, scopes, memberships, ledger, schema, audit, m8cols] = await Promise.all([
    readQuery(`select id, email, full_name, status, institution_id, data_class, data_class_evidence, data_class_verified_at, data_class_verified_by, created_at from public.users order by id`),
    readQuery(`select id, institution_id, kind, label, owner_user_id from public.data_scopes order by id`),
    readQuery(`select scope_id, user_id from public.data_scope_memberships order by scope_id, user_id`),
    readQuery(`select count(*)::int as n, max(version) as latest from supabase_migrations.schema_migrations`),
    readQuery(`select
        (to_regprocedure('public.classify_user_data_class(uuid,text,text,text)') is not null) as has_classify_fn,
        exists(select 1 from pg_trigger where tgname = 'users_sync_data_scope_membership' and not tgisinternal) as has_sync_trigger,
        exists(select 1 from pg_trigger where tgname = 'users_guard_data_class' and not tgisinternal) as has_guard_trigger`),
    readQuery(`select count(*)::int as classify_audit_rows, (select count(*)::int from public.audit_logs) as audit_total from public.audit_logs where action = 'USER_DATA_CLASS_CLASSIFIED'`),
    readQuery(`select count(*)::int as scope_id_columns from information_schema.columns where table_schema = 'public' and column_name = 'scope_id' and table_name <> 'data_scope_memberships'`),
  ]);
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        users: users.map((u) => [u.id, u.email, u.status, u.institution_id, u.data_class, u.data_class_evidence, u.data_class_verified_at]),
        scopes,
        memberships,
        ledger: ledger[0].n,
      }),
    )
    .digest("hex");
  return { users, scopes, memberships, ledger: ledger[0], schema: schema[0], audit: audit[0], scopeIdColumns: m8cols[0].scope_id_columns, digest };
}

function evaluateCohort(state) {
  const byId = new Map(state.users.map((u) => [u.id, u]));
  const problems = [];
  const rows = COHORT.map((c) => {
    const u = byId.get(c.id);
    if (!u) problems.push(`${c.email}: UUID not found`);
    else {
      if (String(u.email).toLowerCase() !== c.email) problems.push(`${c.email}: email mismatch (${u.email})`);
      if (u.institution_id !== ISSM_INSTITUTION_ID) problems.push(`${c.email}: not in ISSM institution`);
      if (u.status !== "ACTIVE") problems.push(`${c.email}: status ${u.status}`);
      if (!SYNTHETIC_EMAIL.test(String(u.email))) problems.push(`${c.email}: email domain is not synthetic`);
      if (u.data_class !== "UNKNOWN" || u.data_class_evidence) problems.push(`${c.email}: already classified (${u.data_class})`);
    }
    return { email: c.email, uuid: c.id, fullName: u?.full_name ?? null, createdAt: u?.created_at ?? null, institutionId: u?.institution_id ?? null, dataClassNow: u?.data_class ?? null, plannedEvidence: c.evidence, evidenceSource: c.source };
  });
  const others = state.users.filter((u) => !COHORT_IDS.includes(u.id));
  const nonSynthetic = state.users.filter((u) => !SYNTHETIC_EMAIL.test(String(u.email))).map((u) => u.email);
  if (nonSynthetic.length > 0) problems.push(`non-synthetic public.users present: ${nonSynthetic.join(", ")}`);
  if (others.some((u) => u.data_class !== "UNKNOWN")) problems.push("a non-cohort account is not UNKNOWN");
  if (state.users.length !== 38) problems.push(`expected 38 users, found ${state.users.length}`);
  if (state.scopes.length !== 2 || state.scopes.some((s) => s.kind !== "REAL" || !REAL_SCOPE_IDS.includes(s.id))) problems.push("scope registry differs from the 2 REAL scopes");
  if (state.memberships.length !== 0) problems.push("data_scope_memberships is not empty");
  if (state.ledger.n !== 190) problems.push(`ledger entries ${state.ledger.n} (expected 190)`);
  if (state.scopeIdColumns !== 0) problems.push("scope_id columns already exist (Migration 8 appears applied)");
  if (!state.schema.has_classify_fn || !state.schema.has_sync_trigger || !state.schema.has_guard_trigger) problems.push("classification function/triggers missing");
  return { rows, others: others.map((u) => ({ email: u.email, uuid: u.id, institutionId: u.institution_id, dataClass: u.data_class })), nonSynthetic, problems };
}

async function loadDualGrant() {
  const rows = await readQuery(`
    select
      (select json_agg(json_build_object('id', id, 'module', module, 'status', status) order by module) from public.user_module_access where user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125') as module_access,
      (select json_agg(r.code) from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125') as roles,
      (select id from public.student_profiles where user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125') as student_profile_id,
      (select count(*)::int from public.placement_student_identities where student_profile_id = (select id from public.student_profiles where user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125')) as placement_identity_rows`);
  const g = rows[0];
  const access = g.module_access ?? [];
  const valid =
    access.some((a) => a.module === "ACADEMICS" && a.status === "ACTIVE") &&
    access.some((a) => a.module === "PLACEMENTS" && a.status === "ACTIVE" && a.id === "ad41c6f0-42a0-4dd0-b887-913310c77048") &&
    (g.roles ?? []).includes("STUDENT") &&
    g.student_profile_id === "363f25cd-d1e4-4b35-afab-42534ff6420b" &&
    g.placement_identity_rows === 1;
  return { valid, ...g };
}

function classifyStatements() {
  return COHORT.map(
    (c) =>
      `select public.classify_user_data_class('${c.id}'::uuid, 'TEST', '${c.evidence}', '${CLASSIFY_REASON} (${c.email})');`,
  );
}
const MEMBERSHIP_SQL = `insert into public.data_scope_memberships (scope_id, user_id)
select s.id, u.id
from public.data_scopes s
cross join public.users u
where s.kind = 'TEST'
  and s.institution_id = '${ISSM_INSTITUTION_ID}'
  and s.owner_user_id = any(array[${idList}]::uuid[])
  and u.id = any(array[${idList}]::uuid[])
on conflict do nothing;`;
const REVERSAL_SQL = `do $rev$
declare v_id uuid;
begin
  foreach v_id in array array[${idList}]::uuid[] loop
    perform public.classify_user_data_class(v_id, 'UNKNOWN', null, 'QA cohort16 reversal');
  end loop;
  delete from public.data_scope_memberships
   where scope_id in (select id from public.data_scopes where kind = 'TEST' and owner_user_id = any(array[${idList}]::uuid[]));
  delete from public.data_scopes
   where kind = 'TEST' and owner_user_id = any(array[${idList}]::uuid[]);
end $rev$;`;

const EXPECTED = { testUsers: 16, unknownUsers: 22, realUsers: 0, scopes: 18, testScopes: 16, memberships: 256, realScopeMemberships: 0 };

const COHORT_JSON = JSON.stringify(COHORT.map((c) => ({ id: c.id, email: c.email, evidence: c.evidence }))).replace(/'/g, "''");
const ASSERT_BLOCK = `
  select count(*) filter (where data_class = 'TEST'), count(*) filter (where data_class = 'UNKNOWN'), count(*) filter (where data_class = 'REAL')
    into v_test, v_unknown, v_real from public.users;
  select count(*), count(*) filter (where kind = 'TEST') into v_scopes, v_test_scopes from public.data_scopes;
  select count(*), count(*) filter (where s.kind = 'REAL') into v_members, v_real_members
    from public.data_scope_memberships m join public.data_scopes s on s.id = m.scope_id;
  if v_test <> ${EXPECTED.testUsers} or v_unknown <> ${EXPECTED.unknownUsers} or v_real <> ${EXPECTED.realUsers}
     or v_scopes <> ${EXPECTED.scopes} or v_test_scopes <> ${EXPECTED.testScopes}
     or v_members <> ${EXPECTED.memberships} or v_real_members <> ${EXPECTED.realScopeMemberships} then
    raise exception 'POSTCONDITION_FAILED test=% unknown=% real=% scopes=% testScopes=% members=% realMembers=%',
      v_test, v_unknown, v_real, v_scopes, v_test_scopes, v_members, v_real_members;
  end if;
  if exists (
    select 1 from public.data_scope_memberships m
    join public.data_scopes s on s.id = m.scope_id
    where s.institution_id <> '${ISSM_INSTITUTION_ID}' or s.kind <> 'TEST'
       or m.user_id <> all(array[${idList}]::uuid[])
  ) then
    raise exception 'POSTCONDITION_FAILED membership outside cohort/TEST/ISSM';
  end if;`;
const DECLARE_BLOCK = `
  v_cohort jsonb := '${COHORT_JSON}'::jsonb;
  v_item jsonb;
  v_test int; v_unknown int; v_real int; v_scopes int; v_test_scopes int; v_members int; v_real_members int;`;
const APPLY_BLOCK = `
  if (select count(*) from public.users) <> 38
     or (select count(*) from public.users where data_class <> 'UNKNOWN') <> 0
     or (select count(*) from public.data_scopes) <> 2
     or (select count(*) from public.data_scope_memberships) <> 0 then
    raise exception 'PRECONDITION_FAILED QA state drifted';
  end if;
  for v_item in select * from jsonb_array_elements(v_cohort) loop
    perform public.classify_user_data_class(
      (v_item->>'id')::uuid, 'TEST', v_item->>'evidence',
      '${CLASSIFY_REASON} (' || (v_item->>'email') || ')');
  end loop;
  ${MEMBERSHIP_SQL}
  ${ASSERT_BLOCK}`;

const EXECUTE_SQL = `do $cohort16$
declare${DECLARE_BLOCK}
begin${APPLY_BLOCK}
end $cohort16$;`;

const MATRIX_FUNCTIONS = `
create or replace function pg_temp.qa_as(p_email text) returns uuid language plpgsql as $f$
declare v_uid uuid;
begin
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  select u.id into v_uid from public.users u where lower(u.email) = lower(p_email);
  if v_uid is null then raise exception 'Actor missing: %', p_email; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid::text, 'role', 'authenticated', 'aud', 'authenticated')::text, true);
  return v_uid;
end $f$;
create or replace function pg_temp.qa_count(p_tbl text) returns int language plpgsql as $f$
declare v int;
begin
  execute format('select count(*)::int from public.%I', p_tbl) into v;
  return v;
exception when others then
  return -1;
end $f$;
create or replace function pg_temp.qa_matrix() returns jsonb language plpgsql as $f$
declare
  v_actor text; v_tbl text; v_row jsonb; v_all jsonb := '{}'::jsonb;
begin
  foreach v_actor in array array[${MATRIX_ACTORS.map((a) => `'${a}'`).join(", ")}] loop
    perform pg_temp.qa_as(v_actor);
    v_row := '{}'::jsonb;
    foreach v_tbl in array array[${MATRIX_TABLES.map((t) => `'${t}'`).join(", ")}] loop
      v_row := v_row || jsonb_build_object(v_tbl, pg_temp.qa_count(v_tbl));
    end loop;
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
    v_all := v_all || jsonb_build_object(v_actor, v_row);
  end loop;
  return v_all;
end $f$;`;

const SIMULATE_SQL = `BEGIN;
${MATRIX_FUNCTIONS}
DO $sim$
declare${DECLARE_BLOCK}
  v_before jsonb; v_after jsonb;
begin
  v_before := pg_temp.qa_matrix();${APPLY_BLOCK}
  v_after := pg_temp.qa_matrix();
  raise exception 'COHORT16_REPORT:%', jsonb_build_object('before', v_before, 'after', v_after)::text using errcode = 'P0001';
end $sim$;
ROLLBACK;`;
const VERIFY_SQL = `BEGIN;
${MATRIX_FUNCTIONS}
DO $ver$
begin
  raise exception 'COHORT16_REPORT:%', jsonb_build_object('after', pg_temp.qa_matrix())::text using errcode = 'P0001';
end $ver$;
ROLLBACK;`;

function assertRollbackOnly(sql, { allowDml }) {
  const ok = sql.trimStart().startsWith("BEGIN;") && sql.trimEnd().endsWith("ROLLBACK;") && !/\bcommit\b/i.test(sql) && sql.includes("COHORT16_REPORT:");
  const dml = /\b(insert\s+into|update\s+public|delete\s+from|truncate|drop\s+(table|policy|trigger)|alter\s+table|grant\s|revoke\s)/i.test(sql);
  if (!ok || (!allowDml && dml)) {
    console.error("REFUSED: generated SQL failed rollback-only structural assertions.");
    process.exit(2);
  }
}

function diffMatrix(before, after) {
  const out = {};
  for (const actor of Object.keys(after)) {
    const rows = {};
    for (const tbl of Object.keys(after[actor])) {
      const b = before?.[actor]?.[tbl];
      const a = after[actor][tbl];
      if (b !== a) rows[tbl] = `${b} -> ${a}`;
    }
    out[actor] = rows;
  }
  return out;
}

async function dbStateChecks() {
  const rows = await readQuery(`
    select
      (select count(*)::int from public.users where data_class = 'TEST') as test_users,
      (select count(*)::int from public.users where data_class = 'UNKNOWN') as unknown_users,
      (select count(*)::int from public.users where data_class = 'REAL') as real_users,
      (select count(*)::int from public.users where data_class = 'TEST' and id = any(array[${idList}]::uuid[])) as test_users_in_cohort,
      (select count(*)::int from public.users where data_class = 'TEST' and data_class_evidence = 'PROVISION_MANIFEST') as manifest_evidence,
      (select count(*)::int from public.users where data_class = 'TEST' and data_class_evidence = 'ADMIN_VERIFIED') as admin_verified_evidence,
      (select count(*)::int from public.data_scopes) as scopes,
      (select count(*)::int from public.data_scopes where kind = 'TEST') as test_scopes,
      (select count(*)::int from public.data_scope_memberships) as memberships,
      (select count(*)::int from public.data_scope_memberships m join public.data_scopes s on s.id = m.scope_id where s.kind = 'REAL') as real_scope_memberships,
      (select count(*)::int from public.data_scopes where id = any(array[${REAL_SCOPE_IDS.map((s) => `'${s}'`).join(", ")}]::uuid[]) and kind = 'REAL') as real_scopes_intact,
      (select count(*)::int from public.users where institution_id = '${XINST_B_INSTITUTION_ID}' and data_class <> 'UNKNOWN') as xinst_b_classified,
      (select count(*)::int from public.audit_logs where action = 'USER_DATA_CLASS_CLASSIFIED') as classify_audit_rows,
      (select count(*)::int from supabase_migrations.schema_migrations) as ledger_total,
      (select count(*)::int from information_schema.columns where table_schema = 'public' and column_name = 'scope_id' and table_name <> 'data_scope_memberships') as scope_id_columns`);
  return rows[0];
}

function printJson(obj) {
  console.log(JSON.stringify(obj, null, 2));
}

if (MODE === "--preflight") {
  const [state, dual, backupInfo, authUsers] = await Promise.all([
    loadState(),
    loadDualGrant(),
    backups(),
    readQuery(`select id, email, created_at, last_sign_in_at, email_confirmed_at is not null as confirmed, raw_app_meta_data->>'provider' as provider from auth.users order by id`),
  ]);
  const evaluation = evaluateCohort(state);
  const authNonSynthetic = authUsers.filter((a) => !SYNTHETIC_EMAIL.test(String(a.email))).map((a) => a.email);
  const cohortAuth = COHORT.map((c) => {
    const a = authUsers.find((x) => x.id === c.id);
    return { email: c.email, authEmailMatches: String(a?.email ?? "").toLowerCase() === c.email, confirmed: a?.confirmed ?? false, provider: a?.provider ?? null, createdAt: a?.created_at ?? null, lastSignInAt: a?.last_sign_in_at ?? null };
  });
  const problems = [...evaluation.problems];
  if (!dual.valid) problems.push("dual-module student grant is not valid");
  if (authNonSynthetic.length > 0) problems.push(`non-synthetic auth.users: ${authNonSynthetic.join(", ")}`);
  for (const c of cohortAuth) if (!c.authEmailMatches) problems.push(`${c.email}: auth.users email mismatch`);
  const orphanAuth = authUsers.filter((a) => !state.users.some((u) => u.id === a.id)).map((a) => a.email);

  const snapshotTables = ["institutions", "campuses", "users", "data_scopes", "data_scope_memberships", "user_roles", "user_module_access", "user_module_roles", "user_campus_access", "student_profiles", "faculty_profiles"];
  const snapshot = {};
  for (const t of snapshotTables) {
    const res = await mgmt(`select to_jsonb(t) as row from public.${t} t`, { readOnly: true });
    snapshot[t] = res.ok ? JSON.parse(res.text).map((r) => r.row) : { error: `HTTP ${res.status}` };
  }
  const completed = (backupInfo.backups ?? []).filter((b) => b.status === "COMPLETED");
  const snapshotDoc = {
    kind: "QA_COHORT16_LOGICAL_SNAPSHOT",
    qaRef: QA_PROJECT_REF,
    takenAt: new Date().toISOString(),
    stateDigest: state.digest,
    ledger: state.ledger,
    auditClassifyRows: state.audit,
    authUsers,
    tables: snapshot,
    physicalBackupCheckpoint: completed[0] ?? null,
    reversalSql: REVERSAL_SQL,
  };
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
  const file = path.join(SNAPSHOT_DIR, `qa-cohort16-${snapshotDoc.takenAt.replace(/[:.]/g, "-")}.json`);
  const body = JSON.stringify(snapshotDoc, null, 2);
  fs.writeFileSync(file, body, { encoding: "utf8", mode: 0o600 });
  const fileSha256 = createHash("sha256").update(body).digest("hex");

  printJson({
    mode: "PREFLIGHT_READ_ONLY",
    qaRef: QA_PROJECT_REF,
    readyForApproval: problems.length === 0,
    problems,
    cohort: evaluation.rows,
    cohortAuth,
    genuineUserCheck: {
      publicUsersTotal: state.users.length,
      publicUsersNonSynthetic: evaluation.nonSynthetic,
      authUsersTotal: authUsers.length,
      authUsersNonSynthetic: authNonSynthetic,
      authUsersWithoutPublicRow: orphanAuth,
      note: "Synthetic-domain + provisioning provenance evidence only; owner must confirm no human college user owns these accounts.",
    },
    remainingUnknownAccounts: evaluation.others,
    dualModuleStudentGrant: dual,
    qaState: { ledger: state.ledger, scopes: state.scopes.length, memberships: state.memberships.length, scopeIdColumns: state.scopeIdColumns, schema: state.schema, auditClassifyRows: state.audit },
    recoveryCheckpoint: {
      logicalSnapshotFile: file,
      logicalSnapshotSha256: fileSha256,
      stateDigest: state.digest,
      physicalBackup: completed[0] ?? null,
      pitrEnabled: Boolean(backupInfo.pitr_enabled),
      walgEnabled: Boolean(backupInfo.walg_enabled),
    },
    proposedMutations: {
      singleAtomicStatement: "DO block (all-or-nothing; PRECONDITION/POSTCONDITION assertions raise and roll back)",
      classify: classifyStatements(),
      membershipSql: MEMBERSHIP_SQL,
      expectedAfter: EXPECTED,
      expectedAuditRowsAdded: 16,
      untouched: "22 other accounts stay UNKNOWN; both REAL scopes unchanged; no operational table, scope_id column, RLS policy or migration is changed",
      reversalSql: REVERSAL_SQL,
    },
    executeCommand: `node scripts/qa/classify-qa-cohort16.mjs --execute --confirm-qa=${QA_PROJECT_REF} --snapshot="${file}"`,
  });
} else if (MODE === "--simulate-rollback") {
  assertRollbackOnly(SIMULATE_SQL, { allowDml: true });
  const state = await loadState();
  const evaluation = evaluateCohort(state);
  if (evaluation.problems.length > 0) {
    printJson({ mode: "SIMULATE_REFUSED", problems: evaluation.problems });
    process.exitCode = 1;
  } else {
    const res = await mgmt(SIMULATE_SQL, { readOnly: false });
    const report = extractReport(res.text, "COHORT16_REPORT:");
    const post = await loadState();
    const unchanged = post.digest === state.digest && post.scopeIdColumns === 0;
    if (!unchanged) throw new Error("CRITICAL: QA state changed after rollback-only simulation");
    if (!report) {
      console.error("No COHORT16_REPORT returned:", res.status, res.text.slice(0, 1500));
      process.exitCode = 1;
    } else {
      printJson({ mode: "SIMULATE_ROLLBACK_ONLY", zeroCommittedMutations: true, stateDigest: post.digest, matrixDiff: diffMatrix(report.before, report.after), before: report.before, after: report.after });
    }
  }
} else if (MODE === "--verify") {
  assertRollbackOnly(VERIFY_SQL, { allowDml: false });
  const [dbState, dual] = await Promise.all([dbStateChecks(), loadDualGrant()]);
  const dbOk =
    dbState.test_users === 16 && dbState.test_users_in_cohort === 16 && dbState.unknown_users === 22 && dbState.real_users === 0 &&
    dbState.manifest_evidence === 12 && dbState.admin_verified_evidence === 4 && dbState.scopes === 18 && dbState.test_scopes === 16 &&
    dbState.memberships === 256 && dbState.real_scope_memberships === 0 && dbState.real_scopes_intact === 2 &&
    dbState.xinst_b_classified === 0 && dbState.ledger_total === 190 && dbState.scope_id_columns === 0;
  const res = await mgmt(VERIFY_SQL, { readOnly: false });
  const report = extractReport(res.text, "COHORT16_REPORT:");
  printJson({ mode: "VERIFY", dbOk, dbState, dualModuleStudentGrantValid: dual.valid, accessMatrix: report?.after ?? null });
  if (!dbOk || !dual.valid || !report) process.exitCode = 1;
} else if (MODE === "--execute") {
  const snapshotPath = path.resolve(flagValue("--snapshot"));
  if (!snapshotPath.startsWith(SNAPSHOT_DIR) || !fs.existsSync(snapshotPath)) {
    console.error("REFUSED: snapshot must exist inside .qa-snapshots/.");
    process.exit(2);
  }
  const snap = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
  if (snap.kind !== "QA_COHORT16_LOGICAL_SNAPSHOT" || snap.qaRef !== QA_PROJECT_REF) {
    console.error("REFUSED: snapshot is not a QA cohort16 snapshot for this project.");
    process.exit(2);
  }
  if (Date.now() - new Date(snap.takenAt).getTime() > SNAPSHOT_MAX_AGE_MS) {
    console.error("REFUSED: snapshot is older than 60 minutes. Re-run --preflight.");
    process.exit(2);
  }
  const state = await loadState();
  const evaluation = evaluateCohort(state);
  const dual = await loadDualGrant();
  const refused = state.digest !== snap.stateDigest || evaluation.problems.length > 0 || !dual.valid;
  if (refused) {
    printJson({ mode: "EXECUTE_REFUSED", digestMatchesSnapshot: state.digest === snap.stateDigest, problems: evaluation.problems, dualGrantValid: dual.valid });
    process.exitCode = 2;
  }
  const res = refused ? { ok: true, skipped: true } : await mgmt(EXECUTE_SQL, { readOnly: false });
  if (refused) {
    // nothing executed
  } else if (!res.ok) {
    printJson({ mode: "EXECUTE_FAILED_ATOMIC_ROLLBACK", status: res.status, message: res.text.slice(0, 1200) });
    const post = await loadState();
    console.log(JSON.stringify({ stateUnchanged: post.digest === state.digest }));
    process.exitCode = 1;
  } else {
    printJson({ mode: "EXECUTED_QA_COHORT16", qaRef: QA_PROJECT_REF, dbState: await dbStateChecks(), snapshotFile: snapshotPath, reversalSql: REVERSAL_SQL });
  }
}
