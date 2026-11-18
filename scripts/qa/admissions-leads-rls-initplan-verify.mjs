/**
 * QA-only read-only verification for Phase 5A (Option A):
 *   supabase/migrations/20261118103000_admissions_leads_select_rls_initplan.sql
 *
 * Verifies:
 *   1. pg_policies metadata preservation (name, PERMISSIVE, SELECT, authenticated,
 *      all 4 InitPlan scalar subqueries + fail-closed assigned_to_user_id check)
 *   2. Live EXPLAIN (ANALYZE, BUFFERS) for both Admin/Manager and Counsellor confirming
 *      InitPlan + One-Time Filter and zero per-row RLS helper calls in Filter:
 *   3. Security regression matrix across Admin, Manager, Counsellor (own/unassigned/peer),
 *      Inactive staff, Non-Admissions user, Cross-institution denial, and Central cross-campus
 *      access inside BEGIN READ ONLY ... ROLLBACK transactions (zero writes to QA).
 *
 * Strictly refuses Production (ulfpefapjpglqrqbmgxp). Never prints credentials.
 *
 * Usage (ONLY after QA migration approval and application):
 *   node scripts/qa/admissions-leads-rls-initplan-verify.mjs all
 *   node scripts/qa/admissions-leads-rls-initplan-verify.mjs explain
 *   node scripts/qa/admissions-leads-rls-initplan-verify.mjs security
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const ENV_CANDIDATES = [
  path.join(ROOT, ".env.storage-qa.local"),
  path.resolve(ROOT, "../ISSM-os/.env.storage-qa.local"),
];

const mode = process.argv[2] || "all";
if (!["all", "explain", "security"].includes(mode)) {
  console.error("Usage: node scripts/qa/admissions-leads-rls-initplan-verify.mjs [all|explain|security]");
  process.exit(1);
}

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

function assertQaOnly(value, label) {
  const text = String(value || "").toLowerCase();
  if (text.includes(PROD_REF)) {
    throw new Error(`REFUSED: ${label} targets Production (${PROD_REF}).`);
  }
  if (!text.includes(QA_REF)) {
    throw new Error(`REFUSED: ${label} does not explicitly target QA (${QA_REF}).`);
  }
}

const envPath = ENV_CANDIDATES.find((p) => fs.existsSync(p));
const env = loadEnvFile(envPath);
const databaseUrl =
  process.env.ISSM_QA_DATABASE_URL ||
  env.ISSM_QA_DATABASE_URL ||
  env.ISSM_R1_DEV_DATABASE_URL ||
  "";

if (!databaseUrl.startsWith("postgres")) {
  console.error("BLOCKED: QA postgres URL unavailable (set ISSM_QA_DATABASE_URL or .env.storage-qa.local).");
  process.exit(2);
}
assertQaOnly(databaseUrl, "QA database URL");

async function runAsAuthenticatedUser(client, userId, queryFn) {
  await client.query("BEGIN READ ONLY");
  try {
    await client.query("SET LOCAL ROLE authenticated");
    await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await client.query("SELECT set_config('request.jwt.claim.role', 'authenticated', true)");
    await client.query(
      "SELECT set_config('request.jwt.claims', $1, true)",
      [JSON.stringify({ sub: userId, role: "authenticated" })],
    );
    return await queryFn();
  } finally {
    await client.query("ROLLBACK");
  }
}

async function verifyPolicyMetadata(client) {
  const { rows } = await client.query(`
    select policyname, permissive, roles, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and tablename = 'admission_leads'
      and policyname = 'admission_leads_select_reader'
  `);
  if (rows.length !== 1) {
    throw new Error(`Expected 1 admission_leads_select_reader policy, found ${rows.length}`);
  }
  const pol = rows[0];
  const qual = String(pol.qual || "");
  const checks = {
    permissive: pol.permissive === "PERMISSIVE",
    cmd: pol.cmd === "SELECT",
    roles: Array.isArray(pol.roles)
      ? pol.roles.join(",") === "authenticated"
      : String(pol.roles).includes("authenticated"),
    withCheckNull: pol.with_check === null,
    initPlanInstitution: /\(\s*SELECT\s+current_app_user_institution_id\(\)/i.test(qual),
    initPlanReader: /\(\s*SELECT\s+is_admissions_leads_reader\(\)/i.test(qual),
    initPlanOpsManager: /\(\s*SELECT\s+is_admissions_lead_ops_manager\(\)/i.test(qual),
    initPlanAuthUid: /\(\s*SELECT\s+auth\.uid\(\)/i.test(qual),
    failClosedAssignedNotNull: /assigned_to_user_id\s+IS\s+NOT\s+NULL/i.test(qual),
    noPerRowRowVisibleCall: !/admissions_lead_row_visible/i.test(qual),
  };
  console.log("[POLICY METADATA]", JSON.stringify({ ...checks, qual }, null, 2));
  for (const [k, ok] of Object.entries(checks)) {
    if (!ok) throw new Error(`Policy metadata check failed: ${k}`);
  }
}

async function verifyExplainPlan(client, label, userId, institutionId) {
  console.log(`\n=== EXPLAIN (ANALYZE, BUFFERS) INITPLAN VERIFICATION (${label}) ===`);
  const queries = [
    {
      name: `${label}:exact_count_active`,
      sql: "EXPLAIN (ANALYZE, BUFFERS) SELECT count(id) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL",
      params: [institutionId],
    },
    {
      name: `${label}:exact_count_status_new`,
      sql: "EXPLAIN (ANALYZE, BUFFERS) SELECT count(id) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND status = 'NEW'",
      params: [institutionId],
    },
    {
      name: `${label}:paginated_list_20`,
      sql: "EXPLAIN (ANALYZE, BUFFERS) SELECT id, created_at FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 20",
      params: [institutionId],
    },
  ];

  for (const q of queries) {
    const planLines = await runAsAuthenticatedUser(client, userId, async () => {
      const res = await client.query(q.sql, q.params);
      return res.rows.map((r) => r["QUERY PLAN"]);
    });
    const planText = planLines.join("\n");
    const hasInitPlan = /InitPlan\s+\d+/i.test(planText);
    const hasOneTimeFilter = /One-Time Filter:/i.test(planText);
    const hasPerRowHelperInFilter =
      /^\s*Filter:.*(admissions_lead_row_visible|is_admissions_leads_reader|is_admissions_lead_ops_manager)\(/im.test(
        planText,
      );
    console.log(`\n--- ${q.name} ---`);
    console.log(planText);
    console.log(
      `[ASSERT ${q.name}] InitPlan=${hasInitPlan} OneTimeFilter=${hasOneTimeFilter} NoPerRowHelperFilter=${!hasPerRowHelperInFilter}`,
    );
    if (!hasInitPlan || !hasOneTimeFilter || hasPerRowHelperInFilter) {
      throw new Error(`EXPLAIN assertion failed for ${q.name}`);
    }
  }
}

async function verifySecurityMatrix(client) {
  console.log("\n=== SECURITY REGRESSION MATRIX — OPTION A (READ-ONLY) ===");

  const instRes = await client.query(`
    select institution_id, count(*)::int as active_leads
    from public.admission_leads
    where deleted_at is null
    group by institution_id
    order by active_leads desc
    limit 1
  `);
  if (instRes.rows.length === 0) {
    throw new Error("No active admission_leads found in QA for verification.");
  }
  const primaryInstitutionId = instRes.rows[0].institution_id;
  const expectedInstitutionTotal = instRes.rows[0].active_leads;

  const findStaffByRole = async (roleCode) => {
    const { rows } = await client.query(
      `select u.id, u.email, u.institution_id
       from public.admissions_staff_memberships m
       join public.users u on u.id = m.user_id
       join public.user_module_access a on a.user_id = u.id and a.module = 'ADMISSIONS' and a.status = 'ACTIVE'
       where m.institution_id = $1
         and m.role_code = $2
         and m.status = 'ACTIVE'
         and u.status = 'ACTIVE'
       order by u.created_at asc
       limit 1`,
      [primaryInstitutionId, roleCode],
    );
    return rows[0] || null;
  };

  const adminUser = await findStaffByRole("ADMISSIONS_ADMIN");
  const managerUser = await findStaffByRole("ADMISSIONS_MANAGER");
  const counsellorUser = await findStaffByRole("COUNSELLOR");

  const inactiveUserRes = await client.query(
    `select u.id, u.email, u.status
     from public.users u
     where u.institution_id = $1
       and u.status <> 'ACTIVE'
     limit 1`,
    [primaryInstitutionId],
  );
  const inactiveUser = inactiveUserRes.rows[0] || null;

  const nonAdmissionsRes = await client.query(
    `select u.id, u.email
     from public.users u
     where u.institution_id = $1
       and u.status = 'ACTIVE'
       and not exists (
         select 1 from public.user_module_access a
         where a.user_id = u.id and a.module = 'ADMISSIONS' and a.status = 'ACTIVE'
       )
       and not exists (
         select 1 from public.user_roles ur
         join public.roles r on r.id = ur.role_id
         where ur.user_id = u.id and ur.status = 'ACTIVE'
           and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
       )
     limit 1`,
    [primaryInstitutionId],
  );
  const nonAdmissionsUser = nonAdmissionsRes.rows[0] || null;

  const otherInstUserRes = await client.query(
    `select u.id, u.email, u.institution_id
     from public.users u
     where u.institution_id <> $1
       and u.status = 'ACTIVE'
     limit 1`,
    [primaryInstitutionId],
  );
  const otherInstUser = otherInstUserRes.rows[0] || null;

  const assertCount = async (label, user, sql, params, expected) => {
    if (!user) {
      console.log(`[SKIP] ${label}: no matching QA identity provisioned`);
      return;
    }
    const actual = await runAsAuthenticatedUser(client, user.id, async () => {
      const r = await client.query(sql, params);
      return r.rows[0].cnt;
    });
    const pass = actual === expected;
    console.log(`[${pass ? "PASS" : "FAIL"}] ${label}: actual=${actual} expected=${expected}`);
    if (!pass) throw new Error(`Security regression failed for ${label}`);
  };

  // 1. Admissions Admin — full institution visibility (assigned + unassigned)
  await assertCount(
    "1. Admissions Admin (ALL active leads)",
    adminUser,
    "select count(*)::int as cnt from public.admission_leads where deleted_at is null",
    [],
    expectedInstitutionTotal,
  );

  // 2. Admissions Manager — full institution visibility (assigned + unassigned)
  await assertCount(
    "2. Admissions Manager (ALL active leads)",
    managerUser,
    "select count(*)::int as cnt from public.admission_leads where deleted_at is null",
    [],
    expectedInstitutionTotal,
  );

  // 3. Counsellor — Option A fail-closed scope (own assigned leads ONLY; unassigned & peers denied)
  if (counsellorUser) {
    const myTruth = (
      await client.query(
        `select count(*)::int as cnt from public.admission_leads
         where institution_id = $1 and deleted_at is null and assigned_to_user_id = $2`,
        [primaryInstitutionId, counsellorUser.id],
      )
    ).rows[0].cnt;

    await assertCount(
      "3a. Counsellor ALL query scoped strictly to own assigned leads",
      counsellorUser,
      "select count(*)::int as cnt from public.admission_leads where deleted_at is null",
      [],
      myTruth,
    );
    await assertCount(
      "3b. Counsellor MY queue matches exact assigned count",
      counsellorUser,
      "select count(*)::int as cnt from public.admission_leads where deleted_at is null and assigned_to_user_id = $1",
      [counsellorUser.id],
      myTruth,
    );
    await assertCount(
      "3c. Counsellor UNASSIGNED leads denied (fail-closed)",
      counsellorUser,
      "select count(*)::int as cnt from public.admission_leads where deleted_at is null and assigned_to_user_id is null",
      [],
      0,
    );
    await assertCount(
      "3d. Counsellor peer-assigned leads denied (fail-closed)",
      counsellorUser,
      "select count(*)::int as cnt from public.admission_leads where deleted_at is null and assigned_to_user_id is not null and assigned_to_user_id <> $1",
      [counsellorUser.id],
      0,
    );
  }

  // 4. Inactive staff
  await assertCount(
    "4. Inactive staff denied",
    inactiveUser,
    "select count(*)::int as cnt from public.admission_leads",
    [],
    0,
  );

  // 5. Non-Admissions user
  await assertCount(
    "5. Non-Admissions user denied",
    nonAdmissionsUser,
    "select count(*)::int as cnt from public.admission_leads",
    [],
    0,
  );

  // 6. Cross-institution denial
  await assertCount(
    "6a. Primary admin sees 0 rows from other institutions",
    adminUser,
    "select count(*)::int as cnt from public.admission_leads where institution_id <> $1",
    [primaryInstitutionId],
    0,
  );
  await assertCount(
    "6b. Other-institution user sees 0 rows from primary institution",
    otherInstUser,
    "select count(*)::int as cnt from public.admission_leads where institution_id = $1",
    [primaryInstitutionId],
    0,
  );

  // 7. Central cross-campus Admissions access (Ops Manager with actor campus access still sees all institution leads)
  const campusBoundOpsRes = await client.query(
    `select u.id, u.email, uca.campus_id
     from public.admissions_staff_memberships m
     join public.users u on u.id = m.user_id
     join public.user_module_access a on a.user_id = u.id and a.module = 'ADMISSIONS' and a.status = 'ACTIVE'
     join public.user_campus_access uca on uca.user_id = u.id and uca.status = 'ACTIVE'
     where m.institution_id = $1
       and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER')
       and m.status = 'ACTIVE'
       and u.status = 'ACTIVE'
     limit 1`,
    [primaryInstitutionId],
  );
  const crossCampusOps = campusBoundOpsRes.rows[0] || adminUser;
  await assertCount(
    "7. Central cross-campus Admissions visibility (Ops Manager sees all institution leads regardless of actor campus)",
    crossCampusOps,
    "select count(*)::int as cnt from public.admission_leads where deleted_at is null",
    [],
    expectedInstitutionTotal,
  );

  return {
    adminUserId: (adminUser || managerUser)?.id || null,
    counsellorUserId: counsellorUser?.id || null,
    primaryInstitutionId,
  };
}

const client = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await verifyPolicyMetadata(client);
  let adminUserId = null;
  let counsellorUserId = null;
  let primaryInstitutionId = null;

  if (mode === "all" || mode === "security") {
    const info = await verifySecurityMatrix(client);
    adminUserId = info.adminUserId;
    counsellorUserId = info.counsellorUserId;
    primaryInstitutionId = info.primaryInstitutionId;
  }

  if (mode === "all" || mode === "explain") {
    if (!adminUserId || !primaryInstitutionId) {
      const r = await client.query(`
        select u.id, u.institution_id, m.role_code
        from public.admissions_staff_memberships m
        join public.users u on u.id = m.user_id
        where m.status = 'ACTIVE' and u.status = 'ACTIVE'
      `);
      const adm = r.rows.find((x) => x.role_code === "ADMISSIONS_ADMIN" || x.role_code === "ADMISSIONS_MANAGER");
      const cns = r.rows.find((x) => x.role_code === "COUNSELLOR");
      adminUserId = adm?.id || null;
      counsellorUserId = cns?.id || null;
      primaryInstitutionId = (adm || cns)?.institution_id || null;
    }
    if (adminUserId && primaryInstitutionId) {
      await verifyExplainPlan(client, "ADMISSIONS_ADMIN", adminUserId, primaryInstitutionId);
    }
    if (counsellorUserId && primaryInstitutionId) {
      await verifyExplainPlan(client, "COUNSELLOR", counsellorUserId, primaryInstitutionId);
    }
  }

  console.log("\nALL READ-ONLY QA VERIFICATIONS PASSED.");
} finally {
  await client.end();
}
