/**
 * QA-only apply of 20261207120000_admissions_application_ownership_isolation.sql
 *
 *   CONFIRM_QA_APP_OWNERSHIP_MIGRATE=wfjfqrhrvfxhtehipnwv node scripts/qa/apply-application-ownership-isolation-qa.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const NAME = "20261207120000_admissions_application_ownership_isolation.sql";
const VERSION = "20261207120000";

if (process.env.CONFIRM_QA_APP_OWNERSHIP_MIGRATE !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_APP_OWNERSHIP_MIGRATE=wfjfqrhrvfxhtehipnwv");
  process.exit(2);
}

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
const databaseUrl = env.ISSM_R1_DEV_DATABASE_URL || env.ISSM_QA_DATABASE_URL;
if (!databaseUrl?.includes(QA) || databaseUrl.includes(PROD)) {
  throw new Error("refused: database URL is not QA-only");
}

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

function stripLineComments(sql) {
  return sql
    .split(/\r?\n/)
    .map((line) => {
      let out = "";
      let inSingle = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        const next = line[i + 1];
        if (!inSingle && ch === "-" && next === "-") break;
        if (ch === "'" && !inSingle) {
          inSingle = true;
          out += ch;
          continue;
        }
        if (ch === "'" && inSingle) {
          if (next === "'") {
            out += "''";
            i++;
            continue;
          }
          inSingle = false;
          out += ch;
          continue;
        }
        out += ch;
      }
      return out;
    })
    .join("\n");
}

function splitSql(sql) {
  const cleaned = stripLineComments(sql);
  const parts = [];
  let buf = "";
  let inDollar = null;
  let inSingle = false;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (!inSingle && ch === "$") {
      const m = cleaned.slice(i).match(/^\$([A-Za-z0-9_]*)\$/);
      if (m) {
        const tag = m[0];
        if (inDollar === tag) inDollar = null;
        else if (!inDollar) inDollar = tag;
        buf += tag;
        i += tag.length - 1;
        continue;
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
      const stmt = buf.trim();
      if (stmt) parts.push(stmt);
      buf = "";
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail) parts.push(tail);
  return parts;
}

await client.connect();
try {
  const ref = await client.query("select current_database() as db, inet_server_addr() as addr");
  console.log("Connected", ref.rows[0]);

  const already = await client.query(
    "select version from supabase_migrations.schema_migrations where version = $1",
    [VERSION],
  );
  if (already.rowCount > 0) {
    console.log("ALREADY_APPLIED", VERSION);
    process.exit(0);
  }

  const sqlPath = path.join(ROOT, "supabase/migrations", NAME);
  const statements = splitSql(fs.readFileSync(sqlPath, "utf8"));
  console.log(`Applying ${NAME} (${statements.length} statements)...`);

  await client.query("BEGIN");
  try {
    for (const [idx, stmt] of statements.entries()) {
      try {
        await client.query(stmt);
      } catch (error) {
        console.error(`FAILED at statement ${idx + 1}:`, stmt.slice(0, 200));
        throw error;
      }
    }
    await client.query(
      `insert into supabase_migrations.schema_migrations(version, name, statements, created_by)
       values ($1, $2, $3, $4)
       on conflict (version) do nothing`,
      [VERSION, NAME, statements, "nikhilesh-qa-apply"],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }

  const verify = await client.query(`
    select
      exists(
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_applications' and column_name='assigned_to_user_id'
      ) as has_column,
      to_regprocedure('public.admissions_application_row_visible(uuid)') is not null as has_row_visible,
      to_regprocedure('public.admissions_assign_application_owner(uuid,uuid,text)') is not null as has_assign_rpc,
      (
        select count(*)::int from public.admission_applications a
        join public.admission_leads l
          on l.converted_application_id = a.id
         and l.institution_id = a.institution_id
         and l.deleted_at is null
         and l.assigned_to_user_id is not null
        where a.assigned_to_user_id is distinct from l.assigned_to_user_id
      ) as ownership_drift
  `);
  console.log("VERIFY", verify.rows[0]);
  console.log("APPLIED_OK", VERSION);
} finally {
  await client.end();
}
