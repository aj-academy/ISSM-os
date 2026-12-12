/**
 * QA-only apply + verify for
 * 20261212150000_admissions_p0_queue_counts_and_dup_inbox_initplan.sql
 *
 * Requires:
 *   CONFIRM_QA_P0_QUEUE_COUNTS_MIGRATE=wfjfqrhrvfxhtehipnwv
 *   ISSM_QA_DATABASE_URL (or sibling QA env) pointing at QA only
 *
 * Never targets Production ulfpefapjpglqrqbmgxp.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const NAME = "20261212150000_admissions_p0_queue_counts_and_dup_inbox_initplan.sql";
const VERSION = "20261212150000";
const SIBLING_ENV = "E:/ISSM-academics-scheduling/.env.local";

if (process.env.CONFIRM_QA_P0_QUEUE_COUNTS_MIGRATE !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_P0_QUEUE_COUNTS_MIGRATE=" + QA);
  process.exit(2);
}

function loadEnvFile(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const fileEnv = {
  ...loadEnvFile(path.join(ROOT, ".env.storage-qa.local")),
  ...loadEnvFile(path.join(ROOT, ".env.qa.local")),
  ...loadEnvFile(SIBLING_ENV),
};

const databaseUrl =
  process.env.ISSM_QA_DATABASE_URL ||
  process.env.ISSM_R1_DEV_DATABASE_URL ||
  fileEnv.ISSM_QA_DATABASE_URL ||
  fileEnv.ISSM_R1_DEV_DATABASE_URL ||
  fileEnv.SUPABASE_DB_URL ||
  "";

if (!databaseUrl.includes(QA) || databaseUrl.includes(PROD)) {
  console.error("BLOCKED: QA database URL missing or not QA-only");
  process.exit(2);
}

const sqlPath = path.join(ROOT, "supabase", "migrations", NAME);
const sql = fs.readFileSync(sqlPath, "utf8");

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  await client.query("BEGIN");
  await client.query(sql);
  // Record in schema_migrations when the table exists (Supabase CLI / Management ledger).
  try {
    await client.query(
      `INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
       VALUES ($1, $2, ARRAY[$3]::text[])
       ON CONFLICT (version) DO NOTHING`,
      [VERSION, NAME.replace(/\.sql$/, ""), sql],
    );
  } catch (error) {
    const message = String(error?.message ?? "");
    if (!/supabase_migrations|schema_migrations|does not exist/i.test(message)) {
      throw error;
    }
    console.log("schema_migrations_record=skipped");
  }
  await client.query("COMMIT");

  const fn = await client.query(
    `SELECT pg_get_functiondef(p.oid) AS def
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = 'count_admission_lead_queues_scoped'`,
  );
  const idx = await client.query(
    `SELECT 1 FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = 'admission_leads_active_assignee_followup_idx'`,
  );
  const policy = await client.query(
    `SELECT pg_get_expr(pol.polqual, pol.polrelid) AS using_expr
       FROM pg_policy pol
       JOIN pg_class c ON c.oid = pol.polrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'admission_lead_duplicate_submissions'
        AND pol.polname = 'admission_lead_duplicate_submissions_select'`,
  );

  const def = String(fn.rows[0]?.def ?? "");
  const usingExpr = String(policy.rows[0]?.using_expr ?? "");
  console.log(
    JSON.stringify({
      applied: true,
      functionPresent: Boolean(def),
      securityDefiner: /SECURITY DEFINER/i.test(def),
      indexPresent: idx.rowCount > 0,
      duplicateInboxInitPlan:
        usingExpr.includes("current_app_user_institution_id") &&
        /\(SELECT\s+.*is_admissions_lead_ops_manager/i.test(usingExpr) &&
        /\(SELECT\s+.*is_admissions_lead_source_manager/i.test(usingExpr) &&
        !/recorded_by/i.test(usingExpr) &&
        !/is_admissions_leads_reader/i.test(usingExpr),
    }),
  );
} catch (error) {
  try {
    await client.query("ROLLBACK");
  } catch {
    // ignore
  }
  console.error("FAIL:", String(error?.message ?? error).slice(0, 500));
  process.exit(1);
} finally {
  await client.end();
}
