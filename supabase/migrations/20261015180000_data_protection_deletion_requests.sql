-- Data Protection Phase 2: deletion review requests and approvals.
-- Approval is a governance decision only. No purge, soft-delete mutation,
-- archive change, storage delete, or outbound communication.

-- ---------------------------------------------------------------------------
-- Reference counters — ISSM-DR-{YYYY}-{000001}
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_deletion_request_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint data_protection_dr_counters_year_check check (
    year_label >= 2000 and year_label <= 2100
  ),
  constraint data_protection_dr_counters_value_check check (last_value >= 0)
);

alter table public.data_protection_deletion_request_counters enable row level security;
alter table public.data_protection_deletion_request_counters force row level security;
revoke all on table public.data_protection_deletion_request_counters
  from public, anon, authenticated;

create or replace function public.data_protection_next_deletion_request_reference(
  p_institution_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year integer := extract(year from now())::integer;
  v_next integer;
begin
  if p_institution_id is null then
    raise exception 'DATA_PROTECTION_VALIDATION: institution is required';
  end if;

  insert into public.data_protection_deletion_request_counters (
    institution_id, year_label, last_value, updated_at
  ) values (
    p_institution_id, v_year, 1, now()
  )
  on conflict (institution_id, year_label) do update
    set last_value = public.data_protection_deletion_request_counters.last_value + 1,
        updated_at = now()
  returning last_value into v_next;

  return 'ISSM-DR-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$$;

revoke all on function public.data_protection_next_deletion_request_reference(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Requests table
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  request_reference text not null,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  record_type text not null default 'ADMISSIONS_LEAD',
  target_lead_id uuid not null references public.admission_leads (id) on delete restrict,
  requester_user_id uuid not null references public.users (id) on delete restrict,
  request_reason text not null,
  status text not null default 'PENDING',
  requested_at timestamptz not null default now(),
  reviewer_user_id uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  decision_reason text,
  cancelled_by_user_id uuid references public.users (id) on delete restrict,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_deletion_requests_reference_unique unique (request_reference),
  constraint data_protection_deletion_requests_record_type_check check (
    record_type = 'ADMISSIONS_LEAD'
  ),
  constraint data_protection_deletion_requests_status_check check (
    status in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')
  ),
  constraint data_protection_deletion_requests_reason_not_blank check (
    length(btrim(request_reason)) >= 10
  ),
  constraint data_protection_deletion_requests_reference_not_blank check (
    length(btrim(request_reference)) > 0
  ),
  constraint data_protection_deletion_requests_pending_shape check (
    status <> 'PENDING'
    or (
      reviewer_user_id is null
      and reviewed_at is null
      and decision_reason is null
      and cancelled_by_user_id is null
      and cancelled_at is null
    )
  ),
  constraint data_protection_deletion_requests_approved_shape check (
    status <> 'APPROVED'
    or (
      reviewer_user_id is not null
      and reviewed_at is not null
      and decision_reason is not null
      and length(btrim(decision_reason)) >= 10
      and cancelled_by_user_id is null
      and cancelled_at is null
    )
  ),
  constraint data_protection_deletion_requests_rejected_shape check (
    status <> 'REJECTED'
    or (
      reviewer_user_id is not null
      and reviewed_at is not null
      and decision_reason is not null
      and length(btrim(decision_reason)) >= 10
      and cancelled_by_user_id is null
      and cancelled_at is null
    )
  ),
  constraint data_protection_deletion_requests_cancelled_shape check (
    status <> 'CANCELLED'
    or (
      cancelled_by_user_id is not null
      and cancelled_at is not null
      and reviewer_user_id is null
      and reviewed_at is null
    )
  )
);

create unique index if not exists data_protection_deletion_requests_pending_lead_uidx
  on public.data_protection_deletion_requests (target_lead_id, record_type)
  where status = 'PENDING';

create index if not exists data_protection_deletion_requests_inst_status_idx
  on public.data_protection_deletion_requests (institution_id, status, requested_at desc);

create index if not exists data_protection_deletion_requests_requester_idx
  on public.data_protection_deletion_requests (requester_user_id, requested_at desc);

create index if not exists data_protection_deletion_requests_lead_idx
  on public.data_protection_deletion_requests (target_lead_id, requested_at desc);

create index if not exists data_protection_deletion_requests_requested_at_idx
  on public.data_protection_deletion_requests (requested_at desc);

comment on table public.data_protection_deletion_requests is
  'Data Protection Phase 2 deletion review requests. APPROVED is governance only — never a purge grant.';

alter table public.data_protection_deletion_requests enable row level security;
alter table public.data_protection_deletion_requests force row level security;
revoke all on table public.data_protection_deletion_requests
  from public, anon, authenticated;

-- Direct table access is denied; RPCs are the only client entry points.
-- No SELECT/INSERT/UPDATE/DELETE grants to authenticated.

-- ---------------------------------------------------------------------------
-- Audit helper (internal)
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_write_deletion_request_audit(
  p_institution_id uuid,
  p_request_id uuid,
  p_lead_id uuid,
  p_action text,
  p_result text,
  p_correlation_id text,
  p_reason text,
  p_actor_role text,
  p_request_reference text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_institution_id is null or auth.uid() is null then
    raise exception 'DATA_PROTECTION_AUDIT: institution and actor are required';
  end if;

  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_json,
    reason,
    request_id,
    metadata
  ) values (
    p_institution_id,
    auth.uid(),
    coalesce(nullif(btrim(p_actor_role), ''), 'UNKNOWN'),
    p_action,
    'DATA_PROTECTION_DELETION_REQUEST',
    p_request_id,
    jsonb_build_object(
      'result', p_result,
      'requestReference', p_request_reference,
      'targetLeadId', p_lead_id,
      'recordType', 'ADMISSIONS_LEAD'
    ),
    nullif(btrim(coalesce(p_reason, '')), ''),
    p_correlation_id,
    jsonb_build_object(
      'module', 'DATA_PROTECTION',
      'phase', 2
    )
  );
end;
$$;

revoke all on function public.data_protection_write_deletion_request_audit(
  uuid, uuid, uuid, text, text, text, text, text, text
) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Eligibility helper (internal). Current DB state — not snapshot-only.
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_deletion_request_eligibility(
  p_lead_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
begin
  if p_lead_id is null then
    return 'NOT_FOUND';
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id;

  if not found then
    return 'NOT_FOUND';
  end if;

  if v_lead.deleted_at is null then
    return 'LEAD_RESTORED';
  end if;

  if not exists (
    select 1
    from public.admission_deleted_leads a
    where a.lead_id = p_lead_id
  ) then
    return 'ARCHIVE_MISSING';
  end if;

  return 'ELIGIBLE';
end;
$$;

revoke all on function public.data_protection_deletion_request_eligibility(uuid)
  from public, anon, authenticated;

create or replace function public.data_protection_deletion_request_dependency_warnings(
  p_lead_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lead public.admission_leads%rowtype;
  v_warnings jsonb := '[]'::jsonb;
  v_before text;
begin
  select * into v_lead from public.admission_leads where id = p_lead_id;
  if not found then
    return jsonb_build_array('Lead was not found.');
  end if;

  select a.status_before into v_before
  from public.admission_deleted_leads a
  where a.lead_id = p_lead_id;

  if v_lead.status = 'CONVERTED'
     or v_lead.converted_application_id is not null
     or v_lead.converted_applicant_id is not null
     or v_before = 'CONVERTED' then
    v_warnings := v_warnings || jsonb_build_array(
      'This lead is tied to an application or applicant. Approval does not delete those records.'
    );
  end if;

  if exists (
    select 1
    from public.admission_leads other
    where other.institution_id = v_lead.institution_id
      and other.id <> v_lead.id
      and other.deleted_at is null
      and (
        (
          nullif(v_lead.mobile_normalized, '') is not null
          and other.mobile_normalized = v_lead.mobile_normalized
        )
        or (
          v_lead.email_normalized is not null
          and other.email_normalized = v_lead.email_normalized
        )
      )
  ) then
    v_warnings := v_warnings || jsonb_build_array(
      'Another active lead shares contact details. Approval does not resolve duplicates.'
    );
  end if;

  v_warnings := v_warnings || jsonb_build_array('Retention policy not configured.');
  v_warnings := v_warnings || jsonb_build_array(
    'This approval does not permanently delete the record.'
  );

  return v_warnings;
end;
$$;

revoke all on function public.data_protection_deletion_request_dependency_warnings(uuid)
  from public, anon, authenticated;

create or replace function public.data_protection_actor_role_label()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.is_canonical_global_super_admin() then
    return 'GLOBAL_SUPER_ADMIN';
  end if;
  if public.is_admissions_module_admin() then
    return 'ADMISSIONS_MODULE_ADMIN';
  end if;
  if exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = auth.uid()
      and m.institution_id = public.current_app_user_institution_id()
      and m.status = 'ACTIVE'
      and m.role_code = 'ADMISSIONS_ADMIN'
  ) then
    return 'ADMISSIONS_ADMIN';
  end if;
  if exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = auth.uid()
      and m.institution_id = public.current_app_user_institution_id()
      and m.status = 'ACTIVE'
      and m.role_code = 'ADMISSIONS_MANAGER'
  ) then
    return 'ADMISSIONS_MANAGER';
  end if;
  if exists (
    select 1
    from public.admissions_staff_memberships m
    where m.user_id = auth.uid()
      and m.institution_id = public.current_app_user_institution_id()
      and m.status = 'ACTIVE'
      and m.role_code = 'COUNSELLOR'
  ) then
    return 'COUNSELLOR';
  end if;
  return 'AUTHENTICATED';
end;
$$;

revoke all on function public.data_protection_actor_role_label()
  from public, anon, authenticated;

create or replace function public.data_protection_can_view_deletion_request(
  p_requester_user_id uuid,
  p_institution_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_canonical_global_super_admin()
    or (
      public.is_admissions_leads_writer()
      and p_institution_id = public.current_app_user_institution_id()
      and (
        p_requester_user_id = auth.uid()
        or public.is_admissions_module_admin()
        or exists (
          select 1
          from public.admissions_staff_memberships m
          where m.user_id = auth.uid()
            and m.institution_id = public.current_app_user_institution_id()
            and m.status = 'ACTIVE'
            and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER')
        )
      )
    );
$$;

revoke all on function public.data_protection_can_view_deletion_request(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Create request
-- ---------------------------------------------------------------------------
create or replace function public.create_data_protection_deletion_request(
  p_lead_id uuid,
  p_reason text,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_lead public.admission_leads%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_eligibility text;
  v_correlation text;
  v_reference text;
  v_row public.data_protection_deletion_requests%rowtype;
  v_existing public.data_protection_deletion_requests%rowtype;
  v_actor_role text;
begin
  if p_client_request_id is not null and p_client_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_correlation := p_client_request_id;
  else
    v_correlation := gen_random_uuid()::text;
  end if;

  if auth.uid() is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if length(v_reason) < 10 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Provide a meaningful review reason (at least 10 characters).',
      'requestId', v_correlation
    );
  end if;

  if p_lead_id is null then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  select * into v_lead
  from public.admission_leads
  where id = p_lead_id
  for update;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  if v_lead.institution_id is distinct from v_inst then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  v_eligibility := public.data_protection_deletion_request_eligibility(p_lead_id);
  if v_eligibility = 'LEAD_RESTORED' then
    return jsonb_build_object(
      'code', 'LEAD_NOT_DELETED',
      'requestId', v_correlation
    );
  end if;
  if v_eligibility = 'ARCHIVE_MISSING' then
    return jsonb_build_object(
      'code', 'ARCHIVE_MISSING',
      'requestId', v_correlation
    );
  end if;
  if v_eligibility <> 'ELIGIBLE' then
    return jsonb_build_object('code', v_eligibility, 'requestId', v_correlation);
  end if;

  select * into v_existing
  from public.data_protection_deletion_requests r
  where r.target_lead_id = p_lead_id
    and r.record_type = 'ADMISSIONS_LEAD'
    and r.status = 'PENDING'
  for update;

  if found then
    return jsonb_build_object(
      'code', 'DUPLICATE_PENDING',
      'requestId', v_correlation,
      'id', v_existing.id,
      'requestReference', v_existing.request_reference,
      'status', v_existing.status
    );
  end if;

  v_reference := public.data_protection_next_deletion_request_reference(v_inst);
  v_actor_role := public.data_protection_actor_role_label();

  insert into public.data_protection_deletion_requests (
    request_reference,
    institution_id,
    record_type,
    target_lead_id,
    requester_user_id,
    request_reason,
    status,
    requested_at
  ) values (
    v_reference,
    v_inst,
    'ADMISSIONS_LEAD',
    p_lead_id,
    auth.uid(),
    v_reason,
    'PENDING',
    now()
  )
  returning * into v_row;

  perform public.data_protection_write_deletion_request_audit(
    v_inst,
    v_row.id,
    p_lead_id,
    'DELETION_REQUEST_CREATED',
    'CREATED',
    v_correlation,
    v_reason,
    v_actor_role,
    v_reference
  );

  return jsonb_build_object(
    'code', 'CREATED',
    'requestId', v_correlation,
    'id', v_row.id,
    'requestReference', v_row.request_reference,
    'status', v_row.status,
    'leadId', v_row.target_lead_id,
    'institutionId', v_row.institution_id
  );
end;
$$;

revoke all on function public.create_data_protection_deletion_request(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.create_data_protection_deletion_request(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Staff: institution-scoped soft-deleted leads for request submission
-- ---------------------------------------------------------------------------
create or replace function public.list_admissions_deleted_leads_for_deletion_request(
  p_search text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_admissions_leads_writer() or v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by_name,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.request_reference
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_reference,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_request_id,
      (
        select r.requester_user_id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_requester_id
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
      )
  )
  select count(*) into v_total from base;

  with base as (
    select
      a.lead_id,
      a.lead_number,
      a.display_name,
      coalesce(l.source, a.source) as source,
      a.deleted_at,
      a.deleted_by_name,
      public.data_protection_deletion_request_eligibility(a.lead_id) as eligibility,
      (
        select r.request_reference
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_reference,
      (
        select r.id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_request_id,
      (
        select r.requester_user_id
        from public.data_protection_deletion_requests r
        where r.target_lead_id = a.lead_id
          and r.record_type = 'ADMISSIONS_LEAD'
          and r.status = 'PENDING'
        limit 1
      ) as pending_requester_id
    from public.admission_deleted_leads a
    join public.admission_leads l on l.id = a.lead_id
    where a.institution_id = v_inst
      and l.deleted_at is not null
      and (
        v_like is null
        or a.lead_number ilike v_like escape '\'
        or a.display_name ilike v_like escape '\'
      )
  )
  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        lead_id as "leadId",
        lead_number as "leadNumber",
        display_name as "displayName",
        source,
        deleted_at as "deletedAt",
        deleted_by_name as "deletedByName",
        eligibility,
        pending_reference as "pendingRequestReference",
        pending_request_id as "pendingRequestId",
        (pending_requester_id = auth.uid()) as "pendingIsOwn",
        row_number() over (order by deleted_at desc, lead_id asc) as ord
      from base
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutionId', v_inst
  );
end;
$$;

revoke all on function public.list_admissions_deleted_leads_for_deletion_request(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_admissions_deleted_leads_for_deletion_request(text, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- List requests (GSA: all; writers: own institution with view rules)
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_deletion_requests(
  p_search text default null,
  p_institution_id uuid default null,
  p_requester_id uuid default null,
  p_requested_from date default null,
  p_requested_to date default null,
  p_status text default 'ALL',
  p_record_type text default 'ALL',
  p_sort text default 'requested_desc',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_is_gsa boolean := public.is_canonical_global_super_admin();
  v_is_writer boolean := public.is_admissions_leads_writer();
  v_inst uuid := public.current_app_user_institution_id();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := coalesce(nullif(btrim(p_status), ''), 'ALL');
  v_record_type text := coalesce(nullif(btrim(p_record_type), ''), 'ALL');
  v_sort text := coalesce(nullif(btrim(p_sort), ''), 'requested_desc');
  v_search text := nullif(btrim(p_search), '');
  v_like text;
  v_total integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_institutions jsonb := '[]'::jsonb;
  v_requesters jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or (not v_is_gsa and not v_is_writer) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if not v_is_gsa and v_inst is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if v_status not in ('ALL', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') then
    v_status := 'ALL';
  end if;
  if v_record_type not in ('ALL', 'ADMISSIONS_LEAD') then
    v_record_type := 'ALL';
  end if;
  if v_sort not in ('requested_desc', 'requested_asc', 'reference') then
    v_sort := 'requested_desc';
  end if;
  if v_search is not null then
    v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with scoped as (
    select
      r.*,
      i.name as institution_name,
      l.lead_number,
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as display_name,
      ru.full_name as requester_name,
      rv.full_name as reviewer_name
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    join public.users ru on ru.id = r.requester_user_id
    left join public.users rv on rv.id = r.reviewer_user_id
    where (
      v_is_gsa
      or (
        r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
      )
    )
  )
  select jsonb_build_object(
    'pending', count(*) filter (where status = 'PENDING'),
    'approved', count(*) filter (where status = 'APPROVED'),
    'rejected', count(*) filter (where status = 'REJECTED'),
    'cancelled', count(*) filter (where status = 'CANCELLED'),
    'total', count(*)
  )
  into v_summary
  from scoped;

  if v_is_gsa then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
    into v_institutions
    from (
      select distinct i.id, i.name
      from public.data_protection_deletion_requests r
      join public.institutions i on i.id = r.institution_id
    ) institutions;

    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
    into v_requesters
    from (
      select distinct r.requester_user_id as id, u.full_name as name
      from public.data_protection_deletion_requests r
      join public.users u on u.id = r.requester_user_id
    ) requesters;
  else
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]'::jsonb)
    into v_requesters
    from (
      select distinct r.requester_user_id as id, u.full_name as name
      from public.data_protection_deletion_requests r
      join public.users u on u.id = r.requester_user_id
      where r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
    ) requesters;
  end if;

  with scoped as (
    select
      r.*,
      i.name as institution_name,
      l.lead_number,
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as display_name,
      ru.full_name as requester_name
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    join public.users ru on ru.id = r.requester_user_id
    where (
      v_is_gsa
      or (
        r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
      )
    )
      and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
      and (not v_is_gsa or p_institution_id is null or r.institution_id = p_institution_id)
      and (p_requester_id is null or r.requester_user_id = p_requester_id)
      and (p_requested_from is null or r.requested_at >= p_requested_from::timestamptz)
      and (p_requested_to is null or r.requested_at < (p_requested_to::timestamptz + interval '1 day'))
      and (v_status = 'ALL' or r.status = v_status)
      and (v_record_type = 'ALL' or r.record_type = v_record_type)
      and (
        v_like is null
        or r.request_reference ilike v_like escape '\'
        or l.lead_number ilike v_like escape '\'
        or coalesce(a.display_name, '') ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  )
  select count(*) into v_total from scoped;

  with scoped as (
    select
      r.*,
      i.name as institution_name,
      l.lead_number,
      coalesce(a.display_name, btrim(l.first_name || ' ' || l.last_name)) as display_name,
      ru.full_name as requester_name
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    join public.admission_leads l on l.id = r.target_lead_id
    left join public.admission_deleted_leads a on a.lead_id = r.target_lead_id
    join public.users ru on ru.id = r.requester_user_id
    where (
      v_is_gsa
      or (
        r.institution_id = v_inst
        and public.data_protection_can_view_deletion_request(r.requester_user_id, r.institution_id)
      )
    )
      and (v_is_gsa or p_institution_id is null or p_institution_id = v_inst)
      and (not v_is_gsa or p_institution_id is null or r.institution_id = p_institution_id)
      and (p_requester_id is null or r.requester_user_id = p_requester_id)
      and (p_requested_from is null or r.requested_at >= p_requested_from::timestamptz)
      and (p_requested_to is null or r.requested_at < (p_requested_to::timestamptz + interval '1 day'))
      and (v_status = 'ALL' or r.status = v_status)
      and (v_record_type = 'ALL' or r.record_type = v_record_type)
      and (
        v_like is null
        or r.request_reference ilike v_like escape '\'
        or l.lead_number ilike v_like escape '\'
        or coalesce(a.display_name, '') ilike v_like escape '\'
        or i.name ilike v_like escape '\'
      )
  )
  select coalesce(jsonb_agg(to_jsonb(page_rows) - 'ord' order by page_rows.ord), '[]'::jsonb)
  into v_items
  from (
    select *
    from (
      select
        id,
        request_reference as "requestReference",
        record_type as "recordType",
        institution_id as "institutionId",
        institution_name as "institutionName",
        target_lead_id as "leadId",
        lead_number as "leadNumber",
        display_name as "displayName",
        requester_user_id as "requesterUserId",
        requester_name as "requesterName",
        left(request_reason, 120) as "reasonSummary",
        status,
        requested_at as "requestedAt",
        reviewed_at as "reviewedAt",
        (requester_user_id = auth.uid()) as "isOwn",
        row_number() over (
          order by
            case when v_sort = 'requested_asc' then requested_at end asc,
            case when v_sort = 'requested_desc' then requested_at end desc,
            case when v_sort = 'reference' then request_reference end asc,
            id asc
        ) as ord
      from scoped
    ) numbered
    where numbered.ord > v_offset
      and numbered.ord <= v_offset + v_limit
  ) page_rows;

  return jsonb_build_object(
    'code', 'OK',
    'summary', v_summary,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items,
    'institutions', v_institutions,
    'requesters', v_requesters,
    'viewerIsGlobalSuperAdmin', v_is_gsa
  );
end;
$$;

revoke all on function public.list_data_protection_deletion_requests(
  text, uuid, uuid, date, date, text, text, text, integer, integer
) from public, anon, authenticated;
grant execute on function public.list_data_protection_deletion_requests(
  text, uuid, uuid, date, date, text, text, text, integer, integer
) to authenticated;

-- ---------------------------------------------------------------------------
-- Preview / impact
-- ---------------------------------------------------------------------------
create or replace function public.preview_data_protection_deletion_request(
  p_request_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_deletion_requests%rowtype;
  v_lead public.admission_leads%rowtype;
  v_archive public.admission_deleted_leads%rowtype;
  v_institution_name text;
  v_requester_name text;
  v_reviewer_name text;
  v_eligibility text;
  v_decision_eligible boolean := false;
  v_warnings jsonb;
  v_audit jsonb := '[]'::jsonb;
  v_apps integer := 0;
  v_followups integer := 0;
  v_calls integer := 0;
begin
  if auth.uid() is null then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  if p_request_id is null then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  select * into v_row
  from public.data_protection_deletion_requests
  where id = p_request_id;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND');
  end if;

  if not public.data_protection_can_view_deletion_request(
    v_row.requester_user_id,
    v_row.institution_id
  ) then
    return jsonb_build_object('code', 'NOT_AUTHORIZED');
  end if;

  select * into v_lead from public.admission_leads where id = v_row.target_lead_id;
  select * into v_archive from public.admission_deleted_leads where lead_id = v_row.target_lead_id;
  select i.name into v_institution_name from public.institutions i where i.id = v_row.institution_id;
  select u.full_name into v_requester_name from public.users u where u.id = v_row.requester_user_id;
  if v_row.reviewer_user_id is not null then
    select u.full_name into v_reviewer_name from public.users u where u.id = v_row.reviewer_user_id;
  end if;

  v_eligibility := public.data_protection_deletion_request_eligibility(v_row.target_lead_id);
  v_warnings := public.data_protection_deletion_request_dependency_warnings(v_row.target_lead_id);

  if v_row.status = 'PENDING'
     and v_eligibility = 'ELIGIBLE'
     and public.is_canonical_global_super_admin()
     and v_row.requester_user_id is distinct from auth.uid() then
    v_decision_eligible := true;
  end if;

  if v_row.status = 'PENDING' and v_eligibility = 'LEAD_RESTORED' then
    v_warnings := jsonb_build_array(
      'This lead has been restored and is no longer eligible for approval.'
    ) || v_warnings;
  end if;

  select count(*) into v_followups
  from public.admission_lead_followups f where f.lead_id = v_row.target_lead_id;
  select count(*) into v_calls
  from public.admission_lead_calls c where c.lead_id = v_row.target_lead_id;
  if v_lead.converted_application_id is not null then
    v_apps := 1;
  end if;

  select coalesce(jsonb_agg(row_to_json(h)::jsonb), '[]'::jsonb)
  into v_audit
  from (
    select
      al.created_at as at,
      al.action,
      al.after_json ->> 'result' as result,
      al.actor_role as role,
      al.reason,
      al.request_id as "requestId"
    from public.audit_logs al
    where al.entity_type = 'DATA_PROTECTION_DELETION_REQUEST'
      and al.entity_id = v_row.id
      and al.action in (
        'DELETION_REQUEST_CREATED',
        'DELETION_REQUEST_APPROVED',
        'DELETION_REQUEST_REJECTED',
        'DELETION_REQUEST_CANCELLED'
      )
    order by al.created_at desc
    limit 30
  ) h;

  return jsonb_build_object(
    'code', 'OK',
    'id', v_row.id,
    'requestReference', v_row.request_reference,
    'recordType', v_row.record_type,
    'status', v_row.status,
    'leadId', v_row.target_lead_id,
    'leadNumber', coalesce(v_archive.lead_number, v_lead.lead_number),
    'displayName', coalesce(v_archive.display_name, btrim(v_lead.first_name || ' ' || v_lead.last_name)),
    'institutionId', v_row.institution_id,
    'institutionName', v_institution_name,
    'requesterUserId', v_row.requester_user_id,
    'requesterName', v_requester_name,
    'requestedAt', v_row.requested_at,
    'requestReason', v_row.request_reason,
    'reviewerUserId', v_row.reviewer_user_id,
    'reviewerName', v_reviewer_name,
    'reviewedAt', v_row.reviewed_at,
    'decisionReason', v_row.decision_reason,
    'cancelledAt', v_row.cancelled_at,
    'softDeleted', v_lead.deleted_at is not null,
    'deletedAt', coalesce(v_lead.deleted_at, v_archive.deleted_at),
    'source', coalesce(v_lead.source, v_archive.source),
    'eligibility', v_eligibility,
    'decisionEligible', v_decision_eligible,
    'canCancel', (
      v_row.status = 'PENDING'
      and v_row.requester_user_id = auth.uid()
      and public.is_admissions_leads_writer()
    ),
    'canApprove', v_decision_eligible,
    'canReject', (
      v_row.status = 'PENDING'
      and public.is_canonical_global_super_admin()
      and v_row.requester_user_id is distinct from auth.uid()
    ),
    'retentionNote', 'Retention policy not configured.',
    'purgeAuthorized', false,
    'dependencies', jsonb_build_object(
      'applications', v_apps,
      'convertedApplicant', v_lead.converted_applicant_id is not null,
      'followups', v_followups,
      'calls', v_calls
    ),
    'warnings', v_warnings,
    'expectedOutcome', case
      when v_row.status = 'APPROVED' then
        'Administrative review was approved. The lead remains soft-deleted. No permanent deletion occurred.'
      when v_row.status = 'REJECTED' then
        'Administrative review was rejected. The lead remains soft-deleted.'
      when v_row.status = 'CANCELLED' then
        'The requester cancelled this review. The lead remains soft-deleted.'
      when v_eligibility = 'LEAD_RESTORED' then
        'The lead is active again. This pending request cannot be approved.'
      else
        'Approval records a governance decision only. It does not permanently delete the record.'
    end,
    'audit', v_audit
  );
end;
$$;

revoke all on function public.preview_data_protection_deletion_request(uuid)
  from public, anon, authenticated;
grant execute on function public.preview_data_protection_deletion_request(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Approve (governance only)
-- ---------------------------------------------------------------------------
create or replace function public.approve_data_protection_deletion_request(
  p_request_id uuid,
  p_decision_reason text,
  p_confirm_reference text,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_deletion_requests%rowtype;
  v_reason text := btrim(coalesce(p_decision_reason, ''));
  v_confirm text := btrim(coalesce(p_confirm_reference, ''));
  v_correlation text;
  v_eligibility text;
  v_lock_key bigint;
  v_lead_deleted_at timestamptz;
  v_lead_status text;
  v_converted_app uuid;
  v_converted_applicant uuid;
begin
  if p_client_request_id is not null and p_client_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_correlation := p_client_request_id;
  else
    v_correlation := gen_random_uuid()::text;
  end if;

  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if length(v_reason) < 10 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Provide a review reason (at least 10 characters).',
      'requestId', v_correlation
    );
  end if;

  if p_request_id is null then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  v_lock_key := hashtext('dp-dr-approve:' || p_request_id::text);
  perform pg_advisory_xact_lock(v_lock_key);

  select * into v_row
  from public.data_protection_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  if v_row.status = 'APPROVED'
     and v_row.reviewer_user_id = auth.uid()
     and v_confirm = v_row.request_reference then
    return jsonb_build_object(
      'code', 'ALREADY_APPROVED',
      'requestId', v_correlation,
      'id', v_row.id,
      'requestReference', v_row.request_reference,
      'status', v_row.status,
      'idempotent', true
    );
  end if;

  if v_row.status <> 'PENDING' then
    return jsonb_build_object(
      'code', 'INVALID_STATE',
      'requestId', v_correlation,
      'status', v_row.status
    );
  end if;

  if v_row.requester_user_id = auth.uid() then
    return jsonb_build_object(
      'code', 'SELF_APPROVAL_DENIED',
      'requestId', v_correlation,
      'id', v_row.id,
      'requestReference', v_row.request_reference
    );
  end if;

  if v_confirm is distinct from v_row.request_reference then
    return jsonb_build_object(
      'code', 'CONFIRMATION_MISMATCH',
      'requestId', v_correlation,
      'id', v_row.id,
      'requestReference', v_row.request_reference
    );
  end if;

  v_eligibility := public.data_protection_deletion_request_eligibility(v_row.target_lead_id);
  if v_eligibility <> 'ELIGIBLE' then
    return jsonb_build_object(
      'code', v_eligibility,
      'requestId', v_correlation,
      'id', v_row.id,
      'requestReference', v_row.request_reference,
      'status', v_row.status
    );
  end if;

  -- Capture lead state for audit assertions; do not mutate.
  select l.deleted_at, l.status, l.converted_application_id, l.converted_applicant_id
  into v_lead_deleted_at, v_lead_status, v_converted_app, v_converted_applicant
  from public.admission_leads l
  where l.id = v_row.target_lead_id
  for update;

  update public.data_protection_deletion_requests
  set
    status = 'APPROVED',
    reviewer_user_id = auth.uid(),
    reviewed_at = now(),
    decision_reason = v_reason,
    updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_deletion_request_audit(
    v_row.institution_id,
    v_row.id,
    v_row.target_lead_id,
    'DELETION_REQUEST_APPROVED',
    'APPROVED',
    v_correlation,
    v_reason,
    'GLOBAL_SUPER_ADMIN',
    v_row.request_reference
  );

  -- Re-read lead to prove no mutation in this transaction path.
  if exists (
    select 1
    from public.admission_leads l
    where l.id = v_row.target_lead_id
      and (
        l.deleted_at is distinct from v_lead_deleted_at
        or l.status is distinct from v_lead_status
        or l.converted_application_id is distinct from v_converted_app
        or l.converted_applicant_id is distinct from v_converted_applicant
      )
  ) then
    raise exception 'DATA_PROTECTION_INVARIANT: approval must not mutate lead rows';
  end if;

  return jsonb_build_object(
    'code', 'APPROVED',
    'requestId', v_correlation,
    'id', v_row.id,
    'requestReference', v_row.request_reference,
    'status', v_row.status,
    'purgeAuthorized', false,
    'idempotent', false
  );
end;
$$;

revoke all on function public.approve_data_protection_deletion_request(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.approve_data_protection_deletion_request(uuid, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Reject
-- ---------------------------------------------------------------------------
create or replace function public.reject_data_protection_deletion_request(
  p_request_id uuid,
  p_decision_reason text,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_deletion_requests%rowtype;
  v_reason text := btrim(coalesce(p_decision_reason, ''));
  v_correlation text;
  v_lock_key bigint;
begin
  if p_client_request_id is not null and p_client_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_correlation := p_client_request_id;
  else
    v_correlation := gen_random_uuid()::text;
  end if;

  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if length(v_reason) < 10 then
    return jsonb_build_object(
      'code', 'VALIDATION_ERROR',
      'message', 'Provide a rejection reason (at least 10 characters).',
      'requestId', v_correlation
    );
  end if;

  if p_request_id is null then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  v_lock_key := hashtext('dp-dr-reject:' || p_request_id::text);
  perform pg_advisory_xact_lock(v_lock_key);

  select * into v_row
  from public.data_protection_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  if v_row.status = 'REJECTED'
     and v_row.reviewer_user_id = auth.uid() then
    return jsonb_build_object(
      'code', 'ALREADY_REJECTED',
      'requestId', v_correlation,
      'id', v_row.id,
      'requestReference', v_row.request_reference,
      'status', v_row.status,
      'idempotent', true
    );
  end if;

  if v_row.status <> 'PENDING' then
    return jsonb_build_object(
      'code', 'INVALID_STATE',
      'requestId', v_correlation,
      'status', v_row.status
    );
  end if;

  if v_row.requester_user_id = auth.uid() then
    return jsonb_build_object(
      'code', 'SELF_DECISION_DENIED',
      'requestId', v_correlation,
      'id', v_row.id,
      'requestReference', v_row.request_reference
    );
  end if;

  update public.data_protection_deletion_requests
  set
    status = 'REJECTED',
    reviewer_user_id = auth.uid(),
    reviewed_at = now(),
    decision_reason = v_reason,
    updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_deletion_request_audit(
    v_row.institution_id,
    v_row.id,
    v_row.target_lead_id,
    'DELETION_REQUEST_REJECTED',
    'REJECTED',
    v_correlation,
    v_reason,
    'GLOBAL_SUPER_ADMIN',
    v_row.request_reference
  );

  return jsonb_build_object(
    'code', 'REJECTED',
    'requestId', v_correlation,
    'id', v_row.id,
    'requestReference', v_row.request_reference,
    'status', v_row.status,
    'idempotent', false
  );
end;
$$;

revoke all on function public.reject_data_protection_deletion_request(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.reject_data_protection_deletion_request(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Cancel (requester only while PENDING)
-- ---------------------------------------------------------------------------
create or replace function public.cancel_data_protection_deletion_request(
  p_request_id uuid,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.data_protection_deletion_requests%rowtype;
  v_correlation text;
  v_lock_key bigint;
  v_actor_role text;
begin
  if p_client_request_id is not null and p_client_request_id ~ '^[A-Za-z0-9._:-]{8,80}$' then
    v_correlation := p_client_request_id;
  else
    v_correlation := gen_random_uuid()::text;
  end if;

  if auth.uid() is null or not public.is_admissions_leads_writer() then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if p_request_id is null then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  v_lock_key := hashtext('dp-dr-cancel:' || p_request_id::text);
  perform pg_advisory_xact_lock(v_lock_key);

  select * into v_row
  from public.data_protection_deletion_requests
  where id = p_request_id
  for update;

  if not found then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  if v_row.institution_id is distinct from public.current_app_user_institution_id() then
    return jsonb_build_object('code', 'NOT_FOUND', 'requestId', v_correlation);
  end if;

  if v_row.requester_user_id is distinct from auth.uid() then
    return jsonb_build_object('code', 'NOT_AUTHORIZED', 'requestId', v_correlation);
  end if;

  if v_row.status = 'CANCELLED'
     and v_row.cancelled_by_user_id = auth.uid() then
    return jsonb_build_object(
      'code', 'ALREADY_CANCELLED',
      'requestId', v_correlation,
      'id', v_row.id,
      'requestReference', v_row.request_reference,
      'status', v_row.status,
      'idempotent', true
    );
  end if;

  if v_row.status <> 'PENDING' then
    return jsonb_build_object(
      'code', 'INVALID_STATE',
      'requestId', v_correlation,
      'status', v_row.status
    );
  end if;

  v_actor_role := public.data_protection_actor_role_label();

  update public.data_protection_deletion_requests
  set
    status = 'CANCELLED',
    cancelled_by_user_id = auth.uid(),
    cancelled_at = now(),
    updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_deletion_request_audit(
    v_row.institution_id,
    v_row.id,
    v_row.target_lead_id,
    'DELETION_REQUEST_CANCELLED',
    'CANCELLED',
    v_correlation,
    null,
    v_actor_role,
    v_row.request_reference
  );

  return jsonb_build_object(
    'code', 'CANCELLED',
    'requestId', v_correlation,
    'id', v_row.id,
    'requestReference', v_row.request_reference,
    'status', v_row.status,
    'idempotent', false
  );
end;
$$;

revoke all on function public.cancel_data_protection_deletion_request(uuid, text)
  from public, anon, authenticated;
grant execute on function public.cancel_data_protection_deletion_request(uuid, text)
  to authenticated;
