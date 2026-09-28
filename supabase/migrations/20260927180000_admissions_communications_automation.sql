-- Admissions communications automation foundation.
-- Expands domain-event CHECKs, emits lifecycle events, queues outbound jobs.
-- Service-role workers only; no secrets in public payloads or client grants.

-- ---------------------------------------------------------------------------
-- 1. Expand admission_domain_events event_type + aggregate_type CHECKs
-- ---------------------------------------------------------------------------
alter table public.admission_domain_events
  drop constraint if exists admission_domain_events_type_check;

alter table public.admission_domain_events
  add constraint admission_domain_events_type_check check (
    event_type in (
      'LEAD_CREATED',
      'LEAD_ASSIGNED',
      'LEAD_REASSIGNED',
      'LEAD_QUALIFIED',
      'LEAD_CONVERTED',
      'APPLICATION_CREATED',
      'APPLICATION_SUBMITTED',
      'DOCUMENT_UPLOADED',
      'DOCUMENT_UNDER_REVIEW',
      'DOCUMENT_VERIFIED',
      'DOCUMENT_REJECTED',
      'DOCUMENT_REUPLOAD_REQUIRED',
      'ELIGIBILITY_REVIEW_STARTED',
      'ELIGIBILITY_DECIDED',
      'ASSESSMENT_SCHEDULED',
      'ASSESSMENT_RESCHEDULED',
      'ASSESSMENT_COMPLETED',
      'ASSESSMENT_PASSED',
      'ASSESSMENT_FAILED',
      'ASSESSMENT_CANCELLED',
      'INTERVIEW_SCHEDULED',
      'INTERVIEW_RESCHEDULED',
      'INTERVIEW_STARTED',
      'INTERVIEW_COMPLETED',
      'INTERVIEW_CANCELLED',
      'INTERVIEW_NO_SHOW',
      'SELECTION_RECORDED',
      'SELECTION_SELECTED',
      'SELECTION_WAITLISTED',
      'SELECTION_REJECTED',
      'SELECTION_HOLD',
      'OFFER_CREATED',
      'OFFER_ISSUED',
      'OFFER_REISSUED',
      'OFFER_ACCEPTED',
      'OFFER_DECLINED',
      'OFFER_EXPIRED',
      'OFFER_WITHDRAWN',
      'ADMISSION_CONFIRMED',
      'ADMISSION_CANCELLED',
      'STUDENT_HANDOVER_STARTED',
      'STUDENT_HANDOVER_COMPLETED',
      'STUDENT_HANDOVER_NEEDS_REVIEW',
      'STUDENT_HANDOVER_FAILED',
      'REMINDER_DUE'
    )
  );

alter table public.admission_domain_events
  drop constraint if exists admission_domain_events_aggregate_check;

alter table public.admission_domain_events
  add constraint admission_domain_events_aggregate_check check (
    aggregate_type in (
      'ADMISSION_LEAD',
      'ADMISSION_APPLICATION',
      'ADMISSION_DOCUMENT',
      'ADMISSION_ELIGIBILITY',
      'ADMISSION_ASSESSMENT',
      'ADMISSION_INTERVIEW',
      'ADMISSION_SELECTION',
      'ADMISSION_OFFER',
      'ADMISSION_CONFIRMATION',
      'ADMISSION_HANDOVER',
      'ADMISSION_REMINDER'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Domain-event emitters for lifecycle transitions
-- ---------------------------------------------------------------------------

-- Documents
create or replace function public.admission_application_documents_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_type text;
begin
  if tg_op = 'INSERT' then
    if new.document_status = 'UPLOADED' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'DOCUMENT_UPLOADED', 'ADMISSION_DOCUMENT', new.id,
        'DOCUMENT_UPLOADED:' || new.id::text || ':' || new.version::text,
        jsonb_build_object(
          'document_id', new.id,
          'application_id', new.application_id,
          'document_type_id', new.document_type_id,
          'version', new.version,
          'status', new.document_status
        )
      );
    end if;
    return null;
  end if;

  if new.document_status is distinct from old.document_status then
    v_event_type := case new.document_status
      when 'UPLOADED' then 'DOCUMENT_UPLOADED'
      when 'UNDER_REVIEW' then 'DOCUMENT_UNDER_REVIEW'
      when 'VERIFIED' then 'DOCUMENT_VERIFIED'
      when 'REJECTED' then 'DOCUMENT_REJECTED'
      else null
    end;
    if v_event_type is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, v_event_type, 'ADMISSION_DOCUMENT', new.id,
        v_event_type || ':' || new.id::text || ':' || new.version::text || ':' || txid_current()::text,
        jsonb_build_object(
          'document_id', new.id,
          'application_id', new.application_id,
          'document_type_id', new.document_type_id,
          'version', new.version,
          'previous_status', old.document_status,
          'status', new.document_status
        )
      );
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists admission_application_documents_domain_events
  on public.admission_application_documents;
create trigger admission_application_documents_domain_events
after insert or update of document_status on public.admission_application_documents
for each row execute function public.admission_application_documents_emit_domain_events();

-- Eligibility reviews
create or replace function public.admission_eligibility_reviews_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'IN_REVIEW' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ELIGIBILITY_REVIEW_STARTED', 'ADMISSION_ELIGIBILITY', new.id,
        'ELIGIBILITY_REVIEW_STARTED:' || new.id::text,
        jsonb_build_object('eligibility_review_id', new.id, 'application_id', new.application_id, 'status', new.status)
      );
    elsif new.status in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE', 'NOT_ELIGIBLE', 'PENDING_INFORMATION') then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ELIGIBILITY_DECIDED', 'ADMISSION_ELIGIBILITY', new.id,
        'ELIGIBILITY_DECIDED:' || new.id::text || ':' || new.status || ':' || txid_current()::text,
        jsonb_build_object('eligibility_review_id', new.id, 'application_id', new.application_id, 'status', new.status)
      );
    end if;
    return null;
  end if;

  if new.status = 'IN_REVIEW' and old.status is distinct from 'IN_REVIEW' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'ELIGIBILITY_REVIEW_STARTED', 'ADMISSION_ELIGIBILITY', new.id,
      'ELIGIBILITY_REVIEW_STARTED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object(
        'eligibility_review_id', new.id,
        'application_id', new.application_id,
        'previous_status', old.status,
        'status', new.status
      )
    );
  end if;

  if new.status in ('ELIGIBLE', 'CONDITIONALLY_ELIGIBLE', 'NOT_ELIGIBLE', 'PENDING_INFORMATION')
     and old.status is distinct from new.status then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'ELIGIBILITY_DECIDED', 'ADMISSION_ELIGIBILITY', new.id,
      'ELIGIBILITY_DECIDED:' || new.id::text || ':' || new.status || ':' || txid_current()::text,
      jsonb_build_object(
        'eligibility_review_id', new.id,
        'application_id', new.application_id,
        'previous_status', old.status,
        'status', new.status
      )
    );
  end if;
  return null;
end;
$$;

drop trigger if exists admission_eligibility_reviews_domain_events
  on public.admission_eligibility_reviews;
create trigger admission_eligibility_reviews_domain_events
after insert or update of status on public.admission_eligibility_reviews
for each row execute function public.admission_eligibility_reviews_emit_domain_events();

-- Assessment attempts
create or replace function public.admission_assessment_attempts_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.attempt_status = 'SCHEDULED' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ASSESSMENT_SCHEDULED', 'ADMISSION_ASSESSMENT', new.id,
        'ASSESSMENT_SCHEDULED:' || new.id::text,
        jsonb_build_object(
          'assessment_attempt_id', new.id,
          'application_id', new.application_id,
          'attempt_number', new.attempt_number,
          'status', new.attempt_status
        )
      );
    end if;
    return null;
  end if;

  if new.attempt_status = 'SCHEDULED'
     and old.attempt_status = 'SCHEDULED'
     and new.scheduled_at is distinct from old.scheduled_at then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'ASSESSMENT_RESCHEDULED', 'ADMISSION_ASSESSMENT', new.id,
      'ASSESSMENT_RESCHEDULED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object(
        'assessment_attempt_id', new.id,
        'application_id', new.application_id,
        'attempt_number', new.attempt_number
      )
    );
  end if;

  if new.attempt_status is distinct from old.attempt_status then
    if new.attempt_status = 'SCHEDULED' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ASSESSMENT_SCHEDULED', 'ADMISSION_ASSESSMENT', new.id,
        'ASSESSMENT_SCHEDULED:' || new.id::text || ':' || txid_current()::text,
        jsonb_build_object(
          'assessment_attempt_id', new.id,
          'application_id', new.application_id,
          'attempt_number', new.attempt_number,
          'previous_status', old.attempt_status,
          'status', new.attempt_status
        )
      );
    elsif new.attempt_status = 'COMPLETED' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ASSESSMENT_COMPLETED', 'ADMISSION_ASSESSMENT', new.id,
        'ASSESSMENT_COMPLETED:' || new.id::text || ':' || txid_current()::text,
        jsonb_build_object(
          'assessment_attempt_id', new.id,
          'application_id', new.application_id,
          'attempt_number', new.attempt_number,
          'previous_status', old.attempt_status,
          'status', new.attempt_status
        )
      );
    elsif new.attempt_status = 'CANCELLED' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ASSESSMENT_CANCELLED', 'ADMISSION_ASSESSMENT', new.id,
        'ASSESSMENT_CANCELLED:' || new.id::text || ':' || txid_current()::text,
        jsonb_build_object(
          'assessment_attempt_id', new.id,
          'application_id', new.application_id,
          'attempt_number', new.attempt_number,
          'previous_status', old.attempt_status,
          'status', new.attempt_status
        )
      );
    end if;
  end if;

  if new.result is distinct from old.result then
    if new.result = 'PASS' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ASSESSMENT_PASSED', 'ADMISSION_ASSESSMENT', new.id,
        'ASSESSMENT_PASSED:' || new.id::text || ':' || txid_current()::text,
        jsonb_build_object(
          'assessment_attempt_id', new.id,
          'application_id', new.application_id,
          'attempt_number', new.attempt_number,
          'result', new.result
        )
      );
    elsif new.result = 'FAIL' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ASSESSMENT_FAILED', 'ADMISSION_ASSESSMENT', new.id,
        'ASSESSMENT_FAILED:' || new.id::text || ':' || txid_current()::text,
        jsonb_build_object(
          'assessment_attempt_id', new.id,
          'application_id', new.application_id,
          'attempt_number', new.attempt_number,
          'result', new.result
        )
      );
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists admission_assessment_attempts_domain_events
  on public.admission_assessment_attempts;
create trigger admission_assessment_attempts_domain_events
after insert or update of attempt_status, scheduled_at, result on public.admission_assessment_attempts
for each row execute function public.admission_assessment_attempts_emit_domain_events();

-- Interviews
create or replace function public.admission_interviews_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_type text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'SCHEDULED' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'INTERVIEW_SCHEDULED', 'ADMISSION_INTERVIEW', new.id,
        'INTERVIEW_SCHEDULED:' || new.id::text,
        jsonb_build_object(
          'interview_id', new.id,
          'application_id', new.application_id,
          'interview_round_id', new.interview_round_id,
          'attempt_number', new.attempt_number,
          'status', new.status
        )
      );
    end if;
    return null;
  end if;

  if new.status = 'SCHEDULED'
     and old.status = 'SCHEDULED'
     and new.scheduled_at is distinct from old.scheduled_at then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'INTERVIEW_RESCHEDULED', 'ADMISSION_INTERVIEW', new.id,
      'INTERVIEW_RESCHEDULED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object(
        'interview_id', new.id,
        'application_id', new.application_id,
        'interview_round_id', new.interview_round_id,
        'attempt_number', new.attempt_number
      )
    );
  end if;

  if new.status is distinct from old.status then
    v_event_type := case new.status
      when 'SCHEDULED' then 'INTERVIEW_SCHEDULED'
      when 'IN_PROGRESS' then 'INTERVIEW_STARTED'
      when 'COMPLETED' then 'INTERVIEW_COMPLETED'
      when 'CANCELLED' then 'INTERVIEW_CANCELLED'
      when 'NO_SHOW' then 'INTERVIEW_NO_SHOW'
      else null
    end;
    if v_event_type is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, v_event_type, 'ADMISSION_INTERVIEW', new.id,
        v_event_type || ':' || new.id::text || ':' || txid_current()::text,
        jsonb_build_object(
          'interview_id', new.id,
          'application_id', new.application_id,
          'interview_round_id', new.interview_round_id,
          'attempt_number', new.attempt_number,
          'previous_status', old.status,
          'status', new.status
        )
      );
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists admission_interviews_domain_events on public.admission_interviews;
create trigger admission_interviews_domain_events
after insert or update of status, scheduled_at on public.admission_interviews
for each row execute function public.admission_interviews_emit_domain_events();

-- Selection decisions
create or replace function public.admission_selection_decisions_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_type text;
begin
  if tg_op = 'INSERT' then
    v_event_type := case new.decision
      when 'PENDING' then 'SELECTION_RECORDED'
      when 'SELECTED' then 'SELECTION_SELECTED'
      when 'WAITLISTED' then 'SELECTION_WAITLISTED'
      when 'REJECTED' then 'SELECTION_REJECTED'
      when 'HOLD' then 'SELECTION_HOLD'
      else null
    end;
    if v_event_type is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, v_event_type, 'ADMISSION_SELECTION', new.id,
        v_event_type || ':' || new.id::text || ':' || new.revision::text,
        jsonb_build_object(
          'selection_decision_id', new.id,
          'application_id', new.application_id,
          'decision', new.decision,
          'revision', new.revision
        )
      );
    end if;
    return null;
  end if;

  if new.decision is distinct from old.decision then
    v_event_type := case new.decision
      when 'PENDING' then 'SELECTION_RECORDED'
      when 'SELECTED' then 'SELECTION_SELECTED'
      when 'WAITLISTED' then 'SELECTION_WAITLISTED'
      when 'REJECTED' then 'SELECTION_REJECTED'
      when 'HOLD' then 'SELECTION_HOLD'
      else null
    end;
    if v_event_type is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, v_event_type, 'ADMISSION_SELECTION', new.id,
        v_event_type || ':' || new.id::text || ':' || new.revision::text || ':' || txid_current()::text,
        jsonb_build_object(
          'selection_decision_id', new.id,
          'application_id', new.application_id,
          'previous_decision', old.decision,
          'decision', new.decision,
          'revision', new.revision
        )
      );
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists admission_selection_decisions_domain_events
  on public.admission_selection_decisions;
create trigger admission_selection_decisions_domain_events
after insert or update of decision on public.admission_selection_decisions
for each row execute function public.admission_selection_decisions_emit_domain_events();

-- Offers
create or replace function public.admission_offers_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_type text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'DRAFT' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'OFFER_CREATED', 'ADMISSION_OFFER', new.id,
        'OFFER_CREATED:' || new.id::text,
        jsonb_build_object(
          'offer_id', new.id,
          'application_id', new.application_id,
          'offer_number', new.offer_number,
          'version', new.version,
          'status', new.status,
          'reissued_from_offer_id', new.reissued_from_offer_id
        )
      );
    end if;
    return null;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'ISSUED' then
      v_event_type := case
        when new.reissued_from_offer_id is not null then 'OFFER_REISSUED'
        else 'OFFER_ISSUED'
      end;
    else
      v_event_type := case new.status
        when 'ACCEPTED' then 'OFFER_ACCEPTED'
        when 'DECLINED' then 'OFFER_DECLINED'
        when 'EXPIRED' then 'OFFER_EXPIRED'
        when 'WITHDRAWN' then 'OFFER_WITHDRAWN'
        else null
      end;
    end if;
    if v_event_type is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, v_event_type, 'ADMISSION_OFFER', new.id,
        v_event_type || ':' || new.id::text || ':' || new.version::text || ':' || txid_current()::text,
        jsonb_build_object(
          'offer_id', new.id,
          'application_id', new.application_id,
          'offer_number', new.offer_number,
          'version', new.version,
          'previous_status', old.status,
          'status', new.status,
          'reissued_from_offer_id', new.reissued_from_offer_id
        )
      );
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists admission_offers_domain_events on public.admission_offers;
create trigger admission_offers_domain_events
after insert or update of status on public.admission_offers
for each row execute function public.admission_offers_emit_domain_events();

-- Confirmations
create or replace function public.admission_confirmations_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'CONFIRMED' then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'ADMISSION_CONFIRMED', 'ADMISSION_CONFIRMATION', new.id,
        'ADMISSION_CONFIRMED:' || new.id::text,
        jsonb_build_object(
          'confirmation_id', new.id,
          'application_id', new.application_id,
          'admission_number', new.admission_number,
          'status', new.status
        )
      );
    end if;
    return null;
  end if;

  if new.status = 'CANCELLED' and old.status is distinct from 'CANCELLED' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'ADMISSION_CANCELLED', 'ADMISSION_CONFIRMATION', new.id,
      'ADMISSION_CANCELLED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object(
        'confirmation_id', new.id,
        'application_id', new.application_id,
        'admission_number', new.admission_number,
        'previous_status', old.status,
        'status', new.status
      )
    );
  elsif new.status = 'CONFIRMED' and old.status is distinct from 'CONFIRMED' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'ADMISSION_CONFIRMED', 'ADMISSION_CONFIRMATION', new.id,
      'ADMISSION_CONFIRMED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object(
        'confirmation_id', new.id,
        'application_id', new.application_id,
        'admission_number', new.admission_number,
        'previous_status', old.status,
        'status', new.status
      )
    );
  end if;
  return null;
end;
$$;

drop trigger if exists admission_confirmations_domain_events on public.admission_confirmations;
create trigger admission_confirmations_domain_events
after insert or update of status on public.admission_confirmations
for each row execute function public.admission_confirmations_emit_domain_events();

-- Student handovers
create or replace function public.admission_student_handovers_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_type text;
begin
  if tg_op = 'INSERT' then
    v_event_type := case new.status
      when 'PENDING' then 'STUDENT_HANDOVER_STARTED'
      when 'COMPLETED' then 'STUDENT_HANDOVER_COMPLETED'
      when 'NEEDS_REVIEW' then 'STUDENT_HANDOVER_NEEDS_REVIEW'
      when 'FAILED' then 'STUDENT_HANDOVER_FAILED'
      else null
    end;
    if v_event_type is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, v_event_type, 'ADMISSION_HANDOVER', new.id,
        v_event_type || ':' || new.id::text,
        jsonb_build_object(
          'handover_id', new.id,
          'application_id', new.application_id,
          'admission_confirmation_id', new.admission_confirmation_id,
          'status', new.status
        )
      );
    end if;
    return null;
  end if;

  if new.status is distinct from old.status then
    v_event_type := case new.status
      when 'PENDING' then 'STUDENT_HANDOVER_STARTED'
      when 'COMPLETED' then 'STUDENT_HANDOVER_COMPLETED'
      when 'NEEDS_REVIEW' then 'STUDENT_HANDOVER_NEEDS_REVIEW'
      when 'FAILED' then 'STUDENT_HANDOVER_FAILED'
      else null
    end;
    if v_event_type is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, v_event_type, 'ADMISSION_HANDOVER', new.id,
        v_event_type || ':' || new.id::text || ':' || txid_current()::text,
        jsonb_build_object(
          'handover_id', new.id,
          'application_id', new.application_id,
          'admission_confirmation_id', new.admission_confirmation_id,
          'previous_status', old.status,
          'status', new.status
        )
      );
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists admission_student_handovers_domain_events
  on public.admission_student_handovers;
create trigger admission_student_handovers_domain_events
after insert or update of status on public.admission_student_handovers
for each row execute function public.admission_student_handovers_emit_domain_events();

-- ---------------------------------------------------------------------------
-- 3. Communication tables
-- ---------------------------------------------------------------------------

create table if not exists public.admission_communication_templates (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  name text not null,
  channel text not null,
  active boolean not null default true,
  subject text,
  body_html text,
  body_text text,
  whatsapp_template_name text,
  whatsapp_language text default 'en',
  variable_map jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_communication_templates_channel_check check (
    channel in ('WHATSAPP', 'EMAIL')
  ),
  constraint admission_communication_templates_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_communication_templates_version_check check (version >= 1),
  constraint admission_communication_templates_id_inst_key unique (id, institution_id)
);

create index if not exists admission_communication_templates_inst_channel_idx
  on public.admission_communication_templates (institution_id, channel, active);

create trigger admission_communication_templates_set_updated_at
before update on public.admission_communication_templates
for each row execute function public.set_updated_at();

alter table public.admission_communication_templates enable row level security;
alter table public.admission_communication_templates force row level security;
revoke all on table public.admission_communication_templates from public, anon;
revoke all on table public.admission_communication_templates from authenticated;

create policy admission_communication_templates_select
  on public.admission_communication_templates for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_communication_templates_insert
  on public.admission_communication_templates for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_communication_templates_update
  on public.admission_communication_templates for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_communication_templates to authenticated;

create table if not exists public.admission_automation_rules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  name text not null,
  event_type text not null,
  enabled boolean not null default true,
  channel text not null,
  template_id uuid not null,
  recipient_type text not null,
  conditions jsonb not null default '{}'::jsonb,
  delay_seconds integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_automation_rules_channel_check check (
    channel in ('WHATSAPP', 'EMAIL')
  ),
  constraint admission_automation_rules_recipient_check check (
    recipient_type in ('LEAD', 'APPLICANT', 'ASSIGNED_COUNSELLOR', 'CUSTOM_EMAIL')
  ),
  constraint admission_automation_rules_name_not_blank check (length(btrim(name)) > 0),
  constraint admission_automation_rules_delay_check check (delay_seconds >= 0 and delay_seconds <= 604800),
  constraint admission_automation_rules_template_fkey
    foreign key (template_id, institution_id)
    references public.admission_communication_templates (id, institution_id)
    on delete restrict,
  constraint admission_automation_rules_id_inst_key unique (id, institution_id)
);

create index if not exists admission_automation_rules_inst_event_idx
  on public.admission_automation_rules (institution_id, event_type, enabled);

create trigger admission_automation_rules_set_updated_at
before update on public.admission_automation_rules
for each row execute function public.set_updated_at();

alter table public.admission_automation_rules enable row level security;
alter table public.admission_automation_rules force row level security;
revoke all on table public.admission_automation_rules from public, anon;
revoke all on table public.admission_automation_rules from authenticated;

create policy admission_automation_rules_select
  on public.admission_automation_rules for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_automation_rules_insert
  on public.admission_automation_rules for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_automation_rules_update
  on public.admission_automation_rules for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_automation_rules to authenticated;

create table if not exists public.admission_communication_channels (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  channel text not null,
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  secrets_configured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_communication_channels_channel_check check (
    channel in ('WHATSAPP', 'EMAIL')
  ),
  constraint admission_communication_channels_inst_channel_uidx unique (institution_id, channel),
  constraint admission_communication_channels_id_inst_key unique (id, institution_id)
);

create trigger admission_communication_channels_set_updated_at
before update on public.admission_communication_channels
for each row execute function public.set_updated_at();

alter table public.admission_communication_channels enable row level security;
alter table public.admission_communication_channels force row level security;
revoke all on table public.admission_communication_channels from public, anon;
revoke all on table public.admission_communication_channels from authenticated;

create policy admission_communication_channels_select
  on public.admission_communication_channels for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_communication_channels_insert
  on public.admission_communication_channels for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_communication_channels_update
  on public.admission_communication_channels for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_communication_channels to authenticated;

create table if not exists public.admission_communication_channel_secrets (
  channel_id uuid primary key,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  secret_payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete restrict,
  constraint admission_communication_channel_secrets_channel_fkey
    foreign key (channel_id, institution_id)
    references public.admission_communication_channels (id, institution_id)
    on delete cascade,
  constraint admission_communication_channel_secrets_id_inst_key unique (channel_id, institution_id)
);

alter table public.admission_communication_channel_secrets enable row level security;
alter table public.admission_communication_channel_secrets force row level security;
revoke all on table public.admission_communication_channel_secrets from public, anon, authenticated;

create table if not exists public.admission_communication_jobs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  domain_event_id uuid references public.admission_domain_events (id) on delete restrict,
  rule_id uuid,
  template_id uuid not null,
  channel text not null,
  status text not null default 'PENDING',
  recipient_type text not null,
  recipient_key text not null,
  recipient_address_redacted text,
  lead_id uuid,
  application_id uuid,
  idempotency_key text not null,
  attempt_count integer not null default 0,
  claim_token uuid,
  next_attempt_at timestamptz,
  provider_message_id text,
  last_error_category text,
  last_error_message text,
  scheduled_for timestamptz not null default now(),
  trigger_source text not null default 'AUTOMATION',
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_communication_jobs_channel_check check (
    channel in ('WHATSAPP', 'EMAIL')
  ),
  constraint admission_communication_jobs_status_check check (
    status in ('PENDING', 'PROCESSING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELLED', 'SKIPPED')
  ),
  constraint admission_communication_jobs_recipient_check check (
    recipient_type in ('LEAD', 'APPLICANT', 'ASSIGNED_COUNSELLOR', 'CUSTOM_EMAIL')
  ),
  constraint admission_communication_jobs_trigger_check check (
    trigger_source in ('AUTOMATION', 'MANUAL', 'REMINDER')
  ),
  constraint admission_communication_jobs_attempts_check check (attempt_count >= 0),
  constraint admission_communication_jobs_claim_check check (
    (status = 'PROCESSING') = (claim_token is not null)
  ),
  constraint admission_communication_jobs_error_message_check check (
    last_error_message is null or char_length(last_error_message) <= 500
  ),
  constraint admission_communication_jobs_template_fkey
    foreign key (template_id, institution_id)
    references public.admission_communication_templates (id, institution_id)
    on delete restrict,
  constraint admission_communication_jobs_rule_fkey
    foreign key (rule_id, institution_id)
    references public.admission_automation_rules (id, institution_id)
    on delete restrict,
  constraint admission_communication_jobs_idempotency_uidx unique (institution_id, idempotency_key),
  constraint admission_communication_jobs_id_inst_key unique (id, institution_id)
);

create index if not exists admission_communication_jobs_pending_idx
  on public.admission_communication_jobs (status, scheduled_for, next_attempt_at)
  where status in ('PENDING', 'FAILED', 'PROCESSING');

create index if not exists admission_communication_jobs_lead_idx
  on public.admission_communication_jobs (institution_id, lead_id, created_at desc)
  where lead_id is not null;

create index if not exists admission_communication_jobs_application_idx
  on public.admission_communication_jobs (institution_id, application_id, created_at desc)
  where application_id is not null;

create index if not exists admission_communication_jobs_provider_msg_idx
  on public.admission_communication_jobs (institution_id, provider_message_id)
  where provider_message_id is not null;

create trigger admission_communication_jobs_set_updated_at
before update on public.admission_communication_jobs
for each row execute function public.set_updated_at();

alter table public.admission_communication_jobs enable row level security;
alter table public.admission_communication_jobs force row level security;
revoke all on table public.admission_communication_jobs from public, anon;
revoke all on table public.admission_communication_jobs from authenticated;

create policy admission_communication_jobs_select
  on public.admission_communication_jobs for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_communication_jobs_insert
  on public.admission_communication_jobs for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

create policy admission_communication_jobs_update
  on public.admission_communication_jobs for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select, insert, update on table public.admission_communication_jobs to authenticated;

create table if not exists public.admission_communication_attempts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  job_id uuid not null,
  attempt_number integer not null,
  result text not null,
  attempted_at timestamptz not null default now(),
  error_category text,
  error_summary text,
  provider_message_id text,
  constraint admission_communication_attempts_job_fkey
    foreign key (job_id, institution_id)
    references public.admission_communication_jobs (id, institution_id)
    on delete cascade,
  constraint admission_communication_attempts_number_check check (attempt_number >= 1),
  constraint admission_communication_attempts_result_check check (
    result in ('SENT', 'FAILED', 'SKIPPED')
  ),
  constraint admission_communication_attempts_error_summary_check check (
    error_summary is null or char_length(error_summary) <= 500
  ),
  constraint admission_communication_attempts_job_number_uidx unique (job_id, attempt_number)
);

create index if not exists admission_communication_attempts_job_idx
  on public.admission_communication_attempts (job_id, attempted_at desc);

alter table public.admission_communication_attempts enable row level security;
alter table public.admission_communication_attempts force row level security;
revoke all on table public.admission_communication_attempts from public, anon;
revoke all on table public.admission_communication_attempts from authenticated;

create policy admission_communication_attempts_select
  on public.admission_communication_attempts for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select on table public.admission_communication_attempts to authenticated;

create table if not exists public.admission_communication_reminders (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  event_type text not null default 'REMINDER_DUE',
  aggregate_type text not null,
  aggregate_id uuid not null,
  application_id uuid,
  lead_id uuid,
  due_at timestamptz not null,
  status text not null default 'PENDING',
  rule_id uuid,
  cancelled_reason text,
  fired_at timestamptz,
  domain_event_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_communication_reminders_event_check check (event_type = 'REMINDER_DUE'),
  constraint admission_communication_reminders_status_check check (
    status in ('PENDING', 'CANCELLED', 'FIRED')
  ),
  constraint admission_communication_reminders_rule_fkey
    foreign key (rule_id, institution_id)
    references public.admission_automation_rules (id, institution_id)
    on delete restrict,
  constraint admission_communication_reminders_id_inst_key unique (id, institution_id)
);

create index if not exists admission_communication_reminders_due_idx
  on public.admission_communication_reminders (status, due_at)
  where status = 'PENDING';

create trigger admission_communication_reminders_set_updated_at
before update on public.admission_communication_reminders
for each row execute function public.set_updated_at();

alter table public.admission_communication_reminders enable row level security;
alter table public.admission_communication_reminders force row level security;
revoke all on table public.admission_communication_reminders from public, anon;
revoke all on table public.admission_communication_reminders from authenticated;

create policy admission_communication_reminders_select
  on public.admission_communication_reminders for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select on table public.admission_communication_reminders to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Job claim / complete / fail RPCs (service role only)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_claim_communication_jobs(
  p_limit integer default 25,
  p_max_attempts integer default 6,
  p_stale_seconds integer default 600
)
returns setof public.admission_communication_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer := greatest(coalesce(p_max_attempts, 6), 1);
  v_stale interval := make_interval(secs => greatest(coalesce(p_stale_seconds, 600), 60));
begin
  update public.admission_communication_jobs j
  set status = 'FAILED',
      claim_token = null,
      next_attempt_at = null,
      last_error_category = 'ATTEMPTS_EXHAUSTED',
      last_error_message = 'Processing abandoned after the maximum number of attempts'
  where j.status = 'PROCESSING'
    and j.attempt_count >= v_max
    and j.updated_at < now() - v_stale;

  return query
  with candidates as (
    select j.id
    from public.admission_communication_jobs j
    where j.attempt_count < v_max
      and j.scheduled_for <= now()
      and (
        j.status = 'PENDING'
        or (j.status = 'FAILED' and j.next_attempt_at is not null and j.next_attempt_at <= now())
        or (j.status = 'PROCESSING' and j.updated_at < now() - v_stale)
      )
    order by j.scheduled_for, j.id
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update skip locked
  )
  update public.admission_communication_jobs j
  set status = 'PROCESSING',
      attempt_count = j.attempt_count + 1,
      next_attempt_at = null,
      claim_token = gen_random_uuid(),
      updated_at = now()
  from candidates c
  where j.id = c.id
  returning j.*;
end;
$$;

create or replace function public.admissions_complete_communication_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_provider_message_id text default null,
  p_skipped boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admission_communication_jobs j
  set status = case when coalesce(p_skipped, false) then 'SKIPPED' else 'SENT' end,
      claim_token = null,
      next_attempt_at = null,
      provider_message_id = coalesce(nullif(btrim(p_provider_message_id), ''), j.provider_message_id),
      sent_at = case when coalesce(p_skipped, false) then j.sent_at else now() end,
      last_error_category = null,
      last_error_message = null,
      updated_at = now()
  where j.id = p_job_id
    and j.status = 'PROCESSING'
    and j.claim_token = p_claim_token;
  return found;
end;
$$;

create or replace function public.admissions_fail_communication_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_retryable boolean,
  p_error_category text,
  p_error_message text,
  p_max_attempts integer default 6
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category text := case
    when p_error_category in (
      'PROVIDER_ERROR', 'RATE_LIMITED', 'AUTH_ERROR', 'INVALID_DATA',
      'CONFIG_ERROR', 'INTERNAL_ERROR', 'PERMANENT_FAILURE'
    ) then p_error_category
    else 'INTERNAL_ERROR'
  end;
begin
  update public.admission_communication_jobs j
  set status = 'FAILED',
      claim_token = null,
      next_attempt_at = case
        when coalesce(p_retryable, false)
             and j.attempt_count < greatest(coalesce(p_max_attempts, 6), 1)
          then now() + make_interval(secs => least(60 * power(2, greatest(j.attempt_count - 1, 0)), 3600))
        else null
      end,
      last_error_category = case
        when coalesce(p_retryable, false)
             and j.attempt_count >= greatest(coalesce(p_max_attempts, 6), 1)
          then 'ATTEMPTS_EXHAUSTED'
        else v_category
      end,
      last_error_message = left(coalesce(p_error_message, ''), 500),
      updated_at = now()
  where j.id = p_job_id
    and j.status = 'PROCESSING'
    and j.claim_token = p_claim_token;
  return found;
end;
$$;

revoke all on function public.admissions_claim_communication_jobs(integer, integer, integer)
  from public, anon, authenticated;
revoke all on function public.admissions_complete_communication_job(uuid, uuid, text, boolean)
  from public, anon, authenticated;
revoke all on function public.admissions_fail_communication_job(uuid, uuid, boolean, text, text, integer)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Stale Excel import recovery RPC
-- ---------------------------------------------------------------------------
create or replace function public.admissions_mark_stale_import_batches(
  p_stale_minutes integer default 30
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_minutes integer := greatest(coalesce(p_stale_minutes, 30), 5);
begin
  update public.admission_lead_import_batches b
  set status = 'FAILED',
      failure_message = 'STALE_IMPORTING',
      updated_at = now()
  where b.status = 'IMPORTING'
    and b.updated_at < now() - make_interval(mins => v_minutes)
    and (b.failure_message is distinct from 'STALE_IMPORTING' or b.status = 'IMPORTING');

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admissions_mark_stale_import_batches(integer)
  from public, anon, authenticated;

comment on function public.admissions_mark_stale_import_batches(integer) is
  'Marks IMPORTING lead-import batches older than the threshold as FAILED with STALE_IMPORTING. Idempotent.';
