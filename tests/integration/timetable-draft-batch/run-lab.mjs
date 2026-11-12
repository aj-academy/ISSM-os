import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "../../..");
const pgliteEntry = path.join(
  process.env.TEMP ?? "",
  "issm-draft-lab",
  "node_modules",
  "@electric-sql",
  "pglite",
  "dist",
  "index.js",
);
const { PGlite } = await import(pathToFileURL(pgliteEntry).href);
const db = new PGlite();

function sqlFile(relativePath) {
  return readFileSync(path.join(root, relativePath), "utf8")
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("\\"))
    .join("\n");
}

function fail(error) {
  const details = error instanceof Error ? error : new Error(String(error));
  const fields = ["code", "message", "position", "where", "hint", "routine"];
  const summary = Object.fromEntries(fields.map((field) => [field, details[field]]));
  console.error(JSON.stringify(summary));
  process.exit(1);
}

try {
  await db.exec(sqlFile("tests/integration/timetable-draft-batch/harness.sql"));
  await db.exec(sqlFile("supabase/migrations/20261112160000_timetable_draft_batch.sql"));
  await db.exec(sqlFile("tests/integration/timetable-draft-batch/cases.sql"));
} catch (error) {
  fail(error);
}

const marker = await db.query("select 'LAB_CASES_OK' as result");
if (marker.rows[0]?.result !== "LAB_CASES_OK") {
  throw new Error("lab cases did not finish");
}

await db.exec(`
  select set_config('issm.role', 'admin', false);
  select set_config('issm.uid', '60000000-0000-4000-8000-000000000001', false);
  select set_config('issm.active', 'on', false);
  select set_config('issm.institution', '10000000-0000-4000-8000-000000000001', false);
  select set_config('issm.campus', 'all', false);
  set role lab_caller;
`);

const before = await db.query("select public.lab_entry_count() as count");
await db.exec("begin");
await db.exec(`
  select public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[{"clientKey":"5-16:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":5,"effectiveFrom":"2026-11-16","startTime":"16:00","endTime":"16:45"}]'::jsonb
  );
`);
const locks = await db.query(`
  select count(*)::integer as count
  from pg_catalog.pg_locks
  where locktype = 'advisory' and granted and pid = pg_catalog.pg_backend_pid()
`);
if (Number(locks.rows[0]?.count) < 2) {
  throw new Error(`expected section and faculty advisory locks, found ${locks.rows[0]?.count}`);
}
await db.exec("rollback");
const afterRollback = await db.query("select public.lab_entry_count() as count");
if (afterRollback.rows[0]?.count !== before.rows[0]?.count) {
  throw new Error("rollback left a draft behind");
}

await db.exec(`
  select public.save_timetable_draft_batch(
    '30000000-0000-4000-8000-000000000001',
    '[{"clientKey":"5-16:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":5,"effectiveFrom":"2026-11-16","startTime":"16:00","endTime":"16:45"}]'::jsonb
  );
`);
let secondConflict = false;
try {
  await db.exec(`
    select public.save_timetable_draft_batch(
      '30000000-0000-4000-8000-000000000001',
      '[{"clientKey":"5-16:00","facultyAssignmentId":"50000000-0000-4000-8000-000000000001","dayOfWeek":5,"effectiveFrom":"2026-11-16","startTime":"16:00","endTime":"16:45"}]'::jsonb
    );
  `);
} catch (error) {
  secondConflict = String(error instanceof Error ? error.message : error).includes("TIMETABLE_SLOT_CONFLICT");
  if (!secondConflict) fail(error);
}
if (!secondConflict) {
  throw new Error("second writer did not conflict");
}

const finalCount = await db.query("select public.lab_entry_count() as count");
const expected = Number(before.rows[0]?.count) + 1;
if (Number(finalCount.rows[0]?.count) !== expected) {
  throw new Error(`expected ${expected} rows after one committed draft, found ${finalCount.rows[0]?.count}`);
}

console.log("LAB_CASES_OK");
console.log("LOCKS_HELD_UNTIL_ROLLBACK");
console.log("SECOND_WRITER_CONFLICT");
await db.close();
