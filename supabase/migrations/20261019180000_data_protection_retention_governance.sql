-- Data Protection Phase 5A — Retention policies, legal holds, deletion eligibility.
-- Governance foundation ONLY. Does NOT physically delete rows, Storage objects,
-- or archives. Does NOT enable Gate A/B Document Recovery. Does NOT grant purge.
--
-- Draft retention defaults are configurable application constants requiring
-- owner/legal approval before activation. This migration does not invent
-- legally mandatory retention periods.

-- ---------------------------------------------------------------------------
-- Record categories (Phase 5A supported set)
-- ---------------------------------------------------------------------------
-- ADMISSIONS_LEAD, ADMISSIONS_APPLICATION, ADMISSIONS_DOCUMENT,
-- STUDENT_RECORD, ACADEMIC_RECORD, PLACEMENT_RECORD, DELETION_REQUEST

-- ---------------------------------------------------------------------------
-- Retention policies
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_retention_policies (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  record_category text not null,
  retention_duration_days integer not null,
  retention_start_event text not null,
  applicable_statuses text[] not null default '{}'::text[],
  policy_status text not null default 'DRAFT',
  is_active boolean not null default false,
  effective_from date not null default (timezone('utc', now()))::date,
  policy_version integer not null default 1,
  requires_approval boolean not null default true,
  legal_hold_blocks_eligibility boolean not null default true,
  notes text,
  created_by uuid not null references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_retention_category_check check (
    record_category in (
      'ADMISSIONS_LEAD',
      'ADMISSIONS_APPLICATION',
      'ADMISSIONS_DOCUMENT',
      'STUDENT_RECORD',
      'ACADEMIC_RECORD',
      'PLACEMENT_RECORD',
      'DELETION_REQUEST'
    )
  ),
  constraint data_protection_retention_start_event_check check (
    retention_start_event in (
      'CREATED_AT',
      'DELETED_AT',
      'CLOSED_AT',
      'GRADUATION_AT',
      'LAST_ACTIVITY_AT',
      'CUSTOM_EVENT'
    )
  ),
  constraint data_protection_retention_status_check check (
    policy_status in ('DRAFT', 'ACTIVE', 'INACTIVE', 'SUPERSEDED')
  ),
  constraint data_protection_retention_duration_check check (
    retention_duration_days >= 1 and retention_duration_days <= 36500
  ),
  constraint data_protection_retention_version_check check (policy_version >= 1),
  constraint data_protection_retention_active_shape check (
    (policy_status = 'ACTIVE' and is_active is true)
    or (policy_status <> 'ACTIVE' and is_active is false)
  )
);

create unique index if not exists data_protection_retention_one_active_per_category_idx
  on public.data_protection_retention_policies (institution_id, record_category)
  where policy_status = 'ACTIVE';

create index if not exists data_protection_retention_institution_idx
  on public.data_protection_retention_policies (institution_id, record_category, policy_status);

create table if not exists public.data_protection_retention_policy_versions (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid not null references public.data_protection_retention_policies (id) on delete restrict,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  record_category text not null,
  policy_version integer not null,
  snapshot jsonb not null,
  changed_by uuid not null references public.users (id) on delete restrict,
  change_reason text not null,
  created_at timestamptz not null default now(),
  constraint data_protection_retention_version_hist_unique unique (policy_id, policy_version),
  constraint data_protection_retention_version_reason_check check (length(btrim(change_reason)) >= 10)
);

alter table public.data_protection_retention_policies enable row level security;
alter table public.data_protection_retention_policies force row level security;
revoke all on table public.data_protection_retention_policies from public, anon, authenticated, service_role;

alter table public.data_protection_retention_policy_versions enable row level security;
alter table public.data_protection_retention_policy_versions force row level security;
revoke all on table public.data_protection_retention_policy_versions from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Legal holds
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_legal_hold_counters (
  institution_id uuid not null references public.institutions (id) on delete restrict,
  year_label integer not null,
  last_value integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (institution_id, year_label),
  constraint data_protection_lh_counters_year_check check (
    year_label >= 2000 and year_label <= 2100
  ),
  constraint data_protection_lh_counters_value_check check (last_value >= 0)
);

alter table public.data_protection_legal_hold_counters enable row level security;
alter table public.data_protection_legal_hold_counters force row level security;
revoke all on table public.data_protection_legal_hold_counters from public, anon, authenticated, service_role;

create or replace function public.data_protection_next_legal_hold_reference(p_institution_id uuid)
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
  insert into public.data_protection_legal_hold_counters (
    institution_id, year_label, last_value, updated_at
  ) values (p_institution_id, v_year, 1, now())
  on conflict (institution_id, year_label) do update
    set last_value = public.data_protection_legal_hold_counters.last_value + 1,
        updated_at = now()
  returning last_value into v_next;
  return 'ISSM-LH-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$$;

revoke all on function public.data_protection_next_legal_hold_reference(uuid)
  from public, anon, authenticated;

create table if not exists public.data_protection_legal_holds (
  id uuid primary key default gen_random_uuid(),
  hold_reference text not null,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  title text not null,
  hold_reason text not null,
  scope_type text not null,
  record_category text,
  status text not null default 'PENDING_APPROVAL',
  authorized_owner_user_id uuid not null references public.users (id) on delete restrict,
  requested_by_user_id uuid not null references public.users (id) on delete restrict,
  approved_by_user_id uuid references public.users (id) on delete restrict,
  rejected_by_user_id uuid references public.users (id) on delete restrict,
  released_by_user_id uuid references public.users (id) on delete restrict,
  decision_reason text,
  start_at timestamptz,
  review_at date,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint data_protection_legal_holds_reference_unique unique (hold_reference),
  constraint data_protection_legal_holds_scope_check check (
    scope_type in ('INSTITUTION', 'RECORD_CATEGORY', 'RECORD_IDS')
  ),
  constraint data_protection_legal_holds_status_check check (
    status in ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'RELEASED', 'CANCELLED')
  ),
  constraint data_protection_legal_holds_reason_check check (length(btrim(hold_reason)) >= 10),
  constraint data_protection_legal_holds_title_check check (length(btrim(title)) >= 3),
  constraint data_protection_legal_holds_category_shape check (
    (scope_type = 'INSTITUTION' and record_category is null)
    or (
      scope_type in ('RECORD_CATEGORY', 'RECORD_IDS')
      and record_category in (
        'ADMISSIONS_LEAD',
        'ADMISSIONS_APPLICATION',
        'ADMISSIONS_DOCUMENT',
        'STUDENT_RECORD',
        'ACADEMIC_RECORD',
        'PLACEMENT_RECORD',
        'DELETION_REQUEST'
      )
    )
  )
);

create index if not exists data_protection_legal_holds_institution_status_idx
  on public.data_protection_legal_holds (institution_id, status, created_at desc);

create table if not exists public.data_protection_legal_hold_targets (
  id uuid primary key default gen_random_uuid(),
  hold_id uuid not null references public.data_protection_legal_holds (id) on delete restrict,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  record_category text not null,
  record_id uuid not null,
  created_at timestamptz not null default now(),
  constraint data_protection_legal_hold_targets_unique unique (hold_id, record_id),
  constraint data_protection_legal_hold_targets_category_check check (
    record_category in (
      'ADMISSIONS_LEAD',
      'ADMISSIONS_APPLICATION',
      'ADMISSIONS_DOCUMENT',
      'STUDENT_RECORD',
      'ACADEMIC_RECORD',
      'PLACEMENT_RECORD',
      'DELETION_REQUEST'
    )
  )
);

create index if not exists data_protection_legal_hold_targets_record_idx
  on public.data_protection_legal_hold_targets (institution_id, record_category, record_id);

alter table public.data_protection_legal_holds enable row level security;
alter table public.data_protection_legal_holds force row level security;
revoke all on table public.data_protection_legal_holds from public, anon, authenticated, service_role;

alter table public.data_protection_legal_hold_targets enable row level security;
alter table public.data_protection_legal_hold_targets force row level security;
revoke all on table public.data_protection_legal_hold_targets from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Audit helper
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_write_retention_audit(
  p_institution_id uuid,
  p_actor uuid,
  p_actor_role text,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    before_json,
    after_json,
    reason,
    metadata
  ) values (
    p_institution_id,
    p_actor,
    p_actor_role,
    p_action,
    p_entity_type,
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    jsonb_build_object('module', 'DATA_PROTECTION', 'phase', 5)
  );
end;
$$;

revoke all on function public.data_protection_write_retention_audit(
  uuid, uuid, text, text, text, uuid, jsonb, jsonb, text
) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Legal hold coverage helper
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_record_has_active_legal_hold(
  p_institution_id uuid,
  p_record_category text,
  p_record_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_institution_id is null or p_record_category is null then
    return false;
  end if;

  return exists (
    select 1
    from public.data_protection_legal_holds h
    where h.institution_id = p_institution_id
      and h.status = 'ACTIVE'
      and (
        h.scope_type = 'INSTITUTION'
        or (
          h.scope_type = 'RECORD_CATEGORY'
          and h.record_category = p_record_category
        )
        or (
          h.scope_type = 'RECORD_IDS'
          and h.record_category = p_record_category
          and exists (
            select 1
            from public.data_protection_legal_hold_targets t
            where t.hold_id = h.id
              and t.record_id = p_record_id
          )
        )
      )
  );
end;
$$;

revoke all on function public.data_protection_record_has_active_legal_hold(uuid, text, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Read-only deletion eligibility engine (Phase 5A)
-- Never deletes. Never grants purge. Physical purge remains unavailable.
-- ---------------------------------------------------------------------------
create or replace function public.evaluate_data_protection_deletion_eligibility(
  p_institution_id uuid,
  p_record_category text,
  p_record_id uuid,
  p_record_status text default null,
  p_anchor_at timestamptz default null,
  p_deletion_request_status text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_reasons text[] := array[]::text[];
  v_result text := 'ELIGIBLE';
  v_policy public.data_protection_retention_policies%rowtype;
  v_expires_at timestamptz;
  v_anchor timestamptz;
  v_hold_count integer := 0;
  v_restore_capable boolean := false;
  v_lead_deleted boolean := false;
  v_verified_status text := null;
  v_verified_anchor timestamptz := null;
  v_verified_deletion_status text := null;
  v_inputs_trusted boolean := false;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  if p_institution_id is null or p_record_category is null or p_record_id is null then
    raise exception 'DATA_PROTECTION_VALIDATION: institution, category, and record id are required';
  end if;

  -- Phase 5A invariant: physical purge executor does not exist.
  v_reasons := array_append(v_reasons, 'Physical purge is not available in Phase 5A.');

  if p_record_category = 'STUDENT_RECORD' then
    v_result := 'BLOCKED';
    v_reasons := array_append(v_reasons, 'Student records are protected and are not purge-eligible.');
  end if;

  if public.data_protection_record_has_active_legal_hold(
    p_institution_id, p_record_category, p_record_id
  ) then
    v_result := 'BLOCKED';
    select count(*)::int into v_hold_count
    from public.data_protection_legal_holds h
    where h.institution_id = p_institution_id
      and h.status = 'ACTIVE'
      and (
        h.scope_type = 'INSTITUTION'
        or (h.scope_type = 'RECORD_CATEGORY' and h.record_category = p_record_category)
        or (
          h.scope_type = 'RECORD_IDS'
          and h.record_category = p_record_category
          and exists (
            select 1 from public.data_protection_legal_hold_targets t
            where t.hold_id = h.id and t.record_id = p_record_id
          )
        )
      );
    v_reasons := array_append(
      v_reasons,
      format('Active legal hold(s) protect this record (%s).', v_hold_count)
    );
  end if;

  -- Prefer database-verified facts. Caller-supplied status/anchor/approval are never
  -- treated as authoritative for categories that can be re-read from canonical tables.
  if p_record_category = 'ADMISSIONS_LEAD' then
    select
      case when l.deleted_at is not null then 'DELETED' else coalesce(l.status, 'ACTIVE') end,
      coalesce(l.deleted_at, l.created_at),
      (l.deleted_at is not null)
    into v_verified_status, v_verified_anchor, v_lead_deleted
    from public.admission_leads l
    where l.id = p_record_id
      and l.institution_id = p_institution_id;
    if found then
      v_inputs_trusted := true;
      v_restore_capable := v_lead_deleted
        and exists (
          select 1 from public.admission_deleted_leads a where a.lead_id = p_record_id
        );
      select dr.status
      into v_verified_deletion_status
      from public.data_protection_deletion_requests dr
      where dr.target_lead_id = p_record_id
        and dr.institution_id = p_institution_id
        and dr.status = 'APPROVED'
      order by dr.reviewed_at desc nulls last, dr.requested_at desc
      limit 1;
    else
      if v_result <> 'BLOCKED' then
        v_result := 'REVIEW_REQUIRED';
      end if;
      v_reasons := array_append(v_reasons, 'Lead record was not found in the institution scope.');
    end if;
  elsif p_record_category in (
    'ADMISSIONS_APPLICATION',
    'ADMISSIONS_DOCUMENT',
    'ACADEMIC_RECORD',
    'PLACEMENT_RECORD',
    'DELETION_REQUEST'
  ) then
    -- Phase 5A does not yet re-read these categories from canonical tables.
    if v_result <> 'BLOCKED' then
      v_result := 'REVIEW_REQUIRED';
    end if;
    v_reasons := array_append(
      v_reasons,
      'Record ownership and status were not fully verified from canonical tables for this category.'
    );
  end if;

  select * into v_policy
  from public.data_protection_retention_policies p
  where p.institution_id = p_institution_id
    and p.record_category = p_record_category
    and p.policy_status = 'ACTIVE'
  limit 1;

  if not found then
    if v_result <> 'BLOCKED' then
      v_result := 'REVIEW_REQUIRED';
    end if;
    v_reasons := array_append(v_reasons, 'No active retention policy is configured for this category.');
  else
    if coalesce(array_length(v_policy.applicable_statuses, 1), 0) > 0 then
      if v_verified_status is null then
        if v_result <> 'BLOCKED' then
          v_result := 'REVIEW_REQUIRED';
        end if;
        v_reasons := array_append(
          v_reasons,
          'Applicable status could not be verified from the database; caller status is ignored.'
        );
      elsif not (v_verified_status = any (v_policy.applicable_statuses)) then
        if v_result <> 'BLOCKED' then
          v_result := 'REVIEW_REQUIRED';
        end if;
        v_reasons := array_append(
          v_reasons,
          format('Record status %s is outside the active policy applicable statuses.', v_verified_status)
        );
      end if;
    end if;

    v_anchor := coalesce(v_verified_anchor, case when v_inputs_trusted then p_anchor_at else null end);
    if v_anchor is null then
      if v_result <> 'BLOCKED' then
        v_result := 'REVIEW_REQUIRED';
      end if;
      v_reasons := array_append(
        v_reasons,
        'Retention start timestamp could not be verified from the database; caller anchor is ignored.'
      );
    else
      v_expires_at := v_anchor + make_interval(days => v_policy.retention_duration_days);
      if v_expires_at > now() then
        v_result := 'BLOCKED';
        v_reasons := array_append(
          v_reasons,
          format(
            'Retention period has not expired (expires %s, start event %s).',
            v_expires_at::text,
            v_policy.retention_start_event
          )
        );
      end if;
    end if;

    if v_policy.requires_approval
       and coalesce(v_verified_deletion_status, '') is distinct from 'APPROVED' then
      if v_result <> 'BLOCKED' then
        v_result := 'REVIEW_REQUIRED';
      end if;
      v_reasons := array_append(
        v_reasons,
        'Active policy requires a database-verified approved deletion request before eligibility.'
      );
    end if;
  end if;

  if v_restore_capable then
    v_reasons := array_append(
      v_reasons,
      'Record remains restore-capable via centralized Trash; purge is not authorized.'
    );
    if v_result = 'ELIGIBLE' then
      v_result := 'REVIEW_REQUIRED';
    end if;
  end if;

  -- Even when all timers pass, Phase 5A never returns a purge grant.
  if v_result = 'ELIGIBLE' then
    v_result := 'REVIEW_REQUIRED';
    v_reasons := array_append(
      v_reasons,
      'Governance review required: Phase 5A returns no physical deletion authorization.'
    );
  end if;

  return jsonb_build_object(
    'result', v_result,
    'reason', coalesce(v_reasons[1], 'No blockers identified.'),
    'reasons', to_jsonb(v_reasons),
    'institutionId', p_institution_id,
    'recordCategory', p_record_category,
    'recordId', p_record_id,
    'activeLegalHoldCount', v_hold_count,
    'policyId', v_policy.id,
    'policyVersion', v_policy.policy_version,
    'retentionExpiresAt', v_expires_at,
    'requiresApproval', coalesce(v_policy.requires_approval, true),
    'restoreCapable', v_restore_capable,
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.evaluate_data_protection_deletion_eligibility(
  uuid, text, uuid, text, timestamptz, text
) from public, anon;
grant execute on function public.evaluate_data_protection_deletion_eligibility(
  uuid, text, uuid, text, timestamptz, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- Retention policy RPCs (GSA only)
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_retention_policies(
  p_institution_id uuid default null,
  p_include_inactive boolean default true
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.institution_name, x.record_category, x.policy_version desc), '[]'::jsonb)
  into v_items
  from (
    select
      p.id,
      p.institution_id,
      i.name as institution_name,
      p.record_category,
      p.retention_duration_days,
      p.retention_start_event,
      p.applicable_statuses,
      p.policy_status,
      p.is_active,
      p.effective_from,
      p.policy_version,
      p.requires_approval,
      p.legal_hold_blocks_eligibility,
      p.notes,
      p.created_at,
      p.updated_at
    from public.data_protection_retention_policies p
    join public.institutions i on i.id = p.institution_id
    where (p_institution_id is null or p.institution_id = p_institution_id)
      and (p_include_inactive or p.policy_status = 'ACTIVE')
  ) x;

  return jsonb_build_object('code', 'OK', 'items', v_items);
end;
$$;

revoke all on function public.list_data_protection_retention_policies(uuid, boolean)
  from public, anon;
grant execute on function public.list_data_protection_retention_policies(uuid, boolean)
  to authenticated;

create or replace function public.create_data_protection_retention_policy_draft(
  p_institution_id uuid,
  p_record_category text,
  p_retention_duration_days integer,
  p_retention_start_event text,
  p_applicable_statuses text[] default '{}'::text[],
  p_requires_approval boolean default true,
  p_effective_from date default (timezone('utc', now()))::date,
  p_notes text default null,
  p_change_reason text default 'Initial draft policy created for governance review.'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_retention_policies%rowtype;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if p_institution_id is null or p_record_category is null then
    raise exception 'DATA_PROTECTION_VALIDATION: institution and category are required';
  end if;
  if p_retention_duration_days is null or p_retention_duration_days < 1 then
    raise exception 'DATA_PROTECTION_VALIDATION: retention duration must be at least 1 day';
  end if;
  if length(btrim(coalesce(p_change_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: change reason must be at least 10 characters';
  end if;

  insert into public.data_protection_retention_policies (
    institution_id,
    record_category,
    retention_duration_days,
    retention_start_event,
    applicable_statuses,
    policy_status,
    is_active,
    effective_from,
    policy_version,
    requires_approval,
    notes,
    created_by,
    updated_by
  ) values (
    p_institution_id,
    p_record_category,
    p_retention_duration_days,
    p_retention_start_event,
    coalesce(p_applicable_statuses, '{}'::text[]),
    'DRAFT',
    false,
    coalesce(p_effective_from, (timezone('utc', now()))::date),
    1,
    coalesce(p_requires_approval, true),
    p_notes,
    v_actor,
    v_actor
  )
  returning * into v_row;

  insert into public.data_protection_retention_policy_versions (
    policy_id, institution_id, record_category, policy_version, snapshot, changed_by, change_reason
  ) values (
    v_row.id,
    v_row.institution_id,
    v_row.record_category,
    v_row.policy_version,
    to_jsonb(v_row),
    v_actor,
    p_change_reason
  );

  perform public.data_protection_write_retention_audit(
    v_row.institution_id,
    v_actor,
    'GLOBAL_SUPER_ADMIN',
    'RETENTION_POLICY_DRAFT_CREATED',
    'DATA_PROTECTION_RETENTION_POLICY',
    v_row.id,
    null,
    to_jsonb(v_row),
    p_change_reason
  );

  return jsonb_build_object('code', 'OK', 'policy', to_jsonb(v_row));
end;
$$;

revoke all on function public.create_data_protection_retention_policy_draft(
  uuid, text, integer, text, text[], boolean, date, text, text
) from public, anon;
grant execute on function public.create_data_protection_retention_policy_draft(
  uuid, text, integer, text, text[], boolean, date, text, text
) to authenticated;

create or replace function public.activate_data_protection_retention_policy(
  p_policy_id uuid,
  p_change_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_retention_policies%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_change_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: change reason must be at least 10 characters';
  end if;

  select * into v_row
  from public.data_protection_retention_policies
  where id = p_policy_id
  for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: retention policy not found';
  end if;
  if v_row.policy_status not in ('DRAFT', 'INACTIVE') then
    raise exception 'DATA_PROTECTION_CONFLICT: only DRAFT or INACTIVE policies can be activated';
  end if;

  -- Serialize concurrent activation for the same institution/category pair.
  perform pg_advisory_xact_lock(
    hashtextextended(v_row.institution_id::text || ':' || v_row.record_category, 0)
  );

  v_before := to_jsonb(v_row);

  -- Supersede any currently active policy for same institution/category.
  update public.data_protection_retention_policies
  set policy_status = 'SUPERSEDED',
      is_active = false,
      updated_by = v_actor,
      updated_at = now()
  where institution_id = v_row.institution_id
    and record_category = v_row.record_category
    and policy_status = 'ACTIVE'
    and id <> v_row.id;

  update public.data_protection_retention_policies
  set policy_status = 'ACTIVE',
      is_active = true,
      policy_version = v_row.policy_version + case when v_row.policy_status = 'INACTIVE' then 1 else 0 end,
      updated_by = v_actor,
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  insert into public.data_protection_retention_policy_versions (
    policy_id, institution_id, record_category, policy_version, snapshot, changed_by, change_reason
  ) values (
    v_row.id, v_row.institution_id, v_row.record_category, v_row.policy_version, to_jsonb(v_row), v_actor, p_change_reason
  )
  on conflict (policy_id, policy_version) do nothing;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'RETENTION_POLICY_ACTIVATED', 'DATA_PROTECTION_RETENTION_POLICY', v_row.id,
    v_before, to_jsonb(v_row), p_change_reason
  );

  return jsonb_build_object('code', 'OK', 'policy', to_jsonb(v_row));
end;
$$;

revoke all on function public.activate_data_protection_retention_policy(uuid, text)
  from public, anon;
grant execute on function public.activate_data_protection_retention_policy(uuid, text)
  to authenticated;

create or replace function public.deactivate_data_protection_retention_policy(
  p_policy_id uuid,
  p_change_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_retention_policies%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_change_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: change reason must be at least 10 characters';
  end if;

  select * into v_row from public.data_protection_retention_policies where id = p_policy_id for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: retention policy not found';
  end if;
  if v_row.policy_status <> 'ACTIVE' then
    raise exception 'DATA_PROTECTION_CONFLICT: only ACTIVE policies can be deactivated';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_retention_policies
  set policy_status = 'INACTIVE', is_active = false, updated_by = v_actor, updated_at = now()
  where id = v_row.id
  returning * into v_row;

  insert into public.data_protection_retention_policy_versions (
    policy_id, institution_id, record_category, policy_version, snapshot, changed_by, change_reason
  ) values (
    v_row.id, v_row.institution_id, v_row.record_category, v_row.policy_version + 1,
    to_jsonb(v_row), v_actor, p_change_reason
  );

  update public.data_protection_retention_policies
  set policy_version = policy_version + 1
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'RETENTION_POLICY_DEACTIVATED', 'DATA_PROTECTION_RETENTION_POLICY', v_row.id,
    v_before, to_jsonb(v_row), p_change_reason
  );

  return jsonb_build_object('code', 'OK', 'policy', to_jsonb(v_row));
end;
$$;

revoke all on function public.deactivate_data_protection_retention_policy(uuid, text)
  from public, anon;
grant execute on function public.deactivate_data_protection_retention_policy(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Legal hold RPCs
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_legal_holds(
  p_institution_id uuid default null,
  p_status text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
  into v_items
  from (
    select
      h.id,
      h.hold_reference,
      h.institution_id,
      i.name as institution_name,
      h.title,
      h.hold_reason,
      h.scope_type,
      h.record_category,
      h.status,
      h.authorized_owner_user_id,
      h.requested_by_user_id,
      h.start_at,
      h.review_at,
      h.released_at,
      h.created_at,
      (
        select coalesce(jsonb_agg(t.record_id), '[]'::jsonb)
        from public.data_protection_legal_hold_targets t
        where t.hold_id = h.id
      ) as target_record_ids
    from public.data_protection_legal_holds h
    join public.institutions i on i.id = h.institution_id
    where (p_institution_id is null or h.institution_id = p_institution_id)
      and (p_status is null or h.status = p_status)
  ) x;

  return jsonb_build_object('code', 'OK', 'items', v_items);
end;
$$;

revoke all on function public.list_data_protection_legal_holds(uuid, text)
  from public, anon;
grant execute on function public.list_data_protection_legal_holds(uuid, text)
  to authenticated;

create or replace function public.create_data_protection_legal_hold(
  p_institution_id uuid,
  p_title text,
  p_hold_reason text,
  p_scope_type text,
  p_record_category text default null,
  p_authorized_owner_user_id uuid default null,
  p_review_at date default null,
  p_target_record_ids uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_legal_holds%rowtype;
  v_ref text;
  v_owner uuid;
  v_id uuid;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if p_scope_type = 'RECORD_IDS' and coalesce(array_length(p_target_record_ids, 1), 0) = 0 then
    raise exception 'DATA_PROTECTION_VALIDATION: RECORD_IDS scope requires at least one target id';
  end if;
  if p_institution_id is null then
    raise exception 'DATA_PROTECTION_VALIDATION: institution is required';
  end if;
  if not exists (select 1 from public.institutions i where i.id = p_institution_id) then
    raise exception 'DATA_PROTECTION_VALIDATION: institution was not found';
  end if;

  v_owner := coalesce(p_authorized_owner_user_id, v_actor);
  v_ref := public.data_protection_next_legal_hold_reference(p_institution_id);

  insert into public.data_protection_legal_holds (
    hold_reference, institution_id, title, hold_reason, scope_type, record_category,
    status, authorized_owner_user_id, requested_by_user_id, review_at
  ) values (
    v_ref, p_institution_id, btrim(p_title), btrim(p_hold_reason), p_scope_type, p_record_category,
    'PENDING_APPROVAL', v_owner, v_actor, p_review_at
  )
  returning * into v_row;

  if p_scope_type = 'RECORD_IDS' then
    foreach v_id in array p_target_record_ids loop
      if p_record_category = 'ADMISSIONS_LEAD' then
        if not exists (
          select 1
          from public.admission_leads l
          where l.id = v_id
            and l.institution_id = p_institution_id
        ) then
          raise exception
            'DATA_PROTECTION_VALIDATION: target lead % is not in the selected institution',
            v_id;
        end if;
      elsif p_record_category = 'DELETION_REQUEST' then
        if not exists (
          select 1
          from public.data_protection_deletion_requests dr
          where dr.id = v_id
            and dr.institution_id = p_institution_id
        ) then
          raise exception
            'DATA_PROTECTION_VALIDATION: target deletion request % is not in the selected institution',
            v_id;
        end if;
      else
        raise exception
          'DATA_PROTECTION_VALIDATION: RECORD_IDS scope for % requires canonical ownership validation that is not enabled in Phase 5A',
          p_record_category;
      end if;

      insert into public.data_protection_legal_hold_targets (
        hold_id, institution_id, record_category, record_id
      ) values (
        v_row.id, p_institution_id, p_record_category, v_id
      );
    end loop;
  end if;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_CREATED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    null, to_jsonb(v_row), v_row.hold_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.create_data_protection_legal_hold(
  uuid, text, text, text, text, uuid, date, uuid[]
) from public, anon;
grant execute on function public.create_data_protection_legal_hold(
  uuid, text, text, text, text, uuid, date, uuid[]
) to authenticated;

create or replace function public.approve_data_protection_legal_hold(
  p_hold_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_legal_holds%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  select * into v_row from public.data_protection_legal_holds where id = p_hold_id for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'PENDING_APPROVAL' then
    raise exception 'DATA_PROTECTION_CONFLICT: only PENDING_APPROVAL holds can be approved';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'ACTIVE',
      approved_by_user_id = v_actor,
      decision_reason = btrim(p_decision_reason),
      start_at = coalesce(start_at, now()),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_APPROVED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.approve_data_protection_legal_hold(uuid, text)
  from public, anon;
grant execute on function public.approve_data_protection_legal_hold(uuid, text)
  to authenticated;

create or replace function public.reject_data_protection_legal_hold(
  p_hold_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_legal_holds%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  select * into v_row from public.data_protection_legal_holds where id = p_hold_id for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'PENDING_APPROVAL' then
    raise exception 'DATA_PROTECTION_CONFLICT: only PENDING_APPROVAL holds can be rejected';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'REJECTED',
      rejected_by_user_id = v_actor,
      decision_reason = btrim(p_decision_reason),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_REJECTED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.reject_data_protection_legal_hold(uuid, text)
  from public, anon;
grant execute on function public.reject_data_protection_legal_hold(uuid, text)
  to authenticated;

create or replace function public.release_data_protection_legal_hold(
  p_hold_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.data_protection_legal_holds%rowtype;
  v_before jsonb;
begin
  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  select * into v_row from public.data_protection_legal_holds where id = p_hold_id for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'ACTIVE' then
    raise exception 'DATA_PROTECTION_CONFLICT: only ACTIVE holds can be released';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'RELEASED',
      released_by_user_id = v_actor,
      released_at = now(),
      decision_reason = btrim(p_decision_reason),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_RELEASED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.release_data_protection_legal_hold(uuid, text)
  from public, anon;
grant execute on function public.release_data_protection_legal_hold(uuid, text)
  to authenticated;

comment on table public.data_protection_retention_policies is
  'Phase 5A institution-scoped retention policies. Draft defaults require owner/legal approval. No purge.';
comment on table public.data_protection_legal_holds is
  'Phase 5A legal holds. Active holds block deletion eligibility. No physical deletion.';
comment on function public.evaluate_data_protection_deletion_eligibility(uuid, text, uuid, text, timestamptz, text) is
  'Phase 5A read-only eligibility engine. Never deletes. Never authorizes physical purge.';

-- ---------------------------------------------------------------------------
-- Institution picker for GSA retention UI (bypasses table RLS safely).
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_governance_institutions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', i.id, 'name', i.name)
      order by i.name
    ),
    '[]'::jsonb
  )
  into v_items
  from public.institutions i
  where coalesce(i.status, 'ACTIVE') = 'ACTIVE';

  return jsonb_build_object('code', 'OK', 'items', v_items);
end;
$$;

revoke all on function public.list_data_protection_governance_institutions()
  from public, anon;
grant execute on function public.list_data_protection_governance_institutions()
  to authenticated;

-- ---------------------------------------------------------------------------
-- Wire active legal holds into deletion-request approval eligibility.
-- Soft-delete / archive checks remain; ACTIVE holds block approval.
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

  if public.data_protection_record_has_active_legal_hold(
    v_lead.institution_id,
    'ADMISSIONS_LEAD',
    p_lead_id
  ) then
    return 'LEGAL_HOLD_ACTIVE';
  end if;

  return 'ELIGIBLE';
end;
$$;

revoke all on function public.data_protection_deletion_request_eligibility(uuid)
  from public, anon, authenticated;
