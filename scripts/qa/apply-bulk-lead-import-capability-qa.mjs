/**
 * QA-only apply + verify for 20261211170000_admissions_bulk_lead_import_capability.sql
 *
 * Requires:
 *   CONFIRM_QA_BULK_IMPORT_CAPABILITY=wfjfqrhrvfxhtehipnwv
 *   ISSM_QA_DATABASE_URL (or ISSM_R1_DEV_DATABASE_URL) pointing at QA only
 *   Optional: .env.storage-qa.local
 *
 * Never targets Production ulfpefapjpglqrqbmgxp.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const NAME = "20261211170000_admissions_bulk_lead_import_capability.sql";
const VERSION = "20261211170000";

if (process.env.CONFIRM_QA_BULK_IMPORT_CAPABILITY !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_BULK_IMPORT_CAPABILITY=" + QA);
  process.exit(2);
}

function loadEnvFile(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const fileEnv = {
  ...loadEnvFile(path.join(ROOT, ".env.storage-qa.local")),
  ...loadEnvFile(path.join(ROOT, ".env.qa.local")),
};
const databaseUrl =
  process.env.ISSM_QA_DATABASE_URL ||
  process.env.ISSM_R1_DEV_DATABASE_URL ||
  fileEnv.ISSM_QA_DATABASE_URL ||
  fileEnv.ISSM_R1_DEV_DATABASE_URL ||
  "";

if (!databaseUrl.includes(QA) || databaseUrl.includes(PROD)) {
  console.error("BLOCKED: QA database URL missing or not QA-only");
  process.exit(2);
}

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
      if (cleaned[i + 1] === "'") {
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

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  const already = await client.query(
    "select 1 from supabase_migrations.schema_migrations where version=$1",
    [VERSION],
  );
  if (already.rowCount > 0) {
    console.log(JSON.stringify({ status: "ALREADY_APPLIED", version: VERSION }));
  } else {
    const statements = splitSql(
      fs.readFileSync(path.join(ROOT, "supabase/migrations", NAME), "utf8"),
    );
    await client.query("BEGIN");
    try {
      for (const stmt of statements) await client.query(stmt);
      await client.query(
        `insert into supabase_migrations.schema_migrations(version, name, statements, created_by)
         values ($1,$2,$3,$4) on conflict (version) do nothing`,
        [VERSION, NAME, statements, "nikhilesh-qa-bulk-import-capability"],
      );
      await client.query("COMMIT");
      console.log(JSON.stringify({ status: "APPLIED_OK", version: VERSION, statements: statements.length }));
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }

  const verify = await client.query(`
    select
      to_regprocedure('public.is_admissions_bulk_lead_importer()') is not null as importer_fn,
      to_regprocedure('public.has_admissions_staff_capability(text)') is not null as capability_fn,
      to_regclass('public.admission_staff_capability_overrides') is not null as overrides_table
  `);
  console.log(JSON.stringify({ verify: verify.rows[0] }, null, 2));
} finally {
  await client.end();
}
