/**
 * Phase 5A QA readiness inspector — READ ONLY.
 * Loads .env.storage-qa.local only. Refuses production. Does not apply SQL.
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
if (String(env.ISSM_QA_DATABASE_URL || "").includes(PROD_REF)) {
  throw new Error("production database refused");
}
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
  if (u.includes(PROD_REF)) throw new Error("production user refused");
  console.log("QA_IDENTITY_OK=" + (u.includes(QA_REF) || u === "postgres" || u.startsWith("postgres.")));
  console.log("QA_USER=" + u);
  console.log("QA_REF=" + QA_REF);

  const objects = await client.query(`
    select
      to_regclass('public.data_protection_retention_policies') as retention_policies,
      to_regclass('public.data_protection_retention_policy_versions') as policy_versions,
      to_regclass('public.data_protection_legal_holds') as legal_holds,
      to_regclass('public.data_protection_legal_hold_targets') as hold_targets,
      to_regclass('public.admission_leads') as admission_leads,
      to_regclass('public.admission_deleted_leads') as admission_deleted_leads,
      to_regclass('public.data_protection_deletion_requests') as deletion_requests,
      to_regclass('public.audit_logs') as audit_logs,
      to_regclass('public.data_protection_runtime_flags') as runtime_flags,
      to_regprocedure('public.is_canonical_global_super_admin()') as gsa_fn,
      to_regprocedure('public.evaluate_data_protection_deletion_eligibility(uuid,text,uuid,text,timestamptz,text)') as eval_fn,
      to_regprocedure('public.create_data_protection_retention_policy_draft(uuid,text,integer,text,text[],boolean,date,text,text)') as draft_fn,
      to_regprocedure('public.list_data_protection_governance_institutions()') as inst_rpc
  `);
  console.log("OBJECTS=" + JSON.stringify(objects.rows[0]));

  let gateB = null;
  try {
    const latch = await client.query(`
      select coalesce(
        (select enabled from public.data_protection_runtime_flags
         where flag_key = 'document_recovery_gate_b' limit 1),
        false
      ) as gate_b
    `);
    gateB = latch.rows[0].gate_b;
  } catch {
    gateB = "MISSING_TABLE";
  }
  console.log("GATE_B=" + gateB);

  const schemaMigrations = await client.query(`
    select version, name
    from supabase_migrations.schema_migrations
    where version like '20261019%' or name ilike '%retention%' or name ilike '%phase5%'
    order by version
  `).catch(() => ({ rows: [], error: true }));
  if (schemaMigrations.error) {
    console.log("SCHEMA_MIGRATIONS_TABLE=missing_or_inaccessible");
  } else {
    console.log("SCHEMA_MIGRATIONS_MATCHES=" + schemaMigrations.rows.length);
    for (const row of schemaMigrations.rows) {
      console.log("MIGRATION=" + row.version + " name=" + (row.name || ""));
    }
  }

  const gsa = await client.query(`
    select u.email, u.status as user_status, ur.status as role_status
    from public.users u
    join public.user_roles ur on ur.user_id = u.id
    join public.roles r on r.id = ur.role_id
    where r.code = 'GLOBAL_SUPER_ADMIN'
      and u.email like '%@issm-qa.test'
    order by u.email
  `);
  console.log("QA_GSA_COUNT=" + gsa.rows.length);
  for (const row of gsa.rows) {
    console.log("QA_GSA=" + row.email + " user=" + row.user_status + " role=" + row.role_status);
  }

  const staff = await client.query(`
    select u.email, r.code
    from public.users u
    join public.user_roles ur on ur.user_id = u.id
    join public.roles r on r.id = ur.role_id
    where u.email like '%@issm-qa.test'
      and r.code <> 'GLOBAL_SUPER_ADMIN'
    order by u.email, r.code
  `);
  console.log("QA_NON_GSA_COUNT=" + staff.rows.length);
  for (const row of staff.rows) {
    console.log("QA_NON_GSA=" + row.email + " role=" + row.code);
  }

  const o = objects.rows[0];
  const phase5aReady = Boolean(
    o.retention_policies &&
      o.policy_versions &&
      o.legal_holds &&
      o.hold_targets &&
      o.eval_fn &&
      o.draft_fn &&
      o.gsa_fn &&
      o.admission_leads &&
      o.audit_logs,
  );
  console.log("PHASE5A_OBJECTS_READY=" + phase5aReady);
  console.log("PENDING_MIGRATION_FILE=" + MIGRATION);
  console.log(
    "PENDING_APPLY=" +
      (!phase5aReady
        ? "bootstrap_if_needed + phase5a_migration_only"
        : o.inst_rpc
          ? "none_or_reapply_idempotent_optional"
          : "optional_institution_rpc_if_missing"),
  );
  console.log("PRODUCTION_SQL=NOT_APPLIED_BY_DESIGN");
} finally {
  await client.end();
}
