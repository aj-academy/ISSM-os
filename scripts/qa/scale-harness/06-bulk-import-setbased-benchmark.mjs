#!/usr/bin/env node
/**
 * Local-only benchmark for admissions_bulk_import_process_valid_chunk.
 * Requires DATABASE_URL pointing at a disposable Postgres (not production).
 *
 * Usage:
 *   node scripts/qa/scale-harness/06-bulk-import-setbased-benchmark.mjs --rows 5000
 *   node scripts/qa/scale-harness/06-bulk-import-setbased-benchmark.mjs --rows 20000 --chunkSize 5000
 *   node scripts/qa/scale-harness/06-bulk-import-setbased-benchmark.mjs --rows 2000 --commit
 */
import pg from "pg";
import { randomUUID } from "node:crypto";

const REMOTE_URL_PATTERN = /supabase\.co|neon\.tech|render\.com|amazonaws\.com/i;
const INSERT_CHUNK = 500;

export function parseBenchmarkArgs(argv = process.argv.slice(2)) {
  const args = new Map(
    argv.flatMap((token, i, arr) =>
      token.startsWith("--") ? [[token.slice(2), arr[i + 1] ?? "true"]] : [],
    ),
  );
  const rows = Math.min(Math.max(Number(args.get("rows") ?? "2000"), 1), 50_000);
  const chunkSize = Math.min(Math.max(Number(args.get("chunkSize") ?? "5000"), 1), 5000);
  const commit = args.has("commit");
  const mobileSeed = Number(args.get("mobileSeed") ?? "0");
  return { rows, chunkSize, commit, mobileSeed };
}

export function assertLocalDatabaseUrl(databaseUrl) {
  if (!databaseUrl) {
    throw new Error("Set DATABASE_URL (disposable local PG only).");
  }
  if (REMOTE_URL_PATTERN.test(databaseUrl)) {
    throw new Error("Refusing remote/production-looking DATABASE_URL.");
  }
}

/**
 * @param {pg.Client} client
 * @param {{ rows: number, chunkSize: number, commit?: boolean, mobileSeed?: number }} options
 */
export async function runBulkImportBenchmark(client, options) {
  const { rows, chunkSize, commit = false, mobileSeed = 0 } = options;
  const institutionId = randomUUID();
  const batchId = randomUUID();
  const uploadedBy = randomUUID();

  // Setup in its own transaction (matches production: rows land before chunk RPCs).
  await client.query("begin");
  try {
    await client.query("set local synchronous_commit = off");
    await client.query(
      `insert into public.institutions (id, name, short_name, timezone)
       values ($1, $2, $3, 'Asia/Kolkata')
       on conflict (id) do nothing`,
      [institutionId, "Bulk Import Bench", `BENCH-${institutionId.slice(0, 8)}`],
    );

    await client.query(
      `insert into public.admission_lead_import_batches (
         id, institution_id, source_filename, status, total_rows, valid_rows,
         duplicate_rows, invalid_rows, uploaded_by, confirmed_by, assignment_strategy
       ) values ($1, $2, 'bench.csv', 'IMPORTING', $3, $3, 0, 0, $4, $4, 'UNASSIGNED')`,
      [batchId, institutionId, rows, uploadedBy],
    );

    for (let start = 0; start < rows; start += INSERT_CHUNK) {
      const end = Math.min(start + INSERT_CHUNK, rows);
      const rowValues = [];
      const params = [batchId, institutionId];
      for (let i = start; i < end; i += 1) {
        const paramBase = 3 + (i - start) * 2;
        rowValues.push(
          `($${paramBase}, $1, $2, ${i + 1}, 'VALID', $${paramBase + 1}::jsonb)`,
        );
        params.push(
          randomUUID(),
          JSON.stringify({
            firstName: "Bench",
            lastName: String(i + 1),
            mobile: `9${String(mobileSeed + i + 1).padStart(9, "0")}`,
            source: "OTHER",
          }),
        );
      }
      await client.query(
        `insert into public.admission_lead_import_rows (id, batch_id, institution_id, row_number, status, normalized_payload)
         values ${rowValues.join(",")}`,
        params,
      );
    }

    if (commit) {
      await client.query("commit");
    } else {
      // Keep setup visible to subsequent RPC statements in this session.
      await client.query("commit");
    }
  } catch (error) {
    await client.query("rollback");
    throw error;
  }

  await client.query("set synchronous_commit = off");

  const t0 = performance.now();
  let chunks = 0;
  let accepted = 0;
  let duplicates = 0;
  let failed = 0;
  let remaining = rows;

  try {
    while (remaining > 0) {
      // Each chunk commits independently (PostgREST/service_role RPC semantics).
      await client.query("begin");
      await client.query("set local synchronous_commit = off");
      const { rows: rpcRows } = await client.query(
        `select public.admissions_bulk_import_process_valid_chunk($1::uuid, $2::uuid, $3::int) as result`,
        [batchId, institutionId, chunkSize],
      );
      if (commit) {
        await client.query("commit");
      } else {
        await client.query("rollback");
        // After rollback, remaining VALID rows are restored — stop after measuring one chunk.
        const result = rpcRows[0]?.result ?? {};
        accepted = Number(result.accepted ?? 0);
        duplicates = Number(result.duplicates ?? 0);
        failed = Number(result.failed ?? 0);
        remaining = Number(result.remaining ?? 0);
        chunks = 1;
        break;
      }

      chunks += 1;
      const result = rpcRows[0]?.result ?? {};
      accepted += Number(result.accepted ?? 0);
      duplicates += Number(result.duplicates ?? 0);
      failed += Number(result.failed ?? 0);
      remaining = Number(result.remaining ?? 0);
      const processed = Number(result.processed ?? 0);
      if (processed === 0) {
        break;
      }
    }
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // ignore
    }
    throw error;
  }

  const elapsedMs = performance.now() - t0;
  const rowsPerSec =
    elapsedMs > 0 ? Math.round((rows / (elapsedMs / 1000)) * 100) / 100 : rows;

  return {
    rows,
    chunks,
    elapsedMs: Math.round(elapsedMs),
    accepted,
    duplicates,
    failed,
    rowsPerSec,
    remaining: commit ? remaining : remaining,
    institutionId,
    batchId,
  };
}

async function main() {
  const options = parseBenchmarkArgs();
  const databaseUrl = process.env.DATABASE_URL ?? process.env.SUPABASE_DB_URL;
  assertLocalDatabaseUrl(databaseUrl);

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const report = await runBulkImportBenchmark(client, options);
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await client.end();
  }
}

const isDirectRun = process.argv[1]?.replace(/\\/g, "/")?.endsWith(
  "06-bulk-import-setbased-benchmark.mjs",
);
if (isDirectRun) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
