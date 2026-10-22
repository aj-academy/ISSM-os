/**
 * Phase 8G — reset compromised development identities (DEV project only).
 *
 * Usage:
 *   npm run identities:dry-run
 *     Default. DRY_RUN=1. Reports old identities + dependent counts. Never deletes.
 *
 *   CONFIRM_DEV_IDENTITY_RESET=true DRY_RUN=0 npm run identities:reset
 *     Destructive cleanup of compromised @issm.test identities on the known DEV project.
 *
 * Safety:
 *   - Refuses unless NEXT_PUBLIC_SUPABASE_URL host contains ulfpefapjpglqrqbmgxp
 *     OR ISSM_ALLOW_DEV_PROVISION=1 (API still targets that project ref only).
 *   - Destructive path requires CONFIRM_DEV_IDENTITY_RESET=true and DRY_RUN!=1.
 *   - Never prints passwords. Never truncates tables. Never deletes TEST_* programmes.
 *
 * Requires: SUPABASE_ACCESS_TOKEN, NEXT_PUBLIC_SUPABASE_URL (from env or .env.local).
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertProductionIdentityWriterRefused } from "./lib/refuse-production-migration-writer.mjs";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

const FIXED_COMPROMISED_EMAILS = [
  "super-admin@issm.test",
  "academics-admin@issm.test",
  "admissions-admin@issm.test",
  "placements-admin@issm.test",
  "coordinator-a@issm.test",
  "coordinator-b@issm.test",
  "faculty-a@issm.test",
  "faculty-b@issm.test",
  "student-a@issm.test",
  "student-b@issm.test",
  "inactive-student@issm.test",
];

const OFFICER_EMAIL_ENV_KEYS = ["E2E_ADMISSIONS_OFFICER_EMAIL", "E2E_PLACEMENTS_OFFICER_EMAIL"];

function loadEnvFile() {
  const map = {};
  if (!existsSync(ENV_FILE)) return map;
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1);
  }
  return map;
}

function applyEnv(map) {
  for (const [key, value] of Object.entries(map)) {
    if (process.env[key] === undefined && typeof value === "string") {
      process.env[key] = value.replace(/^['"]|['"]$/g, "");
    }
  }
}

function redact(text) {
  return String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/sb_publishable_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED]");
}

function required(name) {
  const value = (process.env[name] ?? "").replace(/^['"]|['"]$/g, "");
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

function sqlLit(value) {
  if (value == null) return "null";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function assertDevProjectAllowed(supabaseUrl) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [supabaseUrl, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
}

function collectTargetEmails(envMap) {
  const emails = new Set(FIXED_COMPROMISED_EMAILS.map((e) => e.toLowerCase()));
  for (const key of OFFICER_EMAIL_ENV_KEYS) {
    const raw = (process.env[key] || envMap[key] || "").replace(/^['"]|['"]$/g, "").trim();
    if (raw && raw.includes("@")) emails.add(raw.toLowerCase());
  }
  return [...emails].sort();
}

async function runQuery(pat, query) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`query_http_${res.status}:${redact(text).slice(0, 400)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`query_parse_fail:${redact(text).slice(0, 200)}`);
  }
}

async function applySql(pat, name, query) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/migrations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name, query }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`sql_http_${res.status}:${redact(text).slice(0, 400)}`);
  }
}

function buildReportQuery(emails) {
  const list = emails.map(sqlLit).join(", ");
  return `
select
  lower(a.email) as email,
  a.id::text as auth_id,
  coalesce(u.status, '(no public.users)') as app_user_status,
  coalesce((
    select string_agg(uma.module || ':' || uma.status, ', ' order by uma.module)
    from public.user_module_access uma
    where uma.user_id = a.id
  ), '') as modules,
  coalesce((
    select string_agg(r.code || ':' || ur.status, ', ' order by r.code)
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = a.id
  ), '') as roles,
  (select count(*)::int from public.student_profiles sp where sp.user_id = a.id) as student_profiles,
  (select count(*)::int from public.faculty_profiles fp where fp.user_id = a.id) as faculty_profiles
from auth.users a
left join public.users u on u.id = a.id
where lower(a.email) in (${list})
order by lower(a.email);
`;
}

function buildDeleteSql(emails) {
  const arrayLit = `array[${emails.map(sqlLit).join(", ")}]::text[]`;
  return `
do $$
declare
  target_ids uuid[];
  fk record;
  col_nullable boolean;
begin
  select coalesce(array_agg(id), array[]::uuid[])
  into target_ids
  from auth.users
  where lower(email) = any(${arrayLit});

  if cardinality(target_ids) = 0 then
    raise notice 'phase08g_reset: no matching auth.users';
    return;
  end if;

  -- Role / access grants
  if to_regclass('public.user_role_scopes') is not null then
    delete from public.user_role_scopes urs
    using public.user_roles ur
    where urs.user_role_id = ur.id
      and ur.user_id = any(target_ids);
  end if;

  if to_regclass('public.user_module_roles') is not null then
    delete from public.user_module_roles where user_id = any(target_ids);
  end if;

  if to_regclass('public.user_module_access') is not null then
    delete from public.user_module_access where user_id = any(target_ids);
  end if;

  if to_regclass('public.admissions_staff_memberships') is not null then
    delete from public.admissions_staff_memberships where user_id = any(target_ids);
  end if;

  -- Student / faculty owned academic rows
  if to_regclass('public.student_academic_enrolments') is not null
     and to_regclass('public.student_profiles') is not null then
    delete from public.student_academic_enrolments sae
    using public.student_profiles sp
    where sae.student_profile_id = sp.id
      and sp.user_id = any(target_ids);
  end if;

  if to_regclass('public.faculty_assignments') is not null
     and to_regclass('public.faculty_profiles') is not null then
    if to_regclass('public.timetable_entries') is not null then
      if to_regclass('public.timetable_exceptions') is not null then
        delete from public.timetable_exceptions tx
        using public.timetable_entries te
        join public.faculty_assignments fa on fa.id = te.faculty_assignment_id
        join public.faculty_profiles fp on fp.id = fa.faculty_profile_id
        where tx.timetable_entry_id = te.id
          and fp.user_id = any(target_ids);
      end if;
      delete from public.timetable_entries te
      using public.faculty_assignments fa
      join public.faculty_profiles fp on fp.id = fa.faculty_profile_id
      where te.faculty_assignment_id = fa.id
        and fp.user_id = any(target_ids);
    end if;
    delete from public.faculty_assignments fa
    using public.faculty_profiles fp
    where fa.faculty_profile_id = fp.id
      and fp.user_id = any(target_ids);
  end if;

  if to_regclass('public.placement_drive_registrations') is not null
     and to_regclass('public.student_profiles') is not null then
    begin
      delete from public.placement_drive_registrations where user_id = any(target_ids);
    exception when undefined_column then
      delete from public.placement_drive_registrations pdr
      using public.student_profiles sp
      where pdr.student_profile_id = sp.id
        and sp.user_id = any(target_ids);
    end;
  end if;

  if to_regclass('public.placement_drive_attendance') is not null then
    begin
      delete from public.placement_drive_attendance where user_id = any(target_ids);
    exception when undefined_column then
      null;
    end;
    begin
      delete from public.placement_drive_attendance where marked_by_user_id = any(target_ids);
    exception when undefined_column then
      null;
    end;
  end if;

  if to_regclass('public.student_profiles') is not null then
    delete from public.student_profiles where user_id = any(target_ids);
  end if;

  if to_regclass('public.faculty_profiles') is not null then
    delete from public.faculty_profiles where user_id = any(target_ids);
  end if;

  -- Notification fan-out (order matters: deliveries/notifications -> ops -> events)
  if to_regclass('public.email_deliveries') is not null then
    delete from public.email_deliveries where user_id = any(target_ids);
  end if;
  if to_regclass('public.notifications') is not null then
    delete from public.notifications where user_id = any(target_ids);
  end if;
  if to_regclass('public.notification_operations') is not null then
    delete from public.notification_operations where actor_user_id = any(target_ids);
  end if;
  if to_regclass('public.notification_events') is not null then
    -- Clear child rows still pointing at events owned by target actors, then events.
    if to_regclass('public.email_deliveries') is not null then
      delete from public.email_deliveries ed
      using public.notification_events ne
      where ed.event_id = ne.id
        and ne.actor_user_id = any(target_ids);
    end if;
    if to_regclass('public.notifications') is not null then
      delete from public.notifications n
      using public.notification_events ne
      where n.event_id = ne.id
        and ne.actor_user_id = any(target_ids);
    end if;
    if to_regclass('public.notification_operations') is not null then
      delete from public.notification_operations no
      using public.notification_events ne
      where no.event_id = ne.id
        and ne.actor_user_id = any(target_ids);
    end if;
    begin
      delete from public.notification_events where actor_user_id = any(target_ids);
    exception when foreign_key_violation then
      update public.notification_events set actor_user_id = null where actor_user_id = any(target_ids);
    end;
  end if;

  delete from public.user_roles where user_id = any(target_ids);

  -- Sweep remaining FKs to public.users: nullable -> null, NOT NULL -> delete referencing rows.
  for fk in
    select
      n.nspname as schema_name,
      c.relname as table_name,
      a.attname as column_name,
      con.conname as constraint_name
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    join lateral unnest(con.conkey) with ordinality as ck(attnum, ord) on true
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = ck.attnum
    where con.contype = 'f'
      and con.confrelid = 'public.users'::regclass
      and n.nspname = 'public'
      and c.relname <> 'users'
    order by c.relname, a.attname
  loop
    select not a.attnotnull
    into col_nullable
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = fk.schema_name
      and c.relname = fk.table_name
      and a.attname = fk.column_name;

    if col_nullable then
      execute format(
        'update %I.%I set %I = null where %I = any($1)',
        fk.schema_name, fk.table_name, fk.column_name, fk.column_name
      ) using target_ids;
    else
      execute format(
        'delete from %I.%I where %I = any($1)',
        fk.schema_name, fk.table_name, fk.column_name
      ) using target_ids;
    end if;
  end loop;

  delete from public.users where id = any(target_ids);
  delete from auth.identities where user_id = any(target_ids);
  delete from auth.users where id = any(target_ids);
end $$;
`;
}

async function main() {
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const envMap = loadEnvFile();
  applyEnv(envMap);

  const forceDryRun = process.argv.includes("--dry-run");
  const dryRun = forceDryRun || process.env.DRY_RUN !== "0";
  const confirm = process.env.CONFIRM_DEV_IDENTITY_RESET === "true";

  const pat = required("SUPABASE_ACCESS_TOKEN");
  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  assertDevProjectAllowed(url);

  const emails = collectTargetEmails(envMap);
  console.log("reset_mode=" + (dryRun ? "DRY_RUN" : "DESTRUCTIVE"));
  console.log("project_ref=" + PROJECT_REF);
  console.log("target_email_count=" + emails.length);

  const rows = await runQuery(pat, buildReportQuery(emails));
  const list = Array.isArray(rows) ? rows : [];
  const found = new Set(list.map((r) => String(r.email || "").toLowerCase()));

  for (const email of emails) {
    const row = list.find((r) => String(r.email || "").toLowerCase() === email);
    if (!row) {
      console.log(`identity email=${email} auth_id=(not found) app_user_status=(n/a) modules= roles= student_profiles=0 faculty_profiles=0`);
      continue;
    }
    console.log(
      `identity email=${row.email} auth_id=${row.auth_id} app_user_status=${row.app_user_status} modules=${row.modules || ""} roles=${row.roles || ""} student_profiles=${row.student_profiles} faculty_profiles=${row.faculty_profiles}`,
    );
  }

  const dependents = list.reduce(
    (acc, row) => ({
      student_profiles: acc.student_profiles + Number(row.student_profiles || 0),
      faculty_profiles: acc.faculty_profiles + Number(row.faculty_profiles || 0),
    }),
    { student_profiles: 0, faculty_profiles: 0 },
  );
  console.log(
    `dependent_counts student_profiles=${dependents.student_profiles} faculty_profiles=${dependents.faculty_profiles} auth_users_found=${found.size}`,
  );

  if (dryRun) {
    console.log("reset_status=DRY_RUN_OK");
    console.log("hint=Set CONFIRM_DEV_IDENTITY_RESET=true DRY_RUN=0 to delete these identities");
    return;
  }

  if (!confirm) {
    throw new Error("refused: destructive reset requires CONFIRM_DEV_IDENTITY_RESET=true");
  }

  await applySql(pat, `phase08g_reset_compromised_${Date.now()}`, buildDeleteSql(emails));
  console.log("reset_status=DELETED");
  console.log("deleted_auth_users=" + found.size);
}

main().catch((error) => {
  console.error("reset_status=FAIL");
  console.error(redact(error instanceof Error ? error.message : JSON.stringify(error)).slice(0, 500));
  process.exit(1);
});
