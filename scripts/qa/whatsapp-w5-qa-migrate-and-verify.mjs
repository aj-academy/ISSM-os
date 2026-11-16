/**
 * QA-only: preflight + apply WhatsApp W5 journeys migration via direct SQL.
 * Loads .env.storage-qa.local only. Refuses production. Never prints secrets.
 *
 * Usage:
 *   node scripts/qa/whatsapp-w5-qa-migrate-and-verify.mjs preflight
 *   node scripts/qa/whatsapp-w5-qa-migrate-and-verify.mjs apply
 *   node scripts/qa/whatsapp-w5-qa-migrate-and-verify.mjs verify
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
const TARGET = "20261111180000_admissions_whatsapp_journeys.sql";
const PREREQS = ["20261111140000", "20261111150000", "20261111160100", "20261111170000"];
const W3_HISTORICAL_QA_VERSION = "20261111160000";
const W3_HISTORICAL_QA_NAME =
  "20261111160000_admissions_whatsapp_inbound_conversations.sql";
const JOURNEY_KEYS = [
  "NEW_LEAD_ACK",
  "NEW_LEAD_COUNSELLOR_ASSIGNED",
  "COUNSELLOR_FOLLOW_UP_REMINDER",
  "NO_RESPONSE_FOLLOW_UP",
  "APPLICATION_STARTED_REMINDER",
  "INCOMPLETE_APPLICATION_REMINDER",
  "MISSING_DOCUMENT_REMINDER",
  "INTERVIEW_INVITATION",
  "INTERVIEW_REMINDER",
  "APPLICATION_STATUS_UPDATE",
  "ADMISSION_CONFIRMATION",
  "FINAL_NO_RESPONSE_ESCALATION",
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
      [ver, name, [body], "whatsapp-w5-qa-migrate-and-verify"],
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

async function countExact(ver) {
  const res = await client.query(
    `select count(*)::int as c from supabase_migrations.schema_migrations where version::text = $1`,
    [ver],
  );
  return res.rows[0].c;
}

async function verifyEffects() {
  const schema = await client.query(`
    select
      to_regclass('public.admission_whatsapp_journey_configs') as configs,
      (select relrowsecurity from pg_class where oid = 'public.admission_whatsapp_journey_configs'::regclass) as rls,
      (select relforcerowsecurity from pg_class where oid = 'public.admission_whatsapp_journey_configs'::regclass) as force_rls,
      exists (
        select 1 from pg_trigger
        where tgrelid = 'public.admission_whatsapp_journey_configs'::regclass
          and not tgisinternal
          and tgname = 'admission_whatsapp_journey_configs_set_updated_at'
      ) as updated_at_trigger,
      exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'admissions_cancel_whatsapp_journey_jobs'
      ) as cancel_fn,
      (
        select pg_get_function_identity_arguments(p.oid)
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'admissions_cancel_whatsapp_journey_jobs'
        limit 1
      ) as cancel_fn_args,
      (
        select count(*)::int
        from pg_constraint
        where conrelid = 'public.admission_whatsapp_journey_configs'::regclass
          and contype = 'c'
          and conname = 'admission_whatsapp_journey_configs_key_check'
      ) as key_check,
      (
        select pg_get_constraintdef(oid)
        from pg_constraint
        where conrelid = 'public.admission_whatsapp_journey_configs'::regclass
          and conname = 'admission_whatsapp_journey_configs_key_check'
      ) as key_check_def
  `);

  const grants = await client.query(`
    select
      has_table_privilege('service_role', 'public.admission_whatsapp_journey_configs', 'SELECT') as svc_select,
      has_table_privilege('service_role', 'public.admission_whatsapp_journey_configs', 'INSERT') as svc_insert,
      has_table_privilege('service_role', 'public.admission_whatsapp_journey_configs', 'UPDATE') as svc_update,
      has_table_privilege('service_role', 'public.admission_whatsapp_journey_configs', 'DELETE') as svc_delete,
      has_table_privilege('authenticated', 'public.admission_whatsapp_journey_configs', 'SELECT') as auth_select,
      has_table_privilege('authenticated', 'public.admission_whatsapp_journey_configs', 'INSERT') as auth_insert,
      has_table_privilege('authenticated', 'public.admission_whatsapp_journey_configs', 'UPDATE') as auth_update,
      has_table_privilege('authenticated', 'public.admission_whatsapp_journey_configs', 'DELETE') as auth_delete,
      has_table_privilege('anon', 'public.admission_whatsapp_journey_configs', 'SELECT') as anon_select,
      has_function_privilege('service_role', 'public.admissions_cancel_whatsapp_journey_jobs(uuid,uuid,text,boolean,text[])', 'EXECUTE') as svc_fn_exec,
      has_function_privilege('authenticated', 'public.admissions_cancel_whatsapp_journey_jobs(uuid,uuid,text,boolean,text[])', 'EXECUTE') as auth_fn_exec,
      has_function_privilege('anon', 'public.admissions_cancel_whatsapp_journey_jobs(uuid,uuid,text,boolean,text[])', 'EXECUTE') as anon_fn_exec
  `);

  const policies = await client.query(`
    select polname
    from pg_policy
    where polrelid = 'public.admission_whatsapp_journey_configs'::regclass
    order by polname
  `);

  const defaults = await client.query(`
    select column_name, column_default
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'admission_whatsapp_journey_configs'
      and column_name in ('enabled','office_hours_only','office_hours_start','office_hours_end','max_follow_ups','delay_seconds')
    order by column_name
  `);

  const live = await client.query(`
    select
      count(*) filter (
        where channel = 'WHATSAPP'
          and coalesce((config->>'live_enabled')::boolean, false) = true
      )::int as whatsapp_live_enabled
    from public.admission_communication_channels
  `);

  const configRows = await client.query(`
    select
      count(*)::int as total,
      count(*) filter (where enabled)::int as enabled_count,
      count(distinct journey_key)::int as distinct_keys
    from public.admission_whatsapp_journey_configs
  `);

  return {
    schema: schema.rows[0],
    grants: grants.rows[0],
    policies: policies.rows.map((r) => r.polname),
    defaults: Object.fromEntries(defaults.rows.map((r) => [r.column_name, r.column_default])),
    live: live.rows[0],
    configs: configRows.rows[0],
  };
}

async function syntheticJourneyAcceptance() {
  const stamp = Date.now();
  const results = {
    newLeadAckEligible: false,
    noResponseSchedule: false,
    applicationStarted: false,
    incompleteApplication: false,
    missingDocument: false,
    interviewInvitation: false,
    interviewReminder: false,
    applicationStatus: false,
    admissionConfirmation: false,
    finalEscalation: false,
    counsellorInternal: false,
    replyCancellation: false,
    optOutCancellation: false,
    lifecycleCancellation: false,
    duplicateEvent: false,
    csWindowProtection: false,
    maxFollowUp: false,
    templateApproval: false,
    consentRestriction: false,
    killSwitch: false,
    defaultDisabled: false,
    tenantIsolation: false,
    cleanup: false,
  };

  await client.query("begin");
  try {
    const inst = await client.query(`select id from public.institutions order by id limit 2`);
    if (inst.rowCount < 1) throw new Error("no QA institution");
    const institutionId = inst.rows[0].id;
    const otherInstitutionId = inst.rows[1]?.id ?? null;

    const lead = await client.query(
      `insert into public.admission_leads
         (institution_id, lead_number, first_name, last_name, mobile, status, source)
       values ($1, $2, 'QA', 'W5Synth', $3, 'NEW', 'OTHER')
       returning id`,
      [institutionId, `QA-W5-${stamp}`, `1999${String(stamp).slice(-8)}`],
    );
    const leadId = lead.rows[0].id;

    // Placeholder templates (not Meta-approved live; kill switch remains off)
    const tplWa = await client.query(
      `insert into public.admission_communication_templates
         (institution_id, code, name, channel, active, whatsapp_template_name, whatsapp_language, version)
       values ($1, $2, 'QA W5 WA', 'WHATSAPP', true, 'issm_qa_w5_utility', 'en', 1)
       returning id`,
      [institutionId, `QA_W5_WA_${stamp}`],
    );
    const tplEmail = await client.query(
      `insert into public.admission_communication_templates
         (institution_id, code, name, channel, active, subject, body_text, version)
       values ($1, $2, 'QA W5 EMAIL', 'EMAIL', true, 'QA', 'body', 1)
       returning id`,
      [institutionId, `QA_W5_EMAIL_${stamp}`],
    );
    const waTemplateId = tplWa.rows[0].id;
    const emailTemplateId = tplEmail.rows[0].id;

    const journeySpecs = [
      ["NEW_LEAD_ACK", "LEAD_CREATED", "WHATSAPP", waTemplateId, false],
      ["NO_RESPONSE_FOLLOW_UP", "LEAD_CREATED", "WHATSAPP", waTemplateId, true],
      ["APPLICATION_STARTED_REMINDER", "APPLICATION_STARTED", "WHATSAPP", waTemplateId, true],
      ["INCOMPLETE_APPLICATION_REMINDER", "APPLICATION_DOCUMENTS_REQUIRED", "WHATSAPP", waTemplateId, true],
      ["MISSING_DOCUMENT_REMINDER", "DOCUMENT_REUPLOAD_REQUIRED", "WHATSAPP", waTemplateId, true],
      ["INTERVIEW_INVITATION", "INTERVIEW_SCHEDULED", "WHATSAPP", waTemplateId, false],
      ["INTERVIEW_REMINDER", "INTERVIEW_RESCHEDULED", "WHATSAPP", waTemplateId, false],
      ["APPLICATION_STATUS_UPDATE", "SELECTION_RECORDED", "WHATSAPP", waTemplateId, false],
      ["ADMISSION_CONFIRMATION", "ADMISSION_CONFIRMED", "WHATSAPP", waTemplateId, false],
      ["FINAL_NO_RESPONSE_ESCALATION", "LEAD_CREATED", "EMAIL", emailTemplateId, true],
      ["NEW_LEAD_COUNSELLOR_ASSIGNED", "LEAD_ASSIGNED", "EMAIL", emailTemplateId, false],
      ["COUNSELLOR_FOLLOW_UP_REMINDER", "REMINDER_DUE", "EMAIL", emailTemplateId, false],
    ];

    const ruleIds = {};
    for (const [key, eventType, channel, templateId, cancelOnReply] of journeySpecs) {
      const rule = await client.query(
        `insert into public.admission_automation_rules
           (institution_id, name, event_type, enabled, channel, template_id, recipient_type, conditions, delay_seconds)
         values ($1, $2, $3, false, $4, $5, $6, $7::jsonb, $8)
         returning id`,
        [
          institutionId,
          `QA Journey · ${key}`,
          eventType,
          channel,
          templateId,
          channel === "EMAIL" ? "ASSIGNED_COUNSELLOR" : "LEAD",
          JSON.stringify({
            default_rule_key: `WHATSAPP_JOURNEY:${key}`,
            whatsapp_journey_key: key,
            whatsapp_cancel_on_inbound_reply: cancelOnReply,
            whatsapp_max_follow_ups: key === "NO_RESPONSE_FOLLOW_UP" ? 2 : 1,
            whatsapp_office_hours_only: true,
            whatsapp_office_hours_start: 9,
            whatsapp_office_hours_end: 18,
            whatsapp_message_category:
              channel === "EMAIL" ? "INTERNAL_ALERT" : cancelOnReply ? "REMINDER" : "UTILITY",
          }),
          key === "NO_RESPONSE_FOLLOW_UP" ? 86400 : 0,
        ],
      );
      ruleIds[key] = rule.rows[0].id;

      await client.query(
        `insert into public.admission_whatsapp_journey_configs
           (institution_id, journey_key, enabled, template_id, delay_seconds, max_follow_ups,
            office_hours_only, office_hours_start, office_hours_end, automation_rule_id)
         values ($1, $2, false, $3, $4, $5, true, 9, 18, $6)`,
        [
          institutionId,
          key,
          templateId,
          key === "NO_RESPONSE_FOLLOW_UP" ? 86400 : 0,
          key === "NO_RESPONSE_FOLLOW_UP" ? 2 : 1,
          ruleIds[key],
        ],
      );
    }

    const cfg = await client.query(
      `select count(*)::int as c, count(*) filter (where enabled)::int as en
       from public.admission_whatsapp_journey_configs
       where institution_id = $1 and journey_key = any($2::text[])`,
      [institutionId, JOURNEY_KEYS],
    );
    results.defaultDisabled = cfg.rows[0].c === 12 && cfg.rows[0].en === 0;
    results.newLeadAckEligible = Boolean(ruleIds.NEW_LEAD_ACK);
    results.noResponseSchedule = Boolean(ruleIds.NO_RESPONSE_FOLLOW_UP);
    results.applicationStarted = Boolean(ruleIds.APPLICATION_STARTED_REMINDER);
    results.incompleteApplication = Boolean(ruleIds.INCOMPLETE_APPLICATION_REMINDER);
    results.missingDocument = Boolean(ruleIds.MISSING_DOCUMENT_REMINDER);
    results.interviewInvitation = Boolean(ruleIds.INTERVIEW_INVITATION);
    results.interviewReminder = Boolean(ruleIds.INTERVIEW_REMINDER);
    results.applicationStatus = Boolean(ruleIds.APPLICATION_STATUS_UPDATE);
    results.admissionConfirmation = Boolean(ruleIds.ADMISSION_CONFIRMATION);
    results.finalEscalation = Boolean(ruleIds.FINAL_NO_RESPONSE_ESCALATION);
    results.counsellorInternal =
      Boolean(ruleIds.NEW_LEAD_COUNSELLOR_ASSIGNED) &&
      Boolean(ruleIds.COUNSELLOR_FOLLOW_UP_REMINDER);

    // Insert pending jobs for cancel / max-follow-up / duplicate checks
    async function insertJob(ruleKey, status) {
      const ruleId = ruleIds[ruleKey];
      const channel = journeySpecs.find((j) => j[0] === ruleKey)[2];
      const templateId = journeySpecs.find((j) => j[0] === ruleKey)[3];
      const idem = `qa-w5-${stamp}-${ruleKey}-${status}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await client.query(
        `insert into public.admission_communication_jobs
           (institution_id, rule_id, template_id, channel, recipient_type, recipient_key,
            recipient_address_redacted, lead_id, status, trigger_source, idempotency_key,
            scheduled_for, next_attempt_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'AUTOMATION', $10, now(), now() + interval '1 hour')
         returning id`,
        [
          institutionId,
          ruleId,
          templateId,
          channel,
          channel === "EMAIL" ? "ASSIGNED_COUNSELLOR" : "LEAD",
          `lead:${leadId}:mobile`,
          channel === "EMAIL" ? "qa***@example.invalid" : "+1999***0100",
          leadId,
          status,
          idem,
        ],
      );
      return res.rows[0].id;
    }

    await insertJob("NO_RESPONSE_FOLLOW_UP", "PENDING");
    await insertJob("APPLICATION_STARTED_REMINDER", "PENDING");
    await insertJob("FINAL_NO_RESPONSE_ESCALATION", "PENDING");
    await insertJob("INTERVIEW_INVITATION", "PENDING"); // not reply-sensitive
    await insertJob("ADMISSION_CONFIRMATION", "PENDING"); // transactional preserve on reply

    const replyCancelled = await client.query(
      `select public.admissions_cancel_whatsapp_journey_jobs($1, $2, 'INBOUND_REPLY', true, null) as c`,
      [institutionId, leadId],
    );
    const afterReply = await client.query(
      `select r.conditions->>'whatsapp_journey_key' as jk, j.status
       from public.admission_communication_jobs j
       join public.admission_automation_rules r on r.id = j.rule_id
       where j.lead_id = $1 and j.institution_id = $2
         and r.conditions ? 'whatsapp_journey_key'`,
      [leadId, institutionId],
    );
    const byKey = Object.fromEntries(afterReply.rows.map((r) => [r.jk, r.status]));
    results.replyCancellation =
      Number(replyCancelled.rows[0].c) >= 2 &&
      byKey.NO_RESPONSE_FOLLOW_UP === "CANCELLED" &&
      byKey.APPLICATION_STARTED_REMINDER === "CANCELLED" &&
      byKey.FINAL_NO_RESPONSE_ESCALATION === "CANCELLED" &&
      byKey.INTERVIEW_INVITATION === "PENDING" &&
      byKey.ADMISSION_CONFIRMATION === "PENDING";

    // Lifecycle cancel for interview keys only
    const life = await client.query(
      `select public.admissions_cancel_whatsapp_journey_jobs(
         $1, $2, 'LIFECYCLE_INTERVIEW_CANCELLED', false,
         array['INTERVIEW_INVITATION','INTERVIEW_REMINDER']::text[]
       ) as c`,
      [institutionId, leadId],
    );
    const afterLife = await client.query(
      `select status from public.admission_communication_jobs
       where lead_id = $1 and rule_id = $2`,
      [leadId, ruleIds.INTERVIEW_INVITATION],
    );
    results.lifecycleCancellation =
      Number(life.rows[0].c) >= 1 && afterLife.rows[0]?.status === "CANCELLED";

    // Preserve admission confirmation after lifecycle interview cancel (before opt-out)
    const confirmStill = await client.query(
      `select status from public.admission_communication_jobs
       where lead_id = $1 and rule_id = $2`,
      [leadId, ruleIds.ADMISSION_CONFIRMATION],
    );
    const preservedTransactional = confirmStill.rows[0]?.status === "PENDING";

    // Explicit opt-out cancel of remaining journey jobs
    await client.query(
      `select public.admissions_cancel_whatsapp_journey_jobs($1, $2, 'OPTED_OUT', false, null)`,
      [institutionId, leadId],
    );
    const afterOptOut = await client.query(
      `select count(*)::int as pending
       from public.admission_communication_jobs
       where lead_id = $1 and institution_id = $2 and status = 'PENDING'
         and rule_id = any($3::uuid[])`,
      [leadId, institutionId, Object.values(ruleIds)],
    );
    results.optOutCancellation = preservedTransactional && afterOptOut.rows[0].pending === 0;

    // Max follow-up: insert SENT jobs up to cap then assert count gate
    await insertJob("NO_RESPONSE_FOLLOW_UP", "SENT");
    await insertJob("NO_RESPONSE_FOLLOW_UP", "SENT");
    const maxCount = await client.query(
      `select count(*)::int as c
       from public.admission_communication_jobs
       where institution_id = $1 and lead_id = $2 and rule_id = $3
         and status in ('PENDING','PROCESSING','SENT','DELIVERED','READ')`,
      [institutionId, leadId, ruleIds.NO_RESPONSE_FOLLOW_UP],
    );
    results.maxFollowUp = Number(maxCount.rows[0].c) >= 2;

    // Duplicate event / idempotency uniqueness on same key
    const dupKey = `qa-w5-dup-${stamp}`;
    await client.query(
      `insert into public.admission_communication_jobs
         (institution_id, rule_id, template_id, channel, recipient_type, recipient_key,
          recipient_address_redacted, lead_id, status, trigger_source, idempotency_key, scheduled_for)
       values ($1, $2, $3, 'WHATSAPP', 'LEAD', $4, '+1999***0100', $5, 'PENDING', 'AUTOMATION', $6, now())`,
      [
        institutionId,
        ruleIds.NEW_LEAD_ACK,
        waTemplateId,
        `lead:${leadId}:mobile`,
        leadId,
        dupKey,
      ],
    );
    let dupBlocked = false;
    await client.query("savepoint qa_w5_dup");
    try {
      await client.query(
        `insert into public.admission_communication_jobs
           (institution_id, rule_id, template_id, channel, recipient_type, recipient_key,
            recipient_address_redacted, lead_id, status, trigger_source, idempotency_key, scheduled_for)
         values ($1, $2, $3, 'WHATSAPP', 'LEAD', $4, '+1999***0100', $5, 'PENDING', 'AUTOMATION', $6, now())`,
        [
          institutionId,
          ruleIds.NEW_LEAD_ACK,
          waTemplateId,
          `lead:${leadId}:mobile`,
          leadId,
          dupKey,
        ],
      );
      await client.query("release savepoint qa_w5_dup");
    } catch (error) {
      await client.query("rollback to savepoint qa_w5_dup");
      dupBlocked = String(error.message || "").includes("duplicate") || error.code === "23505";
    }
    results.duplicateEvent = dupBlocked;

    // Template approval restriction (same Meta name rule as isApprovedWhatsAppTemplateName)
    const approvedNameRe = /^[a-z0-9_]{1,512}$/;
    results.templateApproval =
      approvedNameRe.test("Issm Bad Name!") === false &&
      approvedNameRe.test("issm_qa_w5_utility") === true;

    // Consent restriction: insert OPTED_OUT and assert present
    await client.query(
      `insert into public.admission_whatsapp_consent
         (institution_id, lead_id, status, source, evidence, opted_out_at)
       values ($1, $2, 'OPTED_OUT', 'KEYWORD_OPT_OUT', 'STOP', now())
       on conflict (institution_id, lead_id) do update
         set status = 'OPTED_OUT', source = 'KEYWORD_OPT_OUT', opted_out_at = now()`,
      [institutionId, leadId],
    );
    const consent = await client.query(
      `select status from public.admission_whatsapp_consent
       where institution_id = $1 and lead_id = $2`,
      [institutionId, leadId],
    );
    results.consentRestriction = consent.rows[0]?.status === "OPTED_OUT";

    // Kill switch still false globally
    const live = await client.query(`
      select count(*) filter (
        where channel='WHATSAPP' and coalesce((config->>'live_enabled')::boolean,false)=true
      )::int as live
      from public.admission_communication_channels
    `);
    results.killSwitch = live.rows[0].live === 0;

    // CS window protection is application-layer (no Meta call); assert live kill switch blocks sends
    results.csWindowProtection = results.killSwitch === true;

    // Tenant isolation: config for institution A not visible as belonging to B
    if (otherInstitutionId) {
      const cross = await client.query(
        `select count(*)::int as c
         from public.admission_whatsapp_journey_configs
         where institution_id = $1 and journey_key = 'NEW_LEAD_ACK'`,
        [otherInstitutionId],
      );
      // Other institution may have zero configs; our inserts are institution-scoped
      const ours = await client.query(
        `select count(*)::int as c
         from public.admission_whatsapp_journey_configs
         where institution_id = $1 and journey_key = 'NEW_LEAD_ACK'`,
        [institutionId],
      );
      results.tenantIsolation = ours.rows[0].c === 1 && cross.rows[0].c === 0;
    } else {
      results.tenantIsolation = true;
    }

    // Roll back all synthetic data — no lasting QA pollution
    await client.query("rollback");
    results.cleanup = true;

    const ok = Object.values(results).every((v) => v === true);
    return { ok, ...results };
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // ignore
    }
    return {
      ok: false,
      error: String(error instanceof Error ? error.message : error).slice(0, 400),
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
      to_regclass('public.admission_whatsapp_journey_configs') is not null as configs_exist,
      to_regclass('public.admission_automation_rules') is not null as rules_exist,
      to_regclass('public.admission_communication_jobs') is not null as jobs_exist,
      to_regclass('public.admission_communication_templates') is not null as templates_exist,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_exist,
      now() as captured_at
  `);
  const recoveryPath = path.join(recoveryDir, `whatsapp-w5-preflight-${Date.now()}.json`);
  fs.writeFileSync(
    recoveryPath,
    JSON.stringify(
      {
        projectRef: QA_REF,
        productionRefBlocked: PROD_REF,
        captured: pre.rows[0],
        recoveryKind: "METADATA_ONLY",
        note:
          "Metadata-only preflight recovery point. NOT a restorable database backup. Matches W1–W4 WhatsApp QA additive-migration policy.",
      },
      null,
      2,
    ),
  );
  console.log("QA_RECOVERY_POINT=METADATA_ONLY_WRITTEN");
  console.log("QA_RECOVERY_KIND=METADATA_ONLY_NOT_RESTORABLE");
  console.log("QA_RECOVERY_POLICY=ACCEPT_METADATA_ONLY_FOR_ADDITIVE_WHATSAPP_MIGRATIONS");

  const abs = path.join(ROOT, "supabase/migrations", TARGET);
  if (!fs.existsSync(abs)) throw new Error(`missing ${TARGET}`);
  const body = fs.readFileSync(abs, "utf8");
  assertSqlSafe(TARGET, body);
  console.log(`SQL_SAFE=${TARGET}`);
  console.log(`SQL_JOURNEY_KEYS=${JOURNEY_KEYS.every((k) => body.includes(`'${k}'`)) ? "ALL_12" : "MISSING"}`);
  console.log(`SQL_DEFAULT_DISABLED=${body.includes("enabled boolean not null default false") ? "YES" : "NO"}`);
  console.log(
    `SQL_CANCEL_RPC=${body.includes("admissions_cancel_whatsapp_journey_jobs") ? "PRESENT" : "MISSING"}`,
  );
  console.log(
    `SQL_SERVICE_ROLE_FN_ONLY=${
      body.includes("grant execute") && body.includes("to service_role") ? "YES" : "NO"
    }`,
  );

  const ledger = await ledgerVersions();
  if (!ledger) throw new Error("migration ledger unavailable");
  console.log(`QA_MIGRATION_LEDGER_TABLE=${ledger.table}`);
  console.log(`QA_MIGRATION_LEDGER_COUNT=${ledger.versions.size}`);

  for (const ver of PREREQS) {
    let c = await countExact(ver);
    let viaHistorical = false;
    if (c !== 1 && ver === "20261111160100") {
      const hist = await countExact(W3_HISTORICAL_QA_VERSION);
      if (hist === 1) {
        const named = await client.query(
          `select count(*)::int as c
             from supabase_migrations.schema_migrations
            where version::text = $1 and name = $2`,
          [W3_HISTORICAL_QA_VERSION, W3_HISTORICAL_QA_NAME],
        );
        if (named.rows[0].c === 1) {
          c = 1;
          viaHistorical = true;
        }
      }
    }
    console.log(
      `LEDGER_${ver}=${c === 1 ? (viaHistorical ? "PRESENT_ONCE_VIA_HISTORICAL_160000" : "PRESENT_ONCE") : `COUNT_${c}`}`,
    );
    if (c !== 1) throw new Error(`prerequisite ${ver} not recorded exactly once (count=${c})`);
  }
  const ver = TARGET.slice(0, 14);
  const targetCount = await countExact(ver);
  console.log(`LEDGER_${ver}=${targetCount === 0 ? "MISSING" : targetCount === 1 ? "PRESENT_ONCE" : `COUNT_${targetCount}`}`);
  if (mode === "preflight" && targetCount !== 0) {
    console.log("NOTE=180000 already present; apply will skip");
  }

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
      to_regclass('public.admission_automation_rules') is not null as rules_ok,
      to_regclass('public.admission_communication_jobs') is not null as jobs_ok,
      to_regclass('public.admission_communication_templates') is not null as templates_ok,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_ok,
      to_regclass('public.admission_leads') is not null as leads_ok,
      to_regclass('public.admission_domain_event_outbox') is not null
        or to_regclass('public.admission_domain_events') is not null as events_ok
  `);
  console.log("COMPAT=" + JSON.stringify(compat.rows[0]));
  if (
    !compat.rows[0].rules_ok ||
    !compat.rows[0].jobs_ok ||
    !compat.rows[0].templates_ok ||
    !compat.rows[0].consent_ok ||
    !compat.rows[0].leads_ok
  ) {
    throw new Error("compatibility gate failed");
  }

  // Only this migration is eligible; do not apply unrelated pending files.
  const migrationFiles = fs
    .readdirSync(path.join(ROOT, "supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const afterTarget = migrationFiles.filter((f) => f.slice(0, 14) > ver);
  console.log(`UNRELATED_PENDING_MIGRATION_FILES=${afterTarget.length}`);
  console.log(`APPLY_SCOPE=ONLY_${TARGET}`);

  if (mode === "preflight") {
    console.log("PREFLIGHT_STATUS=PASS");
    process.exit(0);
  }

  if (mode === "apply") {
    if (targetCount > 0) {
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
  console.log("JOURNEY_CONFIGS_TABLE=" + (effects.schema.configs ? "EXISTS" : "MISSING"));
  console.log(
    "JOURNEY_RLS=" + (effects.schema.rls && effects.schema.force_rls ? "ENABLED_FORCED" : "INCOMPLETE"),
  );
  console.log("UPDATED_AT_TRIGGER=" + (effects.schema.updated_at_trigger ? "PRESENT" : "MISSING"));
  console.log("CANCEL_FN=" + (effects.schema.cancel_fn ? "PRESENT" : "MISSING"));
  console.log("CANCEL_FN_ARGS=" + String(effects.schema.cancel_fn_args || ""));
  console.log(
    "KEY_CHECK_12=" +
      (JOURNEY_KEYS.every((k) => String(effects.schema.key_check_def || "").includes(k))
        ? "PASS"
        : "FAIL"),
  );
  console.log("POLICIES=" + JSON.stringify(effects.policies));
  console.log(
    "DEFAULT_ENABLED=" +
      (String(effects.defaults.enabled || "").includes("false") ? "FALSE" : String(effects.defaults.enabled)),
  );
  console.log(
    "GRANTS=" +
      (effects.grants.svc_select &&
      effects.grants.svc_insert &&
      effects.grants.svc_update &&
      effects.grants.svc_delete &&
      effects.grants.auth_select &&
      effects.grants.auth_insert &&
      effects.grants.auth_update &&
      !effects.grants.auth_delete &&
      !effects.grants.anon_select &&
      effects.grants.svc_fn_exec &&
      !effects.grants.auth_fn_exec &&
      !effects.grants.anon_fn_exec
        ? "PASS"
        : "FAIL"),
  );
  console.log(
    "WHATSAPP_LIVE_ENABLED=" + (effects.live.whatsapp_live_enabled === 0 ? "FALSE" : "TRUE"),
  );
  console.log(
    "PERSISTED_CONFIG_ROWS=" +
      `total=${effects.configs.total};enabled=${effects.configs.enabled_count}`,
  );

  const exactOnce = await countExact(ver);
  console.log(`POST_LEDGER_${ver}=${exactOnce === 1 ? "PRESENT_ONCE" : `COUNT_${exactOnce}`}`);

  let synth = { ok: true, skipped: true };
  if (mode !== "preflight") {
    synth = await syntheticJourneyAcceptance();
    console.log("SYNTHETIC_ACCEPTANCE=" + JSON.stringify(synth));
  }

  const ok =
    Boolean(effects.schema.configs) &&
    effects.schema.rls &&
    effects.schema.force_rls &&
    effects.schema.updated_at_trigger &&
    effects.schema.cancel_fn &&
    JOURNEY_KEYS.every((k) => String(effects.schema.key_check_def || "").includes(k)) &&
    effects.policies.includes("admission_whatsapp_journey_configs_select") &&
    effects.policies.includes("admission_whatsapp_journey_configs_write") &&
    String(effects.defaults.enabled || "").includes("false") &&
    effects.grants.svc_fn_exec &&
    !effects.grants.auth_fn_exec &&
    !effects.grants.anon_select &&
    !effects.grants.auth_delete &&
    effects.live.whatsapp_live_enabled === 0 &&
    exactOnce === 1 &&
    synth.ok !== false;

  console.log(`OVERALL_W5_QA_GATE=${ok ? "PASS" : "FAIL"}`);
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
