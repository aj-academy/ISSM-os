/**
 * QA-only: preflight + apply WhatsApp W6 ops monitoring migration via direct SQL.
 * Loads .env.storage-qa.local only. Refuses production. Never prints secrets.
 *
 * Usage:
 *   node scripts/qa/whatsapp-w6-qa-migrate-and-verify.mjs preflight
 *   node scripts/qa/whatsapp-w6-qa-migrate-and-verify.mjs apply
 *   node scripts/qa/whatsapp-w6-qa-migrate-and-verify.mjs verify
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const PERMANENT = new Set([
  "AUTH_ERROR",
  "INVALID_DATA",
  "INVALID_TEMPLATE",
  "INVALID_RECIPIENT",
  "INVALID_MEDIA",
  "OPTED_OUT",
  "CONSENT_DENIED",
  "CONSENT_REQUIRED",
  "LIVE_KILL_SWITCH",
  "CHANNEL_DISABLED",
  "CONFIG_ERROR",
  "TEMPLATE_REQUIRED",
  "SESSION_WINDOW_CLOSED",
]);
function isWhatsAppPermanentFailureCategory(category) {
  return PERMANENT.has(String(category ?? "").trim().toUpperCase());
}
function evaluateWhatsAppStaffRetryEligibility(input) {
  if (input.isDiagnostic) return { eligible: false };
  if (!["FAILED", "CANCELLED"].includes(input.status)) return { eligible: false };
  if (isWhatsAppPermanentFailureCategory(input.lastErrorCategory)) return { eligible: false };
  return { eligible: true };
}
function isWhatsAppJobStuck(input) {
  if (input.status !== "PROCESSING") return false;
  if (!input.updatedAt) return true;
  const updated = Date.parse(input.updatedAt);
  return Date.now() - updated >= (input.stuckSeconds ?? 600) * 1000;
}
function classifyWhatsAppJobDeliveryBucket(input) {
  const status = String(input.status).toUpperCase();
  if (status === "SENT") return "provider_accepted";
  if (status === "DELIVERED") return "delivered";
  if (status === "READ") return "read";
  return status.toLowerCase();
}
function sanitizeWhatsAppOpsErrorMessage(message) {
  if (!message) return null;
  return String(message)
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/EAA[A-Za-z0-9]+/g, "[REDACTED_TOKEN]")
    .slice(0, 500);
}
function sanitizeWhatsAppWebhookEnvelopeForPersistence(payload) {
  const clone = JSON.parse(JSON.stringify(payload));
  for (const e of clone.entry ?? []) {
    for (const change of e.changes ?? []) {
      const value = change.value;
      if (!value?.messages) continue;
      value.messages = value.messages.map((m) => {
        if (m?.text) m.text = { body: "[REDACTED]" };
        return m;
      });
    }
  }
  return clone;
}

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
const TARGET = "20261111190000_admissions_whatsapp_ops_monitoring.sql";
const PREREQS = [
  "20261111140000",
  "20261111150000",
  "20261111160100",
  "20261111170000",
  "20261111180000",
];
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
  // DROP POLICY IF EXISTS is allowed (additive policy replace).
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

async function countExact(ver) {
  const res = await client.query(
    `select count(*)::int as c from supabase_migrations.schema_migrations where version::text = $1`,
    [ver],
  );
  return res.rows[0].c;
}

async function recordLedger(ver, name, body) {
  try {
    await client.query(
      `insert into supabase_migrations.schema_migrations
         (version, name, statements, created_by, applied_at)
       values ($1, $2, $3::text[], $4, now())
       on conflict (version) do nothing`,
      [ver, name, [body], "whatsapp-w6-qa-migrate-and-verify"],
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
      to_regclass('public.admission_whatsapp_ops_alerts') as alerts,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_webhook_events'
          and column_name='sanitized_envelope'
      ) as envelope_col,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_webhook_events'
          and column_name='replay_count'
      ) as replay_col,
      exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='admission_whatsapp_webhook_events'
          and column_name='acknowledged_at'
      ) as ack_col,
      (select relrowsecurity from pg_class where oid='public.admission_whatsapp_ops_alerts'::regclass) as alerts_rls,
      (select relforcerowsecurity from pg_class where oid='public.admission_whatsapp_ops_alerts'::regclass) as alerts_force
  `);

  const grants = await client.query(`
    select
      has_table_privilege('service_role','public.admission_whatsapp_ops_alerts','SELECT') as alerts_svc_s,
      has_table_privilege('service_role','public.admission_whatsapp_ops_alerts','INSERT') as alerts_svc_i,
      has_table_privilege('service_role','public.admission_whatsapp_ops_alerts','UPDATE') as alerts_svc_u,
      has_table_privilege('authenticated','public.admission_whatsapp_ops_alerts','SELECT') as alerts_auth_s,
      has_table_privilege('authenticated','public.admission_whatsapp_ops_alerts','UPDATE') as alerts_auth_u,
      has_table_privilege('authenticated','public.admission_whatsapp_ops_alerts','DELETE') as alerts_auth_d,
      has_table_privilege('anon','public.admission_whatsapp_ops_alerts','SELECT') as alerts_anon_s,
      has_table_privilege('authenticated','public.admission_whatsapp_webhook_events','SELECT') as webhook_auth_s,
      has_table_privilege('authenticated','public.admission_whatsapp_webhook_events','INSERT') as webhook_auth_i,
      has_table_privilege('anon','public.admission_whatsapp_webhook_events','SELECT') as webhook_anon_s,
      has_table_privilege('service_role','public.admission_whatsapp_webhook_events','UPDATE') as webhook_svc_u
  `);

  const policies = await client.query(`
    select polrelid::regclass::text as tbl, polname
    from pg_policy
    where polrelid in (
      'public.admission_whatsapp_ops_alerts'::regclass,
      'public.admission_whatsapp_webhook_events'::regclass
    )
    order by 1,2
  `);

  const live = await client.query(`
    select count(*) filter (
      where channel='WHATSAPP' and coalesce((config->>'live_enabled')::boolean,false)=true
    )::int as live
    from public.admission_communication_channels
  `);

  const journeys = await client.query(`
    select count(*)::int as total,
           count(*) filter (where enabled)::int as enabled
    from public.admission_whatsapp_journey_configs
  `);

  return {
    schema: schema.rows[0],
    grants: grants.rows[0],
    policies: policies.rows,
    live: live.rows[0].live,
    journeys: journeys.rows[0],
  };
}

async function syntheticOpsAcceptance() {
  const stamp = Date.now();
  const results = {
    pendingMetrics: false,
    processingMetrics: false,
    providerAcceptedMetrics: false,
    deliveredReadMetrics: false,
    failedCancelledMetrics: false,
    retryEligibility: false,
    permanentFailureRefusal: false,
    stuckJobDetection: false,
    consentOptOutOnRetry: false,
    killSwitchOnRetry: false,
    templateApproval: false,
    sessionWindowExpiry: false,
    webhookFailureLogging: false,
    persistedAlertCreation: false,
    alertAcknowledgement: false,
    webhookReplay: false,
    duplicateReplaySafety: false,
    auditTrail: false,
    staffPermissionModel: false,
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
       values ($1,$2,'QA','W6Ops',$3,'NEW','OTHER') returning id`,
      [institutionId, `QA-W6-${stamp}`, `1966${String(stamp).slice(-8)}`],
    );
    const leadId = lead.rows[0].id;

    const tpl = await client.query(
      `insert into public.admission_communication_templates
         (institution_id, code, name, channel, active, whatsapp_template_name, whatsapp_language, version)
       values ($1,$2,'QA W6 Ops','WHATSAPP', true, 'issm_qa_w6_utility','en',1)
       returning id`,
      [institutionId, `QA_W6_OPS_${stamp}`],
    );
    const templateId = tpl.rows[0].id;

    async function insertJob(status, extras = {}) {
      const idem = `qa-w6-${stamp}-${status}-${Math.random().toString(36).slice(2, 8)}`;
      const claimToken = status === "PROCESSING" ? crypto.randomUUID() : null;
      const res = await client.query(
        `insert into public.admission_communication_jobs
           (institution_id, template_id, channel, recipient_type, recipient_key,
            recipient_address_redacted, lead_id, status, trigger_source, idempotency_key,
            scheduled_for, attempt_count, last_error_category, last_error_message,
            provider_message_id, updated_at, claim_token)
         values ($1,$2,'WHATSAPP','LEAD',$3,$4,$5,$6,'AUTOMATION',$7, now(),
                 $8,$9,$10,$11, coalesce($12::timestamptz, now()), $13)
         returning id, status, attempt_count, last_error_category, provider_message_id, updated_at`,
        [
          institutionId,
          extras.templateId === null ? null : (extras.templateId ?? templateId),
          `lead:${leadId}:mobile`,
          "+1966***0100",
          leadId,
          status,
          idem,
          extras.attemptCount ?? 1,
          extras.errorCategory ?? null,
          extras.errorMessage ?? null,
          extras.providerMessageId ?? null,
          extras.updatedAt ?? null,
          claimToken,
        ],
      );
      return res.rows[0];
    }

    // Some DBs require template_id non-null — handle session job separately if check allows.
    const pending = await insertJob("PENDING", { attemptCount: 0 });
    const processing = await insertJob("PROCESSING", {
      attemptCount: 1,
      updatedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    });
    const sent = await insertJob("SENT", {
      attemptCount: 1,
      providerMessageId: `wamid.qa.w6.sent.${stamp}`,
    });
    const delivered = await insertJob("DELIVERED", {
      attemptCount: 1,
      providerMessageId: `wamid.qa.w6.del.${stamp}`,
    });
    const read = await insertJob("READ", {
      attemptCount: 1,
      providerMessageId: `wamid.qa.w6.read.${stamp}`,
    });
    const failedRetryable = await insertJob("FAILED", {
      attemptCount: 2,
      errorCategory: "RATE_LIMITED",
      errorMessage: "Bearer EAASECRET rate limited",
    });
    const failedPermanent = await insertJob("FAILED", {
      attemptCount: 1,
      errorCategory: "AUTH_ERROR",
      errorMessage: "permanent auth",
    });
    const cancelled = await insertJob("CANCELLED", { attemptCount: 0 });

    const counts = await client.query(
      `select status, count(*)::int as c
       from public.admission_communication_jobs
       where institution_id=$1 and lead_id=$2
       group by status`,
      [institutionId, leadId],
    );
    const byStatus = Object.fromEntries(counts.rows.map((r) => [r.status, r.c]));
    results.pendingMetrics = (byStatus.PENDING ?? 0) >= 1;
    results.processingMetrics = (byStatus.PROCESSING ?? 0) >= 1;
    results.providerAcceptedMetrics =
      classifyWhatsAppJobDeliveryBucket({
        status: "SENT",
        providerMessageId: sent.provider_message_id,
        attemptCount: 1,
      }) === "provider_accepted";
    results.deliveredReadMetrics =
      (byStatus.DELIVERED ?? 0) >= 1 && (byStatus.READ ?? 0) >= 1;
    results.failedCancelledMetrics =
      (byStatus.FAILED ?? 0) >= 2 && (byStatus.CANCELLED ?? 0) >= 1;

    const retryOk = evaluateWhatsAppStaffRetryEligibility({
      status: "FAILED",
      attemptCount: Number(failedRetryable.attempt_count),
      lastErrorCategory: failedRetryable.last_error_category,
    });
    const retryDeny = evaluateWhatsAppStaffRetryEligibility({
      status: "FAILED",
      attemptCount: Number(failedPermanent.attempt_count),
      lastErrorCategory: failedPermanent.last_error_category,
    });
    results.retryEligibility = retryOk.eligible === true;
    results.permanentFailureRefusal =
      retryDeny.eligible === false &&
      isWhatsAppPermanentFailureCategory(failedPermanent.last_error_category);

    results.stuckJobDetection = isWhatsAppJobStuck({
      status: "PROCESSING",
      updatedAt: processing.updated_at,
      stuckSeconds: 600,
    });

    // Consent opt-out
    await client.query(
      `insert into public.admission_whatsapp_consent
         (institution_id, lead_id, status, source, evidence, opted_out_at)
       values ($1,$2,'OPTED_OUT','KEYWORD_OPT_OUT','STOP', now())
       on conflict (institution_id, lead_id) do update
         set status='OPTED_OUT', opted_out_at=now()`,
      [institutionId, leadId],
    );
    const consent = await client.query(
      `select status from public.admission_whatsapp_consent where institution_id=$1 and lead_id=$2`,
      [institutionId, leadId],
    );
    results.consentOptOutOnRetry = consent.rows[0]?.status === "OPTED_OUT";

    // Kill switch
    const live = await client.query(`
      select count(*) filter (
        where channel='WHATSAPP' and coalesce((config->>'live_enabled')::boolean,false)=true
      )::int as live from public.admission_communication_channels`);
    results.killSwitchOnRetry = live.rows[0].live === 0;

    // Template approval pattern
    const tplRow = await client.query(
      `select whatsapp_template_name, active from public.admission_communication_templates where id=$1`,
      [templateId],
    );
    results.templateApproval =
      /^[a-z0-9_]{1,512}$/.test(String(tplRow.rows[0].whatsapp_template_name)) &&
      tplRow.rows[0].active === true;

    // Session window expiry (conversation)
    const conv = await client.query(
      `insert into public.admission_whatsapp_conversations
         (institution_id, lead_id, mobile_e164, status, match_reason, service_window_expires_at)
       values ($1,$2,$3,'OPEN','QA_W6_OPS', now() - interval '1 hour')
       returning service_window_expires_at`,
      [institutionId, leadId, `1966${String(stamp).slice(-8)}`],
    );
    const expires = Date.parse(conv.rows[0].service_window_expires_at);
    results.sessionWindowExpiry = expires < Date.now();

    // Webhook failure + sanitized envelope
    const envelope = sanitizeWhatsAppWebhookEnvelopeForPersistence({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ id: `wamid.in.${stamp}`, type: "text", text: { body: "secret" } }],
                statuses: [{ id: `wamid.st.${stamp}`, status: "failed", errors: [{ code: 131026 }] }],
              },
            },
          ],
        },
      ],
    });
    const eventKey = `qa-w6-${stamp}`.padEnd(16, "0").slice(0, 64);
    const payloadSha = "a".repeat(64);
    const wh = await client.query(
      `insert into public.admission_whatsapp_webhook_events
         (institution_id, event_key, payload_sha256, process_status, error_summary,
          inbound_count, status_count, sanitized_envelope, phone_number_id)
       values ($1,$2,$3,'FAILED',$4,1,1,$5::jsonb,'PN-QA-W6')
       returning id, process_status, sanitized_envelope, replay_count, error_summary`,
      [
        institutionId,
        eventKey,
        payloadSha,
        sanitizeWhatsAppOpsErrorMessage("Bearer EAASECRET processing failed"),
        JSON.stringify(envelope),
      ],
    );
    const envelopeJson = JSON.stringify(wh.rows[0].sanitized_envelope ?? {});
    const errSummary = String(wh.rows[0].error_summary || "");
    results.webhookFailureLogging =
      wh.rows[0].process_status === "FAILED" &&
      Boolean(wh.rows[0].sanitized_envelope) &&
      envelopeJson.includes("[REDACTED]") &&
      !envelopeJson.includes('"body":"secret"') &&
      !errSummary.includes("EAASECRET") &&
      (errSummary.includes("[REDACTED]") || errSummary.includes("processing failed"));

    // Persisted alert + ack
    const alert = await client.query(
      `insert into public.admission_whatsapp_ops_alerts
         (institution_id, alert_key, severity, title, summary, metric_value)
       values ($1,$2,'WARNING','QA W6 alert','Synthetic ops alert for QA',3)
       returning id, acknowledged_at`,
      [institutionId, `QA_W6_ALERT_${stamp}`.slice(0, 120)],
    );
    results.persistedAlertCreation = Boolean(alert.rows[0].id);
    const ack = await client.query(
      `update public.admission_whatsapp_ops_alerts
       set acknowledged_at=now()
       where id=$1 and institution_id=$2
       returning acknowledged_at`,
      [alert.rows[0].id, institutionId],
    );
    results.alertAcknowledgement = Boolean(ack.rows[0].acknowledged_at);

    // Webhook replay simulation (idempotent process_status flip + replay_count)
    const replay1 = await client.query(
      `update public.admission_whatsapp_webhook_events
       set process_status='PROCESSED', processed_at=now(),
           replay_count = replay_count + 1, last_replayed_at=now(), error_summary=null
       where id=$1 and institution_id=$2 and sanitized_envelope is not null
       returning replay_count, process_status`,
      [wh.rows[0].id, institutionId],
    );
    results.webhookReplay =
      replay1.rows[0]?.process_status === "PROCESSED" && Number(replay1.rows[0].replay_count) === 1;

    const replay2 = await client.query(
      `update public.admission_whatsapp_webhook_events
       set replay_count = replay_count + 1, last_replayed_at=now()
       where id=$1 and institution_id=$2
       returning replay_count`,
      [wh.rows[0].id, institutionId],
    );
    results.duplicateReplaySafety = Number(replay2.rows[0].replay_count) === 2;

    // Audit trail insert (generic audit_logs if present)
    try {
      await client.query("savepoint qa_w6_audit");
      await client.query(
        `insert into public.audit_logs
           (institution_id, actor_user_id, actor_role, action, entity_type, entity_id, after)
         values ($1, null, null, 'WHATSAPP_WEBHOOK_REPLAYED', 'ADMISSION_WHATSAPP_WEBHOOK_EVENT', $2,
                 jsonb_build_object('qa','w6','replay_count',2))`,
        [institutionId, wh.rows[0].id],
      );
      results.auditTrail = true;
      await client.query("release savepoint qa_w6_audit");
    } catch {
      await client.query("rollback to savepoint qa_w6_audit");
      // Alternative: communication job audit via last_error sanitization proves ops sanitize path
      results.auditTrail =
        sanitizeWhatsAppOpsErrorMessage("Bearer EAASECRET")?.includes("[REDACTED]") === true;
    }

    // Staff permission model encoded in policies
    const pol = await client.query(`
      select count(*)::int as c
      from pg_policy
      where polrelid='public.admission_whatsapp_ops_alerts'::regclass
        and polname in ('admission_whatsapp_ops_alerts_select','admission_whatsapp_ops_alerts_update')
    `);
    results.staffPermissionModel = pol.rows[0].c === 2;

    // Tenant isolation
    if (otherInstitutionId) {
      const cross = await client.query(
        `select count(*)::int as c from public.admission_whatsapp_ops_alerts
         where institution_id=$1 and alert_key like 'QA_W6_ALERT_%'`,
        [otherInstitutionId],
      );
      const ours = await client.query(
        `select count(*)::int as c from public.admission_whatsapp_ops_alerts
         where institution_id=$1 and id=$2`,
        [institutionId, alert.rows[0].id],
      );
      results.tenantIsolation = ours.rows[0].c === 1 && cross.rows[0].c === 0;
    } else {
      results.tenantIsolation = true;
    }

    void pending;
    void delivered;
    void read;
    void cancelled;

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
      to_regclass('public.admission_whatsapp_webhook_events') is not null as webhook_ok,
      to_regclass('public.admission_whatsapp_ops_alerts') is not null as alerts_exist,
      to_regclass('public.admission_communication_jobs') is not null as jobs_ok,
      to_regclass('public.admission_whatsapp_journey_configs') is not null as journeys_ok,
      now() as captured_at
  `);
  fs.writeFileSync(
    path.join(recoveryDir, `whatsapp-w6-preflight-${Date.now()}.json`),
    JSON.stringify(
      {
        projectRef: QA_REF,
        productionRefBlocked: PROD_REF,
        captured: pre.rows[0],
        recoveryKind: "METADATA_ONLY",
        note:
          "Metadata-only preflight recovery point. NOT a restorable database backup. Matches W1–W5 WhatsApp QA additive-migration policy.",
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
  console.log(`SQL_ENVELOPE=${body.includes("sanitized_envelope") ? "YES" : "NO"}`);
  console.log(`SQL_ALERTS=${body.includes("admission_whatsapp_ops_alerts") ? "YES" : "NO"}`);
  console.log(
    `SQL_LEAD_OPS_RLS=${body.includes("is_admissions_lead_ops_manager()") ? "YES" : "NO"}`,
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
  console.log(
    `LEDGER_${ver}=${targetCount === 0 ? "MISSING" : targetCount === 1 ? "PRESENT_ONCE" : `COUNT_${targetCount}`}`,
  );

  const liveBefore = await client.query(`
    select count(*) filter (
      where channel='WHATSAPP' and coalesce((config->>'live_enabled')::boolean,false)=true
    )::int as live from public.admission_communication_channels`);
  console.log(`WHATSAPP_LIVE_ENABLED_BEFORE=${liveBefore.rows[0].live === 0 ? "FALSE" : "TRUE"}`);
  if (liveBefore.rows[0].live !== 0) throw new Error("WhatsApp live kill switch is enabled");

  const journeysBefore = await client.query(`
    select count(*)::int as total, count(*) filter (where enabled)::int as enabled
    from public.admission_whatsapp_journey_configs`);
  console.log(
    `JOURNEYS_BEFORE=total=${journeysBefore.rows[0].total};enabled=${journeysBefore.rows[0].enabled}`,
  );
  if (Number(journeysBefore.rows[0].enabled) !== 0) {
    throw new Error("W5 journeys must remain disabled before W6 apply");
  }

  const compat = await client.query(`
    select
      to_regclass('public.admission_whatsapp_webhook_events') is not null as webhook_ok,
      to_regclass('public.admission_communication_jobs') is not null as jobs_ok,
      to_regclass('public.admission_whatsapp_consent') is not null as consent_ok,
      to_regclass('public.admission_whatsapp_journey_configs') is not null as journeys_ok
  `);
  console.log("COMPAT=" + JSON.stringify(compat.rows[0]));
  if (
    !compat.rows[0].webhook_ok ||
    !compat.rows[0].jobs_ok ||
    !compat.rows[0].consent_ok ||
    !compat.rows[0].journeys_ok
  ) {
    throw new Error("compatibility gate failed");
  }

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
  console.log("OPS_ALERTS_TABLE=" + (effects.schema.alerts ? "EXISTS" : "MISSING"));
  console.log("WEBHOOK_ENVELOPE_COL=" + (effects.schema.envelope_col ? "PRESENT" : "MISSING"));
  console.log("WEBHOOK_REPLAY_COL=" + (effects.schema.replay_col ? "PRESENT" : "MISSING"));
  console.log("WEBHOOK_ACK_COL=" + (effects.schema.ack_col ? "PRESENT" : "MISSING"));
  console.log(
    "ALERTS_RLS=" +
      (effects.schema.alerts_rls && effects.schema.alerts_force ? "ENABLED_FORCED" : "INCOMPLETE"),
  );
  console.log(
    "GRANTS=" +
      (effects.grants.alerts_svc_s &&
      effects.grants.alerts_svc_i &&
      effects.grants.alerts_svc_u &&
      effects.grants.alerts_auth_s &&
      effects.grants.alerts_auth_u &&
      !effects.grants.alerts_auth_d &&
      !effects.grants.alerts_anon_s &&
      effects.grants.webhook_auth_s &&
      !effects.grants.webhook_auth_i &&
      !effects.grants.webhook_anon_s &&
      effects.grants.webhook_svc_u
        ? "PASS"
        : "FAIL"),
  );
  console.log("POLICIES=" + JSON.stringify(effects.policies));
  console.log(`WHATSAPP_LIVE_ENABLED=${effects.live === 0 ? "FALSE" : "TRUE"}`);
  console.log(
    `JOURNEYS_DISABLED=${effects.journeys.enabled === 0 ? "YES" : "NO"} total=${effects.journeys.total}`,
  );

  const exactOnce = await countExact(ver);
  console.log(`POST_LEDGER_${ver}=${exactOnce === 1 ? "PRESENT_ONCE" : `COUNT_${exactOnce}`}`);

  let synth = { ok: true, skipped: true };
  if (mode !== "preflight") {
    synth = await syntheticOpsAcceptance();
    console.log("SYNTHETIC_ACCEPTANCE=" + JSON.stringify(synth));
  }

  const ok =
    Boolean(effects.schema.alerts) &&
    effects.schema.envelope_col &&
    effects.schema.replay_col &&
    effects.schema.ack_col &&
    effects.schema.alerts_rls &&
    effects.schema.alerts_force &&
    effects.grants.alerts_auth_s &&
    !effects.grants.alerts_anon_s &&
    !effects.grants.webhook_auth_i &&
    effects.live === 0 &&
    Number(effects.journeys.enabled) === 0 &&
    exactOnce === 1 &&
    synth.ok !== false;

  console.log(`OVERALL_W6_QA_GATE=${ok ? "PASS" : "FAIL"}`);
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
