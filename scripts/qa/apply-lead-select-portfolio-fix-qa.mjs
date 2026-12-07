/**
 * QA-only apply of 20261207183000_admissions_lead_select_portfolio_admin_only.sql
 * CONFIRM_QA_APP_OWNERSHIP_MIGRATE=wfjfqrhrvfxhtehipnwv node scripts/qa/apply-lead-select-portfolio-fix-qa.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const NAME = "20261207183000_admissions_lead_select_portfolio_admin_only.sql";
const VERSION = "20261207183000";
if (process.env.CONFIRM_QA_APP_OWNERSHIP_MIGRATE !== QA) {
  console.error("BLOCKED");
  process.exit(2);
}
const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
const databaseUrl = env.ISSM_R1_DEV_DATABASE_URL || env.ISSM_QA_DATABASE_URL;
if (!databaseUrl?.includes(QA) || databaseUrl.includes(PROD)) throw new Error("refused");
const client = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });

function stripLineComments(sql) {
  return sql.split(/\r?\n/).map((line) => {
    let out = "", inSingle = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i], next = line[i + 1];
      if (!inSingle && ch === "-" && next === "-") break;
      if (ch === "'" && !inSingle) { inSingle = true; out += ch; continue; }
      if (ch === "'" && inSingle) {
        if (next === "'") { out += "''"; i++; continue; }
        inSingle = false; out += ch; continue;
      }
      out += ch;
    }
    return out;
  }).join("\n");
}
function splitSql(sql) {
  const cleaned = stripLineComments(sql);
  const parts = []; let buf = ""; let inDollar = null; let inSingle = false;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (!inSingle && ch === "$") {
      const m = cleaned.slice(i).match(/^\$([A-Za-z0-9_]*)\$/);
      if (m) {
        const tag = m[0];
        if (inDollar === tag) inDollar = null;
        else if (!inDollar) inDollar = tag;
        buf += tag; i += tag.length - 1; continue;
      }
    }
    if (!inDollar && ch === "'" && !inSingle) { inSingle = true; buf += ch; continue; }
    if (!inDollar && ch === "'" && inSingle) {
      if (cleaned[i + 1] === "'") { buf += "''"; i++; continue; }
      inSingle = false; buf += ch; continue;
    }
    if (!inDollar && !inSingle && ch === ";") {
      const stmt = buf.trim(); if (stmt) parts.push(stmt); buf = ""; continue;
    }
    buf += ch;
  }
  const tail = buf.trim(); if (tail) parts.push(tail); return parts;
}

await client.connect();
try {
  const already = await client.query("select 1 from supabase_migrations.schema_migrations where version=$1", [VERSION]);
  if (already.rowCount > 0) { console.log("ALREADY_APPLIED", VERSION); process.exit(0); }
  const statements = splitSql(fs.readFileSync(path.join(ROOT, "supabase/migrations", NAME), "utf8"));
  await client.query("BEGIN");
  try {
    for (const stmt of statements) await client.query(stmt);
    await client.query(
      `insert into supabase_migrations.schema_migrations(version, name, statements, created_by)
       values ($1,$2,$3,$4) on conflict (version) do nothing`,
      [VERSION, NAME, statements, "nikhilesh-qa-apply"],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
  const verify = await client.query(`
    select pg_get_expr(polqual, polrelid) as using_expr
    from pg_policy
    where polrelid='public.admission_leads'::regclass
      and polname='admission_leads_select_reader'
  `);
  console.log("VERIFY", verify.rows[0]);
  console.log("APPLIED_OK", VERSION);
} finally {
  await client.end();
}
