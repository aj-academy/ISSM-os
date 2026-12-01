#!/usr/bin/env node
/**
 * Local-only benchmark for admissions_bulk_import_process_valid_chunk.
 * Requires DATABASE_URL pointing at a disposable Postgres (not Production).
 *
 * Usage:
 *   node scripts/qa/scale-harness/06-bulk-import-setbased-benchmark.mjs --rows 5000
 */
import pg from "pg";
import { randomUUID } from "node:crypto";

const args = new Map(
  process.argv.slice(2).flatMap((token, i, arr) =>
    token.startsWith("--") ? [[token.slice(2), arr[i + 1] ?? "true"]] : [],
  ),
);
const rowCount = Math.min(Math.max(Number(args.get("rows") ?? "2000"), 1), 50_000);
const databaseUrl = process.env.DATABASE_URL ?? process.env.SUPABASE_DB_URL;

if (!databaseUrl) {
  console.error("Set DATABASE_URL (disposable local PG only).");
  process.exit(1);
}
if (/supabase\.co|neon\.tech|render\.com|amazonaws\.com/i.test(databaseUrl)) {
  console.error("Refusing remote/production-looking DATABASE_URL.");
  process.exit(1);
}

const client = new pg.Client({ connectionString: databaseUrl });

async function main() {
  await client.connect();
  const institutionId = randomUUID();
  const batchId = randomUUID();
  const uploadedBy = randomUUID();

  await client.query("begin");
  try {
    await client.query(
      `insert into public.institutions (id, name, code, timezone)
       values ($1, $2, $3, 'Asia/Kolkata')
       on conflict (id) do nothing`,
      [institutionId, "Bulk Import Bench", `BENCH-${institutionId.slice(0, 8)}`],
    );

    await client.query(
      `insert into public.admission_lead_import_batches (
         id, institution_id, source_filename, status, total_rows, valid_rows,
         duplicate_rows, invalid_rows, uploaded_by, confirmed_by, assignment_strategy
       ) values ($1, $2, 'bench.csv', 'IMPORTING', $3, $3, 0, 0, $4, $4, 'UNASSIGNED')`,
      [batchId, institutionId, rowCount, uploadedBy],
    );

    const rowValues = [];
    const params = [batchId, institutionId];
    for (let i = 0; i < rowCount; i += 1) {
      const offset = i * 5;
      rowValues.push(
        `($${offset + 3}, $1, $2, ${i + 1}, 'VALID', $${offset + 4}::jsonb)`,
      );
      params.push(
        randomUUID(),
        JSON.stringify({
          firstName: "Bench",
          lastName: String(i + 1),
          mobile: `98765${String(i + 1).padStart(5, "0")}`,
          source: "MANUAL_IMPORT",
        }),
      );
    }

    await client.query(
      `insert into public.admission_lead_import_rows (id, batch_id, institution_id, row_number, status, normalized_payload)
       values ${rowValues.join(",")}`,
      params,
    );

    const t0 = performance.now();
    const { rows } = await client.query(
      `select public.admissions_bulk_import_process_valid_chunk($1::uuid, $2::uuid, $3::int) as result`,
      [batchId, institutionId, Math.min(rowCount, 5000)],
    );
    const elapsedMs = performance.now() - t0;
    const result = rows[0]?.result ?? {};

    console.log(
      JSON.stringify(
        {
          rowCount,
          elapsedMs: Math.round(elapsedMs),
          rpc: result,
        },
        null,
        2,
      ),
    );
    await client.query("rollback");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});