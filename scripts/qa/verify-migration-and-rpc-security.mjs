import fs from "node:fs";
import assert from "node:assert/strict";
import pg from "pg";

const envText = fs.readFileSync(".env.storage-qa.local", "utf8");
const url = envText.match(/ISSM_QA_DATABASE_URL=(.*)/)[1].trim();
if (url.includes("ulfpefapjpglqrqbmgxp")) {
  throw new Error("REFUSED: QA script cannot target Production");
}

const client = new pg.Client({
  connectionString: url,
  ssl: { rejectUnauthorized: false },
});

await client.connect();

try {
  console.log("1. Testing non-blocking CREATE INDEX CONCURRENTLY rollout on QA...");
  // Upgrade admission_leads_unassigned_created_idx to include status column if old 2-col version exists
  const oldUnassignedIdx = await client.query(`
    SELECT indexdef FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'admission_leads_unassigned_created_idx'
  `);
  if (
    oldUnassignedIdx.rows[0] &&
    !oldUnassignedIdx.rows[0].indexdef.includes("created_at DESC, status")
  ) {
    await client.query(`DROP INDEX CONCURRENTLY IF EXISTS public.admission_leads_unassigned_created_idx;`);
  }

  const concurrentIndexes = [
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_unassigned_created_idx
       ON public.admission_leads (institution_id, created_at DESC, status)
       WHERE (deleted_at IS NULL AND assigned_to_user_id IS NULL);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_active_assignee_created_idx
       ON public.admission_leads (institution_id, assigned_to_user_id, created_at DESC)
       WHERE (deleted_at IS NULL AND assigned_to_user_id IS NOT NULL);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_inst_status_created_idx
       ON public.admission_leads (institution_id, status, created_at DESC)
       WHERE (deleted_at IS NULL);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_first_name_trgm_idx
       ON public.admission_leads USING gin (first_name gin_trgm_ops);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_middle_name_trgm_idx
       ON public.admission_leads USING gin (middle_name gin_trgm_ops);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_last_name_trgm_idx
       ON public.admission_leads USING gin (last_name gin_trgm_ops);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_lead_number_trgm_idx
       ON public.admission_leads USING gin (lead_number gin_trgm_ops);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_mobile_trgm_idx
       ON public.admission_leads USING gin (mobile gin_trgm_ops);`,
    `CREATE INDEX CONCURRENTLY IF NOT EXISTS admission_leads_email_trgm_idx
       ON public.admission_leads USING gin (email gin_trgm_ops);`,
  ];

  for (const stmt of concurrentIndexes) {
    await client.query(stmt);
  }
  console.log("   All 9 concurrent indexes created/verified outside transaction.");

  console.log("2. Applying transactional migration 20261123160000_lead_desk_performance_optimization.sql...");
  const migrationSql = fs.readFileSync(
    new URL("../../supabase/migrations/20261123160000_lead_desk_performance_optimization.sql", import.meta.url),
    "utf8",
  );
  await client.query("BEGIN");
  await client.query(migrationSql);
  await client.query(
    `UPDATE supabase_migrations.schema_migrations
     SET statements = ARRAY[$1::text]
     WHERE version = '20261123160000'`,
    [migrationSql],
  );
  await client.query("COMMIT");
  console.log("   Transactional migration applied cleanly (<5s lock_timeout respected).");

  // Verify index validity and SECURITY INVOKER metadata
  const invalidIdx = await client.query(`
    SELECT c.relname
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    WHERE t.relname = 'admission_leads' AND NOT i.indisvalid
  `);
  assert.equal(invalidIdx.rows.length, 0, "All admission_leads indexes must be valid (indisvalid=true)");

  const fnMeta = await client.query(`
    SELECT prosecdef,
           has_function_privilege('anon', oid, 'EXECUTE') AS anon_exec,
           has_function_privilege('authenticated', oid, 'EXECUTE') AS auth_exec
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname = 'get_admission_lead_queue_counts'
  `);
  assert.equal(fnMeta.rows[0].prosecdef, false, "get_admission_lead_queue_counts must be SECURITY INVOKER (prosecdef=false)");
  assert.equal(fnMeta.rows[0].anon_exec, false, "anon must NOT have EXECUTE privilege");
  assert.equal(fnMeta.rows[0].auth_exec, true, "authenticated must have EXECUTE privilege");
  console.log("   Verified: prosecdef=false (SECURITY INVOKER), anon_exec=false, auth_exec=true.");

  // 3. Negative & Positive Authorization Matrix inside a rolled-back transaction
  console.log("3. Running live PostgreSQL authorization & TEST/REAL isolation tests...");
  const INST_A = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
  const OTHER_INST = "00000000-0000-4000-8000-000000000099";
  const ADMIN_ID = "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a";
  const COUNSELLOR_ID = "df024234-4bb1-4791-b651-06e02b696a0c";

  // Find a REAL scope and a TEST scope (or create synthetic ones inside rollback)
  await client.query("BEGIN");

  // Case A: Anonymous role execution denied at privilege boundary
  await client.query("SAVEPOINT sp_anon");
  let anonDenied = false;
  try {
    await client.query("SET LOCAL ROLE anon");
    await client.query(
      `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '1 day', now() + interval '1 day', NULL, false)`,
      [INST_A, ADMIN_ID],
    );
  } catch (err) {
    anonDenied = err.code === "42501";
  }
  await client.query("ROLLBACK TO SAVEPOINT sp_anon");
  assert.equal(anonDenied, true, "Anonymous role must be denied with 42501");
  console.log("   [PASS] Anonymous caller denied (42501)");

  // Case B: Authenticated role with missing auth.uid() denied
  await client.query("SAVEPOINT sp_no_uid");
  let noUidDenied = false;
  try {
    await client.query("SET LOCAL ROLE authenticated");
    await client.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
    await client.query(
      `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '1 day', now() + interval '1 day', NULL, false)`,
      [INST_A, ADMIN_ID],
    );
  } catch (err) {
    noUidDenied = err.code === "42501";
  }
  await client.query("ROLLBACK TO SAVEPOINT sp_no_uid");
  assert.equal(noUidDenied, true, "Unauthenticated session (null auth.uid()) must be denied with 42501");
  console.log("   [PASS] Missing auth.uid() denied (42501)");

  // Case C: Authenticated Admin spoofing another institution's p_institution_id denied
  await client.query("SAVEPOINT sp_cross_inst");
  let crossInstDenied = false;
  try {
    await client.query("SET LOCAL ROLE authenticated");
    await client.query(`SELECT set_config('request.jwt.claim.role', 'authenticated', true)`);
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [ADMIN_ID]);
    await client.query(
      `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '1 day', now() + interval '1 day', NULL, false)`,
      [OTHER_INST, ADMIN_ID],
    );
  } catch (err) {
    crossInstDenied = err.code === "42501" && /cross-institution/i.test(err.message);
  }
  await client.query("ROLLBACK TO SAVEPOINT sp_cross_inst");
  assert.equal(crossInstDenied, true, "Cross-institution parameter spoofing must be denied with 42501");
  console.log("   [PASS] Cross-institution p_institution_id spoofing denied (42501)");

  // Case D: Authenticated Counsellor spoofing Admin's p_user_id denied
  await client.query("SAVEPOINT sp_impersonate");
  let impersonateDenied = false;
  try {
    await client.query("SET LOCAL ROLE authenticated");
    await client.query(`SELECT set_config('request.jwt.claim.role', 'authenticated', true)`);
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [COUNSELLOR_ID]);
    await client.query(
      `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '1 day', now() + interval '1 day', NULL, true)`,
      [INST_A, ADMIN_ID],
    );
  } catch (err) {
    impersonateDenied = err.code === "42501" && /caller user mismatch/i.test(err.message);
  }
  await client.query("ROLLBACK TO SAVEPOINT sp_impersonate");
  assert.equal(impersonateDenied, true, "Caller user impersonation (p_user_id != auth.uid()) must be denied with 42501");
  console.log("   [PASS] Caller p_user_id impersonation denied (42501)");

  // Case E: Authenticated Counsellor passing p_counsellor_scoped = false (attempting institution-wide counts) denied
  await client.query("SAVEPOINT sp_counsellor_wide");
  let counsellorWideDenied = false;
  try {
    await client.query("SET LOCAL ROLE authenticated");
    await client.query(`SELECT set_config('request.jwt.claim.role', 'authenticated', true)`);
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [COUNSELLOR_ID]);
    await client.query(
      `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '1 day', now() + interval '1 day', NULL, false)`,
      [INST_A, COUNSELLOR_ID],
    );
  } catch (err) {
    counsellorWideDenied = err.code === "42501" && /counsellors cannot access institution-wide/i.test(err.message);
  }
  await client.query("ROLLBACK TO SAVEPOINT sp_counsellor_wide");
  assert.equal(counsellorWideDenied, true, "Counsellor requesting p_counsellor_scoped=false must be denied with 42501");
  console.log("   [PASS] Counsellor institution-wide count bypass (p_counsellor_scoped=false) denied (42501)");

  // Case F: Counsellor isolation & TEST vs REAL data scope isolation
  const MY_TEST_SCOPE = "3fb3e40e-e0f0-42a1-b3e2-c0478f126eba";
  const REAL_SCOPE = "f06c92a4-7de9-44b2-ba4e-57843c0d80c2";
  const alienScopeRes = await client.query(
    `SELECT s.id FROM public.data_scopes s
     WHERE s.institution_id = $1 AND s.kind = 'TEST'
       AND NOT EXISTS (
         SELECT 1 FROM public.data_scope_memberships m
         WHERE m.scope_id = s.id AND m.user_id = $2
       )
       AND (s.owner_user_id IS NULL OR s.owner_user_id <> $2)
     LIMIT 1`,
    [INST_A, COUNSELLOR_ID],
  );
  const ALIEN_TEST_SCOPE = alienScopeRes.rows[0].id;

  const L1 = "11111111-2222-4333-8444-555555550001";
  const L2 = "11111111-2222-4333-8444-555555550002";
  const L3 = "11111111-2222-4333-8444-555555550003";
  const L4 = "11111111-2222-4333-8444-555555550004";
  const L5 = "11111111-2222-4333-8444-555555550005";

  await client.query(
    `INSERT INTO public.admission_leads
       (id, institution_id, lead_number, first_name, last_name, mobile, source, status, assigned_to_user_id, scope_id)
     VALUES
       ($1, $6, 'SEC-VERIFY-1', 'MyCounsellor', 'Lead', '9899900001', 'WEBSITE', 'QUALIFIED', $7, $9),
       ($2, $6, 'SEC-VERIFY-2', 'MyAdmin', 'Lead', '9899900002', 'WEBSITE', 'NEW', $8, $9),
       ($3, $6, 'SEC-VERIFY-3', 'MyUnassigned', 'Lead', '9899900003', 'WEBSITE', 'NEW', NULL, $9),
       ($4, $6, 'SEC-VERIFY-4', 'AlienTest', 'Lead', '9899900004', 'WEBSITE', 'QUALIFIED', $7, $10),
       ($5, $6, 'SEC-VERIFY-5', 'RealScope', 'Lead', '9899900005', 'WEBSITE', 'QUALIFIED', $7, $11)`,
    [L1, L2, L3, L4, L5, INST_A, COUNSELLOR_ID, ADMIN_ID, MY_TEST_SCOPE, ALIEN_TEST_SCOPE, REAL_SCOPE],
  );

  await client.query("SET LOCAL ROLE authenticated");
  await client.query(`SELECT set_config('request.jwt.claim.role', 'authenticated', true)`);
  await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [COUNSELLOR_ID]);

  const counsellorRes = await client.query(
    `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '1 day', now() + interval '1 day', ARRAY[$3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid], true) AS counts`,
    [INST_A, COUNSELLOR_ID, L1, L2, L3, L4, L5],
  );
  const cCounts = counsellorRes.rows[0].counts;
  // Counsellor is TEST class -> sees only L1 (assigned to Counsellor in MY_TEST_SCOPE).
  // L2 (assigned to admin) is hidden by counsellor scoping.
  // L3 (unassigned) is hidden by counsellor scoping.
  // L4 (alien TEST scope) is hidden by operational_scope_visible.
  // L5 (REAL scope) is hidden by operational_scope_visible.
  assert.equal(cCounts.ALL, 1, "Counsellor must see only their 1 assigned lead in allowed scope");
  assert.equal(cCounts.MY, 1, "Counsellor MY count must be 1");
  assert.equal(cCounts.UNASSIGNED, 0, "Counsellor UNASSIGNED count must be 0");
  assert.equal(cCounts.ASSIGNED, 0, "Counsellor ASSIGNED count must be 0");
  assert.equal(cCounts.QUALIFIED, 1, "Counsellor QUALIFIED count must be 1");
  console.log("   [PASS] Counsellor portfolio isolation & REAL vs TEST scope_id isolation verified:", JSON.stringify(cCounts));

  await client.query("ROLLBACK");
  console.log("All database security and migration checks passed!");
} finally {
  await client.end();
}
