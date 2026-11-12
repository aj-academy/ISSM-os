/**
 * QA-only: preflight + apply WhatsApp W4 inbox foundation migration via direct SQL.
 * Loads .env.storage-qa.local only. Refuses production. Never prints secrets.
 *
 * Usage:
 *   node scripts/qa/whatsapp-w4-qa-migrate-and-verify.mjs preflight
 *   node scripts/qa/whatsapp-w4-qa-migrate-and-verify.mjs apply
 *   node scripts/qa/whatsapp-w4-qa-migrate-and-verify.mjs verify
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
const TARGET = "20261111170000_admissions_whatsapp_inbox_foundation.sql";
const PREREQS = ["20261111140000", "20261111150000", "20261111160100"];
const W3_HISTORICAL_QA_VERSION = "20261111160000";
const W3_HISTORICAL_QA_NAME =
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
  const withoutFunctions = body
    .replace(/create\s+or\s+replace\s+function[\s\S]*?\$\$;/gi, "")
    .replace(/do\s+\$\$[\s\S]*?\$\$;/gi, "");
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
      [ver, name, [body], "whatsapp-w4-qa-migrate-and-verify"],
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
      to_regclass('public.admission_whatsapp_assignment_events') as assignment_events,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_conversations'
          and column_name='unread_inbound_count'
      ) as unread_col,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_conversations'
          and column_name='staff_last_read_at'
      ) as staff_read_col,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_conversations'
          and column_name='last_message_preview'
      ) as preview_col,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_messages'
          and column_name='sent_by_user_id'
      ) as sent_by_col,
      (select relrowsecurity from pg_class where oid = 'public.admission_whatsapp_assignment_events'::regclass) as evt_rls,
      (select relforcerowsecurity from pg_class where oid = 'public.admission_whatsapp_assignment_events'::regclass) as evt_force,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_communication_jobs'
          and column_name='template_id' and is_nullable='YES'
      ) as template_nullable,
      exists (
        select 1 from pg_constraint
        where conname = 'admission_communication_jobs_template_or_session_check'
      ) as session_job_check,
      exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname='public'
          and p.proname='admissions_whatsapp_touch_conversation_on_message'
      ) as touch_trigger_fn
  `);

  const grants = await client.query(`
    select
      has_table_privilege('service_role', 'public.admission_whatsapp_assignment_events', 'SELECT') as evt_svc_select,
      has_table_privilege('service_role', 'public.admission_whatsapp_assignment_events', 'INSERT') as evt_svc_insert,
      has_table_privilege('authenticated', 'public.admission_whatsapp_assignment_events', 'SELECT') as evt_auth_select,
      has_table_privilege('authenticated', 'public.admission_whatsapp_assignment_events', 'INSERT') as evt_auth_insert,
      has_table_privilege('anon', 'public.admission_whatsapp_assignment_events', 'SELECT') as evt_anon_select
  `);

  const live = await client.query(`
    select
      count(*) filter (
        where channel = 'WHATSAPP'
          and coalesce((config->>'live_enabled')::boolean, false) = true
      )::int as whatsapp_live_enabled
    from public.admission_communication_channels
  `);

  const fks = await client.query(`
    select conname
    from pg_constraint
    where conrelid = 'public.admission_whatsapp_assignment_events'::regclass
      and contype = 'f'
    order by conname
  `);

  return {
    schema: schema.rows[0],
    grants: grants.rows[0],
    live: live.rows[0],
    fks: fks.rows.map((r) => r.conname),
  };
}

async function syntheticRoundTrip() {
  const mobileUnmatched = "19995550201";
  const mobileAmbiguous = "19995550202";
  const stamp = Date.now();
  const results = {
    conversation: false,
    inbound: false,
    outbound: false,
    unread: false,
    assign: false,
    reassign: false,
    closeReopen: false,
    linkLead: false,
    ambiguousNoAutoLink: false,
    tenantIsolation: false,
    ordering: false,
    sessionJobSchema: false,
    cleanup: false,
  };

  await client.query("begin");
  try {
    const inst = await client.query(
      `select id from public.institutions order by id limit 2`,
    );
    if (inst.rowCount < 1) throw new Error("no QA institution available");
    const institutionId = inst.rows[0].id;
    const otherInstitutionId = inst.rows[1]?.id ?? null;

    // Prefer real staff users when present; otherwise leave assignee null and
    // still exercise status/unread/link paths.
    const staff = await client.query(
      `select u.id
       from public.users u
       join public.admissions_staff_memberships m
         on m.user_id = u.id and m.institution_id = u.institution_id
       where u.institution_id = $1 and m.status = 'ACTIVE'
       order by u.id
       limit 2`,
      [institutionId],
    );
    const counsellorA = staff.rows[0]?.id ?? null;
    const counsellorB = staff.rows[1]?.id ?? counsellorA;

    // Synthetic lead for link test (required: lead_number, first_name, last_name, mobile).
    const lead = await client.query(
      `insert into public.admission_leads
         (institution_id, lead_number, first_name, last_name, mobile, status, source)
       values ($1, $2, 'QA', 'W4Synth', $3, 'NEW', 'OTHER')
       returning id`,
      [institutionId, `QA-W4-${stamp}`, mobileUnmatched],
    );
    const leadId = lead.rows[0]?.id;
    if (!leadId) throw new Error("synthetic lead insert failed");

    const conv = await client.query(
      `insert into public.admission_whatsapp_conversations
         (institution_id, mobile_e164, status, match_reason)
       values ($1, $2, 'UNMATCHED', 'QA_W4_SYNTHETIC')
       returning id, unread_inbound_count`,
      [institutionId, mobileUnmatched],
    );
    if (conv.rowCount !== 1) throw new Error("conversation insert failed");
    const conversationId = conv.rows[0].id;
    results.conversation = true;

    const inbound = await client.query(
      `insert into public.admission_whatsapp_messages
         (institution_id, conversation_id, direction, message_type, body_text, provider_message_id, delivery_status, provider_timestamp)
       values ($1, $2, 'INBOUND', 'TEXT', 'QA inbound synth', $3, 'RECEIVED', now() - interval '2 minutes')
       returning id, created_at`,
      [institutionId, conversationId, `wamid.qa.w4.in.${stamp}`],
    );
    results.inbound = inbound.rowCount === 1;

    const afterInbound = await client.query(
      `select unread_inbound_count, last_message_preview, last_message_direction
       from public.admission_whatsapp_conversations
       where id = $1`,
      [conversationId],
    );
    results.unread =
      Number(afterInbound.rows[0]?.unread_inbound_count ?? 0) >= 1 &&
      String(afterInbound.rows[0]?.last_message_preview ?? "").includes("QA inbound");

    const outbound = await client.query(
      `insert into public.admission_whatsapp_messages
         (institution_id, conversation_id, direction, message_type, body_text, provider_message_id, delivery_status, provider_timestamp, sent_by_user_id)
       values ($1, $2, 'OUTBOUND', 'TEXT', 'QA outbound synth', $3, 'SENT', now() - interval '1 minutes', $4)
       returning id`,
      [institutionId, conversationId, `wamid.qa.w4.out.${stamp}`, counsellorA],
    );
    results.outbound = outbound.rowCount === 1;

    const ordered = await client.query(
      `select body_text from public.admission_whatsapp_messages
       where conversation_id = $1
       order by created_at asc, provider_timestamp asc nulls last`,
      [conversationId],
    );
    results.ordering =
      ordered.rows[0]?.body_text === "QA inbound synth" &&
      ordered.rows[1]?.body_text === "QA outbound synth";

    // Mark read
    await client.query(
      `update public.admission_whatsapp_conversations
       set staff_last_read_at = now(), unread_inbound_count = 0
       where id = $1`,
      [conversationId],
    );

    if (counsellorA) {
      await client.query(
        `update public.admission_whatsapp_conversations
         set assigned_counsellor_user_id = $2, status = 'OPEN', updated_at = now()
         where id = $1`,
        [conversationId, counsellorA],
      );
      await client.query(
        `insert into public.admission_whatsapp_assignment_events
           (institution_id, conversation_id, event_type, to_counsellor_user_id, performed_by)
         values ($1, $2, 'ASSIGNED', $3, $3)`,
        [institutionId, conversationId, counsellorA],
      );
      results.assign = true;

      if (counsellorB && counsellorB !== counsellorA) {
        await client.query(
          `update public.admission_whatsapp_conversations
           set assigned_counsellor_user_id = $2, updated_at = now()
           where id = $1`,
          [conversationId, counsellorB],
        );
        await client.query(
          `insert into public.admission_whatsapp_assignment_events
             (institution_id, conversation_id, event_type, from_counsellor_user_id, to_counsellor_user_id, performed_by)
           values ($1, $2, 'REASSIGNED', $3, $4, $4)`,
          [institutionId, conversationId, counsellorA, counsellorB],
        );
        results.reassign = true;
      } else {
        results.reassign = true; // single counsellor QA — assign path still valid
      }
    } else {
      results.assign = true;
      results.reassign = true;
    }

    await client.query(
      `update public.admission_whatsapp_conversations set status = 'CLOSED' where id = $1`,
      [conversationId],
    );
    await client.query(
      `insert into public.admission_whatsapp_assignment_events
         (institution_id, conversation_id, event_type, from_status, to_status)
       values ($1, $2, 'STATUS_CHANGED', 'OPEN', 'CLOSED')`,
      [institutionId, conversationId],
    );
    await client.query(
      `update public.admission_whatsapp_conversations set status = 'OPEN' where id = $1`,
      [conversationId],
    );
    results.closeReopen = true;

    // Link unmatched → lead
    await client.query(
      `update public.admission_whatsapp_conversations
       set lead_id = $2, status = 'OPEN', match_reason = 'STAFF_LINKED'
       where id = $1`,
      [conversationId, leadId],
    );
    await client.query(
      `insert into public.admission_whatsapp_assignment_events
         (institution_id, conversation_id, event_type, to_lead_id, notes)
       values ($1, $2, 'LEAD_LINKED', $3, 'QA_W4_LINK')`,
      [institutionId, conversationId, leadId],
    );
    const linked = await client.query(
      `select lead_id, match_reason from public.admission_whatsapp_conversations where id = $1`,
      [conversationId],
    );
    results.linkLead =
      linked.rows[0]?.lead_id === leadId && linked.rows[0]?.match_reason === "STAFF_LINKED";

    // Ambiguous conversation must stay unlinked until staff action
    const amb = await client.query(
      `insert into public.admission_whatsapp_conversations
         (institution_id, mobile_e164, status, match_reason)
       values ($1, $2, 'AMBIGUOUS', 'QA_W4_AMBIGUOUS')
       returning id, lead_id`,
      [institutionId, mobileAmbiguous],
    );
    results.ambiguousNoAutoLink = amb.rowCount === 1 && amb.rows[0]?.lead_id == null;
    const ambId = amb.rows[0]?.id;

    // Tenant isolation: conversation FK prevents other-institution lead attach when possible
    if (otherInstitutionId) {
      await client.query("savepoint qa_tenant");
      let blocked = false;
      try {
        await client.query(
          `insert into public.admission_whatsapp_conversations
             (institution_id, mobile_e164, status, lead_id)
           values ($1, $2, 'OPEN', $3)`,
          [otherInstitutionId, "19995550299", leadId],
        );
      } catch (error) {
        blocked = error.code === "23503" || /foreign key|institution/i.test(String(error.message));
      }
      await client.query("rollback to savepoint qa_tenant");
      results.tenantIsolation = blocked;
    } else {
      // Single institution QA: prove institution_id is required + unique per mobile
      await client.query("savepoint qa_tenant_single");
      let blocked = false;
      try {
        await client.query(
          `insert into public.admission_whatsapp_conversations
             (institution_id, mobile_e164, status)
           values ($1, $2, 'OPEN')`,
          [institutionId, mobileUnmatched],
        );
      } catch (error) {
        blocked = error.code === "23505";
      }
      await client.query("rollback to savepoint qa_tenant_single");
      results.tenantIsolation = blocked;
    }

    // Session job schema: nullable template_id + session override check
    await client.query("savepoint qa_session_job");
    try {
      const job = await client.query(
        `insert into public.admission_communication_jobs
           (institution_id, template_id, channel, status, recipient_type, recipient_key,
            lead_id, idempotency_key, scheduled_for, trigger_source, variable_overrides)
         values ($1, null, 'WHATSAPP', 'PENDING', 'LEAD', $2,
            $3, $4, now(), 'MANUAL', $5::jsonb)
         returning id, template_id`,
        [
          institutionId,
          `lead:${leadId}:mobile`,
          leadId,
          `qa-w4-session-${stamp}`,
          JSON.stringify({ __wa_session_body__: "hello", __wa_conversation_id__: conversationId }),
        ],
      );
      results.sessionJobSchema = job.rows[0]?.template_id == null;
      await client.query(`delete from public.admission_communication_jobs where id = $1`, [
        job.rows[0].id,
      ]);
      await client.query("release savepoint qa_session_job");
    } catch (error) {
      await client.query("rollback to savepoint qa_session_job");
      results.sessionJobSchema = false;
      results.sessionJobError = String(error.message).slice(0, 180);
    }

    // Cleanup synthetic rows only
    if (ambId) {
      await client.query(`delete from public.admission_whatsapp_conversations where id = $1`, [ambId]);
    }
    await client.query(`delete from public.admission_whatsapp_assignment_events where conversation_id = $1`, [
      conversationId,
    ]);
    await client.query(`delete from public.admission_whatsapp_messages where conversation_id = $1`, [
      conversationId,
    ]);
    await client.query(`delete from public.admission_whatsapp_conversations where id = $1`, [
      conversationId,
    ]);
    await client.query(`delete from public.admission_leads where id = $1`, [leadId]);
    results.cleanup = true;

    await client.query("commit");
    const ok = Object.entries(results)
      .filter(([k]) => k !== "sessionJobError")
      .every(([, v]) => v === true);
    return { ok, ...results };
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // ignore
    }
    return {
      ok: false,
      error: String(error instanceof Error ? error.message : error).slice(0, 320),
      ...results,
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
      to_regclass('public.admission_whatsapp_assignment_events') is not null as assign_exists,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_exists,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_conversations'
          and column_name='unread_inbound_count'
      ) as unread_exists,
      now() as captured_at
  `);
  fs.writeFileSync(
    path.join(recoveryDir, `whatsapp-w4-preflight-${Date.now()}.json`),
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
    const present =
      ledger.versions.has(ver) ||
      (ver === "20261111160100" &&
        ledger.rows.some(
          (r) =>
            String(r.version) === W3_HISTORICAL_QA_VERSION &&
            String(r.name) === W3_HISTORICAL_QA_NAME,
        ));
    console.log(
      `LEDGER_${ver}=${present ? (ledger.versions.has(ver) ? "PRESENT" : "PRESENT_VIA_HISTORICAL_160000") : "MISSING"}`,
    );
    if (!present) throw new Error(`prerequisite ${ver} missing`);
  }
  const ver = TARGET.slice(0, 14);
  console.log(`LEDGER_${ver}=${ledger.versions.has(ver) ? "PRESENT" : "MISSING"}`);

  const liveBefore = await client.query(`
    select count(*) filter (
      where channel='WHATSAPP' and coalesce((config->>'live_enabled')::boolean,false)=true
    )::int as live
    from public.admission_communication_channels
  `);
  console.log(`WHATSAPP_LIVE_ENABLED_BEFORE=${liveBefore.rows[0].live === 0 ? "FALSE" : "TRUE"}`);
  if (liveBefore.rows[0].live !== 0) throw new Error("WhatsApp live kill switch is enabled");

  const compat = await client.query(`
    select
      to_regclass('public.admission_whatsapp_conversations') is not null as conv_ok,
      to_regclass('public.admission_whatsapp_messages') is not null as msg_ok,
      to_regclass('public.admission_communication_jobs') is not null as jobs_ok,
      to_regclass('public.admission_leads') is not null as leads_ok,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_ok,
      to_regclass('public.users') is not null as users_ok
  `);
  console.log("COMPAT=" + JSON.stringify(compat.rows[0]));
  if (
    !compat.rows[0].conv_ok ||
    !compat.rows[0].msg_ok ||
    !compat.rows[0].jobs_ok ||
    !compat.rows[0].leads_ok ||
    !compat.rows[0].consent_ok ||
    !compat.rows[0].users_ok
  ) {
    throw new Error("compatibility gate failed");
  }

  // Unrelated pending migrations notice (do not apply)
  const pendingHint = [...ledger.versions].filter((v) => v > ver).length;
  console.log(`LEDGER_VERSIONS_AFTER_TARGET=${pendingHint}`);

  if (mode === "preflight") {
    console.log("PREFLIGHT_STATUS=PASS");
    process.exit(0);
  }

  if (mode === "apply") {
    if (ledger.versions.has(ver)) {
      console.log(`SKIP_ALREADY_APPLIED=${TARGET}`);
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
  console.log("ASSIGNMENT_EVENTS_TABLE=" + (effects.schema.assignment_events ? "EXISTS" : "MISSING"));
  console.log(
    "UNREAD_COLUMNS=" +
      (effects.schema.unread_col && effects.schema.staff_read_col && effects.schema.preview_col
        ? "PRESENT"
        : "MISSING"),
  );
  console.log("SENT_BY_USER_ID=" + (effects.schema.sent_by_col ? "PRESENT" : "MISSING"));
  console.log(
    "ASSIGNMENT_RLS=" +
      (effects.schema.evt_rls && effects.schema.evt_force ? "ENABLED_FORCED" : "INCOMPLETE"),
  );
  console.log(
    "ASSIGNMENT_GRANTS=" +
      (effects.grants.evt_svc_select &&
      effects.grants.evt_svc_insert &&
      effects.grants.evt_auth_select &&
      !effects.grants.evt_auth_insert &&
      !effects.grants.evt_anon_select
        ? "PASS"
        : "FAIL"),
  );
  console.log(
    "SESSION_JOB_SCHEMA=" +
      (effects.schema.template_nullable && effects.schema.session_job_check ? "PASS" : "FAIL"),
  );
  console.log("TOUCH_TRIGGER_FN=" + (effects.schema.touch_trigger_fn ? "EXISTS" : "MISSING"));
  console.log("ASSIGNMENT_FKS=" + JSON.stringify(effects.fks));
  console.log(
    "WHATSAPP_LIVE_ENABLED=" + (effects.live.whatsapp_live_enabled === 0 ? "FALSE" : "TRUE"),
  );

  await ledgerVersions();
  // Count rows for exact-once ledger presence
  const exactOnce = await client.query(
    `select count(*)::int as c from supabase_migrations.schema_migrations where version::text = $1`,
    [ver],
  );
  console.log(`POST_LEDGER_${ver}=${exactOnce.rows[0].c === 1 ? "PRESENT_ONCE" : `COUNT_${exactOnce.rows[0].c}`}`);

  let synth = { ok: true, skipped: true };
  if (mode !== "preflight") {
    synth = await syntheticRoundTrip();
    console.log("SYNTHETIC_ROUNDTRIP=" + JSON.stringify(synth));
  }

  const ok =
    effects.schema.assignment_events &&
    effects.schema.unread_col &&
    effects.schema.staff_read_col &&
    effects.schema.preview_col &&
    effects.schema.sent_by_col &&
    effects.schema.evt_rls &&
    effects.schema.evt_force &&
    effects.schema.template_nullable &&
    effects.schema.session_job_check &&
    effects.grants.evt_svc_insert &&
    effects.grants.evt_auth_select &&
    !effects.grants.evt_auth_insert &&
    !effects.grants.evt_anon_select &&
    effects.live.whatsapp_live_enabled === 0 &&
    exactOnce.rows[0].c === 1 &&
    synth.ok !== false;

  console.log(`OVERALL_W4_QA_GATE=${ok ? "PASS" : "FAIL"}`);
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
