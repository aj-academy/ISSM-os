import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { resolveSqlTarget } from "./lib/sql-writer-guard.mjs";

const mode = process.argv[2] || "list";
const requestedMigration = process.argv[3] || "";
let PROJECT_REF = "";
try {
  const decision = resolveSqlTarget(process.env, {
    mode,
    migrationNames: mode === "apply-one" ? [requestedMigration] : [],
    root: process.cwd(),
  });
  PROJECT_REF = decision.projectRef;
} catch (error) {
  console.error(error instanceof Error ? error.message : "refused");
  process.exit(1);
}
const API = `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/migrations`;

const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";

function parseEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function isProductionLinkedEnv(map) {
  return [
    map.NEXT_PUBLIC_SUPABASE_URL,
    map.SUPABASE_URL,
    map.DATABASE_URL,
    map.SUPABASE_DB_URL,
    map.ISSM_QA_DATABASE_URL,
  ].some((value) => String(value ?? "").toLowerCase().includes(PRODUCTION_REF));
}

function loadLocalEnv(targetRef) {
  const qaFile = path.resolve(".env.storage-qa.local");
  const localFile = path.resolve(".env.local");
  if (targetRef !== PRODUCTION_REF) {
    if (process.env.ISSM_SKIP_QA_ENV_FILE !== "1" && existsSync(qaFile)) {
      const qaMap = parseEnvFile(qaFile);
      if (isProductionLinkedEnv(qaMap)) {
        throw new Error("refused: QA env file references production project");
      }
      return qaMap;
    }
    const localMap = parseEnvFile(localFile);
    if (isProductionLinkedEnv(localMap)) {
      return {};
    }
    return localMap;
  }
  return parseEnvFile(localFile);
}

function redact(text) {
  return String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "[REDACTED]");
}

const env = loadLocalEnv(PROJECT_REF);
const token = process.env.SUPABASE_ACCESS_TOKEN || env.SUPABASE_ACCESS_TOKEN || "";
if (!token.startsWith("sbp_")) {
  console.error("status=MISSING_PAT");
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/json",
  "Content-Type": "application/json",
};

const listRes = await fetch(API, { headers });
console.log(`list_status=${listRes.status}`);
const listText = await listRes.text();
if (listRes.status !== 200) {
  console.error(redact(listText).slice(0, 400));
  process.exit(1);
}

let remote = [];
try {
  remote = JSON.parse(listText);
} catch {
  console.error("list_parse=FAIL");
  process.exit(1);
}

const remoteRows = Array.isArray(remote) ? remote : [];
const remoteNames = new Set(
  remoteRows.map((row) => String(row.version ?? row.name ?? row)),
);
const remoteVersions = new Set(
  remoteRows.map((row) => String(row.version ?? "")).filter(Boolean),
);
const remoteMigrationNames = new Set(
  remoteRows.map((row) => String(row.name ?? "")).filter(Boolean),
);

/** True when ledger already has this file by version or exact Management API name. */
function isRemoteMigrationPresent(fileBase) {
  const versionPrefix = /^(\d{14})/.exec(fileBase)?.[1] || "";
  if (versionPrefix && remoteVersions.has(versionPrefix)) return true;
  if (remoteMigrationNames.has(fileBase)) return true;
  if (remoteMigrationNames.has(`${fileBase}.sql`)) return true;
  if (remoteNames.has(fileBase) || remoteNames.has(`${fileBase}.sql`)) return true;
  // Management API may store the basename (with or without .sql) while stamping
  // a different apply-time version. Match the full basename only — never the
  // bare 14-digit prefix, which collides with unrelated migrations.
  return false;
}

console.log(`remote_count=${remoteNames.size}`);
if (remoteNames.size) {
  console.log(`remote_versions=${[...remoteVersions].join(",")}`);
}

const dir = path.resolve("supabase/migrations");
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

if (mode === "rls") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: `
        select c.relname as table_name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
        order by c.relname
      `,
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const rows = JSON.parse(await queryRes.text());
  let missing = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const ok = row.rls && row.forced;
    if (!ok) missing += 1;
    console.log(`table=${row.table_name} rls=${row.rls} forced=${row.forced}`);
  }
  console.log(`rls_not_forced=${missing}`);
  process.exit(0);
}

if (mode === "policies") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: `
        select schemaname, tablename, policyname, roles::text as roles, cmd, qual, with_check
        from pg_policies
        where schemaname = 'public'
        order by tablename, policyname
      `,
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const rows = JSON.parse(await queryRes.text());
  const list = Array.isArray(rows) ? rows : [];
  console.log(`policy_count=${list.length}`);
  let dangerous = 0;
  for (const row of list) {
    const qual = String(row.qual || "");
    const check = String(row.with_check || "");
    const open = /^(true)$/i.test(qual.trim()) || /^(true)$/i.test(check.trim());
    if (open) {
      dangerous += 1;
      console.log(`DANGEROUS table=${row.tablename} policy=${row.policyname} cmd=${row.cmd} qual=${qual} with_check=${check}`);
    }
  }
  console.log(`dangerous_open_policies=${dangerous}`);
  process.exit(0);
}

if (mode === "fixtures") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: `
        select 'programmes' as kind, code, name from public.programmes where code in ('TEST_PA','TEST_PB')
        union all
        select 'batches', name, code from public.batches where name in ('TEST_BATCH_A','TEST_BATCH_B')
        union all
        select 'sections', name, code from public.sections where name in ('TEST_SECTION_A','TEST_SECTION_B')
        union all
        select 'subjects', code, name from public.subjects where code in ('TEST_SUBJECT_A','TEST_SUBJECT_B')
        union all
        select 'email.events', key, value::text from public.app_settings where key = 'email.events'
      `,
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const rows = JSON.parse(await queryRes.text());
  for (const row of Array.isArray(rows) ? rows : []) {
    const value = String(row.name || "").slice(0, 180);
    console.log(`kind=${row.kind} code=${row.code} value=${value}`);
  }
  process.exit(0);
}

if (mode === "advisors") {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/advisors/security`, {
    headers: { Authorization: headers.Authorization, Accept: "application/json" },
  });
  console.log(`advisor_status=${res.status}`);
  const text = await res.text();
  if (!res.ok) {
    console.log(`advisor_body=${redact(text).slice(0, 400)}`);
    process.exit(res.status === 403 ? 0 : 1);
  }
  const data = JSON.parse(text);
  const lints = Array.isArray(data?.lints) ? data.lints : Array.isArray(data) ? data : [];
  console.log(`advisor_count=${lints.length}`);
  for (const lint of lints) {
    const level = lint.level || lint.severity || "UNKNOWN";
    const title = lint.title || lint.name || "unnamed";
    const entity = lint.metadata?.entity || lint.metadata?.name || lint.metadata?.schema || "";
    console.log(`advisor level=${level} name=${lint.name || "none"} title=${title} entity=${entity}`);
  }
  process.exit(0);
}

if (mode === "secdef") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: `
        select p.proname as name, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as security_definer
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in (
            'set_updated_at','current_app_user_id','assert_same_institution_programme',
            'assert_batch_academic_year_institution','assert_section_hierarchy','assert_subject_semester_hierarchy',
            'assert_enrolment_hierarchy','assert_assignment_hierarchy','notifications_protect_immutable_columns',
            'timetable_times_overlap','timetable_notification_copy','handle_new_auth_user','rls_auto_enable'
          )
        order by p.proname
      `,
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const rows = JSON.parse(await queryRes.text());
  for (const row of Array.isArray(rows) ? rows : []) {
    console.log(`fn=${row.name} args=${row.args} secdef=${row.security_definer}`);
  }
  process.exit(0);
}

if (mode === "users") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query:
        "select u.email, u.status, r.code as role from public.users u left join public.user_roles ur on ur.user_id = u.id left join public.roles r on r.id = ur.role_id order by u.email",
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const queryText = await queryRes.text();
  if (!queryRes.ok) {
    console.error(redact(queryText).slice(0, 400));
    process.exit(1);
  }
  const rows = JSON.parse(queryText);
  console.log(`user_count=${Array.isArray(rows) ? rows.length : 0}`);
  for (const row of Array.isArray(rows) ? rows : []) {
    console.log(`label_email_host=${String(row.email || "").split("@")[1] || "none"} status=${row.status} role=${row.role}`);
  }
  process.exit(0);
}

if (mode === "authcols") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query:
        "select column_name, is_nullable, column_default from information_schema.columns where table_schema = 'auth' and table_name = 'users' order by ordinal_position",
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const queryText = await queryRes.text();
  if (!queryRes.ok) {
    console.error(redact(queryText).slice(0, 400));
    process.exit(1);
  }
  const rows = JSON.parse(queryText);
  console.log(
    (Array.isArray(rows) ? rows : [])
      .map((row) => `${row.column_name}:${row.is_nullable}`)
      .join(","),
  );
  process.exit(0);
}

if (mode === "reload") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query: "notify pgrst, 'reload schema'" }),
  });
  console.log(`reload_status=${queryRes.status}`);
  process.exit(queryRes.ok ? 0 : 1);
}

if (mode === "tables") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query:
        "select tablename from pg_tables where schemaname = 'public' order by tablename",
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const queryText = await queryRes.text();
  if (!queryRes.ok) {
    console.error(redact(queryText).slice(0, 400));
    process.exit(1);
  }
  const rows = JSON.parse(queryText);
  const names = (Array.isArray(rows) ? rows : []).map((row) => row.tablename).join(",");
  console.log(`public_tables=${names || "(none)"}`);
  process.exit(0);
}

if (mode === "apply-one") {
  const file = process.argv[3];
  if (!file || !files.includes(file)) {
    console.error("usage: apply-one <migration-file.sql>");
    process.exit(1);
  }
  const version = file.replace(/\.sql$/, "");
  if (isRemoteMigrationPresent(version)) {
    console.log(`skip_already_applied=${file}`);
    process.exit(0);
  }
  const query = readFileSync(path.join(dir, file), "utf8");
  const applyRes = await fetch(API, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: version, query }),
  });
  const applyText = await applyRes.text();
  if (!applyRes.ok) {
    console.error(`apply_fail=${file}`);
    console.error(`http=${applyRes.status}`);
    console.error(redact(applyText).slice(0, 800));
    process.exit(1);
  }
  console.log(`applied=${file}`);
  process.exit(0);
}

if (mode === "constraints") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: `
        select c.conname, c.conrelid::regclass::text as table_name
        from pg_constraint c
        join pg_namespace n on n.oid = c.connamespace
        where n.nspname = 'public'
          and c.conname in (
            'notifications_event_user_uidx',
            'email_deliveries_idempotency_uidx',
            'email_deliveries_event_user_template_uidx',
            'notification_operations_pkey',
            'student_profiles_institution_register_uidx',
            'faculty_profiles_institution_employee_uidx'
          )
        union all
        select i.relname, t.relname
        from pg_index x
        join pg_class i on i.oid = x.indexrelid
        join pg_class t on t.oid = x.indrelid
        join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = 'public'
          and x.indisunique
          and i.relname in (
            'notifications_event_user_uidx',
            'email_deliveries_idempotency_uidx',
            'email_deliveries_event_user_template_uidx',
            'student_profiles_institution_register_uidx',
            'faculty_profiles_institution_employee_uidx',
            'student_academic_enrolments_one_active_uidx',
            'faculty_assignments_active_duplicate_uidx'
          )
        order by 1
      `,
    }),
  });
  const text = await queryRes.text();
  console.log(`constraints_http=${queryRes.status}`);
  if (!queryRes.ok) {
    console.error(redact(text).slice(0, 800));
    process.exit(1);
  }
  const rows = JSON.parse(text);
  const names = (Array.isArray(rows) ? rows : []).map((row) => String(row.conname || row.relname || ""));
  console.log(`unique_objects=${names.join(",") || "(none)"}`);
  const required = [
    "notifications_event_user_uidx",
    "email_deliveries_idempotency_uidx",
    "email_deliveries_event_user_template_uidx",
    "student_academic_enrolments_one_active_uidx",
    "faculty_assignments_active_duplicate_uidx",
    "student_profiles_institution_register_uidx",
    "faculty_profiles_institution_employee_uidx",
  ];
  const missing = required.filter((name) => !names.includes(name));
  console.log(`constraints_missing=${missing.join(",") || "(none)"}`);
  process.exit(missing.length ? 1 : 0);
}

if (mode === "list") {
  console.log(`local_files=${files.join(",")}`);
  process.exit(0);
}

if (mode !== "apply") {
  console.error("usage: list | apply | apply-one <file.sql>");
  process.exit(1);
}

for (const file of files) {
  const version = file.replace(/\.sql$/, "");
  if (isRemoteMigrationPresent(version)) {
    console.log(`skip=${file}`);
    continue;
  }
  const query = readFileSync(path.join(dir, file), "utf8");
  const applyRes = await fetch(API, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: version, query }),
  });
  const applyText = await applyRes.text();
  if (!applyRes.ok) {
    console.error(`apply_fail=${file}`);
    console.error(`http=${applyRes.status}`);
    console.error(redact(applyText).slice(0, 800));
    process.exit(1);
  }
  console.log(`applied=${file}`);
}

console.log("apply_status=OK");
