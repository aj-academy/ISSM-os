/**
 * Apply Phase 5A QA-only pending SQL after explicit owner confirmation.
 * Loads .env.storage-qa.local only. Refuses production. No db push.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const SQL_FILE = path.join(ROOT, "scripts/data-protection/phase5a-qa-apply-pending.sql");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

if (env.ISSM_QA_PROJECT_REF !== QA_REF) throw new Error("QA project ref mismatch");
if (String(env.ISSM_QA_DATABASE_URL || "").includes(PROD_REF)) {
  throw new Error("production database refused");
}
if (String(env.NEXT_PUBLIC_SUPABASE_URL || "").includes(PROD_REF)) {
  throw new Error("production URL refused");
}

const sql = fs.readFileSync(SQL_FILE, "utf8");
const client = new pg.Client({
  connectionString: env.ISSM_QA_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

try {
  const id = await client.query("select current_database() as d, current_user as u");
  const u = String(id.rows[0].u || "");
  if (u.includes(PROD_REF)) throw new Error("production user refused");
  console.log("QA_IDENTITY_OK=" + (u.includes(QA_REF) || u === "postgres" || u.startsWith("postgres.")));
  console.log("APPLYING=" + path.basename(SQL_FILE));

  await client.query(sql);

  const check = await client.query(`
    select
      to_regprocedure('public.list_data_protection_governance_institutions()') as inst_rpc,
      coalesce(
        (select enabled from public.data_protection_runtime_flags
         where flag_key = 'document_recovery_gate_b' limit 1),
        false
      ) as gate_b
  `);
  console.log("INST_RPC=" + check.rows[0].inst_rpc);
  console.log("GATE_B=" + check.rows[0].gate_b);
  if (!check.rows[0].inst_rpc) throw new Error("institution RPC missing after apply");
  if (check.rows[0].gate_b !== false) throw new Error("Gate B must remain OFF");
  console.log("QA_SQL_APPLY=OK");
} finally {
  await client.end();
}
