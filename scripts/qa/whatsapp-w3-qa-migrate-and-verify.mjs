/**
 * QA-only: preflight + apply WhatsApp W3 inbound migration via direct SQL.
 * Loads .env.storage-qa.local only. Refuses production. Never prints secrets.
 *
 * Usage:
 *   node scripts/qa/whatsapp-w3-qa-migrate-and-verify.mjs preflight
 *   node scripts/qa/whatsapp-w3-qa-migrate-and-verify.mjs apply
 *   node scripts/qa/whatsapp-w3-qa-migrate-and-verify.mjs verify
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
      const cleaned = buf.trim().replace(/^(?:\s*--[^\n]*\n)+/, "").trim();
      if (cleaned && !cleaned.startsWith("--")) parts.push(cleaned);
      buf = "";
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim().replace(/^(?:\s*--[^\n]*\n)+/, "").trim();
  if (tail && !tail.startsWith("--")) parts.push(tail);
  return parts;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
// Canonical repo version after collision repair with main HR 20261111160000.
const TARGET = "20261111160100_admissions_whatsapp_inbound_conversations.sql";
const PREREQS = ["20261111140000", "20261111150000"];
// QA previously applied this SQL under the colliding timestamp (ledger-only history).
const HISTORICAL_QA_VERSION = "20261111160000";
const HISTORICAL_QA_NAME =
  "20261111160000_admissions_whatsapp_inbound_conversations.sql";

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
  if (val) env[key] = val;
}

function refuseIfProduction(value, label) {
  const text = String(value || "").toLowerCase();
  if (text.includes(PROD_REF)) throw new Error(`refused: ${label} targets production`);
}

if (env.ISSM_QA_PROJECT_REF !== QA_REF) {
  throw new Error(`QA project ref mismatch: expected ${QA_REF}`);
}
refuseIfProduction(env.ISSM_QA_DATABASE_URL, "ISSM_QA_DATABASE_URL");
refuseIfProduction(env.ISSM_R1_DEV_DATABASE_URL, "ISSM_R1_DEV_DATABASE_URL");
refuseIfProduction(env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL");

const databaseUrl = env.ISSM_QA_DATABASE_URL || env.ISSM_R1_DEV_DATABASE_URL;
if (!databaseUrl?.startsWith("postgres")) {
  console.error("BLOCKED: QA database URL unavailable");
  process.exit(2);
}
if (!databaseUrl.includes(QA_REF) || databaseUrl.includes(PROD_REF)) {
  throw new Error("refused: database URL is not QA-only");
}

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

function assertSqlSafe(file, body) {
  const upper = body.toUpperCase();
  for (const re of [/\bDROP\s+TABLE\b/, /\bTRUNCATE\b/, /\bDELETE\s+FROM\b/, /\bDROP\s+COLUMN\b/]) {
    if (re.test(upper)) throw new Error(`refused: destructive SQL in ${file}: ${re}`);
  }
  const withoutFunctions = body.replace(/create\s+or\s+replace\s+function[\s\S]*?\$\$;/gi, "");
  // Allow DO $$ ... alter constraint rewrite; refuse free-standing DML.
  if (/\bINSERT\s+INTO\b/i.test(withoutFunctions) || /\bUPDATE\s+\S+\s+SET\b/i.test(withoutFunctions)) {
    throw new Error(`refused: migration-time DML outside functions in ${file}`);
  }
}

async function ledgerVersions() {
  try {
    const res = await client.query(
      `select version::text as version, coalesce(name,'') as name
       from supabase_migrations.schema_migrations`,
    );
    return {
      table: "supabase_migrations.schema_migrations",
      versions: new Set(res.rows.map((r) => String(r.version))),
      rows: res.rows,
    };
  } catch {
    return null;
  }
}

async function recordLedger(ver, name, body) {
  try {
    await client.query(
      `insert into supabase_migrations.schema_migrations
         (version, name, statements, created_by, applied_at)
       values ($1, $2, $3::text[], $4, now())
       on conflict (version) do nothing`,
      [ver, name, [body], "whatsapp-w3-qa-migrate-and-verify"],
    );
    return "RECORDED";
  } catch {
    try {
      await client.query(
        `insert into supabase_migrations.schema_migrations (version, name)
         values ($1, $2) on conflict (version) do nothing`,
        [ver, name],
      );
      return "RECORDED_MINIMAL";
    } catch (error2) {
      console.error(
        "LEDGER_RECORD_ERROR=" +
          String(error2 instanceof Error ? error2.message : error2).slice(0, 240),
      );
      return "LEDGER_RECORD_FAILED";
    }
  }
}

async function verifyEffects() {
  const schema = await client.query(`
    select
      to_regclass('public.admission_whatsapp_conversations') as conversations,
      to_regclass('public.admission_whatsapp_messages') as messages,
      to_regclass('public.admission_whatsapp_webhook_events') as webhook_events,
      to_regprocedure('public.admissions_cancel_whatsapp_no_response_jobs(uuid,uuid,text)') as cancel_rpc,
      (select relrowsecurity from pg_class where oid = 'public.admission_whatsapp_conversations'::regclass) as conv_rls,
      (select relforcerowsecurity from pg_class where oid = 'public.admission_whatsapp_conversations'::regclass) as conv_force,
      (select relrowsecurity from pg_class where oid = 'public.admission_whatsapp_messages'::regclass) as msg_rls,
      (select relforcerowsecurity from pg_class where oid = 'public.admission_whatsapp_messages'::regclass) as msg_force,
      (select relrowsecurity from pg_class where oid = 'public.admission_whatsapp_webhook_events'::regclass) as evt_rls,
      (select relforcerowsecurity from pg_class where oid = 'public.admission_whatsapp_webhook_events'::regclass) as evt_force
  `);

  const grants = await client.query(`
    select
      has_table_privilege('service_role', 'public.admission_whatsapp_conversations', 'SELECT') as conv_svc_select,
      has_table_privilege('service_role', 'public.admission_whatsapp_conversations', 'INSERT') as conv_svc_insert,
      has_table_privilege('service_role', 'public.admission_whatsapp_conversations', 'UPDATE') as conv_svc_update,
      has_table_privilege('service_role', 'public.admission_whatsapp_messages', 'SELECT') as msg_svc_select,
      has_table_privilege('service_role', 'public.admission_whatsapp_messages', 'INSERT') as msg_svc_insert,
      has_table_privilege('service_role', 'public.admission_whatsapp_messages', 'UPDATE') as msg_svc_update,
      has_table_privilege('service_role', 'public.admission_whatsapp_webhook_events', 'SELECT') as evt_svc_select,
      has_table_privilege('service_role', 'public.admission_whatsapp_webhook_events', 'INSERT') as evt_svc_insert,
      has_table_privilege('service_role', 'public.admission_whatsapp_webhook_events', 'UPDATE') as evt_svc_update,
      has_table_privilege('authenticated', 'public.admission_whatsapp_conversations', 'SELECT') as conv_auth_select,
      has_table_privilege('authenticated', 'public.admission_whatsapp_messages', 'SELECT') as msg_auth_select,
      has_table_privilege('authenticated', 'public.admission_whatsapp_webhook_events', 'SELECT') as evt_auth_select,
      has_table_privilege('authenticated', 'public.admission_whatsapp_messages', 'INSERT') as msg_auth_insert,
      has_table_privilege('anon', 'public.admission_whatsapp_messages', 'SELECT') as msg_anon_select
  `);

  const indexes = await client.query(`
    select indexname
    from pg_indexes
    where schemaname = 'public'
      and tablename in (
        'admission_whatsapp_conversations',
        'admission_whatsapp_messages',
        'admission_whatsapp_webhook_events'
      )
    order by indexname
  `);

  const cols = await client.query(`
    select table_name, column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name in (
        'admission_whatsapp_conversations',
        'admission_whatsapp_messages',
        'admission_whatsapp_webhook_events'
      )
      and column_name in (
        'service_window_expires_at',
        'last_inbound_at',
        'last_outbound_at',
        'status',
        'provider_message_id',
        'event_key',
        'payload_sha256',
        'mobile_e164'
      )
    order by table_name, column_name
  `);

  const constraints = await client.query(`
    select conname, contype
    from pg_constraint
    where conrelid in (
      'public.admission_whatsapp_conversations'::regclass,
      'public.admission_whatsapp_messages'::regclass,
      'public.admission_whatsapp_webhook_events'::regclass
    )
    order by conname
  `);

  const live = await client.query(`
    select
      count(*) filter (
        where channel = 'WHATSAPP'
          and coalesce((config->>'live_enabled')::boolean, false) = true
      )::int as whatsapp_live_enabled
    from public.admission_communication_channels
  `);

  // Compatibility: jobs/reminders still present for cancel RPC.
  const compat = await client.query(`
    select
      to_regclass('public.admission_communication_jobs') is not null as jobs_ok,
      to_regclass('public.admission_communication_reminders') is not null as reminders_ok,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_ok,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_communication_reminders'
          and column_name='anchor_type'
      ) as reminder_anchor_ok
  `);

  return {
    schema: schema.rows[0],
    grants: grants.rows[0],
    indexes: indexes.rows.map((r) => r.indexname),
    cols: cols.rows,
    constraints: constraints.rows.map((r) => r.conname),
    live: live.rows[0],
    compat: compat.rows[0],
  };
}

async function syntheticRoundTrip() {
  // Safe synthetic insert/delete using a disposable unmatched conversation.
  const mobile = "19995550123"; // synthetic; not a student
  const eventKey = `qa-synth-${Date.now()}`;
  const providerMessageId = `wamid.qa.${Date.now()}`;
  const sha = "a".repeat(64);
  await client.query("begin");
  try {
    const conv = await client.query(
      `insert into public.admission_whatsapp_conversations
         (institution_id, mobile_e164, status, match_reason, last_inbound_at, service_window_expires_at)
       select id, $1, 'UNMATCHED', 'QA_SYNTHETIC', now(), now() + interval '24 hours'
       from public.institutions
       order by id
       limit 1
       returning id, institution_id`,
      [mobile],
    );
    if (conv.rowCount !== 1) throw new Error("synthetic conversation insert failed");
    const { id: conversationId, institution_id: institutionId } = conv.rows[0];

    const msg = await client.query(
      `insert into public.admission_whatsapp_messages
         (institution_id, conversation_id, direction, message_type, body_text, provider_message_id, delivery_status)
       values ($1, $2, 'INBOUND', 'TEXT', 'QA synthetic', $3, 'RECEIVED')
       returning id`,
      [institutionId, conversationId, providerMessageId],
    );
    if (msg.rowCount !== 1) throw new Error("synthetic message insert failed");

    const evt = await client.query(
      `insert into public.admission_whatsapp_webhook_events
         (institution_id, event_key, payload_sha256, process_status)
       values ($1, $2, $3, 'PROCESSED')
       returning id`,
      [institutionId, eventKey, sha],
    );
    if (evt.rowCount !== 1) throw new Error("synthetic webhook event insert failed");

    // Duplicate provider message / event key must be rejected (savepoint so txn stays usable).
    let dupMsgBlocked = false;
    await client.query("savepoint qa_dup_msg");
    try {
      await client.query(
        `insert into public.admission_whatsapp_messages
           (institution_id, conversation_id, direction, message_type, provider_message_id)
         values ($1, $2, 'INBOUND', 'TEXT', $3)`,
        [institutionId, conversationId, providerMessageId],
      );
      await client.query("release savepoint qa_dup_msg");
    } catch (error) {
      await client.query("rollback to savepoint qa_dup_msg");
      dupMsgBlocked = error.code === "23505" || /duplicate|unique/i.test(String(error.message));
    }

    let dupEvtBlocked = false;
    await client.query("savepoint qa_dup_evt");
    try {
      await client.query(
        `insert into public.admission_whatsapp_webhook_events
           (institution_id, event_key, payload_sha256, process_status)
         values ($1, $2, $3, 'PENDING')`,
        [institutionId, eventKey, sha],
      );
      await client.query("release savepoint qa_dup_evt");
    } catch (error) {
      await client.query("rollback to savepoint qa_dup_evt");
      dupEvtBlocked = error.code === "23505" || /duplicate|unique/i.test(String(error.message));
    }

    // Cleanup synthetic rows only.
    await client.query(`delete from public.admission_whatsapp_webhook_events where id = $1`, [
      evt.rows[0].id,
    ]);
    await client.query(`delete from public.admission_whatsapp_messages where conversation_id = $1`, [
      conversationId,
    ]);
    await client.query(`delete from public.admission_whatsapp_conversations where id = $1`, [
      conversationId,
    ]);
    await client.query("commit");
    if (!dupMsgBlocked || !dupEvtBlocked) {
      return {
        ok: false,
        error: `idempotency not enforced dupMsg=${dupMsgBlocked} dupEvt=${dupEvtBlocked}`,
        dupMsgBlocked,
        dupEvtBlocked,
      };
    }
    return { ok: true, dupMsgBlocked, dupEvtBlocked };
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // ignore
    }
    return {
      ok: false,
      error: String(error instanceof Error ? error.message : error).slice(0, 240),
    };
  }
}

try {
  await client.connect();
  const id = await client.query("select current_database() as d, current_user as u");
  refuseIfProduction(id.rows[0].u, "current_user");
  refuseIfProduction(id.rows[0].d, "current_database");
  console.log(`QA_CONNECTED=YES db=${id.rows[0].d}`);
  console.log(`PRODUCTION_REF_TARGETED=NO`);
  console.log(`QA_PROJECT_REF=${QA_REF}`);

  const recoveryDir = path.join(ROOT, ".qa-recovery");
  fs.mkdirSync(recoveryDir, { recursive: true });
  const pre = await client.query(`
    select
      to_regclass('public.admission_whatsapp_conversations') is not null as conv_exists,
      to_regclass('public.admission_whatsapp_messages') is not null as msg_exists,
      to_regclass('public.admission_whatsapp_webhook_events') is not null as evt_exists,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_exists,
      to_regclass('public.admission_communication_jobs') is not null as jobs_exists,
      now() as captured_at
  `);
  fs.writeFileSync(
    path.join(recoveryDir, `whatsapp-w3-preflight-${Date.now()}.json`),
    JSON.stringify(
      {
        projectRef: QA_REF,
        productionRefBlocked: PROD_REF,
        captured: pre.rows[0],
        note: "Metadata-only preflight recovery point.",
      },
      null,
      2,
    ),
  );
  console.log("QA_RECOVERY_POINT=WRITTEN");

  const abs = path.join(ROOT, "supabase/migrations", TARGET);
  if (!fs.existsSync(abs)) throw new Error(`missing ${TARGET}`);
  const body = fs.readFileSync(abs, "utf8");
  assertSqlSafe(TARGET, body);
  console.log(`SQL_SAFE=${TARGET}`);

  const ledger = await ledgerVersions();
  if (!ledger) {
    console.log("QA_MIGRATION_LEDGER=UNAVAILABLE");
    throw new Error("migration ledger unavailable");
  }
  console.log(`QA_MIGRATION_LEDGER_TABLE=${ledger.table}`);
  console.log(`QA_MIGRATION_LEDGER_COUNT=${ledger.versions.size}`);
  for (const ver of PREREQS) {
    console.log(`LEDGER_${ver}=${ledger.versions.has(ver) ? "PRESENT" : "MISSING"}`);
    if (!ledger.versions.has(ver)) throw new Error(`prerequisite ${ver} missing`);
  }
  const ver = TARGET.slice(0, 14);
  console.log(`LEDGER_${ver}=${ledger.versions.has(ver) ? "PRESENT" : "MISSING"}`);
  const historicalRow = ledger.rows.find(
    (r) =>
      String(r.version) === HISTORICAL_QA_VERSION &&
      String(r.name) === HISTORICAL_QA_NAME,
  );
  console.log(
    `LEDGER_HISTORICAL_${HISTORICAL_QA_VERSION}=${historicalRow ? "PRESENT_WHATSAPP_W3" : "ABSENT"}`,
  );

  // Compatibility probes before apply
  const compatBefore = await client.query(`
    select
      to_regclass('public.admission_communication_jobs') is not null as jobs_ok,
      to_regclass('public.admission_communication_reminders') is not null as reminders_ok,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_communication_reminders'
          and column_name='anchor_type'
      ) as reminder_anchor_ok,
      to_regclass('public.admission_leads') is not null as leads_ok,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_ok
  `);
  console.log("COMPAT=" + JSON.stringify(compatBefore.rows[0]));
  if (
    !compatBefore.rows[0].jobs_ok ||
    !compatBefore.rows[0].reminders_ok ||
    !compatBefore.rows[0].reminder_anchor_ok ||
    !compatBefore.rows[0].leads_ok ||
    !compatBefore.rows[0].consent_ok
  ) {
    throw new Error("compatibility gate failed");
  }

  if (mode === "preflight") {
    console.log("PREFLIGHT_STATUS=PASS");
    process.exit(0);
  }

  if (mode === "apply") {
    if (ledger.versions.has(ver)) {
      console.log(`SKIP_ALREADY_APPLIED=${TARGET}`);
    } else if (historicalRow && pre.rows[0].conv_exists && pre.rows[0].msg_exists) {
      // Objects already exist under the colliding historical version. Do not re-execute
      // non-idempotent CREATE POLICY/TRIGGER SQL, and do not auto-insert ledger rows.
      console.error(
        "RECONCILIATION_REQUIRED: W3 SQL already applied as " +
          HISTORICAL_QA_VERSION +
          " / " +
          HISTORICAL_QA_NAME +
          ". Approve docs/audits/whatsapp-migration-collision-20261111160000.md before ledger insert for " +
          ver +
          ". No SQL re-apply; no automatic ledger write.",
      );
      process.exit(7);
    } else {
      const statements = splitSql(body);
      console.log(`APPLYING=${TARGET} statements=${statements.length}`);
      await client.query("begin");
      try {
        for (const stmt of statements) {
          await client.query(stmt);
        }
        const recorded = await recordLedger(ver, TARGET, body);
        await client.query("commit");
        console.log(`APPLIED=${TARGET} ledger=${recorded}`);
        ledger.versions.add(ver);
      } catch (error) {
        await client.query("rollback");
        console.error(
          `APPLY_FAIL=${TARGET} err=${String(error instanceof Error ? error.message : error).slice(0, 500)}`,
        );
        process.exit(5);
      }
    }
  }

  const effects = await verifyEffects();
  console.log("CONVERSATIONS_TABLE=" + (effects.schema.conversations ? "EXISTS" : "MISSING"));
  console.log("MESSAGES_TABLE=" + (effects.schema.messages ? "EXISTS" : "MISSING"));
  console.log("WEBHOOK_EVENTS_TABLE=" + (effects.schema.webhook_events ? "EXISTS" : "MISSING"));
  console.log(
    "RLS=" +
      (effects.schema.conv_rls &&
      effects.schema.conv_force &&
      effects.schema.msg_rls &&
      effects.schema.msg_force &&
      effects.schema.evt_rls &&
      effects.schema.evt_force
        ? "ENABLED_FORCED"
        : "INCOMPLETE"),
  );
  console.log(
    "CANCEL_NO_RESPONSE_RPC=" + (effects.schema.cancel_rpc ? "EXISTS" : "MISSING"),
  );
  console.log(
    "SERVICE_ROLE_PERMISSIONS=" +
      (effects.grants.conv_svc_select &&
      effects.grants.conv_svc_insert &&
      effects.grants.msg_svc_insert &&
      effects.grants.evt_svc_insert &&
      effects.grants.evt_svc_update
        ? "PASS"
        : "FAIL"),
  );
  console.log(
    "AUTHENTICATED_ACCESS=" +
      (effects.grants.conv_auth_select &&
      effects.grants.msg_auth_select &&
      !effects.grants.evt_auth_select &&
      !effects.grants.msg_auth_insert &&
      !effects.grants.msg_anon_select
        ? "SCOPED_OK"
        : "UNEXPECTED"),
  );
  console.log(
    "WINDOW_FIELDS=" +
      (effects.cols.some((c) => c.column_name === "service_window_expires_at") &&
      effects.cols.some((c) => c.column_name === "last_inbound_at")
        ? "PRESENT"
        : "MISSING"),
  );
  console.log(
    "IDEMPOTENCY_INDEXES=" +
      (effects.indexes.some((n) => n.includes("provider")) &&
      effects.constraints.some((n) => n.includes("inst_key") || n.includes("event_key") || n.includes("inst_key_uidx"))
        ? "PRESENT"
        : JSON.stringify(effects.indexes.filter((n) => /provider|event|mobile/.test(n)))),
  );
  console.log(
    "WHATSAPP_LIVE_ENABLED=" +
      (effects.live.whatsapp_live_enabled === 0 ? "FALSE" : "TRUE"),
  );
  console.log("POST_LEDGER_" + ver + "=" + ((await ledgerVersions())?.versions.has(ver) ? "PRESENT" : "MISSING"));

  let synth = { ok: true, skipped: true };
  if (mode !== "preflight") {
    synth = await syntheticRoundTrip();
    console.log("SYNTHETIC_ROUNDTRIP=" + JSON.stringify(synth));
  }

  const ok =
    effects.schema.conversations &&
    effects.schema.messages &&
    effects.schema.webhook_events &&
    effects.schema.conv_rls &&
    effects.schema.conv_force &&
    effects.schema.msg_rls &&
    effects.schema.msg_force &&
    effects.schema.evt_rls &&
    effects.schema.evt_force &&
    effects.schema.cancel_rpc &&
    effects.grants.conv_svc_insert &&
    effects.grants.msg_svc_insert &&
    effects.grants.evt_svc_insert &&
    !effects.grants.evt_auth_select &&
    !effects.grants.msg_anon_select &&
    effects.live.whatsapp_live_enabled === 0 &&
    synth.ok !== false;

  console.log(`OVERALL_W3_QA_GATE=${ok ? "PASS" : "FAIL"}`);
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
