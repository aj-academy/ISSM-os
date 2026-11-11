/**
 * QA-only: preflight + apply WhatsApp W1 foundation migrations via direct SQL.
 * Loads .env.storage-qa.local only. Refuses production. Never prints secrets.
 *
 * Usage:
 *   node scripts/qa/whatsapp-w1-qa-migrate-and-verify.mjs preflight
 *   node scripts/qa/whatsapp-w1-qa-migrate-and-verify.mjs apply
 *   node scripts/qa/whatsapp-w1-qa-migrate-and-verify.mjs verify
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
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inLineComment) {
      buf += ch;
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      buf += ch;
      if (ch === "*" && next === "/") {
        buf += "/";
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (!inSingle && inDollar === null && ch === "-" && next === "-") {
      inLineComment = true;
      buf += ch;
      continue;
    }
    if (!inSingle && inDollar === null && ch === "/" && next === "*") {
      inBlockComment = true;
      buf += ch;
      continue;
    }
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
  "20261111140000_admissions_whatsapp_security_foundation.sql",
  "20261111150000_admissions_communication_channel_service_grants.sql",
];

const mode = process.argv[2] || "preflight";
if (!["preflight", "apply", "verify"].includes(mode)) {
  console.error("usage: preflight | apply | verify");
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
  const key = line.slice(0, i).trim();
  const val = line.slice(i + 1).trim();
  // Last non-empty assignment wins (storage file may repeat keys).
  if (val) env[key] = val;
}

function refuseIfProduction(value, label) {
  const text = String(value || "").toLowerCase();
  if (text.includes(PROD_REF)) {
    throw new Error(`refused: ${label} targets production`);
  }
}

if (env.ISSM_QA_PROJECT_REF !== QA_REF) {
  throw new Error(`QA project ref mismatch: expected ${QA_REF}`);
}
refuseIfProduction(env.ISSM_QA_DATABASE_URL, "ISSM_QA_DATABASE_URL");
refuseIfProduction(env.ISSM_R1_DEV_DATABASE_URL, "ISSM_R1_DEV_DATABASE_URL");
refuseIfProduction(env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL");

const databaseUrl = env.ISSM_QA_DATABASE_URL || env.ISSM_R1_DEV_DATABASE_URL;
if (!databaseUrl || !databaseUrl.startsWith("postgres")) {
  console.error("BLOCKED: QA database URL unavailable");
  process.exit(2);
}
if (!databaseUrl.includes(QA_REF)) {
  throw new Error("refused: database URL does not include QA project ref");
}
if (databaseUrl.includes(PROD_REF)) {
  throw new Error("refused: database URL includes production project ref");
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
      const res = await client.query(
        `select version::text as version, coalesce(name,'') as name from ${table}`,
      );
      return {
        table,
        versions: new Set(res.rows.map((r) => String(r.version))),
        rows: res.rows,
      };
    } catch {
      // try next
    }
  }
  return null;
}

async function recordLedger(ver, name, body) {
  try {
    await client.query(
      `insert into supabase_migrations.schema_migrations
         (version, name, statements, created_by, applied_at)
       values ($1, $2, $3::text[], $4, now())
       on conflict (version) do nothing`,
      [ver, name, [body], "whatsapp-w1-qa-migrate-and-verify"],
    );
    return "RECORDED";
  } catch (error) {
    const msg = String(error instanceof Error ? error.message : error);
    // Older ledger shapes may lack statements/created_by.
    try {
      await client.query(
        `insert into supabase_migrations.schema_migrations (version, name)
         values ($1, $2)
         on conflict (version) do nothing`,
        [ver, name],
      );
      return "RECORDED_MINIMAL";
    } catch (error2) {
      console.error(
        "LEDGER_RECORD_ERROR=" +
          msg.slice(0, 200) +
          " | " +
          String(error2 instanceof Error ? error2.message : error2).slice(0, 200),
      );
      return "LEDGER_RECORD_FAILED";
    }
  }
}

async function verifyEffects() {
  const schema = await client.query(`
    select
      to_regclass('public.admission_whatsapp_consent') as consent_table,
      to_regprocedure('public.admissions_cancel_pending_whatsapp_jobs(uuid,text)') as cancel_rpc,
      (select relrowsecurity from pg_class where oid = 'public.admission_whatsapp_consent'::regclass) as consent_rls,
      (select relforcerowsecurity from pg_class where oid = 'public.admission_whatsapp_consent'::regclass) as consent_force_rls
  `);

  const policies = await client.query(`
    select policyname, cmd
    from pg_policies
    where schemaname = 'public' and tablename = 'admission_whatsapp_consent'
    order by policyname
  `);

  const grants = await client.query(`
    select
      has_table_privilege('service_role', 'public.admission_communication_channels', 'SELECT') as ch_select,
      has_table_privilege('service_role', 'public.admission_communication_channel_secrets', 'SELECT') as sec_select,
      has_table_privilege('service_role', 'public.admission_communication_channel_secrets', 'INSERT') as sec_insert,
      has_table_privilege('service_role', 'public.admission_communication_channel_secrets', 'UPDATE') as sec_update,
      has_table_privilege('authenticated', 'public.admission_communication_channel_secrets', 'SELECT') as auth_sec_select,
      has_table_privilege('authenticated', 'public.admission_communication_channel_secrets', 'INSERT') as auth_sec_insert,
      has_table_privilege('anon', 'public.admission_communication_channel_secrets', 'SELECT') as anon_sec_select,
      has_table_privilege('service_role', 'public.admission_whatsapp_consent', 'SELECT') as consent_svc_select
  `);

  // Metadata-only inventory of encrypted envelopes — never select secret_payload values.
  const envelopes = await client.query(`
    select
      count(*)::int as total_rows,
      count(*) filter (where c.channel = 'WHATSAPP')::int as whatsapp_rows,
      count(distinct s.institution_id)::int as institutions,
      min(s.updated_at) as oldest_updated_at,
      max(s.updated_at) as newest_updated_at,
      count(*) filter (
        where s.secret_payload is not null
          and jsonb_typeof(s.secret_payload) = 'object'
      )::int as envelope_object_rows,
      count(*) filter (
        where s.secret_payload ? 'ciphertext'
          or s.secret_payload ? 'iv'
          or s.secret_payload ? 'encrypted'
          or s.secret_payload ? 'nonce'
      )::int as envelope_shaped_rows
    from public.admission_communication_channel_secrets s
    left join public.admission_communication_channels c
      on c.id = s.channel_id
     and c.institution_id = s.institution_id
  `);

  const channels = await client.query(`
    select
      count(*)::int as total_channels,
      count(*) filter (where channel = 'WHATSAPP')::int as whatsapp_channels,
      count(*) filter (
        where channel = 'WHATSAPP'
          and coalesce((config->>'live_enabled')::boolean, false) = true
      )::int as whatsapp_live_enabled,
      count(*) filter (
        where channel = 'WHATSAPP' and coalesce(enabled, false) = true
      )::int as whatsapp_enabled
    from public.admission_communication_channels
  `);

  // Cross-institution isolation sanity: secrets table should force RLS for authenticated.
  const secretsRls = await client.query(`
    select relrowsecurity as rls, relforcerowsecurity as force_rls
    from pg_class
    where oid = 'public.admission_communication_channel_secrets'::regclass
  `);

  return {
    schema: schema.rows[0],
    policies: policies.rows,
    grants: grants.rows[0],
    envelopes: envelopes.rows[0],
    channels: channels.rows[0],
    secretsRls: secretsRls.rows[0],
  };
}

function assertSqlSafe(file, body) {
  const upper = body.toUpperCase();
  const banned = [
    /\bDROP\s+TABLE\b/,
    /\bTRUNCATE\b/,
    /\bDELETE\s+FROM\b/,
    /\bDROP\s+COLUMN\b/,
    /\bALTER\s+TABLE\s+\S+\s+DROP\b/,
  ];
  for (const re of banned) {
    if (re.test(upper)) {
      throw new Error(`refused: destructive SQL in ${file}: ${re}`);
    }
  }
  // Migration-time UPDATE/INSERT statements outside CREATE FUNCTION are refused.
  // Trigger "BEFORE UPDATE" / FK "ON UPDATE" clauses are not data DML.
  const withoutFunctions = body.replace(
    /create\s+or\s+replace\s+function[\s\S]*?\$\$;/gi,
    "",
  );
  if (/\bINSERT\s+INTO\b/i.test(withoutFunctions) || /\bUPDATE\s+\S+\s+SET\b/i.test(withoutFunctions)) {
    throw new Error(`refused: migration-time DML outside functions in ${file}`);
  }
}

try {
  await client.connect();
  const id = await client.query(
    "select current_database() as d, current_user as u, inet_server_addr()::text as addr",
  );
  const user = String(id.rows[0].u || "");
  refuseIfProduction(user, "current_user");
  refuseIfProduction(id.rows[0].d, "current_database");
  console.log(`QA_CONNECTED=YES db=${id.rows[0].d}`);
  console.log(`QA_USER_HAS_REF=${user.includes(QA_REF)}`);
  console.log(`PRODUCTION_REF_TARGETED=NO`);
  console.log(`QA_PROJECT_REF=${QA_REF}`);
  console.log(`PRODUCTION_REF=${PROD_REF}`);

  // Recovery readiness: capture schema snapshot of target objects before apply.
  const recoveryDir = path.join(ROOT, ".qa-recovery");
  fs.mkdirSync(recoveryDir, { recursive: true });
  const pre = await client.query(`
    select
      to_regclass('public.admission_whatsapp_consent') is not null as consent_exists,
      to_regprocedure('public.admissions_cancel_pending_whatsapp_jobs(uuid,text)') is not null as cancel_exists,
      has_table_privilege('service_role', 'public.admission_communication_channels', 'SELECT') as ch_select_before,
      has_table_privilege('service_role', 'public.admission_communication_channel_secrets', 'SELECT') as sec_select_before,
      (select count(*)::int from public.admission_communication_channel_secrets) as secret_row_count,
      now() as captured_at
  `);
  const recoveryPath = path.join(
    recoveryDir,
    `whatsapp-w1-preflight-${Date.now()}.json`,
  );
  fs.writeFileSync(
    recoveryPath,
    JSON.stringify(
      {
        projectRef: QA_REF,
        productionRefBlocked: PROD_REF,
        captured: pre.rows[0],
        note: "Metadata-only preflight recovery point. No secret values stored.",
      },
      null,
      2,
    ),
  );
  console.log(`QA_RECOVERY_POINT=WRITTEN`);
  console.log(`QA_RECOVERY_SECRET_ROWS=${pre.rows[0].secret_row_count}`);

  for (const file of TARGET_MIGRATIONS) {
    const abs = path.join(ROOT, "supabase/migrations", file);
    if (!fs.existsSync(abs)) throw new Error(`missing migration file ${file}`);
    assertSqlSafe(file, fs.readFileSync(abs, "utf8"));
    console.log(`SQL_SAFE=${file}`);
  }

  const ledger = await ledgerVersions();
  if (!ledger) {
    console.log("QA_MIGRATION_LEDGER=UNAVAILABLE");
  } else {
    console.log(`QA_MIGRATION_LEDGER_TABLE=${ledger.table}`);
    console.log(`QA_MIGRATION_LEDGER_COUNT=${ledger.versions.size}`);
    for (const file of TARGET_MIGRATIONS) {
      const ver = versionOf(file);
      console.log(
        `LEDGER_${ver}=${ledger.versions.has(ver) ? "PRESENT" : "MISSING"}`,
      );
    }
    // Drift signal: duplicate versions
    const dup = await client.query(`
      select version::text as version, count(*)::int as c
      from ${ledger.table}
      group by version
      having count(*) > 1
      limit 5
    `);
    console.log(`LEDGER_DUPLICATES=${dup.rows.length}`);
  }

  if (mode === "preflight") {
    console.log("PREFLIGHT_STATUS=PASS");
    process.exit(0);
  }

  if (mode === "apply") {
    for (const file of TARGET_MIGRATIONS) {
      const ver = versionOf(file);
      if (ledger && ledger.versions.has(ver)) {
        console.log(`SKIP_ALREADY_APPLIED=${file}`);
        continue;
      }
      const abs = path.join(ROOT, "supabase/migrations", file);
      const body = fs.readFileSync(abs, "utf8");
      assertSqlSafe(file, body);
      const statements = splitSql(body);
      console.log(`APPLYING=${file} statements=${statements.length}`);
      await client.query("begin");
      try {
        for (const stmt of statements) {
          await client.query(stmt);
        }
        const recorded = await recordLedger(ver, file, body);
        await client.query("commit");
        console.log(`APPLIED=${file} ledger=${recorded}`);
        if (ledger) ledger.versions.add(ver);
      } catch (error) {
        await client.query("rollback");
        console.error(
          `APPLY_FAIL=${file} err=${String(error instanceof Error ? error.message : error).slice(0, 400)}`,
        );
        process.exit(5);
      }
    }
  }

  // verify for apply and verify modes
  const effects = await verifyEffects();
  console.log(
    "CONSENT_TABLE=" + (effects.schema.consent_table ? "EXISTS" : "MISSING"),
  );
  console.log(
    "CONSENT_RLS=" +
      (effects.schema.consent_rls && effects.schema.consent_force_rls
        ? "ENABLED_FORCED"
        : "INCOMPLETE"),
  );
  console.log(
    "CONSENT_POLICIES=" +
      effects.policies.map((p) => `${p.policyname}:${p.cmd}`).join(",") ||
      "NONE",
  );
  console.log("CANCEL_RPC=" + (effects.schema.cancel_rpc ? "EXISTS" : "MISSING"));
  console.log(
    "CHANNEL_SERVICE_ROLE_SELECT=" +
      (effects.grants.ch_select ? "PASS" : "FAIL"),
  );
  console.log(
    "CHANNEL_SECRETS_SERVICE_ROLE_ACCESS=" +
      (effects.grants.sec_select &&
      effects.grants.sec_insert &&
      effects.grants.sec_update
        ? "PASS"
        : "FAIL"),
  );
  console.log(
    "AUTHENTICATED_SECRET_ACCESS=" +
      (!effects.grants.auth_sec_select &&
      !effects.grants.auth_sec_insert &&
      !effects.grants.anon_sec_select
        ? "DENIED"
        : "UNEXPECTED_GRANT"),
  );
  console.log(
    "EXISTING_ENCRYPTED_ENVELOPES=" +
      JSON.stringify({
        total_rows: effects.envelopes.total_rows,
        whatsapp_rows: effects.envelopes.whatsapp_rows,
        institutions: effects.envelopes.institutions,
        oldest_updated_at: effects.envelopes.oldest_updated_at,
        newest_updated_at: effects.envelopes.newest_updated_at,
        envelope_object_rows: effects.envelopes.envelope_object_rows,
        envelope_shaped_rows: effects.envelopes.envelope_shaped_rows,
      }),
  );
  console.log(
    "ENCRYPTION_KEY_COMPATIBILITY=" +
      (effects.envelopes.total_rows === 0
        ? "N/A_NO_EXISTING_ENVELOPES"
        : "INVENTORY_ONLY_NO_DECRYPT_ATTEMPTED"),
  );
  console.log(
    "SECRETS_RLS=" +
      JSON.stringify(effects.secretsRls || {}),
  );
  console.log(
    "WHATSAPP_LIVE_ENABLED=" +
      (effects.channels.whatsapp_live_enabled === 0 ? "FALSE" : "TRUE"),
  );
  console.log(
    "WHATSAPP_CHANNEL_ENABLED_COUNT=" + effects.channels.whatsapp_enabled,
  );
  console.log(
    "SECRET_ROW_COUNT_UNCHANGED_EXPECTATION=" +
      `${pre.rows[0].secret_row_count}->${effects.envelopes.total_rows}`,
  );

  const ledgerAfter = await ledgerVersions();
  if (ledgerAfter) {
    for (const file of TARGET_MIGRATIONS) {
      const ver = versionOf(file);
      console.log(
        `POST_LEDGER_${ver}=${ledgerAfter.versions.has(ver) ? "PRESENT" : "MISSING"}`,
      );
    }
  }

  const ok =
    effects.schema.consent_table &&
    effects.schema.consent_rls &&
    effects.schema.consent_force_rls &&
    effects.schema.cancel_rpc &&
    effects.grants.ch_select &&
    effects.grants.sec_select &&
    effects.grants.sec_insert &&
    effects.grants.sec_update &&
    !effects.grants.auth_sec_select &&
    !effects.grants.anon_sec_select &&
    effects.channels.whatsapp_live_enabled === 0 &&
    effects.envelopes.total_rows === pre.rows[0].secret_row_count;

  console.log(`OVERALL_QA_GATE=${ok ? "PASS" : "FAIL"}`);
  process.exit(ok ? 0 : 6);
} catch (error) {
  console.error(
    "BLOCKED=" + String(error instanceof Error ? error.message : error).slice(0, 500),
  );
  process.exit(2);
} finally {
  try {
    await client.end();
  } catch {
    // ignore
  }
}
