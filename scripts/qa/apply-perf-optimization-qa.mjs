/**
 * Apply the optimization migrations to QA only via ISSM_QA_DATABASE_URL.
 * Never targets Production. Does not print secrets.
 *
 *   CONFIRM_QA_PERF_OPTIMIZATION=wfjfqrhrvfxhtehipnwv
 *   node scripts/qa/apply-perf-optimization-qa.mjs
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const FILES = [
  "20261227120000_admissions_command_center_filtered_leads_rpc.sql",
  "20261227121000_admissions_followup_work_queue_bucket_counts.sql",
  "20261227122000_academics_faculty_select_rls_initplan.sql",
  "20261227123000_notifications_count_own_unread_rpc.sql",
];

if (process.env.CONFIRM_QA_PERF_OPTIMIZATION !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_PERF_OPTIMIZATION=" + QA);
  process.exit(2);
}

function parseEnvFile(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const env = parseEnvFile(path.join(ROOT, ".env.storage-qa.local"));
const db = process.env.ISSM_QA_DATABASE_URL || env.ISSM_QA_DATABASE_URL || "";
if (!db.includes(QA) || db.includes(PROD)) {
  console.error("BLOCKED: QA database URL missing or not QA-only");
  process.exit(2);
}

const client = new pg.Client({ connectionString: db, ssl: { rejectUnauthorized: false } });
await client.connect();
const applied = [];
try {
  for (const name of FILES) {
    const sqlPath = path.join(ROOT, "supabase", "migrations", name);
    if (!fs.existsSync(sqlPath)) {
      throw new Error(`missing migration ${name}`);
    }
    const sql = fs.readFileSync(sqlPath, "utf8");
    const version = name.slice(0, 14);
    await client.query(sql);
    try {
      await client.query(
        `INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
         VALUES ($1, $2, ARRAY[$3]::text[])
         ON CONFLICT (version) DO NOTHING`,
        [version, name.replace(/\.sql$/, ""), sql],
      );
    } catch (error) {
      const message = String(error?.message ?? "");
      if (!/supabase_migrations|schema_migrations|does not exist/i.test(message)) throw error;
    }
    applied.push(version);
  }

  const fns = await client.query(`
    select p.proname, p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'command_center_list_filtered_leads',
        'admissions_count_followup_work_queue_buckets',
        'notifications_count_own_unread'
      )
    order by 1
  `);
  const policies = await client.query(`
    select pol.polname, pg_get_expr(pol.polqual, pol.polrelid) as using_expr
    from pg_policy pol
    join pg_class c on c.oid = pol.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'faculty_profiles'
      and pol.polname like 'faculty_profiles_%'
    order by 1
  `);
  const grants = await client.query(`
    select p.proname,
           has_function_privilege('anon', p.oid, 'execute') as anon_execute,
           has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'command_center_list_filtered_leads',
        'admissions_count_followup_work_queue_buckets',
        'notifications_count_own_unread'
      )
  `);

  console.log(
    JSON.stringify(
      {
        applied,
        functions: fns.rows.map((row) => ({
          name: row.proname,
          securityDefiner: row.prosecdef,
        })),
        grants: grants.rows,
        facultyPolicies: policies.rows.map((row) => ({
          name: row.polname,
          initPlan: /\(\s*SELECT\s+/i.test(String(row.using_expr ?? "")),
        })),
      },
      null,
      2,
    ),
  );
} finally {
  await client.end();
}
