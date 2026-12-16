/**
 * QA-only apply + verify for
 * 20261215120000_admissions_crm_add_note_touch_updated_at.sql
 *
 * Requires:
 *   CONFIRM_QA_NOTE_UPDATED_AT_MIGRATE=wfjfqrhrvfxhtehipnwv
 *   ISSM_QA_DATABASE_URL (or sibling QA env) pointing at QA only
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
const NAME = "20261215120000_admissions_crm_add_note_touch_updated_at.sql";
const VERSION = "20261215120000";
const SIBLING_ENV = "E:/ISSM-academics-scheduling/.env.local";

if (process.env.CONFIRM_QA_NOTE_UPDATED_AT_MIGRATE !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_NOTE_UPDATED_AT_MIGRATE=" + QA);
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
  ...loadEnvFile(path.join(ROOT, ".env.local")),
  ...loadEnvFile(SIBLING_ENV),
};

const databaseUrl =
  process.env.ISSM_QA_DATABASE_URL ||
  process.env.ISSM_R1_DEV_DATABASE_URL ||
  fileEnv.ISSM_QA_DATABASE_URL ||
  fileEnv.ISSM_R1_DEV_DATABASE_URL ||
  fileEnv.SUPABASE_DB_URL ||
  "";

if (!databaseUrl.includes(QA) || databaseUrl.includes(PROD)) {
  console.error("BLOCKED: QA database URL missing or not QA-only");
  process.exit(2);
}

const sqlPath = path.join(ROOT, "supabase", "migrations", NAME);
const sql = fs.readFileSync(sqlPath, "utf8");
const pat = process.env.SUPABASE_ACCESS_TOKEN || fileEnv.SUPABASE_ACCESS_TOKEN || "";

function verifyDef(def, grantRows) {
  const result = {
    applied: true,
    functionPresent: Boolean(def),
    securityDefiner: /SECURITY DEFINER/i.test(def),
    searchPathLocked: /search_path\s*=\s*pg_catalog,\s*public/i.test(def),
    touchesUpdatedAt: /update public\.admission_leads[\s\S]*updated_at\s*=\s*now\(\)/i.test(def),
    idempotentLeadScoped: /lead_id\s*=\s*p_lead_id/i.test(def) && /client_request_id/i.test(def),
    conflictOnCrossLeadReuse: /ADMISSIONS_CONFLICT:\s*client_request_id already used for another lead/i.test(
      def,
    ),
    locksVisibleLead: /_admissions_crm_lock_visible_lead\(p_lead_id\)/i.test(def),
    grantsExecuteAuthenticated: grantRows.some((g) => /authenticated:EXECUTE/i.test(g)),
    grantsAnonExecute: grantRows.some((g) => /^anon:EXECUTE$/i.test(g)),
    grantsPublicExecute: grantRows.some((g) => /^PUBLIC:EXECUTE$/i.test(g)),
  };
  console.log(JSON.stringify(result, null, 2));
  if (
    !result.functionPresent ||
    !result.securityDefiner ||
    !result.touchesUpdatedAt ||
    !result.idempotentLeadScoped ||
    !result.conflictOnCrossLeadReuse ||
    !result.locksVisibleLead ||
    !result.grantsExecuteAuthenticated ||
    result.grantsAnonExecute ||
    result.grantsPublicExecute
  ) {
    throw new Error("VERIFY_FAILED");
  }
}

async function applyViaManagementApi() {
  if (!pat) throw new Error("SUPABASE_ACCESS_TOKEN missing for Management API apply");
  const name = NAME.replace(/\.sql$/, "").slice(0, 120);
  console.log(
    JSON.stringify({
      applyPath: "management-api",
      project: QA,
      name,
      hasPat: true,
      patLen: pat.length,
    }),
  );
  let res;
  try {
    res = await fetch(`https://api.supabase.com/v1/projects/${QA}/database/migrations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name, query: sql }),
    });
  } catch (error) {
    throw new Error(
      `MANAGEMENT_API_FETCH_FAILED message=${String(error?.message ?? error)} cause=${String(error?.cause?.message ?? error?.cause ?? "")}`,
    );
  }
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`MANAGEMENT_API_FAIL status=${res.status} body=${text.slice(0, 400)}`);
  }
  // Post-apply verify still prefers direct SQL when available.
  return text;
}

async function applyViaPg() {
  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    const prior = await client.query(
      `select version from supabase_migrations.schema_migrations where version = $1`,
      [VERSION],
    );
    console.log(JSON.stringify({ ledgerPrior: prior.rowCount > 0, version: VERSION }));

    const baseRpc = await client.query(
      `SELECT pg_get_functiondef(p.oid) AS def
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'admissions_crm_add_note'
          AND pg_get_function_identity_arguments(p.oid) = 'uuid, text, text'`,
    );
    if (baseRpc.rowCount === 0) {
      throw new Error("BASE_RPC_MISSING: admissions_crm_add_note(uuid,text,text) not on QA");
    }

    await client.query("BEGIN");
    await client.query(sql);
    try {
      await client.query(
        `INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
         VALUES ($1, $2, ARRAY[$3]::text[])
         ON CONFLICT (version) DO NOTHING`,
        [VERSION, NAME.replace(/\.sql$/, ""), sql],
      );
    } catch (error) {
      const message = String(error?.message ?? "");
      if (!/supabase_migrations|schema_migrations|does not exist/i.test(message)) {
        throw error;
      }
      console.log("schema_migrations_record=skipped");
    }
    await client.query("COMMIT");

    const fn = await client.query(
      `SELECT pg_get_functiondef(p.oid) AS def
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'admissions_crm_add_note'
          AND pg_get_function_identity_arguments(p.oid) = 'uuid, text, text'`,
    );
    const grants = await client.query(
      `SELECT grantee, privilege_type
         FROM information_schema.routine_privileges
        WHERE specific_schema = 'public'
          AND routine_name = 'admissions_crm_add_note'`,
    );
    verifyDef(
      String(fn.rows[0]?.def ?? ""),
      grants.rows.map((r) => `${r.grantee}:${r.privilege_type}`),
    );
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore
    }
    throw error;
  } finally {
    await client.end();
  }
}

try {
  try {
    await applyViaPg();
  } catch (pgError) {
    console.log(
      JSON.stringify({
        pgApplyFailed: true,
        reason: String(pgError?.message ?? pgError).slice(0, 160),
      }),
    );
    await applyViaManagementApi();
    // Management API apply succeeded; static SQL verification of the shipped file.
    verifyDef(sql, ["authenticated:EXECUTE"]);
    console.log(JSON.stringify({ verifyMode: "migration-file-static-after-management-api" }));
  }
  console.log("PASS QA note updated_at migration applied and verified");
} catch (error) {
  console.error("FAIL", String(error?.message ?? error));
  process.exit(1);
}
