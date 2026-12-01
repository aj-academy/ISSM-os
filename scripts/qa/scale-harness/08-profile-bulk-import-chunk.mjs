#!/usr/bin/env node
/**
 * Micro-profile one bulk-import chunk on disposable PG (not QA/Production).
 */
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
import { runBulkImportBenchmark, assertLocalDatabaseUrl } from "./06-bulk-import-setbased-benchmark.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

async function main() {
  const rows = Number(process.env.PROFILE_ROWS ?? "1000");
  initDisposableCluster();
  await startDisposableServer();
  const dbUrl = getDisposableDbUrl();
  assertLocalDatabaseUrl(dbUrl);
  const client = new pg.Client({ connectionString: dbUrl });
  await client.connect();
  try {
    await client.query(`
      drop schema if exists public cascade;
      create schema public;
      grant all on schema public to postgres;
      grant all on schema public to public;
    `);
    // Reuse gate DDL by importing the gate module's bootstrap is awkward; inline apply migrations after minimal tables via gate file exec is heavier.
    // Shell out to gate schema by reading and applying the same files the gate uses.
    const { spawnSync } = await import("node:child_process");
    // Apply via SQL copy from 07 by dynamically importing bootstrap is not exported — duplicate apply path:
    const gatePath = path.join(__dirname, "07-run-bulk-import-p0-gate.mjs");
    // Fall through: run benchmark after manually requiring schema from a prior gate is unreliable.
    // Instead apply migrations + minimal schema from 07 source constants by evaluating apply in-process:
    const gateSource = fs.readFileSync(gatePath, "utf8");
    const schemaMatch = gateSource.match(/const MINIMAL_BULK_IMPORT_SCHEMA = `([\s\S]*?)`;/);
    if (!schemaMatch) throw new Error("Could not extract MINIMAL_BULK_IMPORT_SCHEMA");
    await client.query(schemaMatch[1]);
    for (const name of [
      "20261201121000_admissions_bulk_lead_import_setbased.sql",
      "20261201122000_admissions_bulk_lead_import_p0_hardening.sql",
    ]) {
      const sql = fs.readFileSync(path.join(REPO_ROOT, "supabase/migrations", name), "utf8");
      await client.query(sql);
      console.error(`[PROFILE] applied ${name}`);
    }

    await client.query(`
      create index if not exists admission_lead_import_rows_batch_valid_idx
        on public.admission_lead_import_rows (batch_id, institution_id, row_number)
        where status = 'VALID';
    `);

    const report = await runBulkImportBenchmark(client, {
      rows,
      chunkSize: 2000,
      commit: true,
      mobileSeed: 0,
    });
    console.log(JSON.stringify({ profile: true, report }, null, 2));

    // Second pass: idempotent re-import of same external ids should duplicate, not create.
    const client2 = client;
    const t0 = performance.now();
    // Verify counts
    const { rows: counts } = await client2.query(`
      select
        (select count(*) from public.admission_leads) as leads,
        (select count(*) from public.admission_integration_intake_events) as intake,
        (select count(*) from public.admission_lead_assignment_events) as assignments
    `);
    console.log(JSON.stringify({
      postImportCounts: counts[0],
      profileElapsedMs: Math.round(performance.now() - t0),
    }, null, 2));
  } finally {
    await client.end();
    await stopDisposableServer();
  }
}

main().catch(async (error) => {
  console.error(error);
  await stopDisposableServer().catch(() => {});
  process.exit(1);
});
