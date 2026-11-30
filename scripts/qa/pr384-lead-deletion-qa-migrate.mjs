/**
 * QA-only schema-first apply for PR #384 lead deletion migrations.
 * Loads .env.storage-qa.local only. Refuses Production. Never prints secrets.
 *
 * Usage:
 *   node scripts/qa/pr384-lead-deletion-qa-migrate.mjs inspect
 *   CONFIRM_QA_LEAD_DELETION_MIGRATE=wfjfqrhrvfxhtehipnwv node scripts/qa/pr384-lead-deletion-qa-migrate.mjs apply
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
  "20261201040000_admissions_lead_deletion_history_notify.sql",
  "20261201044500_admissions_lead_deletion_p0_hardening.sql",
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

if (env.ISSM_QA_PROJECT_REF && env.ISSM_QA_PROJECT_REF !== QA_REF) {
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
      return { table, versions: new Set(res.rows.map((r) => String(r.version))) };
    } catch {
      // try next
    }
  }
  return null;
}

async function probe() {
  const checks = await client.query(`
    select
      to_regclass('public.admission_lead_deletion_events') as deletion_events,
      to_regclass('public.admission_lead_deletion_notify_intents') as notify_intents,
      to_regprocedure('public.archive_admission_lead(uuid,text)') as legacy_2arg,
      to_regprocedure('public.archive_admission_lead(uuid,text,uuid)') as legacy_3arg,
      to_regprocedure('public.archive_admission_lead(uuid,text,text,uuid)') as archive_reason_code,
      to_regprocedure('public.list_admissions_deleted_leads_monitor(text,uuid,uuid,text,text,text,date,date,uuid,timestamptz,uuid,int)') as monitor_rpc,
      exists (
        select 1 from pg_constraint
        where conname = 'notification_events_key_check'
          and pg_get_constraintdef(oid) ilike '%LEAD_DELETED%'
      ) as lead_deleted_key
  `);
  return checks.rows[0];
}

try {
  await client.connect();
  const id = await client.query("select current_database() as d, current_user as u");
  refuseIfProduction(String(id.rows[0].u || ""), "current_user");
  console.log("QA_CONNECTED=YES");

  const ledger = await ledgerVersions();
  if (!ledger) {
    console.log("LEDGER=UNAVAILABLE");
  } else {
    console.log(`LEDGER_TABLE=${ledger.table}`);
    console.log(`LEDGER_COUNT=${ledger.versions.size}`);
    for (const file of TARGET_MIGRATIONS) {
      const ver = versionOf(file);
      console.log(`LEDGER_${ver}=${ledger.versions.has(ver) ? "PRESENT" : "MISSING"}`);
    }
  }

  let effects = await probe();
  console.log(
    "EFFECTS=" +
      JSON.stringify({
        deletion_events: Boolean(effects.deletion_events),
        notify_intents: Boolean(effects.notify_intents),
        legacy_2arg: Boolean(effects.legacy_2arg),
        legacy_3arg: Boolean(effects.legacy_3arg),
        archive_reason_code: Boolean(effects.archive_reason_code),
        monitor_rpc: Boolean(effects.monitor_rpc),
        lead_deleted_key: Boolean(effects.lead_deleted_key),
      }),
  );

  if (mode === "inspect") {
    const ready =
      effects.deletion_events &&
      effects.notify_intents &&
      effects.archive_reason_code &&
      !effects.legacy_2arg &&
      !effects.legacy_3arg &&
      effects.lead_deleted_key;
    console.log(`QA_READY=${ready ? "YES" : "NO"}`);
    process.exit(ready ? 0 : 3);
  }

  if (process.env.CONFIRM_QA_LEAD_DELETION_MIGRATE !== QA_REF) {
    console.error("BLOCKED: set CONFIRM_QA_LEAD_DELETION_MIGRATE=wfjfqrhrvfxhtehipnwv");
    process.exit(2);
  }

  async function recordLedger(ver, name) {
    const abs = path.join(ROOT, "supabase/migrations", name);
    const body = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : `-- ${name}`;
    try {
      await client.query(
        `insert into supabase_migrations.schema_migrations
           (version, name, statements)
         values ($1, $2, $3::text[])
         on conflict (version) do nothing`,
        [ver, name, [body]],
      );
      return true;
    } catch (error) {
      try {
        await client.query(
          `insert into supabase_migrations.schema_migrations (version)
           values ($1) on conflict (version) do nothing`,
          [ver],
        );
        return true;
      } catch (inner) {
        console.error(
          "LEDGER_RECORD_ERROR=" +
            String(inner instanceof Error ? inner.message : inner).slice(0, 240),
        );
        return false;
      }
    }
  }

  for (const file of TARGET_MIGRATIONS) {
    const ver = versionOf(file);
    if (ledger?.versions.has(ver)) {
      console.log(`SKIP_ALREADY_APPLIED=${file}`);
      continue;
    }
    const abs = path.join(ROOT, "supabase/migrations", file);
    if (!fs.existsSync(abs)) {
      console.error(`MISSING_FILE=${file}`);
      process.exit(4);
    }

    const sql = fs.readFileSync(abs, "utf8");
    const statements = splitSql(sql);
    console.log(`APPLY_START=${file} statements=${statements.length}`);
    for (const [idx, statement] of statements.entries()) {
      try {
        await client.query(statement);
      } catch (error) {
        const msg = String(error instanceof Error ? error.message : error);
        console.error(`APPLY_FAIL=${file}#${idx + 1} ${msg.slice(0, 400)}`);
        process.exit(5);
      }
    }
    await recordLedger(ver, file);
    console.log(`APPLY_OK=${file}`);
  }

  effects = await probe();
  console.log(
    "EFFECTS_AFTER=" +
      JSON.stringify({
        deletion_events: Boolean(effects.deletion_events),
        notify_intents: Boolean(effects.notify_intents),
        legacy_2arg: Boolean(effects.legacy_2arg),
        legacy_3arg: Boolean(effects.legacy_3arg),
        archive_reason_code: Boolean(effects.archive_reason_code),
        monitor_rpc: Boolean(effects.monitor_rpc),
        lead_deleted_key: Boolean(effects.lead_deleted_key),
      }),
  );
  const ready =
    effects.deletion_events &&
    effects.notify_intents &&
    effects.archive_reason_code &&
    !effects.legacy_2arg &&
    !effects.legacy_3arg &&
    effects.lead_deleted_key;
  console.log(`QA_READY=${ready ? "YES" : "NO"}`);
  process.exit(ready ? 0 : 3);
} catch (error) {
  console.error("FATAL=" + String(error instanceof Error ? error.message : error).slice(0, 400));
  process.exit(1);
} finally {
  try {
    await client.end();
  } catch {
    // ignore
  }
}
