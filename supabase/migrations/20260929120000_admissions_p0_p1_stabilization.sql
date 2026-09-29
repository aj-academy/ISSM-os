-- Admissions P0/P1 stabilization (additive only; not applied to any environment yet).
--
-- 1. Communications reference integrity: jobs and reminders can only point at
--    leads / applications / applicants / users of their own institution.
-- 2. Communication jobs are written only by the service role (manual sends and
--    retries are validated server-side first).
-- 3. Manual retry restarts the retry budget without renumbering attempts.
-- 4. Automation rules default to disabled.
-- 5. Reminder anchors (source record + time) for create / reschedule / cancel.
-- 6. Workflow write guards: authenticated clients cannot bypass the controlled
--    RPCs for documents, eligibility, assessments, interviews, evaluations,
--    selection, offers, confirmations, handovers, applications and lead owner.
-- 7. Chunked lead import: heartbeat + lease + PARTIAL outcome.

-- ---------------------------------------------------------------------------
-- 1. Communications reference integrity
-- ---------------------------------------------------------------------------
alter table public.admission_communication_jobs
  add constraint admission_communication_jobs_lead_institution_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete restrict,
  add constraint admission_communication_jobs_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict;

alter table public.admission_communication_reminders
  add constraint admission_communication_reminders_lead_institution_fkey
    foreign key (lead_id, institution_id)
    references public.admission_leads (id, institution_id)
    on delete restrict,
  add constraint admission_communication_reminders_application_institution_fkey
    foreign key (application_id, institution_id)
    references public.admission_applications (id, institution_id)
    on delete restrict;

create or replace function public.admission_communication_jobs_recipient_scope_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_ref text;
  v_id uuid;
begin
  if new.recipient_key like 'custom:%' then
    return new;
  end if;

  v_ref := split_part(new.recipient_key, ':', 2);
  if v_ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'ADMISSIONS_VALIDATION: communication recipient key is malformed'
      using errcode = '23514';
  end if;
  v_id := v_ref::uuid;

  if new.recipient_key like 'lead:%' then
    if new.lead_id is distinct from v_id then
      raise exception 'ADMISSIONS_VALIDATION: lead recipient must match the job lead'
        using errcode = '23514';
    end if;
  elsif new.recipient_key like 'applicant:%' then
    if not exists (
      select 1 from public.admission_applicants a
      where a.id = v_id and a.institution_id = new.institution_id
    ) then
      raise exception 'ADMISSIONS_VALIDATION: applicant recipient is outside the job institution'
        using errcode = '23514';
    end if;
  elsif new.recipient_key like 'counsellor:%' then
    if not exists (
      select 1 from public.users u
      where u.id = v_id and u.institution_id = new.institution_id
    ) then
      raise exception 'ADMISSIONS_VALIDATION: counsellor recipient is outside the job institution'
        using errcode = '23514';
    end if;
  else
    raise exception 'ADMISSIONS_VALIDATION: unknown communication recipient key'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists admission_communication_jobs_recipient_scope on public.admission_communication_jobs;
create trigger admission_communication_jobs_recipient_scope
before insert or update of recipient_key, lead_id, institution_id
on public.admission_communication_jobs
for each row execute function public.admission_communication_jobs_recipient_scope_guard();

-- ---------------------------------------------------------------------------
-- 2. Jobs: service-role writes only (select stays manager-scoped)
-- ---------------------------------------------------------------------------
drop policy if exists admission_communication_jobs_insert on public.admission_communication_jobs;
drop policy if exists admission_communication_jobs_update on public.admission_communication_jobs;
revoke insert, update, delete on table public.admission_communication_jobs from authenticated;

-- ---------------------------------------------------------------------------
-- 3. Manual retry budget
-- ---------------------------------------------------------------------------
alter table public.admission_communication_jobs
  add column if not exists retry_attempt_base integer not null default 0;

alter table public.admission_communication_jobs
  add constraint admission_communication_jobs_retry_base_check
    check (retry_attempt_base >= 0 and retry_attempt_base <= attempt_count);

comment on column public.admission_communication_jobs.retry_attempt_base is
  'attempt_count at the last manual retry. Retry budget = attempt_count - retry_attempt_base; attempt numbers never reset.';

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
    and j.attempt_count - j.retry_attempt_base >= v_max
    and j.updated_at < now() - v_stale;

  return query
  with candidates as (
    select j.id
    from public.admission_communication_jobs j
    where j.attempt_count - j.retry_attempt_base < v_max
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
  v_max integer := greatest(coalesce(p_max_attempts, 6), 1);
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
             and j.attempt_count - j.retry_attempt_base < v_max
          then now() + make_interval(
            secs => least(60 * power(2, greatest(j.attempt_count - j.retry_attempt_base - 1, 0)), 3600)
          )
        else null
      end,
      last_error_category = case
        when coalesce(p_retryable, false)
             and j.attempt_count - j.retry_attempt_base >= v_max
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
revoke all on function public.admissions_fail_communication_job(uuid, uuid, boolean, text, text, integer)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Automation rules are created disabled
-- ---------------------------------------------------------------------------
alter table public.admission_automation_rules
  alter column enabled set default false;

-- ---------------------------------------------------------------------------
-- 5. Reminder anchors
-- ---------------------------------------------------------------------------
alter table public.admission_communication_reminders
  add column if not exists anchor_type text,
  add column if not exists anchor_id uuid,
  add column if not exists anchor_at timestamptz;

alter table public.admission_communication_reminders
  add constraint admission_communication_reminders_anchor_type_check check (
    anchor_type is null
    or anchor_type in ('FOLLOW_UP', 'ASSESSMENT', 'INTERVIEW', 'OFFER_EXPIRY')
  );

create unique index if not exists admission_communication_reminders_pending_anchor_uidx
  on public.admission_communication_reminders (rule_id, anchor_type, anchor_id)
  where status = 'PENDING';

create index if not exists admission_communication_reminders_rule_status_idx
  on public.admission_communication_reminders (institution_id, rule_id, status);

-- ---------------------------------------------------------------------------
-- 6. Workflow write guards
--
-- Controlled RPCs are SECURITY DEFINER (current_user = owner) and the worker
-- uses the service role, so these guards only constrain direct PostgREST
-- writes made as `authenticated` / `anon`.
-- ---------------------------------------------------------------------------
create or replace function public.admissions_is_client_write()
returns boolean
language sql
stable
set search_path = public
as $$
  select current_user in ('authenticated', 'anon');
$$;

create or replace function public.admissions_assert_only_columns_changed(
  p_old jsonb,
  p_new jsonb,
  p_allowed text[],
  p_table text
)
returns void
language plpgsql
set search_path = public
as $$
begin
  if (p_new - p_allowed) is distinct from (p_old - p_allowed) then
    raise exception 'ADMISSIONS_FORBIDDEN: % can only change through the controlled workflow', p_table
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.admissions_is_client_write() from public, anon;
revoke all on function public.admissions_assert_only_columns_changed(jsonb, jsonb, text[], text) from public, anon;
grant execute on function public.admissions_is_client_write() to authenticated, service_role;
grant execute on function public.admissions_assert_only_columns_changed(jsonb, jsonb, text[], text)
  to authenticated, service_role;

-- Documents: upload as UPLOADED; review / verify / reject only via
-- transition_admission_application_document (verifier roles).
create or replace function public.admission_documents_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.document_status <> 'UPLOADED'
       or new.verified_at is not null
       or new.verified_by is not null
       or new.rejection_reason is not null then
      raise exception 'ADMISSIONS_FORBIDDEN: documents are uploaded as UPLOADED; verification uses the review workflow'
        using errcode = '42501';
    end if;
    return new;
  end if;
  perform public.admissions_assert_only_columns_changed(
    to_jsonb(old), to_jsonb(new), array['is_current', 'updated_at'], 'admission_application_documents'
  );
  return new;
end;
$$;

drop trigger if exists admission_application_documents_guard_client_write on public.admission_application_documents;
create trigger admission_application_documents_guard_client_write
before insert or update on public.admission_application_documents
for each row execute function public.admission_documents_guard_client_write();

-- Eligibility: reviews start PENDING; decisions only via transition RPC.
create or replace function public.admission_eligibility_reviews_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'PENDING'
       or new.reviewed_by is not null
       or new.reviewed_at is not null
       or new.decision_reason is not null
       or new.conditions is not null then
      raise exception 'ADMISSIONS_FORBIDDEN: eligibility reviews start as PENDING'
        using errcode = '42501';
    end if;
    return new;
  end if;
  perform public.admissions_assert_only_columns_changed(
    to_jsonb(old), to_jsonb(new), array['updated_at', 'updated_by'], 'admission_eligibility_reviews'
  );
  return new;
end;
$$;

drop trigger if exists admission_eligibility_reviews_guard_client_write on public.admission_eligibility_reviews;
create trigger admission_eligibility_reviews_guard_client_write
before insert or update on public.admission_eligibility_reviews
for each row execute function public.admission_eligibility_reviews_guard_client_write();

-- Assessments: scheduled via RPC; results via record RPC. Clients may only
-- reschedule a SCHEDULED attempt or mark it CANCELLED / NO_SHOW.
create or replace function public.admission_assessment_attempts_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_FORBIDDEN: assessment attempts are scheduled through the workflow'
      using errcode = '42501';
  end if;
  if old.attempt_status <> 'SCHEDULED' then
    raise exception 'ADMISSIONS_FORBIDDEN: only scheduled assessment attempts can be changed'
      using errcode = '42501';
  end if;
  if new.attempt_status not in ('SCHEDULED', 'CANCELLED', 'NO_SHOW') then
    raise exception 'ADMISSIONS_FORBIDDEN: assessment results are recorded through the workflow'
      using errcode = '42501';
  end if;
  perform public.admissions_assert_only_columns_changed(
    to_jsonb(old), to_jsonb(new),
    array['attempt_status', 'scheduled_at', 'mode', 'venue_or_link', 'remarks', 'updated_at', 'updated_by'],
    'admission_assessment_attempts'
  );
  return new;
end;
$$;

drop trigger if exists admission_assessment_attempts_guard_client_write on public.admission_assessment_attempts;
create trigger admission_assessment_attempts_guard_client_write
before insert or update on public.admission_assessment_attempts
for each row execute function public.admission_assessment_attempts_guard_client_write();

-- Interviews: scheduled via RPC; finalized via RPC. Clients may reschedule,
-- start, cancel or mark no-show an open interview.
create or replace function public.admission_interviews_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_FORBIDDEN: interviews are scheduled through the workflow'
      using errcode = '42501';
  end if;
  if not (
    new.status = old.status
    or (old.status = 'SCHEDULED' and new.status in ('IN_PROGRESS', 'CANCELLED', 'NO_SHOW'))
    or (old.status = 'IN_PROGRESS' and new.status in ('CANCELLED', 'NO_SHOW'))
  ) then
    raise exception 'ADMISSIONS_FORBIDDEN: interview % -> % must use the workflow', old.status, new.status
      using errcode = '42501';
  end if;
  if old.status not in ('SCHEDULED', 'IN_PROGRESS') then
    raise exception 'ADMISSIONS_FORBIDDEN: closed interviews cannot be changed'
      using errcode = '42501';
  end if;
  perform public.admissions_assert_only_columns_changed(
    to_jsonb(old), to_jsonb(new),
    array['status', 'scheduled_at', 'duration_minutes', 'mode', 'venue', 'meeting_link', 'started_at',
          'updated_at', 'updated_by'],
    'admission_interviews'
  );
  return new;
end;
$$;

drop trigger if exists admission_interviews_guard_client_write on public.admission_interviews;
create trigger admission_interviews_guard_client_write
before insert or update on public.admission_interviews
for each row execute function public.admission_interviews_guard_client_write();

-- Interview evaluations: drafts only; submission via RPC.
create or replace function public.admission_interview_evaluations_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'DRAFT' or new.submitted_at is not null or new.total_score is not null then
      raise exception 'ADMISSIONS_FORBIDDEN: evaluations start as DRAFT'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if old.status <> 'DRAFT' then
    raise exception 'ADMISSIONS_FORBIDDEN: submitted evaluations are immutable'
      using errcode = '42501';
  end if;
  perform public.admissions_assert_only_columns_changed(
    to_jsonb(old), to_jsonb(new), array['recommendation', 'remarks', 'updated_at'],
    'admission_interview_evaluations'
  );
  return new;
end;
$$;

drop trigger if exists admission_interview_evaluations_guard_client_write on public.admission_interview_evaluations;
create trigger admission_interview_evaluations_guard_client_write
before insert or update on public.admission_interview_evaluations
for each row execute function public.admission_interview_evaluations_guard_client_write();

-- Selection: a PENDING placeholder may be created; decisions only via RPC.
create or replace function public.admission_selection_decisions_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.decision <> 'PENDING'
       or new.decided_by is not null
       or new.decided_at is not null
       or new.decision_reason is not null
       or new.override_interview
       or new.revision <> 1 then
      raise exception 'ADMISSIONS_FORBIDDEN: selection decisions start as PENDING'
        using errcode = '42501';
    end if;
    return new;
  end if;
  raise exception 'ADMISSIONS_FORBIDDEN: selection decisions are recorded through the workflow'
    using errcode = '42501';
end;
$$;

drop trigger if exists admission_selection_decisions_guard_client_write on public.admission_selection_decisions;
create trigger admission_selection_decisions_guard_client_write
before insert or update on public.admission_selection_decisions
for each row execute function public.admission_selection_decisions_guard_client_write();

-- Offers: created / issued / accepted / declined / withdrawn / reissued via
-- RPCs. Clients may edit DRAFT terms and regenerate the letter of a DRAFT or
-- ISSUED offer; lifecycle columns are never client-writable.
create or replace function public.admission_offers_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_FORBIDDEN: offers are created through the workflow'
      using errcode = '42501';
  end if;
  if old.status = 'DRAFT' then
    perform public.admissions_assert_only_columns_changed(
      to_jsonb(old), to_jsonb(new),
      array['valid_until', 'conditions_text', 'instructions_text', 'letter_html', 'updated_at', 'updated_by'],
      'admission_offers'
    );
  elsif old.status = 'ISSUED' then
    perform public.admissions_assert_only_columns_changed(
      to_jsonb(old), to_jsonb(new), array['letter_html', 'updated_at', 'updated_by'], 'admission_offers'
    );
  else
    raise exception 'ADMISSIONS_FORBIDDEN: % offers cannot be changed directly', old.status
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists admission_offers_guard_client_write on public.admission_offers;
create trigger admission_offers_guard_client_write
before insert or update on public.admission_offers
for each row execute function public.admission_offers_guard_client_write();

-- Confirmations: only confirm_admission / cancel_admission_confirmation
-- (capacity, numbering, readiness and audit live there).
create or replace function public.admission_confirmations_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.admissions_is_client_write() then
    raise exception 'ADMISSIONS_FORBIDDEN: admissions are confirmed or cancelled through the workflow'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists admission_confirmations_guard_client_write on public.admission_confirmations;
create trigger admission_confirmations_guard_client_write
before insert or update on public.admission_confirmations
for each row execute function public.admission_confirmations_guard_client_write();

-- Handovers: completion only via finalize_admission_student_handover.
create or replace function public.admission_student_handovers_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'PENDING'
       or new.student_profile_id is not null
       or new.academic_enrollment_id is not null
       or new.completed_at is not null then
      raise exception 'ADMISSIONS_FORBIDDEN: handovers start as PENDING'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if old.status = 'COMPLETED' or new.status = 'COMPLETED' then
    raise exception 'ADMISSIONS_FORBIDDEN: handovers complete only through the finalize workflow'
      using errcode = '42501';
  end if;
  if new.student_profile_id is distinct from old.student_profile_id
     or new.academic_enrollment_id is distinct from old.academic_enrollment_id
     or new.completed_at is distinct from old.completed_at
     or new.programme_id is distinct from old.programme_id
     or new.academic_batch_id is distinct from old.academic_batch_id
     or new.academic_semester_id is distinct from old.academic_semester_id
     or new.academic_section_id is distinct from old.academic_section_id
     or new.admission_confirmation_id is distinct from old.admission_confirmation_id
     or new.application_id is distinct from old.application_id
     or new.applicant_id is distinct from old.applicant_id then
    raise exception 'ADMISSIONS_FORBIDDEN: handover academic links are set by the finalize workflow'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists admission_student_handovers_guard_client_write on public.admission_student_handovers;
create trigger admission_student_handovers_guard_client_write
before insert or update on public.admission_student_handovers
for each row execute function public.admission_student_handovers_guard_client_write();

-- Applications: created / submitted / cancelled via RPCs; clients may only
-- move a DRAFT to another offering.
create or replace function public.admission_applications_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'ADMISSIONS_FORBIDDEN: applications are created through the workflow'
      using errcode = '42501';
  end if;
  if old.status <> 'DRAFT' then
    raise exception 'ADMISSIONS_FORBIDDEN: only draft applications can be edited'
      using errcode = '42501';
  end if;
  perform public.admissions_assert_only_columns_changed(
    to_jsonb(old), to_jsonb(new), array['admission_program_offering_id', 'updated_at', 'updated_by'],
    'admission_applications'
  );
  return new;
end;
$$;

drop trigger if exists admission_applications_guard_client_write on public.admission_applications;
create trigger admission_applications_guard_client_write
before insert or update on public.admission_applications
for each row execute function public.admission_applications_guard_client_write();

-- Leads: owner changes are lead-ops manager work (a counsellor may only
-- claim an unassigned lead for themselves). CONVERTED only via conversion RPC.
create or replace function public.admission_leads_guard_client_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- create_admission_lead runs as the function owner for a signed-in user, so
  -- the owner check on INSERT keys off auth.uid() rather than current_user.
  -- Intake / import run as the service role (auth.uid() is null).
  if tg_op = 'INSERT' then
    if auth.uid() is not null
       and new.assigned_to_user_id is not null
       and new.assigned_to_user_id is distinct from auth.uid()
       and not public.is_admissions_lead_ops_manager() then
      raise exception 'ADMISSIONS_FORBIDDEN: only managers can assign leads to other staff'
        using errcode = '42501';
    end if;
    if public.admissions_is_client_write() and new.status = 'CONVERTED' then
      raise exception 'ADMISSIONS_FORBIDDEN: leads are converted through the workflow'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if not public.admissions_is_client_write() then
    return new;
  end if;
  if new.assigned_to_user_id is distinct from old.assigned_to_user_id
     and not public.is_admissions_lead_ops_manager()
     and not (old.assigned_to_user_id is null and new.assigned_to_user_id = auth.uid()) then
    raise exception 'ADMISSIONS_FORBIDDEN: only managers can reassign leads'
      using errcode = '42501';
  end if;
  if new.status = 'CONVERTED' and old.status is distinct from 'CONVERTED' then
    raise exception 'ADMISSIONS_FORBIDDEN: leads are converted through the workflow'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists admission_leads_guard_client_write on public.admission_leads;
create trigger admission_leads_guard_client_write
before insert or update on public.admission_leads
for each row execute function public.admission_leads_guard_client_write();

-- ---------------------------------------------------------------------------
-- 7. Chunked lead import
-- ---------------------------------------------------------------------------
alter table public.admission_lead_import_batches
  add column if not exists processed_rows integer not null default 0,
  add column if not exists failed_rows integer not null default 0,
  add column if not exists last_heartbeat_at timestamptz,
  add column if not exists lease_token uuid,
  add column if not exists lease_expires_at timestamptz;

alter table public.admission_lead_import_batches
  drop constraint if exists admission_lead_import_batches_status_check;

alter table public.admission_lead_import_batches
  add constraint admission_lead_import_batches_status_check check (
    status in ('PREVIEWED', 'IMPORTING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED')
  );

alter table public.admission_lead_import_batches
  add constraint admission_lead_import_batches_progress_check check (
    processed_rows >= 0 and failed_rows >= 0 and failed_rows <= processed_rows
  );

create index if not exists admission_lead_import_batches_importing_idx
  on public.admission_lead_import_batches (status, lease_expires_at)
  where status = 'IMPORTING';

drop trigger if exists admission_lead_import_batches_set_updated_at on public.admission_lead_import_batches;
create trigger admission_lead_import_batches_set_updated_at
before update on public.admission_lead_import_batches
for each row execute function public.set_updated_at();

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
      lease_token = null,
      lease_expires_at = null,
      updated_at = now()
  where b.status = 'IMPORTING'
    and coalesce(b.last_heartbeat_at, b.confirmed_at, b.updated_at) < now() - make_interval(mins => v_minutes)
    and (b.lease_expires_at is null or b.lease_expires_at < now());

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admissions_mark_stale_import_batches(integer)
  from public, anon, authenticated;

comment on function public.admissions_mark_stale_import_batches(integer) is
  'Marks IMPORTING lead-import batches with no heartbeat for the threshold as FAILED / STALE_IMPORTING. Idempotent.';
