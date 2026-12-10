-- WhatsApp Template Manager V1 (additive only).
-- Extends communication templates with product categories, Meta category/lifecycle,
-- usage guidance, and separate WhatsApp marketing consent.
-- Does not enable live send, journeys, webhooks, or channel credential changes.

-- ---------------------------------------------------------------------------
-- 1. Template manager fields on admission_communication_templates
-- ---------------------------------------------------------------------------
alter table public.admission_communication_templates
  add column if not exists product_category text,
  add column if not exists meta_category text,
  add column if not exists meta_status text,
  add column if not exists usage_notes text,
  add column if not exists audience_notes text,
  add column if not exists primary_language text,
  add column if not exists meta_template_id text,
  add column if not exists meta_last_synced_at timestamptz,
  add column if not exists meta_rejection_reason text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_communication_templates_product_category_check'
  ) then
    alter table public.admission_communication_templates
      add constraint admission_communication_templates_product_category_check
      check (
        product_category is null
        or product_category in (
          'ADMISSIONS',
          'STUDENT_REMINDERS',
          'PROGRAMME_UPDATES',
          'PROMOTIONS',
          'EVENTS',
          'STUDENT_COMMUNICATION'
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_communication_templates_meta_category_check'
  ) then
    alter table public.admission_communication_templates
      add constraint admission_communication_templates_meta_category_check
      check (
        meta_category is null
        or meta_category in ('MARKETING', 'UTILITY', 'AUTHENTICATION')
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_communication_templates_meta_status_check'
  ) then
    alter table public.admission_communication_templates
      add constraint admission_communication_templates_meta_status_check
      check (
        meta_status is null
        or meta_status in ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED')
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_communication_templates_primary_language_len'
  ) then
    alter table public.admission_communication_templates
      add constraint admission_communication_templates_primary_language_len
      check (
        primary_language is null
        or (
          char_length(primary_language) >= 2
          and char_length(primary_language) <= 15
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_communication_templates_usage_notes_len'
  ) then
    alter table public.admission_communication_templates
      add constraint admission_communication_templates_usage_notes_len
      check (usage_notes is null or char_length(usage_notes) <= 2000);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_communication_templates_audience_notes_len'
  ) then
    alter table public.admission_communication_templates
      add constraint admission_communication_templates_audience_notes_len
      check (audience_notes is null or char_length(audience_notes) <= 2000);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_communication_templates_meta_rejection_reason_len'
  ) then
    alter table public.admission_communication_templates
      add constraint admission_communication_templates_meta_rejection_reason_len
      check (
        meta_rejection_reason is null
        or char_length(meta_rejection_reason) <= 2000
      );
  end if;
end $$;

comment on column public.admission_communication_templates.product_category is
  'CRM product category for staff filtering (Admissions, Reminders, Promotions, etc.).';
comment on column public.admission_communication_templates.meta_category is
  'Meta WhatsApp template category: MARKETING, UTILITY, or AUTHENTICATION.';
comment on column public.admission_communication_templates.meta_status is
  'CRM/Meta lifecycle. APPROVED only after provider confirmation or sync — never invent.';
comment on column public.admission_communication_templates.usage_notes is
  'When this template should be used (staff guidance).';
comment on column public.admission_communication_templates.audience_notes is
  'Who may receive this template (consent / audience guidance).';
comment on column public.admission_communication_templates.primary_language is
  'Primary content language code (en now; ta and others later). Separate from WhatsApp locale variants.';
comment on column public.admission_communication_templates.meta_template_id is
  'Provider template id from Meta Graph when known.';
comment on column public.admission_communication_templates.meta_last_synced_at is
  'Last successful read-only Meta status sync.';

create index if not exists admission_communication_templates_inst_channel_category_idx
  on public.admission_communication_templates (
    institution_id,
    channel,
    product_category,
    active
  );

create index if not exists admission_communication_templates_inst_meta_status_idx
  on public.admission_communication_templates (institution_id, meta_status, active)
  where channel = 'WHATSAPP';

-- Backfill safe defaults for existing WhatsApp journey shells without inventing Meta approval.
-- Default unset WhatsApp rows to UTILITY/ADMISSIONS, then reclassify clearly promotional
-- names so marketing content is never left labelled as UTILITY.
update public.admission_communication_templates
set
  meta_status = coalesce(meta_status, 'DRAFT'),
  primary_language = coalesce(nullif(trim(primary_language), ''), coalesce(nullif(trim(whatsapp_language), ''), 'en')),
  meta_category = coalesce(meta_category, 'UTILITY'),
  product_category = coalesce(product_category, 'ADMISSIONS')
where channel = 'WHATSAPP'
  and (
    meta_status is null
    or primary_language is null
    or meta_category is null
    or product_category is null
  );

-- Correct promotional / marketing WhatsApp templates that would otherwise remain UTILITY.
update public.admission_communication_templates
set
  meta_category = 'MARKETING',
  product_category = case
    when coalesce(whatsapp_template_name, '') ~* '(webinar|workshop|campus_visit|event)'
      or coalesce(code, '') ~* '(WEBINAR|WORKSHOP|CAMPUS_VISIT|EVENT)'
      then 'EVENTS'
    when coalesce(whatsapp_template_name, '') ~* '(programme|program|mba_highlight|new_programme|new_program)'
      or coalesce(code, '') ~* '(PROGRAMME|PROGRAM|MBA_HIGHLIGHT)'
      then 'PROGRAMME_UPDATES'
    else 'PROMOTIONS'
  end
where channel = 'WHATSAPP'
  and (
    coalesce(whatsapp_template_name, '') ~* '(marketing|_promo|promotion|scholarship|webinar|workshop|campus_visit|admissions_open|programme_launch|program_launch|mba_highlight|enquiry_followup|follow.?up_marketing)'
    or coalesce(code, '') ~* '(MARKETING|PROMO|PROMOTION|SCHOLARSHIP|WEBINAR|WORKSHOP|CAMPUS_VISIT|ADMISSIONS_OPEN|PROGRAMME_LAUNCH|PROGRAM_LAUNCH|MBA_HIGHLIGHT|ENQUIRY_FOLLOW_UP)'
    or coalesce(name, '') ~* '(scholarship promotion|admissions open|programme launch|program launch|mba programme highlights|webinar|workshop invitation|campus visit invitation|general enquiry follow-up)'
  );

update public.admission_communication_templates
set
  product_category = coalesce(product_category, 'ADMISSIONS'),
  primary_language = coalesce(nullif(trim(primary_language), ''), 'en'),
  meta_status = coalesce(meta_status, 'DRAFT')
where channel = 'EMAIL'
  and (
    product_category is null
    or primary_language is null
    or meta_status is null
  );

-- ---------------------------------------------------------------------------
-- 2. Separate marketing consent on WhatsApp consent ledger
-- ---------------------------------------------------------------------------
alter table public.admission_whatsapp_consent
  add column if not exists marketing_status text,
  add column if not exists marketing_consented_at timestamptz,
  add column if not exists marketing_opted_out_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'admission_whatsapp_consent_marketing_status_check'
  ) then
    alter table public.admission_whatsapp_consent
      add constraint admission_whatsapp_consent_marketing_status_check
      check (
        marketing_status is null
        or marketing_status in ('UNKNOWN', 'GRANTED', 'DENIED', 'OPTED_OUT')
      );
  end if;
end $$;

update public.admission_whatsapp_consent
set marketing_status = coalesce(marketing_status, 'UNKNOWN')
where marketing_status is null;

-- STOP / service opt-out also blocks marketing.
update public.admission_whatsapp_consent
set
  marketing_status = 'OPTED_OUT',
  marketing_opted_out_at = coalesce(marketing_opted_out_at, opted_out_at, now())
where status = 'OPTED_OUT'
  and coalesce(marketing_status, 'UNKNOWN') <> 'OPTED_OUT';

alter table public.admission_whatsapp_consent
  alter column marketing_status set default 'UNKNOWN';

comment on column public.admission_whatsapp_consent.marketing_status is
  'Separate marketing WhatsApp consent. MARKETING templates require GRANTED; STOP/OPTED_OUT blocks all.';
comment on column public.admission_whatsapp_consent.status is
  'Service/admissions WhatsApp consent. Utility and admissions messages require GRANTED.';
