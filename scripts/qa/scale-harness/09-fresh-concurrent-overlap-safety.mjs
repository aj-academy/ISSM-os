#!/usr/bin/env node
/**
 * Fresh concurrent batch safety: two overlapping batches race on shared mobiles/emails.
 * Disposable PG only — not QA/Production.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { randomUUID } from "node:crypto";
import {
  initDisposableCluster,
  startDisposableServer,
  stopDisposableServer,
  getDisposableDbUrl,
} from "./01-disposable-db-manager.mjs";
import { assertLocalDatabaseUrl } from "./06-bulk-import-setbased-benchmark.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

async function bootstrap(client) {
  await client.query(`
    drop schema if exists public cascade;
    create schema public;
    grant all on schema public to postgres;
    grant all on schema public to public;
  `);
  const gatePath = path.join(__dirname, "07-run-bulk-import-p0-gate.mjs");
  const gateSource = fs.readFileSync(gatePath, "utf8");
  const schemaMatch = gateSource.match(/const MINIMAL_BULK_IMPORT_SCHEMA = `([\s\S]*?)`;/);
  if (!schemaMatch) throw new Error("Could not extract MINIMAL_BULK_IMPORT_SCHEMA");
  await client.query(schemaMatch[1]);
  for (const name of [
    "20261201121000_admissions_bulk_lead_import_setbased.sql",
    "20261201122000_admissions_bulk_lead_import_p0_hardening.sql",
  ]) {
    await client.query(fs.readFileSync(path.join(REPO_ROOT, "supabase/migrations", name), "utf8"));
  }
}

async function seedBatch(client, { institutionId, batchId, uploadedBy, rows }) {
  await client.query(
    `insert into public.admission_lead_import_batches (
       id, institution_id, source_filename, status, total_rows, valid_rows,
       duplicate_rows, invalid_rows, uploaded_by, confirmed_by, assignment_strategy
     ) values ($1, $2, $3, 'IMPORTING', $4, $4, 0, 0, $5, $5, 'UNASSIGNED')`,
    [batchId, institutionId, `overlap-${batchId.slice(0, 8)}.csv`, rows.length, uploadedBy],
  );
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    await client.query(
      `insert into public.admission_lead_import_rows
         (id, batch_id, institution_id, row_number, status, normalized_payload)
       values ($1, $2, $3, $4, 'VALID', $5::jsonb)`,
      [
        randomUUID(),
        batchId,
        institutionId,
        i + 1,
        JSON.stringify({
          firstName: row.firstName,
          lastName: row.lastName,
          mobile: row.mobile,
          email: row.email ?? null,
          source: "OTHER",
        }),
      ],
    );
  }
}

async function main() {
  initDisposableCluster();
  await startDisposableServer();
  const dbUrl = getDisposableDbUrl();
  assertLocalDatabaseUrl(dbUrl);

  const a = new pg.Client({ connectionString: dbUrl });
  const b = new pg.Client({ connectionString: dbUrl });
  await a.connect();
  await b.connect();

  try {
    await a.query("set synchronous_commit = off");
    await bootstrap(a);

    const institutionId = randomUUID();
    const uploadedBy = randomUUID();
    await a.query(
      `insert into public.institutions (id, name, short_name, timezone)
       values ($1, 'Overlap Bench', $2, 'Asia/Kolkata')`,
      [institutionId, `OV-${institutionId.slice(0, 8)}`],
    );

    // Shared identities across two fresh batches.
    const shared = [
      { firstName: "Shared", lastName: "One", mobile: "9000000001", email: "shared1@example.com" },
      { firstName: "Shared", lastName: "Two", mobile: "9000000002", email: "shared2@example.com" },
    ];
    const onlyA = [
      { firstName: "OnlyA", lastName: "Three", mobile: "9000000003", email: "a3@example.com" },
    ];
    const onlyB = [
      { firstName: "OnlyB", lastName: "Four", mobile: "9000000004", email: "b4@example.com" },
    ];

    const batchA = randomUUID();
    const batchB = randomUUID();
    await seedBatch(a, {
      institutionId,
      batchId: batchA,
      uploadedBy,
      rows: [...shared, ...onlyA],
    });
    await seedBatch(a, {
      institutionId,
      batchId: batchB,
      uploadedBy,
      rows: [...shared, ...onlyB],
    });

    const [ra, rb] = await Promise.all([
      a.query(
        `select public.admissions_bulk_import_process_valid_chunk($1::uuid, $2::uuid, 5000) as result`,
        [batchA, institutionId],
      ),
      b.query(
        `select public.admissions_bulk_import_process_valid_chunk($1::uuid, $2::uuid, 5000) as result`,
        [batchB, institutionId],
      ),
    ]);

    const { rows: leadRows } = await a.query(
      `select mobile_canonical, email_normalized, count(*)::int as n
       from public.admission_leads
       where institution_id = $1 and deleted_at is null
       group by 1, 2
       order by 1`,
      [institutionId],
    );
    const { rows: totals } = await a.query(
      `select
         (select count(*)::int from public.admission_leads where institution_id = $1) as leads,
         (select count(*)::int from public.admission_integration_intake_events where institution_id = $1) as intake,
         (select count(*)::int from public.admission_lead_assignment_events where institution_id = $1) as assignments,
         (select count(*)::int from public.admission_lead_import_rows
            where institution_id = $1 and status = 'ACCEPTED') as accepted_rows,
         (select count(*)::int from public.admission_lead_import_rows
            where institution_id = $1 and status = 'SKIPPED') as skipped_rows`,
      [institutionId],
    );

    const dupMobiles = leadRows.filter((r) => Number(r.n) > 1);
    const report = {
      gate: "fresh-concurrent-overlap",
      batchA: ra.rows[0]?.result,
      batchB: rb.rows[0]?.result,
      totals: totals[0],
      uniqueLeadKeys: leadRows.length,
      duplicateLeadKeys: dupMobiles.length,
      safe:
        dupMobiles.length === 0 &&
        Number(totals[0].leads) === 4 &&
        Number(totals[0].intake) >= 4 &&
        Number(totals[0].assignments) === Number(totals[0].leads),
    };
    console.log(JSON.stringify(report, null, 2));
    if (!report.safe) process.exitCode = 2;
  } finally {
    await a.end().catch(() => {});
    await b.end().catch(() => {});
    await stopDisposableServer();
  }
}

main().catch(async (error) => {
  console.error(error);
  await stopDisposableServer().catch(() => {});
  process.exit(1);
});
