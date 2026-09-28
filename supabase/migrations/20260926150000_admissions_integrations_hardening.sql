-- Admissions integrations hardening: normalized duplicate indexes, concurrent-safe
-- intake create, ambiguous duplicate result, distributed rate limit, retry metadata.
-- Additive / backward compatible.

-- ---------------------------------------------------------------------------
-- Extend intake result codes for ambiguous conflicts
-- ---------------------------------------------------------------------------
alter table public.admission_integration_intake_events
  drop constraint if exists admission_integration_intake_events_result_check;

alter table public.admission_integration_intake_events
  add constraint admission_integration_intake_events_result_check check (
    result in (
      'CREATED', 'DUPLICATE', 'INVALID', 'FAILED', 'SUCCESS_BATCH', 'AMBIGUOUS_DUPLICATE'
    )
  );

-- Retry / attempt metadata on intake events (safe summaries only)
alter table public.admission_integration_intake_events
  add column if not exists attempt_number integer not null default 1;

alter table public.admission_integration_intake_events
  add column if not exists retry_of_event_id uuid
    references public.admission_integration_intake_events (id) on delete set null;

alter table public.admission_integration_intake_events
  add column if not exists needs_review boolean not null default false;

-- Sanitized fields only (no secrets) for safe manual retry of FAILED events.
alter table public.admission_integration_intake_events
  add column if not exists safe_retry_payload jsonb not null default '{}'::jsonb;

create index if not exists admission_integration_intake_events_needs_review_idx
  on public.admission_integration_intake_events (institution_id, received_at desc)
  where needs_review = true;

create index if not exists admission_integration_intake_events_received_at_idx
  on public.admission_integration_intake_events (institution_id, received_at desc);

-- ---------------------------------------------------------------------------
-- Normalized mobile/email on leads (generated) + open-lead indexes
-- ---------------------------------------------------------------------------
alter table public.admission_leads
  add column if not exists mobile_normalized text
  generated always as (regexp_replace(coalesce(mobile, ''), '\D', '', 'g')) stored;

alter table public.admission_leads
  add column if not exists email_normalized text
  generated always as (
    nullif(lower(btrim(coalesce(email, ''))), '')
  ) stored;

create index if not exists admission_leads_open_mobile_norm_idx
  on public.admission_leads (institution_id, mobile_normalized)
  where status not in ('CLOSED', 'NOT_INTERESTED');

create index if not exists admission_leads_open_email_norm_idx
  on public.admission_leads (institution_id, email_normalized)
  where email_normalized is not null
    and status not in ('CLOSED', 'NOT_INTERESTED');

-- ---------------------------------------------------------------------------
-- Concurrent-safe intake create (advisory locks + indexed duplicate lookup)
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
  v_mobile_norm text := regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g');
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
  if length(v_mobile_norm) < 10 or length(v_mobile_norm) > 15 then
    raise exception 'ADMISSIONS_VALIDATION: mobile is invalid';
  end if;

  -- Transaction-scoped advisory locks serialize concurrent intakes for same keys.
  v_mobile_lock := hashtextextended(p_institution_id::text || ':m:' || v_mobile_norm, 0);
  perform pg_advisory_xact_lock(v_mobile_lock);
  if v_email_norm is not null then
    v_email_lock := hashtextextended(p_institution_id::text || ':e:' || v_email_norm, 0);
    perform pg_advisory_xact_lock(v_email_lock);
  end if;

  -- External lead id idempotency (when provided)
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
    and mobile_normalized = v_mobile_norm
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
    v_email_norm, v_mobile_norm,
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
    -- Concurrent external id insert lost the race — treat as duplicate.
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

-- Keep prior intake create for compatibility but prefer the resolve RPC above.
-- ---------------------------------------------------------------------------
-- Distributed API rate limit (multi-instance safe via Postgres)
-- ---------------------------------------------------------------------------
create table if not exists public.admission_api_rate_buckets (
  bucket_key text primary key,
  window_starts_at timestamptz not null,
  request_count integer not null default 0,
  expires_at timestamptz not null,
  constraint admission_api_rate_buckets_count_check check (request_count >= 0)
);

create index if not exists admission_api_rate_buckets_expires_idx
  on public.admission_api_rate_buckets (expires_at);

alter table public.admission_api_rate_buckets enable row level security;
alter table public.admission_api_rate_buckets force row level security;
revoke all on table public.admission_api_rate_buckets from public, anon, authenticated;
-- service role only

create or replace function public.admissions_consume_rate_limit(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(secs => greatest(p_window_seconds, 1));
  v_row public.admission_api_rate_buckets%rowtype;
  v_allowed boolean := false;
begin
  if p_bucket_key is null or length(btrim(p_bucket_key)) = 0 then
    return false;
  end if;
  if p_limit is null or p_limit < 1 then
    return false;
  end if;

  -- Opportunistic cleanup of expired buckets (bounded).
  delete from public.admission_api_rate_buckets
  where expires_at < v_now
    and bucket_key in (
      select bucket_key from public.admission_api_rate_buckets
      where expires_at < v_now
      limit 50
    );

  insert into public.admission_api_rate_buckets (bucket_key, window_starts_at, request_count, expires_at)
  values (p_bucket_key, v_now, 1, v_now + v_window)
  on conflict (bucket_key) do update
    set request_count = case
          when admission_api_rate_buckets.expires_at <= v_now then 1
          else admission_api_rate_buckets.request_count + 1
        end,
        window_starts_at = case
          when admission_api_rate_buckets.expires_at <= v_now then v_now
          else admission_api_rate_buckets.window_starts_at
        end,
        expires_at = case
          when admission_api_rate_buckets.expires_at <= v_now then v_now + v_window
          else admission_api_rate_buckets.expires_at
        end
  returning * into v_row;

  v_allowed := v_row.request_count <= p_limit;
  return v_allowed;
end;
$$;

revoke all on function public.admissions_consume_rate_limit(text, integer, integer)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Import batch column mapping (persist mapping used for preview/confirm)
-- ---------------------------------------------------------------------------
alter table public.admission_lead_import_batches
  add column if not exists column_mapping jsonb not null default '{}'::jsonb;
