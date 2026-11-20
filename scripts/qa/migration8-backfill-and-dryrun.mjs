/**
 * QA-only Migration 8 (20261116220000_operational_scope_guard.sql) preflight,
 * historical NULL-scope audit, rollback dry run, and deterministic TEST backfill planner.
 *
 * Defaults strictly to --dry-run (read_only: true). Never mutates QA or Production.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const MIGRATION_8_FILE = path.join(ROOT, "supabase/migrations/20261116220000_operational_scope_guard.sql");

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return out;
}

if (process.argv.includes("--apply") || process.argv.includes("--execute")) {
  console.error("REFUSED: Migration 8 apply and QA backfill require separate owner approval and scripts/apply-migration-file.mjs.");
  process.exit(2);
}

const qaEnv = loadEnv(path.join(ROOT, ".env.qa.local"));
const storageEnv = loadEnv(path.join(ROOT, ".env.storage-qa.local"));
const url = storageEnv.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "";
const pat = storageEnv.SUPABASE_ACCESS_TOKEN || "";

if (!url.includes(QA_REF) || url.includes(PROD_REF) || !pat) {
  console.error("REFUSED: Missing QA credentials or non-QA target.");
  process.exit(2);
}

const migration8Sql = fs.readFileSync(MIGRATION_8_FILE, "utf8");
const tablesBlockStart = migration8Sql.indexOf("tables text[] := array[");
const tablesBlockEnd = migration8Sql.indexOf("];", tablesBlockStart);
const m8Tables = [...migration8Sql.slice(tablesBlockStart, tablesBlockEnd).matchAll(/'([a-z0-9_]+)'/g)].map(
  (m) => m[1],
);

async function mgmtReadOnly(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_REF}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: sql, read_only: true }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  return JSON.parse(text);
}

const existingTableRows = await mgmtReadOnly(`
  select table_name
  from information_schema.tables
  where table_schema = 'public'
    and table_name in (${m8Tables.map((t) => `'${t}'`).join(", ")});
`);
const existingTableSet = new Set(existingTableRows.map((r) => r.table_name));
const presentTables = m8Tables.filter((t) => existingTableSet.has(t));
const missingTables = m8Tables.filter((t) => !existingTableSet.has(t));

const rowCountsSql = presentTables
  .map((tbl) => `select '${tbl}' as tbl, (select count(*)::int from public.${tbl}) as row_count`)
  .join("\nunion all\n");

const [prerequisites, existingCounts, provenanceMarkers] = await Promise.all([
  mgmtReadOnly(`
    select
      (select count(*)::int from supabase_migrations.schema_migrations) as ledger_total,
      (to_regprocedure('public.current_app_user_data_class()') is not null) as has_data_class_fn,
      (to_regclass('public.data_scopes') is not null) as has_data_scopes,
      (to_regclass('public.data_scope_memberships') is not null) as has_data_scope_memberships,
      (select count(*)::int from public.data_scopes) as data_scopes_count,
      (select count(*)::int from public.users where data_class = 'TEST') as classified_test_users,
      (select count(*)::int from public.users where data_class = 'REAL') as classified_real_users,
      (select count(*)::int from public.users where data_class = 'UNKNOWN') as unclassified_unknown_users;
  `),
  presentTables.length > 0
    ? mgmtReadOnly(`select tbl, row_count from (${rowCountsSql}) counts where row_count <> 0 order by row_count desc, tbl asc;`)
    : Promise.resolve([]),
  mgmtReadOnly(`
    select
      (select count(*)::int from public.placement_companies where company_code like 'DEMO\\_%' escape '\\') as demo_companies,
      (select count(*)::int from public.placement_drives where drive_code like 'DEMO\\_%' escape '\\') as demo_drives,
      (select count(*)::int from public.admission_integration_intake_events where is_test is true) as is_test_intake_events,
      (select count(*)::int from public.student_profiles sp join public.users u on u.id = sp.user_id where lower(u.email) like '%@issm.test' or lower(u.email) like '%@issm.example') as synthetic_students,
      (select count(*)::int from public.faculty_profiles fp join public.users u on u.id = fp.user_id where lower(u.email) like '%@issm.test' or lower(u.email) like '%@issm.example') as synthetic_faculty;
  `),
]);

const totalOperationalRows = existingCounts
  .filter((r) => r.row_count > 0)
  .reduce((sum, r) => sum + r.row_count, 0);

console.log(
  JSON.stringify(
    {
      mode: "MIGRATION_8_PREFLIGHT_AND_BACKFILL_DRY_RUN",
      qaRef: QA_REF,
      prerequisites: prerequisites[0],
      m8TargetTablesCount: m8Tables.length,
      presentTablesCount: presentTables.length,
      nonEmptyTables: existingCounts.filter((r) => r.row_count > 0),
      missingTables,
      totalHistoricalNullScopeCandidateRows: totalOperationalRows,
      provenanceMarkers: provenanceMarkers[0],
      executionSequence: [
        "1. Capture verified logical backup snapshot of QA wfjfqrhrvfxhtehipnwv.",
        "2. Run owner-approved QA classification (scripts/qa/classify-qa-accounts.mjs --execute --confirm-qa=wfjfqrhrvfxhtehipnwv) to create TEST scopes & memberships.",
        "3. Apply Migration 8 via scripts/apply-migration-file.mjs supabase/migrations/20261116220000_operational_scope_guard.sql against QA.",
        "4. Execute deterministic TEST scope_id backfill only for TEST-owned rows (created_by / user_id in TEST users, DEMO_* drives, is_test intake events); leave legitimate historical rows scope_id = NULL until institution confirmation.",
        "5. Run authenticated RLS matrix for UNKNOWN, TEST, and REAL actors verifying NULL-scope preservation vs TEST/REAL cross-isolation.",
      ],
    },
    null,
    2,
  ),
);
