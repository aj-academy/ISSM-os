/**
 * QA-only reconcile for 20261216141500_admissions_perf_indexes_and_agg_rpcs.sql.
 *
 * Fail-closed: the database URL must contain the QA project ref and must not
 * contain the Production ref. Indexes run outside a transaction.
 *
 *   CONFIRM_QA_ADMISSIONS_PERF_AGG=wfjfqrhrvfxhtehipnwv
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const VERSION = "20261216141500";
const FILE_NAME = "20261216141500_admissions_perf_indexes_and_agg_rpcs.sql";

const INDEXES = [
  "admission_lead_assignment_events_inst_owner_perf_idx",
  "admission_lead_calls_inst_staff_called_idx",
  "admission_lead_source_attributions_inst_last_seen_idx",
  "admission_leads_active_prog_created_idx",
];
const FUNCTIONS = [
  "admissions_staff_workload_counts_agg",
  "admissions_calls_summary_agg",
  "admissions_report_counsellor_agg",
  "admissions_report_source_agg",
  "admissions_report_programme_agg",
];
const REQUIRED_COLUMNS = {
  admission_leads: [
    "id", "institution_id", "programme_id", "created_at", "converted_application_id",
    "scope_id", "deleted_at", "assigned_to_user_id", "status", "source",
    "admission_program_offering_id", "lead_number", "first_name", "last_name", "mobile",
    "primary_source_id", "closing_source_id",
  ],
  admission_lead_calls: [
    "id", "institution_id", "staff_user_id", "called_at", "outcome",
    "duration_seconds", "lead_id", "scope_id",
  ],
  admission_lead_assignment_events: [
    "institution_id", "new_owner_user_id", "performed_at", "lead_id", "event_type",
  ],
  admission_lead_source_attributions: [
    "institution_id", "last_seen_at", "source_id", "origin", "lead_id",
  ],
  admission_lead_followups: [
    "institution_id", "lead_id", "created_by", "status", "due_at", "created_at", "scope_id",
  ],
  admission_lead_sources: ["id", "institution_id", "code", "name", "category"],
  admission_lead_import_batches: [
    "institution_id", "fixed_source", "duplicate_rows", "uploaded_at", "scope_id",
  ],
  admission_lead_duplicate_submissions: [
    "institution_id", "source_code", "existing_lead_id", "created_at",
  ],
  admission_selection_decisions: ["institution_id", "application_id", "decision"],
  admission_confirmations: ["institution_id", "application_id", "status"],
  admission_eligibility_reviews: ["institution_id", "application_id", "status"],
  admission_interviews: ["institution_id", "application_id", "status"],
  admission_offers: ["institution_id", "application_id", "status"],
  programmes: ["id", "institution_id", "code", "name"],
  users: ["id", "full_name"],
};

const TABLES = [
  "admission_leads",
  "admission_lead_calls",
  "admission_lead_assignment_events",
  "admission_lead_source_attributions",
  "admission_lead_followups",
  "admission_lead_sources",
  "admission_lead_import_batches",
  "admission_lead_duplicate_submissions",
  "admission_selection_decisions",
  "admission_confirmations",
  "admission_eligibility_reviews",
  "admission_interviews",
  "admission_offers",
  "programmes",
  "users",
];

if (process.env.CONFIRM_QA_ADMISSIONS_PERF_AGG !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_ADMISSIONS_PERF_AGG=" + QA);
  process.exit(2);
}

function loadEnv(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function assertQaDatabaseUrl(databaseUrl) {
  if (!databaseUrl || !databaseUrl.includes(QA) || databaseUrl.includes(PROD)) {
    throw new Error("BLOCKED: database URL failed the QA project-reference check");
  }
}

const qaEnv = loadEnv(path.join(ROOT, ".env.qa.local"));
const databaseUrl = process.env.ISSM_QA_DATABASE_URL || qaEnv.ISSM_QA_DATABASE_URL || "";
assertQaDatabaseUrl(databaseUrl);

const sql = fs.readFileSync(path.join(ROOT, "supabase", "migrations", FILE_NAME), "utf8");
const marker = "-- SECTION B:";
const markerAt = sql.indexOf(marker);
if (markerAt < 0) throw new Error("BLOCKED: migration section marker missing");
const indexSql = [...sql.slice(0, markerAt).matchAll(/^CREATE INDEX CONCURRENTLY[\s\S]*?;/gm)].map((m) => m[0]);
const functionSql = sql.slice(markerAt).replace(/^--[^\n]*\n/gm, "");
if (indexSql.length !== 4) throw new Error("BLOCKED: expected 4 concurrent index statements");

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
  statement_timeout: 0,
});
try {
  await client.connect();
} catch (error) {
  const code = error && typeof error === "object" && "code" in error ? error.code : "";
  if (code === "28P01") {
    console.error("BLOCKED: QA database password was rejected. Update ISSM_QA_DATABASE_URL in .env.qa.local. No SQL was executed.");
    process.exit(2);
  }
  throw error;
}

async function reportState() {
  const indexes = await client.query(
    `SELECT c.relname AS name, i.indisvalid AS valid, i.indisready AS ready
       FROM pg_class c
       JOIN pg_index i ON i.indexrelid = c.oid
      WHERE c.relname = ANY($1::text[])`,
    [INDEXES],
  );
  const functions = await client.query(
    `SELECT p.proname AS name,
            pg_get_function_identity_arguments(p.oid) AS args,
            p.prosecdef AS security_definer,
            p.proconfig AS config
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = ANY($1::text[])`,
    [FUNCTIONS],
  );
  const ledger = await client.query(
    `SELECT version FROM supabase_migrations.schema_migrations WHERE version = $1`,
    [VERSION],
  );
  const grants = await client.query(
    `SELECT p.proname AS name, r.rolname AS role, has_function_privilege(r.oid, p.oid, 'EXECUTE') AS can_execute
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_roles r ON r.rolname IN ('anon', 'authenticated', 'service_role')
      WHERE n.nspname = 'public' AND p.proname = ANY($1::text[])`,
    [FUNCTIONS],
  );
  return {
    indexes: indexes.rows,
    functions: functions.rows.map((row) => ({
      name: row.name,
      args: row.args,
      securityDefiner: row.security_definer,
      config: row.config,
    })),
    ledgerRecorded: ledger.rowCount > 0,
    grants: grants.rows,
  };
}

try {
  const missingTables = await client.query(
    `SELECT name
       FROM unnest($1::text[]) AS name
      WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = name
      )`,
    [TABLES],
  );
  if (missingTables.rowCount > 0) {
    throw new Error("BLOCKED: QA is missing tables: " + missingTables.rows.map((r) => r.name).join(","));
  }

  const columnPairs = Object.entries(REQUIRED_COLUMNS).flatMap(([table, columns]) =>
    columns.map((column) => ({ table, column })),
  );
  const missingColumns = await client.query(
    `SELECT pair.table_name, pair.column_name
       FROM jsonb_to_recordset($1::jsonb) AS pair(table_name text, column_name text)
      WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns c
         WHERE c.table_schema = 'public'
           AND c.table_name = pair.table_name
           AND c.column_name = pair.column_name
      )`,
    [JSON.stringify(columnPairs.map((pair) => ({ table_name: pair.table, column_name: pair.column })))],
  );
  if (missingColumns.rowCount > 0) {
    throw new Error(
      "BLOCKED: QA is missing columns: " +
        missingColumns.rows.map((row) => `${row.table_name}.${row.column_name}`).join(","),
    );
  }

  const rlsBefore = await client.query(
    `SELECT c.relname AS name, c.relrowsecurity AS rls
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])
      ORDER BY c.relname`,
    [TABLES],
  );
  const countsBefore = await client.query(
    `SELECT 'admission_leads' AS name, count(*)::bigint AS rows FROM public.admission_leads
     UNION ALL SELECT 'users', count(*)::bigint FROM public.users
     UNION ALL SELECT 'admission_lead_calls', count(*)::bigint FROM public.admission_lead_calls
     UNION ALL SELECT 'admission_lead_assignment_events', count(*)::bigint FROM public.admission_lead_assignment_events
     ORDER BY name`,
  );

  const before = await reportState();
  console.log(JSON.stringify({ phase: "before", rowEstimates: countsBefore.rows, rls: rlsBefore.rows, ...before }));
  const invalidBefore = before.indexes.filter((row) => !row.valid || !row.ready);
  if (invalidBefore.length > 0) {
    throw new Error("BLOCKED: QA has an invalid index: " + invalidBefore.map((row) => row.name).join(","));
  }
  if (before.ledgerRecorded && before.functions.length >= 5 && before.indexes.length >= 4) {
    console.log(JSON.stringify({ phase: "already-applied", ok: true }));
    process.exit(0);
  }

  await client.query("SET statement_timeout = 0");
  for (const statement of indexSql) {
    await client.query(statement);
  }
  await client.query("BEGIN");
  await client.query(functionSql);
  await client.query(
    `INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
     VALUES ($1, $2, ARRAY[$3]::text[])`,
    [VERSION, FILE_NAME.replace(/\.sql$/, ""), sql],
  );
  await client.query("COMMIT");

  const rlsAfter = await client.query(
    `SELECT c.relname AS name, c.relrowsecurity AS rls
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])
      ORDER BY c.relname`,
    [TABLES],
  );
  const countsAfter = await client.query(
    `SELECT 'admission_leads' AS name, count(*)::bigint AS rows FROM public.admission_leads
     UNION ALL SELECT 'users', count(*)::bigint FROM public.users
     UNION ALL SELECT 'admission_lead_calls', count(*)::bigint FROM public.admission_lead_calls
     UNION ALL SELECT 'admission_lead_assignment_events', count(*)::bigint FROM public.admission_lead_assignment_events
     ORDER BY name`,
  );
  const rlsChanged = rlsAfter.rows.filter((row) => {
    const previous = rlsBefore.rows.find((item) => item.name === row.name);
    return !previous || previous.rls !== row.rls;
  });
  const after = await reportState();
  const anonExec = after.grants.filter((row) => row.role !== "service_role" && row.can_execute);
  const serviceExec = after.grants.filter((row) => row.role === "service_role" && row.can_execute);
  const invalid = after.indexes.filter((row) => !row.valid || !row.ready);
  const countsUnchanged = JSON.stringify(countsBefore.rows) === JSON.stringify(countsAfter.rows);
  const ok =
    after.indexes.length === 4 &&
    invalid.length === 0 &&
    new Set(after.functions.map((row) => row.name)).size === 5 &&
    after.functions.every((row) => row.securityDefiner) &&
    after.functions.every((row) =>
      Array.isArray(row.config) && row.config.some((item) => String(item).startsWith("search_path=pg_catalog")),
    ) &&
    after.ledgerRecorded &&
    anonExec.length === 0 &&
    serviceExec.length === 5 &&
    rlsChanged.length === 0 &&
    countsUnchanged;
  console.log(JSON.stringify({
    phase: "after",
    ok,
    ...after,
    anonOrAuthenticatedExecute: anonExec.length,
    rlsChanged: rlsChanged.map((row) => row.name),
    rowCountsBefore: countsBefore.rows,
    rowCountsAfter: countsAfter.rows,
  }));
  if (!ok) process.exit(1);
} catch (error) {
  try {
    await client.query("ROLLBACK");
  } catch {
    /* no open transaction */
  }
  console.error("APPLY_FAILED", error instanceof Error ? error.message : "unknown");
  process.exit(1);
} finally {
  await client.end();
}
