/**
 * QA-only: backup + apply 20261209180000_admissions_whatsapp_template_manager_v1.sql
 *
 *   CONFIRM_QA_WHATSAPP_TEMPLATE_MANAGER_V1=wfjfqrhrvfxhtehipnwv \
 *     node scripts/qa/apply-whatsapp-template-manager-v1-qa.mjs
 *
 * Never targets Production. Does not change WhatsApp credentials/webhooks/live flags.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const NAME = "20261209180000_admissions_whatsapp_template_manager_v1.sql";
const VERSION = "20261209180000";
const ARTIFACT_DIR = path.join(
  ROOT,
  "scripts/qa/admissions-reset/artifacts",
  `wa-template-mgr-v1-qa-${new Date().toISOString().replace(/[:.]/g, "-")}`,
);

if (process.env.CONFIRM_QA_WHATSAPP_TEMPLATE_MANAGER_V1 !== QA) {
  console.error("BLOCKED: set CONFIRM_QA_WHATSAPP_TEMPLATE_MANAGER_V1=wfjfqrhrvfxhtehipnwv");
  process.exit(2);
}

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
const databaseUrl = env.ISSM_QA_DATABASE_URL || env.ISSM_R1_DEV_DATABASE_URL;
if (!databaseUrl?.includes(QA) || databaseUrl.includes(PROD)) {
  throw new Error("refused: database URL is not QA-only");
}

fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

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

async function dumpTable(table, whereSql = "") {
  const sql = `select * from public.${table}${whereSql ? ` where ${whereSql}` : ""} order by 1`;
  const { rows } = await client.query(sql);
  fs.writeFileSync(path.join(ARTIFACT_DIR, `${table}.json`), JSON.stringify(rows, null, 2));
  return rows.length;
}

await client.connect();
const report = {
  target: QA,
  artifactDir: ARTIFACT_DIR,
  migration: NAME,
  backup: {},
  applied: false,
  alreadyApplied: false,
  verify: {},
};

try {
  const dbIdentity = await client.query("select current_database() as db, inet_server_addr()::text as addr");
  report.db = dbIdentity.rows[0];

  // Preflight: refuse Production fingerprints
  const hostCheck = await client.query("select current_setting('request.jwt.claim.role', true) as jwt_role");
  report.preflight = { jwt_role: hostCheck.rows[0]?.jwt_role ?? null };

  report.backup.templates = await dumpTable("admission_communication_templates");
  report.backup.consent = await dumpTable("admission_whatsapp_consent");
  try {
    report.backup.journeys = await dumpTable("admission_whatsapp_journey_configs");
  } catch {
    report.backup.journeys = "TABLE_MISSING";
  }
  try {
    report.backup.channels = await dumpTable(
      "admission_communication_channels",
      "channel = 'WHATSAPP'",
    );
  } catch {
    report.backup.channels = "TABLE_MISSING";
  }

  const preInventory = await client.query(`
    select id, institution_id, code, name, channel, active, whatsapp_template_name, subject, body_text
    from public.admission_communication_templates
    where channel = 'WHATSAPP'
    order by code nulls last, name
  `);
  fs.writeFileSync(
    path.join(ARTIFACT_DIR, "pre-whatsapp-templates-inventory.json"),
    JSON.stringify(preInventory.rows, null, 2),
  );
  report.preWhatsAppTemplateCount = preInventory.rows.length;

  const already = await client.query(
    "select version from supabase_migrations.schema_migrations where version = $1",
    [VERSION],
  );
  if (already.rowCount > 0) {
    report.alreadyApplied = true;
    console.log(JSON.stringify({ ...report, message: "ALREADY_APPLIED" }, null, 2));
    process.exit(0);
  }

  // Soft prerequisite: WhatsApp security foundation exists
  const prereq = await client.query(`
    select version from supabase_migrations.schema_migrations
    where version in ('20261111140000', '20260927180000')
    order by version
  `);
  report.prerequisites = prereq.rows.map((r) => r.version);
  if (!report.prerequisites.includes("20260927180000")) {
    throw new Error("Missing prerequisite communications foundation migration on QA");
  }

  const sqlPath = path.join(ROOT, "supabase/migrations", NAME);
  const statements = splitSql(fs.readFileSync(sqlPath, "utf8"));
  report.statementCount = statements.length;
  console.log(`Applying ${NAME} (${statements.length} statements) to QA only...`);

  await client.query("BEGIN");
  try {
    for (const [idx, stmt] of statements.entries()) {
      try {
        await client.query(stmt);
      } catch (error) {
        console.error(`FAILED at statement ${idx + 1}:`, stmt.slice(0, 300));
        throw error;
      }
    }
    await client.query(
      `insert into supabase_migrations.schema_migrations(version, name, statements, created_by)
       values ($1, $2, $3, $4)
       on conflict (version) do nothing`,
      [VERSION, NAME, statements, "nikhilesh-qa-template-manager-v1"],
    );
    await client.query("COMMIT");
    report.applied = true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }

  const verify = await client.query(`
    select
      exists(select 1 from supabase_migrations.schema_migrations where version = $1) as migration_present,
      exists(
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'admission_communication_templates'
          and column_name = 'meta_category'
      ) as has_meta_category,
      exists(
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'admission_communication_templates'
          and column_name = 'product_category'
      ) as has_product_category,
      exists(
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'admission_communication_templates'
          and column_name = 'meta_status'
      ) as has_meta_status,
      exists(
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'admission_whatsapp_consent'
          and column_name = 'marketing_status'
      ) as has_marketing_status,
      (
        select count(*)::int
        from public.admission_communication_templates
        where channel = 'WHATSAPP'
          and coalesce(whatsapp_template_name, '') ~* 'marketing|_promo|scholarship|webinar|campus_visit|admissions_open'
          and meta_category is distinct from 'MARKETING'
      ) as promotional_misclassified_as_non_marketing,
      (
        select count(*)::int from public.admission_communication_templates
      ) as template_count_after,
      (
        select count(*)::int from public.admission_whatsapp_consent
      ) as consent_count_after
  `, [VERSION]);
  report.verify = verify.rows[0];

  const liveFlags = await client.query(`
    select institution_id, enabled, config->>'live_enabled' as live_enabled,
           config->>'phone_number_id' as phone_number_id,
           config->>'waba_id' as waba_id
    from public.admission_communication_channels
    where channel = 'WHATSAPP'
  `);
  report.whatsappChannels = liveFlags.rows;

  const journeys = await client.query(`
    select journey_key, enabled
    from public.admission_whatsapp_journey_configs
    order by journey_key
  `).catch(() => ({ rows: [] }));
  report.journeysEnabled = journeys.rows.filter((r) => r.enabled === true).map((r) => r.journey_key);
  report.journeysTotal = journeys.rows.length;

  const policies = await client.query(`
    select policyname, cmd::text
    from pg_policies
    where schemaname = 'public'
      and tablename in ('admission_communication_templates', 'admission_whatsapp_consent')
    order by tablename, policyname
  `);
  report.policies = policies.rows;

  fs.writeFileSync(path.join(ARTIFACT_DIR, "apply-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  if (report.verify.promotional_misclassified_as_non_marketing > 0) {
    console.error("BLOCKER: promotional WhatsApp templates still not MARKETING after apply");
    process.exitCode = 1;
  }
  if (!report.verify.migration_present || !report.verify.has_meta_category || !report.verify.has_marketing_status) {
    console.error("BLOCKER: verification failed");
    process.exitCode = 1;
  }
} finally {
  await client.end();
}
