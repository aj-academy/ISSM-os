-- Admissions lead tracker reliability: durable intake receipts + explicit state
-- model, canonical mobile policy, exactly-once intake assignment, atomic
-- integration counters, first-contact SLA configuration, and a durable domain
-- event outbox. Additive / backward compatible; no existing data is removed.

-- ---------------------------------------------------------------------------
-- 1. Canonical mobile policy (single source of truth, mirrored in
--    src/lib/admissions/lead-intake-helpers.ts canonicalIntakeMobile)
--    digits only; strip international "00" prefix; India default country code:
--    12 digits starting 91 -> last 10; 11 digits starting 0 -> last 10.
--    Other international numbers keep their full digit string.
-- ---------------------------------------------------------------------------
create or replace function public.admissions_canonical_mobile(p_value text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when length(x.d) = 12 and left(x.d, 2) = '91' then right(x.d, 10)
    when length(x.d) = 11 and left(x.d, 1) = '0' then right(x.d, 10)
    else x.d
  end
  from (
    select case when left(r.d, 2) = '00' then substr(r.d, 3) else r.d end as d
    from (select regexp_replace(coalesce(p_value, ''), '\D', '', 'g') as d) r
  ) x;
$$;

alter table public.admission_leads
  add column if not exists mobile_canonical text
  generated always as (public.admissions_canonical_mobile(mobile)) stored;

create index if not exists admission_leads_open_mobile_canonical_idx
  on public.admission_leads (institution_id, mobile_canonical)
  where status not in ('CLOSED', 'NOT_INTERESTED');

-- ---------------------------------------------------------------------------
-- 2. Durable intake receipts: explicit state model + retry metadata
-- ---------------------------------------------------------------------------
alter table public.admission_integration_intake_events
  drop constraint if exists admission_integration_intake_events_result_check;

alter table public.admission_integration_intake_events
  add constraint admission_integration_intake_events_result_check check (
    result in (
      'RECEIVED',
      'PROCESSING',
      'CREATED',
      'DUPLICATE',
      'AMBIGUOUS_DUPLICATE',
      'INVALID',
      'FAILED',
      'PROVIDER_ERROR',
      'AUTH_ERROR',
      'RATE_LIMITED',
      'PERMANENT_FAILURE',
      'TEST_EVENT',
      'SUCCESS_BATCH'
    )
  );

alter table public.admission_integration_intake_events
  add column if not exists last_attempt_at timestamptz;

alter table public.admission_integration_intake_events
  add column if not exists retry_eligible boolean not null default false;

-- Non-PII provider reference needed to re-fetch / re-process (e.g. Meta
-- leadgen_id, page_id, form_id; sheet row number). Never tokens or keys.
alter table public.admission_integration_intake_events
  add column if not exists receipt_ref jsonb not null default '{}'::jsonb;

alter table public.admission_integration_intake_events
  add column if not exists is_test boolean not null default false;

-- Raw external programme value preserved for mapping review.
alter table public.admission_integration_intake_events
  add column if not exists external_programme_value text;

-- Receipts exist before processing; processed_at is set when finalized.
alter table public.admission_integration_intake_events
  alter column processed_at drop not null;

alter table public.admission_integration_intake_events
  alter column processed_at drop default;

create index if not exists admission_integration_intake_events_retry_idx
  on public.admission_integration_intake_events (result, last_attempt_at)
  where retry_eligible = true or result in ('RECEIVED', 'PROCESSING');

create index if not exists admission_integration_intake_events_lead_idx
  on public.admission_integration_intake_events (institution_id, lead_id)
  where lead_id is not null;

create index if not exists admission_integration_intake_events_existing_lead_idx
  on public.admission_integration_intake_events (institution_id, existing_lead_id)
  where existing_lead_id is not null;

-- Receipts are written only by the server intake engine (service role).
-- Authenticated users must not be able to pre-insert idempotency keys.
drop policy if exists admission_integration_intake_events_insert
  on public.admission_integration_intake_events;
revoke insert, update, delete on table public.admission_integration_intake_events from authenticated;

-- Atomic claim of a receipt for one processing attempt. Only one concurrent
-- caller can move a receipt into PROCESSING (single UPDATE ... WHERE ...
-- RETURNING; a concurrent claimer re-evaluates the predicate after the row
-- lock is released and sees PROCESSING). p_max_attempts = null means a manual
-- (operator) retry that is not bound by the automatic attempt cap and may
-- also claim operator-only states (AUTH_ERROR, PERMANENT_FAILURE, INVALID
-- caused by missing configuration). Automatic callers may only claim
-- RECEIVED, FAILED, PROVIDER_ERROR, RATE_LIMITED and stale PROCESSING.
-- Mirrors describeIntakeReceiptDisposition in src/lib/admissions/intake-policy.ts.
create or replace function public.admissions_intake_claim_receipt(
  p_event_id uuid,
  p_institution_id uuid,
  p_max_attempts integer,
  p_stale_seconds integer
)
returns setof public.admission_integration_intake_events
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.admission_integration_intake_events e
  set result = 'PROCESSING',
      attempt_number = e.attempt_number + 1,
      last_attempt_at = now()
  where e.id = p_event_id
    and e.institution_id = p_institution_id
    and (
      e.result = 'RECEIVED'
      or (
        e.retry_eligible = true
        and e.result not in (
          'PROCESSING', 'CREATED', 'DUPLICATE', 'AMBIGUOUS_DUPLICATE', 'TEST_EVENT', 'SUCCESS_BATCH'
        )
        and (
          p_max_attempts is null
          or e.result in ('FAILED', 'PROVIDER_ERROR', 'RATE_LIMITED')
        )
      )
      or (
        e.result = 'PROCESSING'
        and e.last_attempt_at < now() - make_interval(secs => greatest(coalesce(p_stale_seconds, 600), 60))
      )
    )
    and (
      p_max_attempts is null
      or (e.attempt_number < p_max_attempts and e.result <> 'PERMANENT_FAILURE')
    )
  returning e.*;
end;
$$;

revoke all on function public.admissions_intake_claim_receipt(uuid, uuid, integer, integer)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Concurrent-safe resolve + create using the canonical mobile policy
--    (same signature as 20260926150000; replaces body only)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_intake_resolve_and_create_lead(
  p_institution_id uuid,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_email text,
  p_mobile text,
  p_programme_id uuid,
  p_admission_program_offering_id uuid,
  p_source text,
  p_enquiry_summary text,
  p_external_provider text,
  p_external_lead_id text,
  p_external_form_or_campaign text,
  p_intake_received_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mobile_canon text := public.admissions_canonical_mobile(p_mobile);
  v_email_norm text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_mobile_lock bigint;
  v_email_lock bigint;
  v_by_mobile uuid;
  v_by_email uuid;
  v_by_external uuid;
  v_row public.admission_leads%rowtype;
  v_number text;
begin
  if p_institution_id is null then
    raise exception 'ADMISSIONS_VALIDATION: institution is required';
  end if;
  if btrim(coalesce(p_first_name, '')) = '' or btrim(coalesce(p_last_name, '')) = '' then
    raise exception 'ADMISSIONS_VALIDATION: name is required';
  end if;
  if length(v_mobile_canon) < 10 or length(v_mobile_canon) > 15 then
    raise exception 'ADMISSIONS_VALIDATION: mobile is invalid';
  end if;

  -- Transaction-scoped advisory locks serialize concurrent intakes for same keys.
  v_mobile_lock := hashtextextended(p_institution_id::text || ':m:' || v_mobile_canon, 0);
  perform pg_advisory_xact_lock(v_mobile_lock);
  if v_email_norm is not null then
    v_email_lock := hashtextextended(p_institution_id::text || ':e:' || v_email_norm, 0);
    perform pg_advisory_xact_lock(v_email_lock);
  end if;

  if p_external_provider is not null
     and btrim(p_external_provider) <> ''
     and p_external_lead_id is not null
     and btrim(p_external_lead_id) <> '' then
    select id into v_by_external
    from public.admission_leads
    where institution_id = p_institution_id
      and external_provider = p_external_provider
      and external_lead_id = p_external_lead_id
    limit 1;
    if v_by_external is not null then
      return jsonb_build_object(
        'outcome', 'DUPLICATE',
        'reason', 'DUPLICATE_EXTERNAL_LEAD_ID',
        'existing_lead_id', v_by_external,
        'lead', null
      );
    end if;
  end if;

  select id into v_by_mobile
  from public.admission_leads
  where institution_id = p_institution_id
    and mobile_canonical = v_mobile_canon
    and status not in ('CLOSED', 'NOT_INTERESTED')
  order by created_at asc
  limit 1;

  if v_email_norm is not null then
    select id into v_by_email
    from public.admission_leads
    where institution_id = p_institution_id
      and email_normalized = v_email_norm
      and status not in ('CLOSED', 'NOT_INTERESTED')
    order by created_at asc
    limit 1;
  end if;

  if v_by_mobile is not null and v_by_email is not null and v_by_mobile <> v_by_email then
    return jsonb_build_object(
      'outcome', 'AMBIGUOUS_DUPLICATE',
      'reason', 'AMBIGUOUS_MOBILE_EMAIL_CONFLICT',
      'existing_lead_id', v_by_mobile,
      'email_match_lead_id', v_by_email,
      'lead', null
    );
  end if;

  if v_by_mobile is not null then
    return jsonb_build_object(
      'outcome', 'DUPLICATE',
      'reason', 'DUPLICATE_MOBILE',
      'existing_lead_id', v_by_mobile,
      'lead', null
    );
  end if;

  if v_by_email is not null then
    return jsonb_build_object(
      'outcome', 'DUPLICATE',
      'reason', 'DUPLICATE_EMAIL',
      'existing_lead_id', v_by_email,
      'lead', null
    );
  end if;

  v_number := public.admissions_next_lead_number(p_institution_id);

  insert into public.admission_leads (
    institution_id, lead_number,
    first_name, middle_name, last_name,
    email, mobile,
    programme_id, admission_program_offering_id,
    source, status, enquiry_summary,
    external_provider, external_lead_id, external_form_or_campaign, intake_received_at,
    created_by, updated_by
  ) values (
    p_institution_id, v_number,
    btrim(p_first_name), nullif(btrim(coalesce(p_middle_name, '')), ''), btrim(p_last_name),
    v_email_norm, v_mobile_canon,
    p_programme_id, p_admission_program_offering_id,
    coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'OTHER'),
    'NEW',
    nullif(btrim(coalesce(p_enquiry_summary, '')), ''),
    nullif(btrim(coalesce(p_external_provider, '')), ''),
    nullif(btrim(coalesce(p_external_lead_id, '')), ''),
    nullif(btrim(coalesce(p_external_form_or_campaign, '')), ''),
    coalesce(p_intake_received_at, now()),
    null, null
  )
  returning * into v_row;

  return jsonb_build_object(
    'outcome', 'CREATED',
    'reason', null,
    'existing_lead_id', null,
    'lead', to_jsonb(v_row)
  );
exception
  when unique_violation then
    if p_external_provider is not null and p_external_lead_id is not null then
      select id into v_by_external
      from public.admission_leads
      where institution_id = p_institution_id
        and external_provider = p_external_provider
        and external_lead_id = p_external_lead_id
      limit 1;
      if v_by_external is not null then
        return jsonb_build_object(
          'outcome', 'DUPLICATE',
          'reason', 'DUPLICATE_EXTERNAL_LEAD_ID',
          'existing_lead_id', v_by_external,
          'lead', null
        );
      end if;
    end if;
    raise;
end;
$$;

revoke all on function public.admissions_intake_resolve_and_create_lead(
  uuid, text, text, text, text, text, uuid, uuid, text, text, text, text, text, timestamptz
) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Exactly-once intake assignment: claim the unassigned lead and record the
--    assignment event in one transaction. Returns false when the lead is
--    already owned, terminal, or the assignee is not an active Admissions
--    staff member of the same institution.
-- ---------------------------------------------------------------------------
create or replace function public.admissions_intake_assign_lead_once(
  p_institution_id uuid,
  p_lead_id uuid,
  p_assignee_user_id uuid,
  p_mode text,
  p_event_type text,
  p_reason text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_event_type not in ('ASSIGNMENT_ENGINE_APPLIED', 'LEAD_ASSIGNED') then
    raise exception 'ADMISSIONS_VALIDATION: invalid assignment event type';
  end if;
  if p_institution_id is null or p_lead_id is null or p_assignee_user_id is null then
    return false;
  end if;

  if not exists (
    select 1
    from public.admissions_staff_memberships m
    join public.users u on u.id = m.user_id
    where m.institution_id = p_institution_id
      and m.user_id = p_assignee_user_id
      and m.status = 'ACTIVE'
      and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR')
      and u.status = 'ACTIVE'
  ) then
    return false;
  end if;

  update public.admission_leads
  set assigned_to_user_id = p_assignee_user_id,
      updated_at = now()
  where id = p_lead_id
    and institution_id = p_institution_id
    and assigned_to_user_id is null
    and status not in ('CONVERTED', 'CLOSED', 'NOT_INTERESTED');

  if not found then
    return false;
  end if;

  insert into public.admission_lead_assignment_events (
    institution_id, lead_id, event_type,
    previous_owner_user_id, new_owner_user_id,
    assignment_mode, reason
  ) values (
    p_institution_id, p_lead_id, p_event_type,
    null, p_assignee_user_id,
    p_mode, left(coalesce(p_reason, ''), 500)
  );

  return true;
end;
$$;

revoke all on function public.admissions_intake_assign_lead_once(uuid, uuid, uuid, text, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Atomic integration counters (replaces read-modify-write in app code)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_bump_integration_counters(
  p_institution_id uuid,
  p_integration_id uuid,
  p_received integer,
  p_created integer,
  p_duplicate integer,
  p_invalid integer,
  p_failed integer,
  p_outcome text,
  p_error_category text,
  p_error_summary text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admission_integrations
  set received_count = received_count + greatest(coalesce(p_received, 0), 0),
      created_count = created_count + greatest(coalesce(p_created, 0), 0),
      duplicate_count = duplicate_count + greatest(coalesce(p_duplicate, 0), 0),
      invalid_count = invalid_count + greatest(coalesce(p_invalid, 0), 0),
      failed_count = failed_count + greatest(coalesce(p_failed, 0), 0),
      last_success_at = case
        when p_outcome in ('CREATED', 'DUPLICATE', 'AMBIGUOUS_DUPLICATE') then now()
        else last_success_at
      end,
      last_failure_at = case
        when p_outcome in (
          'INVALID', 'FAILED', 'PROVIDER_ERROR', 'AUTH_ERROR', 'RATE_LIMITED', 'PERMANENT_FAILURE'
        ) then now()
        else last_failure_at
      end,
      last_error_category = case
        when p_outcome = 'CREATED' then null
        when p_error_category is not null then left(p_error_category, 64)
        else last_error_category
      end,
      last_error_summary = case
        when p_outcome = 'CREATED' then null
        when p_error_summary is not null then left(p_error_summary, 240)
        else last_error_summary
      end,
      status = case
        when status = 'DISABLED' then status
        when p_outcome = 'CREATED' then 'CONNECTED'
        when p_outcome in ('AUTH_ERROR', 'PERMANENT_FAILURE', 'FAILED', 'PROVIDER_ERROR') then 'ERROR'
        else status
      end,
      updated_at = now()
  where id = p_integration_id
    and institution_id = p_institution_id;
end;
$$;

revoke all on function public.admissions_bump_integration_counters(
  uuid, uuid, integer, integer, integer, integer, integer, text, text, text
) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Programme mappings may only reference same-institution programmes/offerings
-- ---------------------------------------------------------------------------
create or replace function public.admission_integration_programme_mappings_assert_institution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.programme_id is not null and not exists (
    select 1 from public.programmes
    where id = new.programme_id and institution_id = new.institution_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: programme must belong to the same institution';
  end if;
  if new.admission_program_offering_id is not null and not exists (
    select 1 from public.admission_program_offerings
    where id = new.admission_program_offering_id and institution_id = new.institution_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: offering must belong to the same institution';
  end if;
  return new;
end;
$$;

drop trigger if exists admission_integration_programme_mappings_assert_institution
  on public.admission_integration_programme_mappings;
create trigger admission_integration_programme_mappings_assert_institution
before insert or update on public.admission_integration_programme_mappings
for each row execute function public.admission_integration_programme_mappings_assert_institution();

-- ---------------------------------------------------------------------------
-- 7. First-contact SLA configuration (nullable = not configured; no default
--    business timing is invented)
-- ---------------------------------------------------------------------------
alter table public.admission_lead_assignment_settings
  add column if not exists first_contact_sla_minutes integer;

alter table public.admission_lead_assignment_settings
  drop constraint if exists admission_lead_assignment_settings_first_contact_sla_check;

alter table public.admission_lead_assignment_settings
  add constraint admission_lead_assignment_settings_first_contact_sla_check check (
    first_contact_sla_minutes is null
    or (first_contact_sla_minutes between 1 and 10080)
  );

-- ---------------------------------------------------------------------------
-- 8. Durable domain event outbox (no sending; future WhatsApp/Email workers
--    consume PENDING rows). Events are written in the same transaction as the
--    domain change via triggers; event_key makes emission idempotent.
-- ---------------------------------------------------------------------------
create table if not exists public.admission_domain_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  event_type text not null,
  aggregate_type text not null,
  aggregate_id uuid not null,
  event_key text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'PENDING',
  attempt_count integer not null default 0,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz,
  claim_token uuid,
  processed_at timestamptz,
  last_error_category text,
  last_error_message text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint admission_domain_events_type_check check (
    event_type in (
      'LEAD_CREATED',
      'LEAD_ASSIGNED',
      'LEAD_REASSIGNED',
      'LEAD_QUALIFIED',
      'LEAD_CONVERTED',
      'APPLICATION_CREATED',
      'APPLICATION_SUBMITTED'
    )
  ),
  constraint admission_domain_events_aggregate_check check (
    aggregate_type in ('ADMISSION_LEAD', 'ADMISSION_APPLICATION')
  ),
  constraint admission_domain_events_status_check check (
    status in ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'SKIPPED')
  ),
  constraint admission_domain_events_attempts_check check (attempt_count >= 0),
  constraint admission_domain_events_error_category_check check (
    last_error_category is null or last_error_category in (
      'PROVIDER_ERROR', 'RATE_LIMITED', 'AUTH_ERROR', 'INVALID_DATA',
      'CONFIG_ERROR', 'INTERNAL_ERROR', 'PERMANENT_FAILURE', 'ATTEMPTS_EXHAUSTED'
    )
  ),
  constraint admission_domain_events_error_message_check check (
    last_error_message is null or char_length(last_error_message) <= 500
  ),
  constraint admission_domain_events_claim_check check (
    (status = 'PROCESSING') = (claim_token is not null)
  ),
  constraint admission_domain_events_key_uidx unique (institution_id, event_key)
);

create index if not exists admission_domain_events_pending_idx
  on public.admission_domain_events (status, next_attempt_at, occurred_at)
  where status in ('PENDING', 'FAILED', 'PROCESSING');

create index if not exists admission_domain_events_aggregate_idx
  on public.admission_domain_events (institution_id, aggregate_type, aggregate_id, occurred_at desc);

alter table public.admission_domain_events enable row level security;
alter table public.admission_domain_events force row level security;
revoke all on table public.admission_domain_events from public, anon, authenticated;

create policy admission_domain_events_select
  on public.admission_domain_events for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_lead_ops_manager()
  );

grant select on table public.admission_domain_events to authenticated;

create or replace function public.admissions_emit_domain_event(
  p_institution_id uuid,
  p_event_type text,
  p_aggregate_type text,
  p_aggregate_id uuid,
  p_event_key text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.admission_domain_events (
    institution_id, event_type, aggregate_type, aggregate_id, event_key, payload
  ) values (
    p_institution_id, p_event_type, p_aggregate_type, p_aggregate_id, p_event_key,
    coalesce(p_payload, '{}'::jsonb)
  )
  on conflict (institution_id, event_key) do nothing;
end;
$$;

revoke all on function public.admissions_emit_domain_event(uuid, text, text, uuid, text, jsonb)
  from public, anon, authenticated;

create or replace function public.admission_leads_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'LEAD_CREATED', 'ADMISSION_LEAD', new.id,
      'LEAD_CREATED:' || new.id::text,
      jsonb_build_object(
        'lead_id', new.id,
        'source', new.source,
        'external_provider', new.external_provider,
        'programme_id', new.programme_id,
        'admission_program_offering_id', new.admission_program_offering_id
      )
    );
    if new.assigned_to_user_id is not null then
      perform public.admissions_emit_domain_event(
        new.institution_id, 'LEAD_ASSIGNED', 'ADMISSION_LEAD', new.id,
        'LEAD_ASSIGNED:' || new.id::text || ':' || new.assigned_to_user_id::text
          || ':' || txid_current()::text,
        jsonb_build_object(
          'lead_id', new.id,
          'previous_owner_user_id', null,
          'new_owner_user_id', new.assigned_to_user_id
        )
      );
    end if;
    return null;
  end if;

  if new.assigned_to_user_id is not null
     and new.assigned_to_user_id is distinct from old.assigned_to_user_id then
    perform public.admissions_emit_domain_event(
      new.institution_id,
      case when old.assigned_to_user_id is null then 'LEAD_ASSIGNED' else 'LEAD_REASSIGNED' end,
      'ADMISSION_LEAD', new.id,
      case when old.assigned_to_user_id is null then 'LEAD_ASSIGNED:' else 'LEAD_REASSIGNED:' end
        || new.id::text || ':' || new.assigned_to_user_id::text || ':' || txid_current()::text,
      jsonb_build_object(
        'lead_id', new.id,
        'previous_owner_user_id', old.assigned_to_user_id,
        'new_owner_user_id', new.assigned_to_user_id
      )
    );
  end if;

  if new.status = 'QUALIFIED' and old.status is distinct from 'QUALIFIED' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'LEAD_QUALIFIED', 'ADMISSION_LEAD', new.id,
      'LEAD_QUALIFIED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object('lead_id', new.id, 'previous_status', old.status)
    );
  end if;

  if new.status = 'CONVERTED' and old.status is distinct from 'CONVERTED' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'LEAD_CONVERTED', 'ADMISSION_LEAD', new.id,
      'LEAD_CONVERTED:' || new.id::text,
      jsonb_build_object(
        'lead_id', new.id,
        'converted_applicant_id', new.converted_applicant_id,
        'converted_application_id', new.converted_application_id
      )
    );
  end if;

  return null;
end;
$$;

drop trigger if exists admission_leads_domain_events on public.admission_leads;
create trigger admission_leads_domain_events
after insert or update of assigned_to_user_id, status on public.admission_leads
for each row execute function public.admission_leads_emit_domain_events();

create or replace function public.admission_applications_emit_domain_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'APPLICATION_CREATED', 'ADMISSION_APPLICATION', new.id,
      'APPLICATION_CREATED:' || new.id::text,
      jsonb_build_object(
        'application_id', new.id,
        'applicant_id', new.applicant_id,
        'admission_program_offering_id', new.admission_program_offering_id,
        'status', new.status
      )
    );
    return null;
  end if;

  if new.status = 'SUBMITTED' and old.status is distinct from 'SUBMITTED' then
    perform public.admissions_emit_domain_event(
      new.institution_id, 'APPLICATION_SUBMITTED', 'ADMISSION_APPLICATION', new.id,
      'APPLICATION_SUBMITTED:' || new.id::text || ':' || txid_current()::text,
      jsonb_build_object('application_id', new.id, 'applicant_id', new.applicant_id)
    );
  end if;
  return null;
end;
$$;

drop trigger if exists admission_applications_domain_events on public.admission_applications;
create trigger admission_applications_domain_events
after insert or update of status on public.admission_applications
for each row execute function public.admission_applications_emit_domain_events();

-- ---------------------------------------------------------------------------
-- 9. Outbox consumption contract (service role only; no consumer exists yet).
--    PENDING → PROCESSING (claim, fenced by claim_token) → PROCESSED | SKIPPED
--                                                     → FAILED (retry scheduled
--                                                       by next_attempt_at, or
--                                                       terminal when null)
--    Backoff is fixed here (60s · 2^(attempt-1), capped at 1h) so every
--    consumer uses the same schedule; mirrored in domain-event-policy.ts.
-- ---------------------------------------------------------------------------
create or replace function public.admissions_claim_domain_events(
  p_limit integer default 25,
  p_event_types text[] default null,
  p_max_attempts integer default 8,
  p_stale_seconds integer default 600
)
returns setof public.admission_domain_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer := greatest(coalesce(p_max_attempts, 8), 1);
  v_stale interval := make_interval(secs => greatest(coalesce(p_stale_seconds, 600), 60));
begin
  -- Abandoned claims that already used every attempt become terminal FAILED.
  update public.admission_domain_events d
  set status = 'FAILED',
      claim_token = null,
      next_attempt_at = null,
      last_error_category = 'ATTEMPTS_EXHAUSTED',
      last_error_message = 'Processing abandoned after the maximum number of attempts'
  where d.status = 'PROCESSING'
    and d.attempt_count >= v_max
    and d.last_attempt_at < now() - v_stale
    and (p_event_types is null or d.event_type = any (p_event_types));

  return query
  with candidates as (
    select d.id
    from public.admission_domain_events d
    where (p_event_types is null or d.event_type = any (p_event_types))
      and d.attempt_count < v_max
      and (
        d.status = 'PENDING'
        or (d.status = 'FAILED' and d.next_attempt_at is not null and d.next_attempt_at <= now())
        or (d.status = 'PROCESSING' and d.last_attempt_at < now() - v_stale)
      )
    order by d.occurred_at, d.id
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update skip locked
  )
  update public.admission_domain_events d
  set status = 'PROCESSING',
      attempt_count = d.attempt_count + 1,
      last_attempt_at = now(),
      next_attempt_at = null,
      claim_token = gen_random_uuid()
  from candidates c
  where d.id = c.id
  returning d.*;
end;
$$;

create or replace function public.admissions_complete_domain_event(
  p_event_id uuid,
  p_claim_token uuid,
  p_skipped boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admission_domain_events d
  set status = case when coalesce(p_skipped, false) then 'SKIPPED' else 'PROCESSED' end,
      processed_at = now(),
      claim_token = null,
      next_attempt_at = null,
      last_error_category = null,
      last_error_message = null
  where d.id = p_event_id
    and d.status = 'PROCESSING'
    and d.claim_token = p_claim_token;
  return found;
end;
$$;

create or replace function public.admissions_fail_domain_event(
  p_event_id uuid,
  p_claim_token uuid,
  p_retryable boolean,
  p_error_category text,
  p_error_message text,
  p_max_attempts integer default 8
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
  update public.admission_domain_events d
  set status = 'FAILED',
      claim_token = null,
      next_attempt_at = case
        when coalesce(p_retryable, false)
             and d.attempt_count < greatest(coalesce(p_max_attempts, 8), 1)
          then now() + make_interval(secs => least(60 * power(2, greatest(d.attempt_count - 1, 0)), 3600))
        else null
      end,
      last_error_category = case
        when coalesce(p_retryable, false)
             and d.attempt_count >= greatest(coalesce(p_max_attempts, 8), 1)
          then 'ATTEMPTS_EXHAUSTED'
        else v_category
      end,
      last_error_message = left(coalesce(p_error_message, ''), 500)
  where d.id = p_event_id
    and d.status = 'PROCESSING'
    and d.claim_token = p_claim_token;
  return found;
end;
$$;

revoke all on function public.admissions_claim_domain_events(integer, text[], integer, integer)
  from public, anon, authenticated;
revoke all on function public.admissions_complete_domain_event(uuid, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.admissions_fail_domain_event(uuid, uuid, boolean, text, text, integer)
  from public, anon, authenticated;
