/**
 * Isolated QA transactional verification for Production-compatible 2-InitPlan migration:
 *   supabase/migrations/20261118180000_prod_admissions_leads_select_rls_initplan.sql
 *
 * SAFETY DESIGN:
 *   - Strictly targets QA (wfjfqrhrvfxhtehipnwv) ONLY; hard-refuses Production (ulfpefapjpglqrqbmgxp).
 *   - Applies the 2-InitPlan ALTER POLICY ONLY inside a single transaction that ALWAYS executes ROLLBACK.
 *   - Never commits and never overwrites QA's live Option A counsellor-scope policy.
 *   - Uses SAVEPOINT + SET LOCAL ROLE authenticated per test identity inside the rolled-back transaction.
 *   - Verifies AFTER ROLLBACK that live QA pg_policies is byte-for-byte identical to pre-test state.
 *
 * Usage (ONLY after explicit approval):
 *   node scripts/qa/prod-admissions-leads-rls-initplan-sandbox-verify.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const MIGRATION_FILE = path.join(
  ROOT,
  "supabase/migrations/20261118180000_prod_admissions_leads_select_rls_initplan.sql",
);
const ENV_CANDIDATES = [
  path.join(ROOT, ".env.storage-qa.local"),
  path.resolve(ROOT, "../ISSM-os/.env.storage-qa.local"),
];

function loadEnvFile(filePath) {
  const map = {};
  if (!filePath || !fs.existsSync(filePath)) return map;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return map;
}

const envPath = ENV_CANDIDATES.find((p) => fs.existsSync(p));
const env = loadEnvFile(envPath);
const databaseUrl =
  process.env.ISSM_QA_DATABASE_URL ||
  env.ISSM_QA_DATABASE_URL ||
  env.ISSM_R1_DEV_DATABASE_URL ||
  "";

if (!databaseUrl.startsWith("postgres")) {
  console.error("BLOCKED: QA postgres URL unavailable.");
  process.exit(2);
}
if (databaseUrl.toLowerCase().includes(PROD_REF) || !databaseUrl.toLowerCase().includes(QA_REF)) {
  throw new Error(`REFUSED: database URL must target QA (${QA_REF}) only.`);
}

const migrationSql = fs.readFileSync(MIGRATION_FILE, "utf8");
const client = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
await client.connect();

async function getSelectPolicy(c) {
  const r = await c.query(`
    select policyname, permissive, roles, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public' and tablename = 'admission_leads' and policyname = 'admission_leads_select_reader'
  `);
  return r.rows[0] || null;
}

async function runAsAuthInSavepoint(c, spName, userId, fn) {
  await c.query(`SAVEPOINT ${spName}`);
  try {
    await c.query("SET LOCAL ROLE authenticated");
    await c.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await c.query("SELECT set_config('request.jwt.claim.role', 'authenticated', true)");
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    return await fn();
  } finally {
    await c.query(`ROLLBACK TO SAVEPOINT ${spName}`);
    await c.query(`RELEASE SAVEPOINT ${spName}`);
  }
}

try {
  // 1. Capture live QA Option A policy before sandbox transaction
  const prePolicy = await getSelectPolicy(client);
  console.log("PRE_LIVE_QA_POLICY:", JSON.stringify(prePolicy));

  // Discover test identities & ground truth before entering sandbox transaction
  const instRes = await client.query(`
    select institution_id, count(*)::int as active_leads
    from public.admission_leads
    where deleted_at is null
    group by institution_id
    order by active_leads desc
    limit 1
  `);
  const instId = instRes.rows[0].institution_id;
  const totalActive = instRes.rows[0].active_leads;

  const findStaff = async (roleCode) => {
    const r = await client.query(
      `select u.id
       from public.admissions_staff_memberships m
       join public.users u on u.id = m.user_id
       join public.user_module_access a on a.user_id = u.id and a.module = 'ADMISSIONS' and a.status = 'ACTIVE'
       where m.institution_id = $1 and m.role_code = $2 and m.status = 'ACTIVE' and u.status = 'ACTIVE'
       order by u.created_at asc limit 1`,
      [instId, roleCode],
    );
    return r.rows[0]?.id || null;
  };

  const adminId = await findStaff("ADMISSIONS_ADMIN");
  const managerId = await findStaff("ADMISSIONS_MANAGER");
  const counsellorId = await findStaff("COUNSELLOR");
  const nonAdmId = (
    await client.query(
      `select u.id from public.users u
       where u.institution_id = $1 and u.status = 'ACTIVE'
         and not exists (select 1 from public.user_module_access a where a.user_id = u.id and a.module = 'ADMISSIONS' and a.status = 'ACTIVE')
         and not exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = u.id and ur.status = 'ACTIVE' and r.code in ('GLOBAL_SUPER_ADMIN','SUPER_ADMIN'))
       limit 1`,
      [instId],
    )
  ).rows[0]?.id || null;
  const otherInstId = (
    await client.query("select id from public.users where institution_id <> $1 and status = 'ACTIVE' limit 1", [instId])
  ).rows[0]?.id || null;

  const counsellorMyTruth = counsellorId
    ? (
        await client.query(
          "select count(*)::int as cnt from public.admission_leads where institution_id = $1 and deleted_at is null and assigned_to_user_id = $2",
          [instId, counsellorId],
        )
      ).rows[0].cnt
    : 0;
  const unassignedTruth = (
    await client.query(
      "select count(*)::int as cnt from public.admission_leads where institution_id = $1 and deleted_at is null and assigned_to_user_id is null",
      [instId],
    )
  ).rows[0].cnt;

  // 2. Execute Production 2-InitPlan migration inside a GUARANTEED ROLLBACK transaction
  await client.query("BEGIN");
  try {
    await client.query(migrationSql);

    const sandboxPol = await getSelectPolicy(client);
    console.log("\nSANDBOX_2_INITPLAN_POLICY:", JSON.stringify(sandboxPol));

    const assertCnt = async (sp, label, uid, sql, params, expected) => {
      if (!uid) {
        console.log(`[SKIP] ${label}`);
        return;
      }
      const actual = await runAsAuthInSavepoint(client, sp, uid, async () => {
        const r = await client.query(sql, params);
        return r.rows[0].cnt;
      });
      const ok = actual === expected;
      console.log(`[${ok ? "PASS" : "FAIL"}] ${label}: actual=${actual} expected=${expected}`);
      if (!ok) throw new Error(`Sandbox security assertion failed: ${label}`);
    };

    // Security matrix (Production institution-wide central Admissions reader semantics)
    await assertCnt("sp_adm", "1. Admin ALL active", adminId, "select count(*)::int as cnt from public.admission_leads where deleted_at is null", [], totalActive);
    await assertCnt("sp_mgr", "2. Manager ALL active", managerId, "select count(*)::int as cnt from public.admission_leads where deleted_at is null", [], totalActive);
    await assertCnt("sp_c_all", "3a. Counsellor ALL (institution-wide Production model)", counsellorId, "select count(*)::int as cnt from public.admission_leads where deleted_at is null", [], totalActive);
    await assertCnt("sp_c_my", "3b. Counsellor MY queue", counsellorId, "select count(*)::int as cnt from public.admission_leads where deleted_at is null and assigned_to_user_id = $1", [counsellorId], counsellorMyTruth);
    await assertCnt("sp_c_un", "3c. Counsellor UNASSIGNED queue (institution-wide Production model)", counsellorId, "select count(*)::int as cnt from public.admission_leads where deleted_at is null and assigned_to_user_id is null", [], unassignedTruth);
    await assertCnt("sp_inact", "4. Inactive / unprovisioned UID denied", "00000000-0000-0000-0000-000000000000", "select count(*)::int as cnt from public.admission_leads", [], 0);
    await assertCnt("sp_nonadm", "5. Non-Admissions user denied", nonAdmId, "select count(*)::int as cnt from public.admission_leads", [], 0);
    await assertCnt("sp_xinst_a", "6a. Primary admin sees 0 other-institution rows", adminId, "select count(*)::int as cnt from public.admission_leads where institution_id <> $1", [instId], 0);
    await assertCnt("sp_xinst_b", "6b. Other-institution user sees 0 primary rows", otherInstId, "select count(*)::int as cnt from public.admission_leads where institution_id = $1", [instId], 0);

    // SQL EXPLAIN (ANALYZE, BUFFERS) checks for Admin and Counsellor inside sandbox
    for (const [sp, roleLabel, uid] of [
      ["sp_exp_adm", "ADMIN", adminId],
      ["sp_exp_cns", "COUNSELLOR", counsellorId],
    ]) {
      if (!uid) continue;
      const plan = await runAsAuthInSavepoint(client, sp, uid, async () => {
        const r = await client.query(
          "EXPLAIN (ANALYZE, BUFFERS) SELECT count(id) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL",
          [instId],
        );
        return r.rows.map((x) => x["QUERY PLAN"]).join("\n");
      });
      const hasInitPlan = /InitPlan\s+\d+/i.test(plan);
      const hasOneTime = /One-Time Filter:/i.test(plan);
      const noPerRow = !/^\s*Filter:.*is_admissions_leads_reader\(/im.test(plan);
      console.log(`\n--- SANDBOX EXPLAIN (${roleLabel}) ---\n${plan}`);
      console.log(`[ASSERT ${roleLabel}] InitPlan=${hasInitPlan} OneTimeFilter=${hasOneTime} NoPerRow=${noPerRow}`);
      if (!hasInitPlan || !hasOneTime || !noPerRow) {
        throw new Error(`Sandbox EXPLAIN assertion failed for ${roleLabel}`);
      }
    }
  } finally {
    await client.query("ROLLBACK");
  }

  // 3. Prove live QA Option A policy was NOT overwritten
  const postPolicy = await getSelectPolicy(client);
  const unchanged = JSON.stringify(prePolicy) === JSON.stringify(postPolicy);
  console.log("\nLIVE_QA_POLICY_UNCHANGED_AFTER_ROLLBACK:", unchanged);
  if (!unchanged) throw new Error("FATAL: Live QA policy differed after rollback!");

  console.log("\nALL ISOLATED TRANSACTIONAL QA SANDBOX CHECKS PASSED (ZERO PERSISTENT QA CHANGES).");
} finally {
  await client.end();
}
