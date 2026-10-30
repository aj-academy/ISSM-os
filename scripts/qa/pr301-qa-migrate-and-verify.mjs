/**
 * QA-only: inspect ledger + apply pending PR #301 migrations via direct SQL.
 * Loads .env.storage-qa.local only. Refuses production. Never prints secrets.
 * Applies statement-by-statement so dollar-quoted functions are not dropped.
 *
 * Usage:
 *   node scripts/qa/pr301-qa-migrate-and-verify.mjs inspect
 *   node scripts/qa/pr301-qa-migrate-and-verify.mjs apply
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

function splitSql(sql) {
  const parts = [];
  let buf = "";
  let inDollar = null;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (!inSingle && ch === "$") {
      const m = sql.slice(i).match(/^\$([A-Za-z0-9_]*)\$/);
      if (m) {
        const tag = m[0];
        if (inDollar === null) {
          inDollar = tag;
          buf += tag;
          i += tag.length - 1;
          continue;
        }
        if (inDollar === tag) {
          inDollar = null;
          buf += tag;
          i += tag.length - 1;
          continue;
        }
      }
    }
    if (!inDollar && ch === "'" && !inSingle) {
      inSingle = true;
      buf += ch;
      continue;
    }
    if (!inDollar && ch === "'" && inSingle) {
      if (next === "'") {
        buf += "''";
        i++;
        continue;
      }
      inSingle = false;
      buf += ch;
      continue;
    }
    if (!inDollar && !inSingle && ch === ";") {
      const cleaned = buf
        .trim()
        .replace(/^(?:\s*--[^\n]*\n)+/, "")
        .trim();
      if (cleaned && !cleaned.startsWith("--")) parts.push(cleaned);
      buf = "";
      continue;
    }
    buf += ch;
  }
  const tail = buf
    .trim()
    .replace(/^(?:\s*--[^\n]*\n)+/, "")
    .trim();
  if (tail && !tail.startsWith("--")) parts.push(tail);
  return parts;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

const TARGET_MIGRATIONS = [
  "20261017120000_data_protection_deletion_request_batches.sql",
  "20261101130000_academics_edit_assigned_awarding_university.sql",
  "20261101140000_admissions_institution_wide_operational_visibility.sql",
  "20261101150000_fix_deleted_lead_date_group_cte_scope.sql",
  "20261101160000_enable_admission_confirmation_campus_trigger.sql",
  "20261101170000_fix_update_confirmed_univ_enrolment_cols.sql",
];

const mode = process.argv[2] || "inspect";
if (mode !== "inspect" && mode !== "apply") {
  console.error("usage: inspect | apply");
  process.exit(1);
}

if (!fs.existsSync(ENV_FILE)) {
  console.error("BLOCKED: .env.storage-qa.local missing");
  process.exit(2);
}

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

function refuseIfProduction(value, label) {
  const text = String(value || "").toLowerCase();
  if (text.includes(PROD_REF)) {
    throw new Error(`refused: ${label} targets production`);
  }
}

if (env.ISSM_QA_PROJECT_REF !== QA_REF) {
  throw new Error("QA project ref mismatch");
}
refuseIfProduction(env.ISSM_QA_DATABASE_URL, "ISSM_QA_DATABASE_URL");
refuseIfProduction(env.ISSM_R1_DEV_DATABASE_URL, "ISSM_R1_DEV_DATABASE_URL");
refuseIfProduction(env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL");

const databaseUrl = env.ISSM_R1_DEV_DATABASE_URL || env.ISSM_QA_DATABASE_URL;
if (!databaseUrl || !databaseUrl.startsWith("postgres")) {
  console.error("BLOCKED: QA database URL unavailable");
  process.exit(2);
}
if (!databaseUrl.includes(QA_REF)) {
  throw new Error("refused: database URL does not include QA project ref");
}

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

function versionOf(file) {
  return file.slice(0, 14);
}

async function ledgerVersions() {
  const tables = ["supabase_migrations.schema_migrations", "public.schema_migrations"];
  for (const table of tables) {
    try {
      const res = await client.query(`select version::text as version from ${table}`);
      return new Set(res.rows.map((r) => String(r.version)));
    } catch {
      // try next
    }
  }
  return null;
}

async function probe() {
  const checks = await client.query(`
    select
      to_regprocedure('public.list_admissions_deleted_lead_date_groups(text,integer,integer)') as date_groups,
      to_regprocedure('public.list_data_protection_deletion_requests(text,uuid,uuid,date,date,text,text,text,integer,integer)') as list_requests,
      to_regprocedure('public.create_data_protection_deletion_request(uuid,text,text)') as create_request,
      to_regprocedure('public.cancel_data_protection_deletion_request(uuid,text)') as cancel_request,
      to_regprocedure('public.approve_data_protection_deletion_request(uuid,text,text,text)') as approve_request,
      to_regprocedure('public.reject_data_protection_deletion_request(uuid,text,text)') as reject_request,
      to_regprocedure('public.update_confirmed_student_awarding_university(uuid,uuid,text,text)') as academics_edit_univ,
      to_regprocedure('public.admissions_operational_row_visible(uuid)') as admissions_visible,
      to_regprocedure('public.admissions_resolve_destination_campus(uuid,uuid,uuid)') as resolve_campus,
      to_regclass('public.data_protection_deletion_request_batches') as batches_table
  `);
  return checks.rows[0];
}

try {
  await client.connect();
  const id = await client.query("select current_database() as d, current_user as u");
  const user = String(id.rows[0].u || "");
  refuseIfProduction(user, "current_user");
  console.log(`QA_CONNECTED=YES user_has_qa_ref=${user.includes(QA_REF) || user.startsWith("postgres")}`);

  const versions = await ledgerVersions();
  if (!versions) {
    console.log("LEDGER=UNAVAILABLE");
  } else {
    console.log(`LEDGER_COUNT=${versions.size}`);
    for (const file of TARGET_MIGRATIONS) {
      const ver = versionOf(file);
      console.log(`LEDGER_${ver}=${versions.has(ver) ? "PRESENT" : "MISSING"}`);
    }
  }

  let effects = await probe();
  console.log(
    "EFFECTS=" +
      JSON.stringify({
        date_groups: Boolean(effects.date_groups),
        list_requests: Boolean(effects.list_requests),
        create_request: Boolean(effects.create_request),
        cancel_request: Boolean(effects.cancel_request),
        approve_request: Boolean(effects.approve_request),
        reject_request: Boolean(effects.reject_request),
        academics_edit_univ: Boolean(effects.academics_edit_univ),
        admissions_visible: Boolean(effects.admissions_visible),
        resolve_campus: Boolean(effects.resolve_campus),
        batches_table: Boolean(effects.batches_table),
      }),
  );

  if (mode === "inspect") {
    const ready =
      effects.date_groups &&
      effects.list_requests &&
      effects.batches_table &&
      effects.academics_edit_univ &&
      effects.admissions_visible &&
      effects.resolve_campus;
    console.log(`QA_READY=${ready ? "YES" : "NO"}`);
    process.exit(ready ? 0 : 3);
  }

  async function recordLedger(ver, name) {
    const abs = path.join(ROOT, "supabase/migrations", name);
    const body = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : `-- ${name}`;
    try {
      await client.query(
        `insert into supabase_migrations.schema_migrations
           (version, name, statements, created_by, applied_at)
         values ($1, $2, $3::text[], $4, now())
         on conflict (version) do nothing`,
        [ver, name, [body], "pr301-qa-migrate-and-verify"],
      );
      return true;
    } catch (error) {
      console.error(
        "LEDGER_RECORD_ERROR=" + String(error instanceof Error ? error.message : error).slice(0, 240),
      );
      return false;
    }
  }

  for (const file of TARGET_MIGRATIONS) {
    const ver = versionOf(file);
    if (versions && versions.has(ver)) {
      console.log(`SKIP_ALREADY_APPLIED=${file}`);
      continue;
    }
    const abs = path.join(ROOT, "supabase/migrations", file);
    if (!fs.existsSync(abs)) {
      console.error(`MISSING_FILE=${file}`);
      process.exit(4);
    }

    // Objects may already exist from a prior statement-by-statement apply that
    // omitted the ledger row. Record ledger only when probe effects already cover
    // this migration; otherwise apply SQL then record.
    const effectsNow = await probe();
    const objectsPresentFor = {
      "20261017120000_data_protection_deletion_request_batches.sql":
        Boolean(effectsNow.date_groups) && Boolean(effectsNow.batches_table),
      "20261101130000_academics_edit_assigned_awarding_university.sql":
        Boolean(effectsNow.academics_edit_univ),
      "20261101140000_admissions_institution_wide_operational_visibility.sql":
        Boolean(effectsNow.admissions_visible) && Boolean(effectsNow.resolve_campus),
      // Forward fix must always re-apply CREATE OR REPLACE body; never skip as "present".
      "20261101150000_fix_deleted_lead_date_group_cte_scope.sql": false,
      // Always re-enable; disabled triggers are a silent campus/handover defect.
      "20261101160000_enable_admission_confirmation_campus_trigger.sql": false,
      // Always re-apply CREATE OR REPLACE body for enrolment column fix.
      "20261101170000_fix_update_confirmed_univ_enrolment_cols.sql": false,
    };

    if (objectsPresentFor[file]) {
      const recorded = await recordLedger(ver, file);
      console.log(`LEDGER_RECORDED_EXISTING_OBJECTS=${file} ok=${recorded}`);
      if (versions) versions.add(ver);
      continue;
    }

    const sql = fs.readFileSync(abs, "utf8");
    const stmts = splitSql(sql);
    console.log(`APPLYING=${file} bytes=${sql.length} statements=${stmts.length}`);
    try {
      try {
        for (let i = 0; i < stmts.length; i++) {
          await client.query(stmts[i]);
        }
      } catch (splitError) {
        // Whole-file fallback for migrations whose escapes confuse the splitter.
        console.log(
          `SPLIT_APPLY_RETRY_WHOLE_FILE=${file} reason=${String(
            splitError instanceof Error ? splitError.message : splitError,
          ).slice(0, 120)}`,
        );
        await client.query(sql);
      }
      const recorded = await recordLedger(ver, file);
      console.log(`APPLIED=${file} ledger=${recorded}`);
      if (versions) versions.add(ver);
    } catch (error) {
      console.error(`APPLY_FAILED=${file}`);
      console.error(String(error instanceof Error ? error.message : error).slice(0, 400));
      process.exit(5);
    }
  }

  effects = await probe();
  console.log(
    "EFFECTS_AFTER=" +
      JSON.stringify({
        date_groups: Boolean(effects.date_groups),
        list_requests: Boolean(effects.list_requests),
        batches_table: Boolean(effects.batches_table),
        academics_edit_univ: Boolean(effects.academics_edit_univ),
        admissions_visible: Boolean(effects.admissions_visible),
        resolve_campus: Boolean(effects.resolve_campus),
      }),
  );
  const ready =
    effects.date_groups &&
    effects.list_requests &&
    effects.batches_table &&
    effects.academics_edit_univ &&
    effects.admissions_visible &&
    effects.resolve_campus;
  console.log(`QA_READY=${ready ? "YES" : "NO"}`);
  process.exit(ready ? 0 : 6);
} catch (error) {
  console.error("BLOCKED:" + String(error instanceof Error ? error.message : error).slice(0, 300));
  process.exit(7);
} finally {
  try {
    await client.end();
  } catch {
    // ignore
  }
}
