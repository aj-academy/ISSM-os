/**
 * QA-only: apply panel assigned-interview scope visibility migration.
 * Refuses Production. Loads ../ISSM-os/.env.storage-qa.local when needed.
 *
 * Usage:
 *   node scripts/qa/p0-panel-scope-qa-migrate.mjs apply
 *   node scripts/qa/p0-panel-scope-qa-migrate.mjs verify
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const MIGRATION =
  "20261123120000_panel_assigned_interview_scope_visibility.sql";
const ENV_CANDIDATES = [
  path.join(ROOT, ".env.storage-qa.local"),
  path.resolve(ROOT, "../ISSM-os/.env.storage-qa.local"),
];

function loadEnvFile(filePath) {
  const map = {};
  if (!filePath || !fs.existsSync(filePath)) return map;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line
      .slice(i + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
  }
  return map;
}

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

const mode = process.argv[2] || "verify";
if (mode !== "apply" && mode !== "verify") {
  console.error("usage: apply | verify");
  process.exit(1);
}

const envPath = ENV_CANDIDATES.find((p) => fs.existsSync(p));
const env = loadEnvFile(envPath);
const databaseUrl =
  process.env.ISSM_QA_DATABASE_URL ||
  env.ISSM_QA_DATABASE_URL ||
  env.ISSM_R1_DEV_DATABASE_URL ||
  "";

if (!databaseUrl.startsWith("postgres")) {
  console.error("BLOCKED: QA postgres URL unavailable");
  process.exit(2);
}
if (
  databaseUrl.toLowerCase().includes(PROD_REF) ||
  !databaseUrl.toLowerCase().includes(QA_REF)
) {
  throw new Error(`REFUSED: must target QA ${QA_REF}`);
}

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
  keepAlive: true,
  connectionTimeoutMillis: 60_000,
  query_timeout: 120_000,
});
await client.connect();
await client.query("set statement_timeout = 120000");

async function verify() {
  const helpers = await client.query(`
    select
      to_regprocedure('public.is_assigned_panel_for_application(uuid)') is not null as app_fn,
      to_regprocedure('public.is_assigned_panel_for_applicant(uuid)') is not null as applicant_fn
  `);
  const policies = await client.query(`
    select tablename, policyname, qual
    from pg_policies
    where schemaname = 'public'
      and policyname in (
        'admission_interviews_scope_guard',
        'admission_applications_scope_guard',
        'admission_applicants_scope_guard'
      )
    order by tablename
  `);
  const grants = await client.query(`
    select has_table_privilege('service_role', 'public.admission_interviews', 'SELECT') as interviews_select
  `);
  return {
    helpers: helpers.rows[0],
    policies: policies.rows,
    grants: grants.rows[0],
  };
}

try {
  if (mode === "apply") {
    const sqlPath = path.join(ROOT, "supabase/migrations", MIGRATION);
    const sql = fs.readFileSync(sqlPath, "utf8");
    const statements = splitSql(sql);
    let applied = 0;
    for (const statement of statements) {
      try {
        await client.query(statement);
        applied += 1;
      } catch (error) {
        console.error(
          JSON.stringify({
            ok: false,
            failedAt: applied,
            message: String(error?.message ?? error).slice(0, 400),
            preview: statement.slice(0, 120),
          }),
        );
        throw error;
      }
    }
    // Record in schema_migrations when table exists (Supabase ledger).
    try {
      await client.query(
        `insert into supabase_migrations.schema_migrations (version, name, statements)
         values ($1, $2, $3::text[])
         on conflict (version) do nothing`,
        [MIGRATION.replace(/\.sql$/, ""), MIGRATION, statements],
      );
    } catch {
      try {
        await client.query(
          `insert into supabase_migrations.schema_migrations (version)
           values ($1)
           on conflict do nothing`,
          [MIGRATION.replace(/\.sql$/, "")],
        );
      } catch {
        // ledger shape varies; SQL already applied
      }
    }
    console.log(JSON.stringify({ applied, statements: statements.length }));
  }

  const result = await verify();
  const ok =
    result.helpers.app_fn &&
    result.helpers.applicant_fn &&
    result.policies.length === 3 &&
    result.policies.every((p) =>
      String(p.qual).includes("is_assigned"),
    ) &&
    result.grants.interviews_select === true;

  console.log(
    JSON.stringify(
      {
        ok,
        mode,
        migration: MIGRATION,
        ref: QA_REF,
        ...result,
      },
      null,
      2,
    ),
  );
  process.exit(ok ? 0 : 1);
} finally {
  await client.end();
}
