/**
 * Read-only Phase 5A QA readiness probe.
 * Loads ONLY .env.storage-qa.local. Refuses production. Applies ZERO SQL.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const MIGRATION = "20261019180000_data_protection_retention_governance.sql";

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
if (env.ISSM_QA_PROJECT_REF !== QA_REF) throw new Error("QA project ref mismatch");
if (String(env.ISSM_QA_DATABASE_URL || "").includes(PROD_REF)) throw new Error("production refused");
if (String(env.NEXT_PUBLIC_SUPABASE_URL || "").includes(PROD_REF)) throw new Error("production URL refused");

const client = new pg.Client({
  connectionString: env.ISSM_QA_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  const id = await client.query("select current_database() as d, current_user as u");
  const u = String(id.rows[0].u || "");
  if (u.includes(PROD_REF)) throw new Error("production user");
  console.log("QA_IDENTITY_OK=true");
  console.log("DB_USER=" + (u.includes(QA_REF) || u.startsWith("postgres") ? "qa_ok" : "unexpected"));

  const objs = await client.query(`
    select
      to_regclass('public.data_protection_retention_policies') as policies,
      to_regclass('public.data_protection_retention_policy_versions') as versions,
      to_regclass('public.data_protection_legal_holds') as holds,
      to_regclass('public.data_protection_legal_hold_targets') as targets,
      to_regclass('public.admission_leads') as leads,
      to_regclass('public.admission_deleted_leads') as deleted_leads,
      to_regclass('public.data_protection_deletion_requests') as deletion_requests,
      to_regclass('public.audit_logs') as audit_logs,
      to_regclass('public.data_protection_runtime_flags') as runtime_flags,
      to_regprocedure('public.is_canonical_global_super_admin()') as gsa_fn,
      to_regprocedure('public.evaluate_data_protection_deletion_eligibility(uuid,text,uuid,text,timestamptz,text)') as eval_fn,
      to_regprocedure('public.create_data_protection_retention_policy_draft(uuid,text,integer,text,text[],boolean,date,text,text)') as create_policy_fn,
      to_regprocedure('public.data_protection_deletion_request_eligibility(uuid)') as del_elig_fn
  `);
  const row = objs.rows[0];
  for (const [k, v] of Object.entries(row)) {
    console.log(`OBJ_${k}=${v ? "YES" : "NO"}`);
  }

  let gateB = false;
  try {
    const g = await client.query(`
      select coalesce(
        (select enabled from public.data_protection_runtime_flags
         where flag_key = 'document_recovery_gate_b' limit 1),
        false
      ) as gate_b
    `);
    gateB = g.rows[0].gate_b === true;
  } catch {
    gateB = false;
  }
  console.log("GATE_B_ENABLED=" + gateB);

  // Detect whether deletion eligibility includes LEGAL_HOLD_ACTIVE (Phase 5A harden).
  let holdWired = false;
  try {
    const src = await client.query(`
      select pg_get_functiondef('public.data_protection_deletion_request_eligibility(uuid)'::regprocedure) as def
    `);
    holdWired = String(src.rows[0]?.def || "").includes("LEGAL_HOLD_ACTIVE");
  } catch {
    holdWired = false;
  }
  console.log("DELETION_ELIG_LEGAL_HOLD_WIRED=" + holdWired);

  let policyCount = 0;
  let holdCount = 0;
  if (row.policies) {
    const p = await client.query("select count(*)::int as n from public.data_protection_retention_policies");
    policyCount = p.rows[0].n;
  }
  if (row.holds) {
    const h = await client.query("select count(*)::int as n from public.data_protection_legal_holds");
    holdCount = h.rows[0].n;
  }
  console.log("QA_POLICY_ROWS=" + policyCount);
  console.log("QA_HOLD_ROWS=" + holdCount);

  const gsa = await client.query(`
    select count(*)::int as n
    from public.users u
    join public.user_roles ur on ur.user_id = u.id
    join public.roles r on r.id = ur.role_id
    where r.code = 'GLOBAL_SUPER_ADMIN'
      and u.email like '%@issm-qa.test'
  `);
  console.log("QA_GSA_ACCOUNTS=" + gsa.rows[0].n);

  const ready =
    Boolean(row.policies) &&
    Boolean(row.holds) &&
    Boolean(row.eval_fn) &&
    Boolean(row.create_policy_fn) &&
    Boolean(row.gsa_fn) &&
    Boolean(row.leads) &&
    Boolean(row.audit_logs) &&
    holdWired &&
    !gateB;
  console.log("PENDING_MIGRATION_FILE=" + MIGRATION);
  console.log("QA_PHASE5A_SCHEMA_READY=" + ready);
  console.log(
    "QA_SQL_APPLY_NEEDED=" +
      (!row.policies || !row.eval_fn || !holdWired ? "YES" : "NO"),
  );
} finally {
  await client.end();
}
