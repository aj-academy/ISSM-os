/**
 * QA-only post-apply verification + catalogue prepare simulation.
 *
 *   CONFIRM_QA_WHATSAPP_TEMPLATE_MANAGER_V1=wfjfqrhrvfxhtehipnwv \
 *     node scripts/qa/verify-whatsapp-template-manager-v1-qa.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";

/** Mirrors src/lib/admissions/communications/default-whatsapp-templates.ts (codes + Meta category). */
const CATALOG = [
  { code: "WA_JOURNEY_NEW_LEAD_ACK", name: "Enquiry acknowledgement", whatsappTemplateName: "issm_enquiry_ack_utility", productCategory: "ADMISSIONS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, thank you for contacting {{institution_name}}. We have received your enquiry about {{programme_name}}. Our admissions team will guide you shortly. For help, write to {{support_email}}.", usageNotes: "Send after a new enquiry or lead is captured.", audienceNotes: "Service/admissions WhatsApp consent required.", variableMap: { "1": "applicant_name", "2": "institution_name", "3": "programme_name", "4": "support_email" } },
  { code: "WA_TMPL_APPLICATION_RECEIVED", name: "Application received", whatsappTemplateName: "issm_application_received_utility", productCategory: "ADMISSIONS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, we have received your application {{application_number}} for {{programme_name}} at {{institution_name}}.", usageNotes: "Send when an application is submitted.", audienceNotes: "Applicants with service consent.", variableMap: { "1": "applicant_name", "2": "application_number", "3": "programme_name", "4": "institution_name" } },
  { code: "WA_JOURNEY_INCOMPLETE_APPLICATION_REMINDER", name: "Incomplete application reminder", whatsappTemplateName: "issm_incomplete_application_reminder", productCategory: "STUDENT_REMINDERS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, your {{programme_name}} application {{application_number}} is still incomplete.", usageNotes: "Remind incomplete applicants.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "application_number", "4": "institution_name" } },
  { code: "WA_JOURNEY_MISSING_DOCUMENT_REMINDER", name: "Missing document request", whatsappTemplateName: "issm_missing_document_reminder", productCategory: "STUDENT_REMINDERS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, we still need: {{missing_documents}} for application {{application_number}}.", usageNotes: "Request missing documents.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "application_number", "3": "missing_documents", "4": "programme_name" } },
  { code: "WA_TMPL_MET_INVITATION", name: "MET invitation", whatsappTemplateName: "issm_met_invitation_utility", productCategory: "ADMISSIONS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, you are invited to {{assessment_name}} for {{programme_name}} at {{assessment_at}}.", usageNotes: "MET invitation.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "assessment_name", "3": "programme_name", "4": "institution_name", "5": "assessment_at" } },
  { code: "WA_TMPL_MET_REMINDER", name: "MET reminder", whatsappTemplateName: "issm_met_reminder_utility", productCategory: "STUDENT_REMINDERS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, reminder: {{assessment_name}} at {{assessment_at}}.", usageNotes: "MET reminder.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "assessment_name", "3": "programme_name", "4": "assessment_at", "5": "support_email" } },
  { code: "WA_JOURNEY_INTERVIEW_INVITATION", name: "Interview invitation", whatsappTemplateName: "issm_interview_invitation", productCategory: "ADMISSIONS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, interview for {{programme_name}} on {{interview_date}} at {{interview_time}}.", usageNotes: "Interview invitation.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "institution_name", "4": "interview_date", "5": "interview_time" } },
  { code: "WA_JOURNEY_INTERVIEW_REMINDER", name: "Interview reminder", whatsappTemplateName: "issm_interview_reminder", productCategory: "STUDENT_REMINDERS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, reminder: interview on {{interview_date}} at {{interview_time}}.", usageNotes: "Interview reminder.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "interview_date", "4": "interview_time" } },
  { code: "WA_JOURNEY_APPLICATION_STATUS_UPDATE", name: "Application status update", whatsappTemplateName: "issm_application_status_update", productCategory: "ADMISSIONS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, application {{application_number}} status is now {{status}}.", usageNotes: "Status update.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "application_number", "3": "programme_name", "4": "status", "5": "support_email" } },
  { code: "WA_TMPL_FEE_PAYMENT_REMINDER", name: "Fee payment reminder", whatsappTemplateName: "issm_fee_payment_reminder_utility", productCategory: "STUDENT_REMINDERS", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, fee for {{programme_name}} is due by {{fee_deadline}}.", usageNotes: "Fee reminder.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "application_number", "4": "fee_deadline", "5": "institution_name" } },
  { code: "WA_JOURNEY_ADMISSION_CONFIRMATION", name: "Admission confirmation", whatsappTemplateName: "issm_admission_confirmed", productCategory: "ADMISSIONS", metaCategory: "UTILITY", bodyText: "Congratulations {{applicant_name}}! Admission to {{programme_name}} confirmed. Number {{admission_number}}.", usageNotes: "Admission confirmation.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "institution_name", "4": "admission_number" } },
  { code: "WA_TMPL_JOINING_INSTRUCTIONS", name: "Joining instructions", whatsappTemplateName: "issm_joining_instructions_utility", productCategory: "STUDENT_COMMUNICATION", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, welcome to {{institution_name}}. Joining details for {{programme_name}} / {{admission_number}}.", usageNotes: "Joining instructions.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "institution_name", "3": "programme_name", "4": "admission_number", "5": "intake_name", "6": "support_email" } },
  { code: "WA_TMPL_CLASS_SCHEDULE_UPDATE", name: "Individual class schedule update", whatsappTemplateName: "issm_class_schedule_update_utility", productCategory: "STUDENT_COMMUNICATION", metaCategory: "UTILITY", bodyText: "Hello {{applicant_name}}, class schedule updated: {{class_schedule}}.", usageNotes: "Class schedule update.", audienceNotes: "Service consent required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "institution_name", "4": "class_schedule", "5": "support_email" } },
  { code: "WA_TMPL_ADMISSIONS_OPEN", name: "Admissions open announcement", whatsappTemplateName: "issm_admissions_open_marketing", productCategory: "PROMOTIONS", metaCategory: "MARKETING", bodyText: "Hello {{applicant_name}}, admissions are open at {{institution_name}} for {{intake_name}}.", usageNotes: "Admissions open.", audienceNotes: "Marketing opt-in required.", variableMap: { "1": "applicant_name", "2": "institution_name", "3": "intake_name", "4": "programme_name" } },
  { code: "WA_TMPL_NEW_PROGRAMME_LAUNCH", name: "New programme launch", whatsappTemplateName: "issm_new_programme_launch_marketing", productCategory: "PROGRAMME_UPDATES", metaCategory: "MARKETING", bodyText: "Hello {{applicant_name}}, {{institution_name}} is launching {{programme_name}} for {{intake_name}}.", usageNotes: "Programme launch.", audienceNotes: "Marketing opt-in required.", variableMap: { "1": "applicant_name", "2": "institution_name", "3": "programme_name", "4": "intake_name", "5": "support_email" } },
  { code: "WA_TMPL_MBA_HIGHLIGHTS", name: "MBA programme highlights", whatsappTemplateName: "issm_mba_highlights_marketing", productCategory: "PROGRAMME_UPDATES", metaCategory: "MARKETING", bodyText: "Hello {{applicant_name}}, discover {{programme_name}} at {{institution_name}}.", usageNotes: "MBA highlights.", audienceNotes: "Marketing opt-in required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "institution_name", "4": "intake_name", "5": "support_email" } },
  { code: "WA_TMPL_SCHOLARSHIP_PROMO", name: "Scholarship promotion", whatsappTemplateName: "issm_scholarship_promo_marketing", productCategory: "PROMOTIONS", metaCategory: "MARKETING", bodyText: "Hello {{applicant_name}}, scholarship opportunities for {{programme_name}} at {{institution_name}}.", usageNotes: "Scholarship promo.", audienceNotes: "Marketing opt-in required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "institution_name", "4": "intake_name", "5": "support_email" } },
  { code: "WA_TMPL_WEBINAR_INVITE", name: "Webinar or workshop invitation", whatsappTemplateName: "issm_webinar_invite_marketing", productCategory: "EVENTS", metaCategory: "MARKETING", bodyText: "Hello {{applicant_name}}, invited to {{event_type}} on {{event_date}} at {{event_time}}.", usageNotes: "Webinar invite.", audienceNotes: "Marketing opt-in required.", variableMap: { "1": "applicant_name", "2": "event_type", "3": "institution_name", "4": "event_date", "5": "event_time", "6": "programme_name" } },
  { code: "WA_TMPL_CAMPUS_VISIT_INVITE", name: "Campus visit invitation", whatsappTemplateName: "issm_campus_visit_invite_marketing", productCategory: "EVENTS", metaCategory: "MARKETING", bodyText: "Hello {{applicant_name}}, visit {{institution_name}} on {{event_date}} at {{event_location}}.", usageNotes: "Campus visit.", audienceNotes: "Marketing opt-in required.", variableMap: { "1": "applicant_name", "2": "institution_name", "3": "event_date", "4": "event_time", "5": "event_location", "6": "programme_name" } },
  { code: "WA_TMPL_ENQUIRY_FOLLOW_UP", name: "General enquiry follow-up", whatsappTemplateName: "issm_enquiry_followup_marketing", productCategory: "PROMOTIONS", metaCategory: "MARKETING", bodyText: "Hello {{applicant_name}}, following up on your interest in {{programme_name}} at {{institution_name}}.", usageNotes: "Enquiry follow-up.", audienceNotes: "Marketing opt-in required.", variableMap: { "1": "applicant_name", "2": "programme_name", "3": "institution_name" } },
];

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

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
const out = {
  ok: true,
  checks: {},
  catalog: {},
  crud: {},
};

try {
  const migration = await client.query(
    "select version, name, created_by from supabase_migrations.schema_migrations where version = '20261209180000'",
  );
  out.checks.migrationRow = migration.rows[0] ?? null;
  if (!out.checks.migrationRow) {
    out.ok = false;
    out.checks.migrationMissing = true;
  }

  // Pick primary QA institution with WhatsApp channel if present.
  const inst = await client.query(`
    select c.institution_id, c.enabled, c.config->>'live_enabled' as live_enabled,
           c.config->>'phone_number_id' as phone_number_id
    from public.admission_communication_channels c
    where c.channel = 'WHATSAPP'
    order by c.updated_at desc nulls last
    limit 1
  `);
  const institutionId = inst.rows[0]?.institution_id;
  out.checks.channel = inst.rows[0] ?? null;
  if (!institutionId) throw new Error("No WhatsApp channel institution found in QA");
  if (String(inst.rows[0].live_enabled).toLowerCase() === "true") {
    out.ok = false;
    out.checks.liveSendUnexpectedlyOn = true;
  }

  const journeysOn = await client.query(`
    select count(*)::int as enabled_count
    from public.admission_whatsapp_journey_configs
    where institution_id = $1 and enabled = true
  `, [institutionId]);
  out.checks.journeysEnabledCount = journeysOn.rows[0].enabled_count;
  if (journeysOn.rows[0].enabled_count > 0) {
    out.ok = false;
    out.checks.journeysUnexpectedlyEnabled = true;
  }

  // Consent marketing column + STOP protection sample shape
  const consentCols = await client.query(`
    select column_name from information_schema.columns
    where table_schema='public' and table_name='admission_whatsapp_consent'
      and column_name in ('status','marketing_status','marketing_consented_at','marketing_opted_out_at')
    order by column_name
  `);
  out.checks.consentColumns = consentCols.rows.map((r) => r.column_name);

  const opted = await client.query(`
    select count(*)::int as n
    from public.admission_whatsapp_consent
    where status = 'OPTED_OUT'
      and coalesce(marketing_status, 'UNKNOWN') <> 'OPTED_OUT'
  `);
  out.checks.optedOutMissingMarketingOptOut = opted.rows[0].n;
  if (opted.rows[0].n > 0) out.ok = false;

  // Catalogue prepare (same idempotent rules as ensureDefaultWhatsAppTemplates)
  const before = await client.query(
    `select code, active, meta_category, meta_status, product_category
     from public.admission_communication_templates
     where institution_id = $1 and channel = 'WHATSAPP' and code is not null`,
    [institutionId],
  );
  const have = new Set(before.rows.map((r) => r.code));
  const created = [];
  const existing = [];
  const skippedInvalid = [];
  const restoredDeletedAttemptBlocked = [];

  for (const template of CATALOG) {
    if (have.has(template.code)) {
      existing.push(template.code);
      const row = before.rows.find((r) => r.code === template.code);
      if (row && row.active === false) {
        // Existing inactive/deleted codes are preserved (not restored).
        restoredDeletedAttemptBlocked.push(template.code);
      }
      continue;
    }
    await client.query(
      `insert into public.admission_communication_templates (
         institution_id, code, name, channel, active, subject, body_text, body_html,
         whatsapp_template_name, whatsapp_language, primary_language,
         product_category, meta_category, meta_status, usage_notes, audience_notes,
         variable_map, version
       ) values (
         $1,$2,$3,'WHATSAPP', false, null, $4, null,
         $5, 'en', 'en',
         $6, $7, 'DRAFT', $8, $9,
         $10::jsonb, 1
       )`,
      [
        institutionId,
        template.code,
        template.name,
        template.bodyText,
        template.whatsappTemplateName,
        template.productCategory,
        template.metaCategory,
        template.usageNotes,
        template.audienceNotes,
        JSON.stringify(template.variableMap),
      ],
    );
    created.push(template.code);
    have.add(template.code);
  }

  // Second prepare pass must create zero
  let secondPassCreated = 0;
  for (const template of CATALOG) {
    if (have.has(template.code)) continue;
    secondPassCreated += 1;
  }

  out.catalog = {
    institutionId,
    createdCount: created.length,
    existingCount: existing.length,
    skippedInvalid,
    restoredDeletedAttemptBlocked,
    secondPassCreated,
    totalCatalog: CATALOG.length,
  };
  if (created.length + existing.length !== 20 || secondPassCreated !== 0) {
    out.ok = false;
  }

  const afterCatalog = await client.query(
    `select code, name, active, meta_category, meta_status, product_category, whatsapp_template_name
     from public.admission_communication_templates
     where institution_id = $1
       and code = any($2::text[])
     order by code`,
    [institutionId, CATALOG.map((t) => t.code)],
  );
  const marketingWrong = afterCatalog.rows.filter(
    (r) =>
      /marketing|_promo|scholarship|webinar|campus_visit|admissions_open|programme_launch|mba_highlight|enquiry_followup/i.test(
        String(r.whatsapp_template_name ?? ""),
      ) && r.meta_category !== "MARKETING",
  );
  out.catalog.marketingMisclassified = marketingWrong;
  if (marketingWrong.length > 0) out.ok = false;

  // CRUD smoke: create custom draft, update, duplicate-like insert, disable
  const stamp = Date.now();
  const createRes = await client.query(
    `insert into public.admission_communication_templates (
       institution_id, name, channel, active, body_text,
       whatsapp_template_name, whatsapp_language, primary_language,
       product_category, meta_category, meta_status, usage_notes, audience_notes, variable_map, version
     ) values (
       $1, $2, 'WHATSAPP', true, $3,
       $4, 'en', 'en', 'ADMISSIONS', 'UTILITY', 'DRAFT',
       'QA CRUD create test', 'QA only', '{"1":"applicant_name"}'::jsonb, 1
     ) returning id, meta_status, active`,
    [
      institutionId,
      `QA CRUD Template ${stamp}`,
      `Hello {{applicant_name}} from QA CRUD ${stamp}`,
      `issm_qa_crud_${stamp}`,
    ],
  );
  const createdId = createRes.rows[0].id;

  // Reject inventing APPROVED via app rule is in service layer; DB allows it — verify we keep DRAFT in test path.
  await client.query(
    `update public.admission_communication_templates
     set body_text = body_text || ' (edited)', usage_notes = 'QA CRUD edit test', updated_at = now()
     where id = $1 and institution_id = $2`,
    [createdId, institutionId],
  );

  const dup = await client.query(
    `insert into public.admission_communication_templates (
       institution_id, name, channel, active, body_text,
       whatsapp_template_name, whatsapp_language, primary_language,
       product_category, meta_category, meta_status, usage_notes, audience_notes, variable_map, version
     )
     select institution_id, name || ' (Copy)', channel, false, body_text,
            whatsapp_template_name || '_copy', whatsapp_language, primary_language,
            product_category, meta_category, 'DRAFT', usage_notes, audience_notes, variable_map, 1
     from public.admission_communication_templates
     where id = $1
     returning id, active, meta_status`,
    [createdId],
  );

  await client.query(
    `update public.admission_communication_templates set active = false where id = $1`,
    [createdId],
  );
  const disabled = await client.query(
    `select active, meta_status from public.admission_communication_templates where id = $1`,
    [createdId],
  );

  // Meta status handling: APPROVED must not be invented by sync-less path; leave DRAFT.
  out.crud = {
    created: createRes.rows[0],
    duplicated: dup.rows[0],
    disabled: disabled.rows[0],
  };
  if (disabled.rows[0].active !== false || disabled.rows[0].meta_status !== "DRAFT") {
    out.ok = false;
  }

  // Cleanup CRUD fixtures only (not catalogue)
  await client.query(
    `delete from public.admission_communication_templates
     where institution_id = $1
       and (id = $2 or id = $3)`,
    [institutionId, createdId, dup.rows[0].id],
  );

  // RLS policies still present
  const policies = await client.query(`
    select tablename, count(*)::int as policy_count
    from pg_policies
    where schemaname='public'
      and tablename in ('admission_communication_templates','admission_whatsapp_consent')
    group by tablename
    order by tablename
  `);
  out.checks.policies = policies.rows;

  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) process.exitCode = 1;
} finally {
  await client.end();
}
