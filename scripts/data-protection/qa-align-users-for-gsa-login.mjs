/**
 * Isolated QA only — align public.users columns required by requireAuthenticatedUser.
 * Source of truth: supabase/migrations/20260912100000_phase02_foundation.sql
 * Does NOT apply Gate A/B. Does NOT touch production.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

if (env.ISSM_QA_PROJECT_REF !== QA_REF) throw new Error("QA project ref mismatch");
if (String(env.ISSM_QA_DATABASE_URL).includes(PROD_REF)) throw new Error("production refused");
if (String(env.NEXT_PUBLIC_SUPABASE_URL || "").includes(PROD_REF)) {
  throw new Error("production URL refused");
}

const client = new pg.Client({
  connectionString: env.ISSM_QA_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

try {
  const id = await client.query("select current_database() as d, current_user as u");
  const u = String(id.rows[0].u || "");
  if (u.includes(PROD_REF)) throw new Error("production DB user");
  console.log("QA_IDENTITY_OK=true");

  // Minimum columns from phase02 foundation users table used by requireAuthenticatedUser.
  await client.query(`
    alter table public.users
      add column if not exists phone text,
      add column if not exists disabled_at timestamptz,
      add column if not exists last_login_at timestamptz,
      add column if not exists updated_at timestamptz not null default now()
  `);
  console.log("USERS_COLUMNS_ALIGNED=true");

  // Ensure GSA can read own users row via PostgREST (authenticated).
  await client.query(`alter table public.users enable row level security`);
  await client.query(`
    do $$
    begin
      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = 'users'
          and policyname = 'qa_users_select_own'
      ) then
        create policy qa_users_select_own
          on public.users
          for select
          to authenticated
          using (id = auth.uid());
      end if;
    end $$;
  `);
  console.log("USERS_RLS_OWN_SELECT=true");

  // Roles readable for authenticated (needed for GLOBAL_SUPER_ADMIN resolution).
  await client.query(`alter table public.roles enable row level security`);
  await client.query(`
    do $$
    begin
      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = 'roles'
          and policyname = 'qa_roles_select_authenticated'
      ) then
        create policy qa_roles_select_authenticated
          on public.roles
          for select
          to authenticated
          using (true);
      end if;
    end $$;
  `);
  await client.query(`alter table public.user_roles enable row level security`);
  await client.query(`
    do $$
    begin
      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = 'user_roles'
          and policyname = 'qa_user_roles_select_own'
      ) then
        create policy qa_user_roles_select_own
          on public.user_roles
          for select
          to authenticated
          using (user_id = auth.uid());
      end if;
    end $$;
  `);
  console.log("ROLES_RLS_ALIGNED=true");

  const cols = await client.query(
    `select column_name from information_schema.columns
     where table_schema='public' and table_name='users' order by ordinal_position`,
  );
  console.log("USERS_COLS=" + cols.rows.map((r) => r.column_name).join(","));

  const gsa = await client.query(
    `select email from public.users where email = 'phase4-gsa-wfjfqr@issm-qa.test'`,
  );
  console.log("GSA_PRESENT=" + (gsa.rows.length === 1));
} finally {
  await client.end();
}
