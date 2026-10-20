/**
 * Isolated QA only — inspect public.users columns for GSA login alignment.
 * Loads .env.storage-qa.local. Refuses production.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const NEEDED = [
  "id",
  "institution_id",
  "email",
  "full_name",
  "phone",
  "status",
  "disabled_at",
  "last_login_at",
  "created_at",
  "updated_at",
];

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

if (env.ISSM_QA_PROJECT_REF !== QA_REF) throw new Error("QA project ref mismatch");
if (String(env.ISSM_QA_DATABASE_URL).includes(PROD_REF)) throw new Error("production refused");
if (String(env.NEXT_PUBLIC_SUPABASE_URL).includes(PROD_REF)) throw new Error("production URL refused");

const client = new pg.Client({
  connectionString: env.ISSM_QA_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  const id = await client.query("select current_database() as d, current_user as u");
  const u = String(id.rows[0].u || "");
  if (u.includes(PROD_REF)) throw new Error("production DB user");
  console.log("QA_IDENTITY_OK=" + (u.includes(QA_REF) || u === "postgres" || u.startsWith("postgres.")));

  const cols = await client.query(
    `select column_name, data_type, is_nullable
     from information_schema.columns
     where table_schema = 'public' and table_name = 'users'
     order by ordinal_position`,
  );
  console.log("USERS_COLS=" + cols.rows.map((r) => r.column_name).join(","));
  for (const n of NEEDED) {
    console.log(`${n}=${cols.rows.some((r) => r.column_name === n) ? "YES" : "MISSING"}`);
  }

  const gsa = await client.query(
    `select u.id::text, u.email, coalesce(array_agg(r.code) filter (where r.code is not null), '{}') as roles
     from public.users u
     left join public.user_roles ur on ur.user_id = u.id
     left join public.roles r on r.id = ur.role_id
     where u.email like 'phase4-gsa-%@issm-qa.test'
     group by u.id, u.email`,
  );
  console.log("GSA_COUNT=" + gsa.rows.length);
  for (const row of gsa.rows) {
    console.log("GSA_EMAIL=" + row.email + " ROLES=" + JSON.stringify(row.roles));
  }

  const tables = await client.query(
    `select to_regclass('public.user_module_roles') as umr,
            to_regclass('public.modules') as modules`,
  );
  console.log("user_module_roles=" + tables.rows[0].umr);
  console.log("modules=" + tables.rows[0].modules);
} finally {
  await client.end();
}
