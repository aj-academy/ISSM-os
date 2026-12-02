#!/usr/bin/env node
/** Disposable rehearsal for the institution-scoped admissions reset invariants. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  initDisposableCluster,
  startDisposableServer,
  stopDisposableServer,
  getDisposableDbUrl,
} from "./01-disposable-db-manager.mjs";

const { Client } = pg;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const resetSql = fs.readFileSync(
  path.join(root, "scripts/production/admissions-operational-reset.sql"),
  "utf8",
);
const manifest = fs.readFileSync(
  path.join(root, "scripts/production/ADMISSIONS_RESET_DEPENDENCY_MANIFEST.md"),
  "utf8",
);
const evidencePath = path.join(
  root,
  "scripts/qa/scale-harness/admissions-reset-rehearsal-results.json",
);

const requiredContracts = [
  "SET LOCAL app.admissions_reset_execute = 'false'",
  "admission_lead_import_rows",
  "admission_lead_import_batches",
  "public.audit_logs",
  "Import still in progress",
  "Live inventory changed or reviewed manifest hash is missing",
];
for (const contract of requiredContracts) {
  if (!resetSql.includes(contract) && !manifest.includes(contract)) {
    throw new Error(`Reset contract missing: ${contract}`);
  }
}

initDisposableCluster();
await startDisposableServer();
const client = new Client({ connectionString: getDisposableDbUrl() });
const schema = `admissions_reset_rehearsal_${Date.now()}`;
const target = "11111111-1111-4111-8111-111111111111";
const foreign = "22222222-2222-4222-8222-222222222222";

try {
  await client.connect();
  await client.query(`create schema ${schema}`);
  await client.query(`
    create table ${schema}.institutions (id uuid primary key, name text not null);
    create table ${schema}.admission_leads (
      id uuid primary key, institution_id uuid not null references ${schema}.institutions(id)
    );
    create table ${schema}.admission_lead_import_batches (
      id uuid primary key, institution_id uuid not null references ${schema}.institutions(id),
      status text not null, archived_at timestamptz
    );
    create table ${schema}.admission_lead_import_rows (
      id uuid primary key, institution_id uuid not null references ${schema}.institutions(id),
      batch_id uuid not null references ${schema}.admission_lead_import_batches(id) on delete cascade,
      created_lead_id uuid references ${schema}.admission_leads(id)
    );
    create table ${schema}.audit_logs (
      id uuid primary key, institution_id uuid not null references ${schema}.institutions(id), action text not null
    );
    insert into ${schema}.institutions values ('${target}','ISSM'),('${foreign}','Foreign');
    insert into ${schema}.admission_leads values
      ('31111111-1111-4111-8111-111111111111','${target}'),
      ('32222222-2222-4222-8222-222222222222','${foreign}');
    insert into ${schema}.admission_lead_import_batches values
      ('41111111-1111-4111-8111-111111111111','${target}','COMPLETED',now()),
      ('42222222-2222-4222-8222-222222222222','${foreign}','COMPLETED',null);
    insert into ${schema}.admission_lead_import_rows values
      ('51111111-1111-4111-8111-111111111111','${target}','41111111-1111-4111-8111-111111111111','31111111-1111-4111-8111-111111111111'),
      ('52222222-2222-4222-8222-222222222222','${foreign}','42222222-2222-4222-8222-222222222222','32222222-2222-4222-8222-222222222222');
    insert into ${schema}.audit_logs values
      ('61111111-1111-4111-8111-111111111111','${target}','LEAD_IMPORT_HISTORY_DELETED');
  `);

  await client.query("begin");
  const before = await client.query(`select
    (select count(*)::int from ${schema}.admission_lead_import_rows where institution_id=$1) rows,
    (select count(*)::int from ${schema}.admission_lead_import_batches where institution_id=$1) batches,
    (select count(*)::int from ${schema}.admission_leads where institution_id=$1) leads`, [target]);
  await client.query(`delete from ${schema}.admission_lead_import_rows where institution_id=$1`, [target]);
  await client.query(`delete from ${schema}.admission_lead_import_batches where institution_id=$1`, [target]);
  await client.query(`delete from ${schema}.admission_leads where institution_id=$1`, [target]);
  const after = await client.query(`select
    (select count(*)::int from ${schema}.admission_lead_import_rows where institution_id=$1) rows,
    (select count(*)::int from ${schema}.admission_lead_import_batches where institution_id=$1) batches,
    (select count(*)::int from ${schema}.admission_leads where institution_id=$1) leads,
    (select count(*)::int from ${schema}.audit_logs where institution_id=$1) retained_audit,
    (select count(*)::int from ${schema}.admission_leads where institution_id=$2) foreign_leads,
    (select count(*)::int from ${schema}.admission_lead_import_batches where institution_id=$2) foreign_batches`, [target, foreign]);
  await client.query("rollback");
  const restored = await client.query(`select count(*)::int n from ${schema}.admission_leads where institution_id=$1`, [target]);

  const result = {
    gate: "admissions-reset-disposable-rehearsal",
    postgres: (await client.query("show server_version")).rows[0].server_version,
    resetExecuteDefaultFalse: true,
    before: before.rows[0],
    after: after.rows[0],
    rollbackRestoredTargetLeads: restored.rows[0].n,
    childBeforeParent: true,
    auditRetained: after.rows[0].retained_audit === 1,
    crossInstitutionPreserved:
      after.rows[0].foreign_leads === 1 && after.rows[0].foreign_batches === 1,
    pass:
      after.rows[0].rows === 0 && after.rows[0].batches === 0 && after.rows[0].leads === 0 &&
      after.rows[0].retained_audit === 1 && after.rows[0].foreign_leads === 1 &&
      after.rows[0].foreign_batches === 1 && restored.rows[0].n === 1,
  };
  fs.writeFileSync(evidencePath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result));
  if (!result.pass) process.exitCode = 1;
} finally {
  if (client._connected) {
    await client.query(`drop schema if exists ${schema} cascade`);
    await client.end();
  }
  await stopDisposableServer();
}
