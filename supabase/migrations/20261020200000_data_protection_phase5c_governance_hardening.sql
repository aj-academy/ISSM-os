-- Data Protection Phase 5C — Advanced governance & release hardening.
-- Depends on Phase 5A (20261019180000) and Phase 5B (20261020190000).
-- Review-only. Does NOT enable Gate A/B. Does NOT authorize physical purge.
-- Retention mutation latch defaults OFF. Reads remain available when SQL is applied.

-- ---------------------------------------------------------------------------
-- DB activation latch for retention/hold MUTATIONS (default OFF)
-- ---------------------------------------------------------------------------
create table if not exists public.data_protection_runtime_flags (
  id integer primary key check (id = 1),
  document_recovery_mutations_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid null
);

alter table public.data_protection_runtime_flags
  add column if not exists retention_governance_mutations_enabled boolean not null default false;

insert into public.data_protection_runtime_flags (
  id, document_recovery_mutations_enabled, retention_governance_mutations_enabled
) values (1, false, false)
on conflict (id) do nothing;

update public.data_protection_runtime_flags
set retention_governance_mutations_enabled = false
where id = 1
  and retention_governance_mutations_enabled is distinct from false;

revoke all on table public.data_protection_runtime_flags from public, anon, authenticated;
revoke all on table public.data_protection_runtime_flags from service_role;

create or replace function public.data_protection_assert_retention_mutations_enabled()
returns void
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.data_protection_runtime_flags
    where id = 1
      and retention_governance_mutations_enabled is true
  ) then
    raise exception
      'DATA_PROTECTION_FORBIDDEN: retention governance mutations disabled (Phase 5C latch)';
  end if;
end;
$$;

revoke all on function public.data_protection_assert_retention_mutations_enabled()
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Legal hold: PENDING_RELEASE dual-control columns + status
-- ---------------------------------------------------------------------------
alter table public.data_protection_legal_holds
  add column if not exists release_requested_by_user_id uuid references public.users (id) on delete restrict,
  add column if not exists release_requested_at timestamptz,
  add column if not exists release_request_reason text,
  add column if not exists release_rejected_by_user_id uuid references public.users (id) on delete restrict,
  add column if not exists release_rejected_at timestamptz;

alter table public.data_protection_legal_holds
  drop constraint if exists data_protection_legal_holds_status_check;

alter table public.data_protection_legal_holds
  add constraint data_protection_legal_holds_status_check check (
    status in (
      'PENDING_APPROVAL',
      'ACTIVE',
      'PENDING_RELEASE',
      'REJECTED',
      'RELEASED',
      'CANCELLED'
    )
  );

-- Hold stays protective until RELEASED (PENDING_RELEASE still blocks deletion).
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
      and h.status in ('ACTIVE', 'PENDING_RELEASE')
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
-- Dual-control release RPCs (never auto-release)
-- ---------------------------------------------------------------------------
create or replace function public.request_data_protection_legal_hold_release(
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
  perform public.data_protection_assert_retention_mutations_enabled();

  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  perform pg_advisory_xact_lock(hashtext('dp-lh-release:' || p_hold_id::text));

  select * into v_row
  from public.data_protection_legal_holds
  where id = p_hold_id
  for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'ACTIVE' then
    raise exception 'DATA_PROTECTION_CONFLICT: only ACTIVE holds can request release';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'PENDING_RELEASE',
      release_requested_by_user_id = v_actor,
      release_requested_at = now(),
      release_request_reason = btrim(p_decision_reason),
      release_rejected_by_user_id = null,
      release_rejected_at = null,
      decision_reason = btrim(p_decision_reason),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_RELEASE_REQUESTED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.request_data_protection_legal_hold_release(uuid, text)
  from public, anon;
grant execute on function public.request_data_protection_legal_hold_release(uuid, text)
  to authenticated;

create or replace function public.approve_data_protection_legal_hold_release(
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
  v_lock_key bigint;
begin
  perform public.data_protection_assert_retention_mutations_enabled();

  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  v_lock_key := hashtext('dp-lh-release:' || p_hold_id::text);
  perform pg_advisory_xact_lock(v_lock_key);

  select * into v_row
  from public.data_protection_legal_holds
  where id = p_hold_id
  for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'PENDING_RELEASE' then
    raise exception 'DATA_PROTECTION_CONFLICT: only PENDING_RELEASE holds can be release-approved';
  end if;
  if v_row.release_requested_by_user_id is null then
    raise exception 'DATA_PROTECTION_CONFLICT: release request is incomplete';
  end if;
  if v_row.release_requested_by_user_id = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: requester cannot approve their own hold release';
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
    'LEGAL_HOLD_RELEASE_APPROVED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.approve_data_protection_legal_hold_release(uuid, text)
  from public, anon;
grant execute on function public.approve_data_protection_legal_hold_release(uuid, text)
  to authenticated;

create or replace function public.reject_data_protection_legal_hold_release(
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
  v_lock_key bigint;
begin
  perform public.data_protection_assert_retention_mutations_enabled();

  if v_actor is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 10 then
    raise exception 'DATA_PROTECTION_VALIDATION: decision reason must be at least 10 characters';
  end if;

  v_lock_key := hashtext('dp-lh-release:' || p_hold_id::text);
  perform pg_advisory_xact_lock(v_lock_key);

  select * into v_row
  from public.data_protection_legal_holds
  where id = p_hold_id
  for update;
  if not found then
    raise exception 'DATA_PROTECTION_NOT_FOUND: legal hold not found';
  end if;
  if v_row.status <> 'PENDING_RELEASE' then
    raise exception 'DATA_PROTECTION_CONFLICT: only PENDING_RELEASE holds can reject release';
  end if;
  if v_row.release_requested_by_user_id = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: requester cannot reject their own hold release';
  end if;

  v_before := to_jsonb(v_row);
  update public.data_protection_legal_holds
  set status = 'ACTIVE',
      release_rejected_by_user_id = v_actor,
      release_rejected_at = now(),
      decision_reason = btrim(p_decision_reason),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'LEGAL_HOLD_RELEASE_REJECTED', 'DATA_PROTECTION_LEGAL_HOLD', v_row.id,
    v_before, to_jsonb(v_row), p_decision_reason
  );

  return jsonb_build_object('code', 'OK', 'hold', to_jsonb(v_row));
end;
$$;

revoke all on function public.reject_data_protection_legal_hold_release(uuid, text)
  from public, anon;
grant execute on function public.reject_data_protection_legal_hold_release(uuid, text)
  to authenticated;

-- Legacy single-step release becomes request-only (no automatic release).
create or replace function public.release_data_protection_legal_hold(
  p_hold_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.request_data_protection_legal_hold_release(p_hold_id, p_decision_reason);
end;
$$;

revoke all on function public.release_data_protection_legal_hold(uuid, text)
  from public, anon;
grant execute on function public.release_data_protection_legal_hold(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Latch wrappers for policy/hold mutations (preserve Phase 5B SoD)
-- ---------------------------------------------------------------------------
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
  perform public.data_protection_assert_retention_mutations_enabled();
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
    institution_id, record_category, retention_duration_days, retention_start_event,
    applicable_statuses, policy_status, is_active, effective_from, policy_version,
    requires_approval, notes, created_by, updated_by
  ) values (
    p_institution_id, p_record_category, p_retention_duration_days, p_retention_start_event,
    coalesce(p_applicable_statuses, '{}'::text[]), 'DRAFT', false,
    coalesce(p_effective_from, (timezone('utc', now()))::date), 1,
    coalesce(p_requires_approval, true), p_notes, v_actor, v_actor
  )
  returning * into v_row;

  insert into public.data_protection_retention_policy_versions (
    policy_id, institution_id, record_category, policy_version, snapshot, changed_by, change_reason
  ) values (
    v_row.id, v_row.institution_id, v_row.record_category, v_row.policy_version,
    to_jsonb(v_row), v_actor, p_change_reason
  );

  perform public.data_protection_write_retention_audit(
    v_row.institution_id, v_actor, 'GLOBAL_SUPER_ADMIN',
    'RETENTION_POLICY_DRAFT_CREATED', 'DATA_PROTECTION_RETENTION_POLICY', v_row.id,
    null, to_jsonb(v_row), p_change_reason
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
  perform public.data_protection_assert_retention_mutations_enabled();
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
  if v_row.policy_status not in ('DRAFT', 'INACTIVE') then
    raise exception 'DATA_PROTECTION_CONFLICT: only DRAFT or INACTIVE policies can be activated';
  end if;
  if v_row.requires_approval and v_row.created_by = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: policy creator cannot activate a policy that requires approval';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_row.institution_id::text || ':' || v_row.record_category, 0)
  );

  v_before := to_jsonb(v_row);
  update public.data_protection_retention_policies
  set policy_status = 'SUPERSEDED', is_active = false, updated_by = v_actor, updated_at = now()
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
  perform public.data_protection_assert_retention_mutations_enabled();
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
  perform public.data_protection_assert_retention_mutations_enabled();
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
          select 1 from public.admission_leads l
          where l.id = v_id and l.institution_id = p_institution_id
        ) then
          raise exception
            'DATA_PROTECTION_VALIDATION: target lead % is not in the selected institution', v_id;
        end if;
      elsif p_record_category = 'DELETION_REQUEST' then
        if not exists (
          select 1 from public.data_protection_deletion_requests dr
          where dr.id = v_id and dr.institution_id = p_institution_id
        ) then
          raise exception
            'DATA_PROTECTION_VALIDATION: target deletion request % is not in the selected institution',
            v_id;
        end if;
      else
        raise exception
          'DATA_PROTECTION_VALIDATION: RECORD_IDS scope for % requires canonical ownership validation that is not enabled',
          p_record_category;
      end if;
      insert into public.data_protection_legal_hold_targets (
        hold_id, institution_id, record_category, record_id
      ) values (v_row.id, p_institution_id, p_record_category, v_id);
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
  perform public.data_protection_assert_retention_mutations_enabled();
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
  if v_row.requested_by_user_id = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: requester cannot approve their own legal hold';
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
  perform public.data_protection_assert_retention_mutations_enabled();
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
  if v_row.requested_by_user_id = v_actor then
    raise exception 'DATA_PROTECTION_CONFLICT: requester cannot reject their own legal hold';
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

-- ---------------------------------------------------------------------------
-- Soft indicators for trash (batch, GSA) — no confidential hold details
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_lead_governance_indicators(
  p_lead_ids uuid[]
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_items
  from (
    select
      l.id as "leadId",
      l.institution_id as "institutionId",
      public.data_protection_soft_governance_status(
        l.institution_id, 'ADMISSIONS_LEAD', l.id
      ) as "softStatus",
      case public.data_protection_soft_governance_status(
        l.institution_id, 'ADMISSIONS_LEAD', l.id
      )
        when 'LEGAL_HOLD_ACTIVE' then 'LEGAL HOLD ACTIVE'
        when 'RETENTION_ACTIVE' then 'RETENTION ACTIVE'
        when 'DELETION_BLOCKED' then 'DELETION BLOCKED'
        else 'REVIEW REQUIRED'
      end as "label"
    from public.admission_leads l
    where l.id = any (coalesce(p_lead_ids, '{}'::uuid[]))
  ) x;

  return jsonb_build_object(
    'code', 'OK',
    'items', v_items,
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.list_data_protection_lead_governance_indicators(uuid[])
  from public, anon;
grant execute on function public.list_data_protection_lead_governance_indicators(uuid[])
  to authenticated;

-- ---------------------------------------------------------------------------
-- Extended governance report (pending releases + draft policies + pending holds)
-- ---------------------------------------------------------------------------
create or replace function public.list_data_protection_governance_report(
  p_institution_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_policies jsonb := '[]'::jsonb;
  v_coverage jsonb := '[]'::jsonb;
  v_holds jsonb := '[]'::jsonb;
  v_pending_holds jsonb := '[]'::jsonb;
  v_pending_reviews jsonb := '[]'::jsonb;
  v_blocked_requests jsonb := '[]'::jsonb;
  v_expiring jsonb := '[]'::jsonb;
  v_pending_releases jsonb := '[]'::jsonb;
  v_draft_policies jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  if to_regclass('public.data_protection_retention_policies') is null then
    return jsonb_build_object(
      'code', 'UNAVAILABLE',
      'message', 'Retention governance tables are not installed.',
      'physicalPurgeAuthorized', false
    );
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_policies
  from (
    select
      p.id,
      p.institution_id,
      i.name as institution_name,
      p.record_category,
      p.policy_status,
      p.policy_version,
      p.retention_duration_days,
      p.requires_approval,
      p.effective_from,
      p.is_active
    from public.data_protection_retention_policies p
    join public.institutions i on i.id = p.institution_id
    where (p_institution_id is null or p.institution_id = p_institution_id)
    order by i.name, p.record_category, p.policy_version desc
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_coverage
  from (
    select
      i.id as institution_id,
      i.name as institution_name,
      cat.record_category,
      exists (
        select 1
        from public.data_protection_retention_policies p
        where p.institution_id = i.id
          and p.record_category = cat.record_category
          and p.policy_status = 'ACTIVE'
      ) as has_active_policy
    from public.institutions i
    cross join (
      values
        ('ADMISSIONS_LEAD'),
        ('ADMISSIONS_APPLICATION'),
        ('ADMISSIONS_DOCUMENT'),
        ('STUDENT_RECORD'),
        ('ACADEMIC_RECORD'),
        ('PLACEMENT_RECORD'),
        ('DELETION_REQUEST')
    ) as cat(record_category)
    where coalesce(i.status, 'ACTIVE') = 'ACTIVE'
      and (p_institution_id is null or i.id = p_institution_id)
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_holds
  from (
    select
      h.id,
      h.hold_reference,
      h.institution_id,
      i.name as institution_name,
      h.status,
      h.scope_type,
      h.record_category,
      h.review_at,
      h.start_at,
      h.title
    from public.data_protection_legal_holds h
    join public.institutions i on i.id = h.institution_id
    where h.status in ('ACTIVE', 'PENDING_RELEASE')
      and (p_institution_id is null or h.institution_id = p_institution_id)
    order by h.created_at desc
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_pending_holds
  from (
    select
      h.id,
      h.hold_reference,
      h.institution_id,
      i.name as institution_name,
      h.status,
      h.title,
      h.created_at
    from public.data_protection_legal_holds h
    join public.institutions i on i.id = h.institution_id
    where h.status = 'PENDING_APPROVAL'
      and (p_institution_id is null or h.institution_id = p_institution_id)
    order by h.created_at asc
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_pending_reviews
  from (
    select
      h.id,
      h.hold_reference,
      h.institution_id,
      i.name as institution_name,
      h.review_at,
      h.title,
      h.status
    from public.data_protection_legal_holds h
    join public.institutions i on i.id = h.institution_id
    where h.status in ('PENDING_APPROVAL', 'ACTIVE', 'PENDING_RELEASE')
      and h.review_at is not null
      and h.review_at <= (current_date + 30)
      and (p_institution_id is null or h.institution_id = p_institution_id)
    order by h.review_at asc
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_blocked_requests
  from (
    select
      r.id,
      r.request_reference,
      r.institution_id,
      i.name as institution_name,
      r.status,
      r.target_lead_id,
      public.data_protection_deletion_request_eligibility(r.target_lead_id) as eligibility
    from public.data_protection_deletion_requests r
    join public.institutions i on i.id = r.institution_id
    where r.status = 'PENDING'
      and (p_institution_id is null or r.institution_id = p_institution_id)
      and public.data_protection_deletion_request_eligibility(r.target_lead_id) in (
        'LEGAL_HOLD_ACTIVE', 'ARCHIVE_MISSING', 'LEAD_RESTORED', 'NOT_FOUND', 'RETENTION_BLOCKED'
      )
    order by r.requested_at desc
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_expiring
  from (
    select
      l.id as lead_id,
      l.institution_id,
      i.name as institution_name,
      p.retention_duration_days,
      (coalesce(l.deleted_at, l.created_at) + make_interval(days => p.retention_duration_days)) as retention_expires_at
    from public.admission_leads l
    join public.institutions i on i.id = l.institution_id
    join public.data_protection_retention_policies p
      on p.institution_id = l.institution_id
     and p.record_category = 'ADMISSIONS_LEAD'
     and p.policy_status = 'ACTIVE'
    where l.deleted_at is not null
      and (p_institution_id is null or l.institution_id = p_institution_id)
      and (coalesce(l.deleted_at, l.created_at) + make_interval(days => p.retention_duration_days))
          between now() and (now() + interval '30 days')
      and not public.data_protection_record_has_active_legal_hold(
        l.institution_id, 'ADMISSIONS_LEAD', l.id
      )
    order by retention_expires_at asc
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_pending_releases
  from (
    select
      h.id,
      h.hold_reference,
      h.institution_id,
      i.name as institution_name,
      h.status,
      h.release_requested_at,
      h.release_request_reason,
      h.title
    from public.data_protection_legal_holds h
    join public.institutions i on i.id = h.institution_id
    where h.status = 'PENDING_RELEASE'
      and (p_institution_id is null or h.institution_id = p_institution_id)
    order by h.release_requested_at asc nulls last
    limit 200
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb)
  into v_draft_policies
  from (
    select
      p.id,
      p.institution_id,
      i.name as institution_name,
      p.record_category,
      p.policy_status,
      p.requires_approval,
      p.policy_version,
      p.created_at
    from public.data_protection_retention_policies p
    join public.institutions i on i.id = p.institution_id
    where p.policy_status = 'DRAFT'
      and p.requires_approval is true
      and (p_institution_id is null or p.institution_id = p_institution_id)
    order by p.created_at desc
    limit 200
  ) x;

  return jsonb_build_object(
    'code', 'OK',
    'policies', v_policies,
    'coverage', v_coverage,
    'activeHolds', v_holds,
    'pendingHolds', v_pending_holds,
    'pendingHoldReviews', v_pending_reviews,
    'blockedDeletionRequests', v_blocked_requests,
    'expiringRetention', v_expiring,
    'pendingReleaseApprovals', v_pending_releases,
    'policiesAwaitingApproval', v_draft_policies,
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.list_data_protection_governance_report(uuid)
  from public, anon;
grant execute on function public.list_data_protection_governance_report(uuid)
  to authenticated;

-- Expose release-request actor on hold lists (SoD UI / audit transparency).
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
      h.release_requested_by_user_id,
      h.release_requested_at,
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

-- ---------------------------------------------------------------------------
-- Security harden: PENDING_RELEASE must appear in every protective hold count
-- ---------------------------------------------------------------------------
create or replace function public.data_protection_count_protective_legal_holds(
  p_institution_id uuid,
  p_record_category text,
  p_record_id uuid
)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  if p_institution_id is null or p_record_category is null then
    return 0;
  end if;

  select count(*)::int into v_count
  from public.data_protection_legal_holds h
  where h.institution_id = p_institution_id
    and h.status in ('ACTIVE', 'PENDING_RELEASE')
    and (
      h.scope_type = 'INSTITUTION'
      or (
        h.scope_type = 'RECORD_CATEGORY'
        and h.record_category = p_record_category
      )
      or (
        h.scope_type = 'RECORD_IDS'
        and h.record_category = p_record_category
        and p_record_id is not null
        and exists (
          select 1
          from public.data_protection_legal_hold_targets t
          where t.hold_id = h.id
            and t.record_id = p_record_id
        )
      )
    );

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.data_protection_count_protective_legal_holds(uuid, text, uuid)
  from public, anon, authenticated, service_role;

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

  v_reasons := array_append(v_reasons, 'Physical purge is not available in Phase 5A.');

  if p_record_category = 'STUDENT_RECORD' then
    v_result := 'BLOCKED';
    v_reasons := array_append(v_reasons, 'Student records are protected and are not purge-eligible.');
  end if;

  if public.data_protection_record_has_active_legal_hold(
    p_institution_id, p_record_category, p_record_id
  ) then
    v_result := 'BLOCKED';
    v_hold_count := public.data_protection_count_protective_legal_holds(
      p_institution_id, p_record_category, p_record_id
    );
    v_reasons := array_append(
      v_reasons,
      format('Active legal hold(s) protect this record (%s).', v_hold_count)
    );
  end if;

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
) from public, anon, service_role;
grant execute on function public.evaluate_data_protection_deletion_eligibility(
  uuid, text, uuid, text, timestamptz, text
) to authenticated;

create or replace function public.data_protection_build_deletion_retention_summary(
  p_institution_id uuid,
  p_lead_id uuid,
  p_deletion_request_status text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_policy public.data_protection_retention_policies%rowtype;
  v_hold_count integer := 0;
  v_anchor timestamptz;
  v_expires_at timestamptz;
  v_soft text;
  v_reasons text[] := array[]::text[];
  v_eligibility_result text := 'REVIEW_REQUIRED';
  v_note text;
begin
  if to_regclass('public.data_protection_retention_policies') is null then
    return jsonb_build_object(
      'available', false,
      'failClosed', true,
      'recordCategory', 'ADMISSIONS_LEAD',
      'eligibilityStatus', 'REVIEW_REQUIRED',
      'softStatus', 'REVIEW_REQUIRED',
      'retentionNote', 'Retention governance is unavailable until Phase 5A SQL is applied. Fail closed: no purge.',
      'activeHold', false,
      'activeHoldCount', 0,
      'physicalPurgeAuthorized', false
    );
  end if;

  v_soft := public.data_protection_soft_governance_status(
    p_institution_id, 'ADMISSIONS_LEAD', p_lead_id
  );

  v_hold_count := public.data_protection_count_protective_legal_holds(
    p_institution_id, 'ADMISSIONS_LEAD', p_lead_id
  );

  select * into v_policy
  from public.data_protection_retention_policies p
  where p.institution_id = p_institution_id
    and p.record_category = 'ADMISSIONS_LEAD'
    and p.policy_status = 'ACTIVE'
  limit 1;

  select coalesce(l.deleted_at, l.created_at)
  into v_anchor
  from public.admission_leads l
  where l.id = p_lead_id
    and l.institution_id = p_institution_id;

  if v_hold_count > 0 or v_soft = 'LEGAL_HOLD_ACTIVE' then
    v_eligibility_result := 'BLOCKED';
    v_reasons := array_append(
      v_reasons,
      format('Active legal hold(s) protect this record (%s).', greatest(v_hold_count, 1))
    );
  end if;

  if v_anchor is null then
    if v_eligibility_result <> 'BLOCKED' then
      v_eligibility_result := 'REVIEW_REQUIRED';
    end if;
    v_reasons := array_append(v_reasons, 'Lead was not found in institution scope.');
  end if;

  if v_policy.id is null then
    if v_eligibility_result <> 'BLOCKED' then
      v_eligibility_result := 'REVIEW_REQUIRED';
    end if;
    v_reasons := array_append(v_reasons, 'No active retention policy is configured for ADMISSIONS_LEAD.');
  elsif v_anchor is not null then
    v_expires_at := v_anchor + make_interval(days => v_policy.retention_duration_days);
    if v_expires_at > now() then
      v_eligibility_result := 'BLOCKED';
      v_reasons := array_append(
        v_reasons,
        format('Retention period has not expired (expires %s).', v_expires_at::text)
      );
    end if;

    if v_policy.requires_approval
       and coalesce(p_deletion_request_status, '') is distinct from 'APPROVED' then
      if v_eligibility_result <> 'BLOCKED' then
        v_eligibility_result := 'REVIEW_REQUIRED';
      end if;
      v_reasons := array_append(
        v_reasons,
        'Active policy requires an approved deletion request before eligibility.'
      );
    end if;
  end if;

  v_reasons := array_append(v_reasons, 'Physical purge is not available. Approval never authorizes permanent deletion.');

  if v_eligibility_result = 'ELIGIBLE' then
    v_eligibility_result := 'REVIEW_REQUIRED';
    v_reasons := array_append(v_reasons, 'Governance review required: no physical deletion authorization.');
  end if;

  v_note := format(
    'Category ADMISSIONS_LEAD · status %s · soft %s · policy %s · holds %s · purge never authorized.',
    v_eligibility_result,
    v_soft,
    case when v_policy.id is null then 'NONE' else format('v%s ACTIVE', v_policy.policy_version) end,
    v_hold_count
  );

  return jsonb_build_object(
    'available', true,
    'failClosed', false,
    'recordCategory', 'ADMISSIONS_LEAD',
    'eligibilityStatus', v_eligibility_result,
    'softStatus', v_soft,
    'policyId', v_policy.id,
    'policyVersion', v_policy.policy_version,
    'policyStatus', v_policy.policy_status,
    'retentionDurationDays', v_policy.retention_duration_days,
    'retentionStartEvent', v_policy.retention_start_event,
    'retentionExpiresAt', v_expires_at,
    'requiresApproval', coalesce(v_policy.requires_approval, true),
    'deletionRequestStatus', p_deletion_request_status,
    'activeHold', v_hold_count > 0 or v_soft = 'LEGAL_HOLD_ACTIVE',
    'activeHoldCount', v_hold_count,
    'blockingReasons', to_jsonb(v_reasons),
    'retentionNote', v_note,
    'physicalPurgeAuthorized', false
  );
end;
$$;

revoke all on function public.data_protection_build_deletion_retention_summary(uuid, uuid, text)
  from public, anon, authenticated, service_role;

-- Defense-in-depth: mutation RPCs are not executable via service_role JWT.
revoke all on function public.request_data_protection_legal_hold_release(uuid, text)
  from service_role;
revoke all on function public.approve_data_protection_legal_hold_release(uuid, text)
  from service_role;
revoke all on function public.reject_data_protection_legal_hold_release(uuid, text)
  from service_role;
revoke all on function public.release_data_protection_legal_hold(uuid, text)
  from service_role;
revoke all on function public.create_data_protection_retention_policy_draft(
  uuid, text, integer, text, text[], boolean, date, text, text
) from service_role;
revoke all on function public.activate_data_protection_retention_policy(uuid, text)
  from service_role;
revoke all on function public.deactivate_data_protection_retention_policy(uuid, text)
  from service_role;
revoke all on function public.create_data_protection_legal_hold(
  uuid, text, text, text, text, uuid, date, uuid[]
) from service_role;
revoke all on function public.approve_data_protection_legal_hold(uuid, text)
  from service_role;
revoke all on function public.reject_data_protection_legal_hold(uuid, text)
  from service_role;

comment on function public.data_protection_assert_retention_mutations_enabled() is
  'Phase 5C: fails closed unless retention_governance_mutations_enabled is true. App flag alone is not a DB gate.';
comment on function public.request_data_protection_legal_hold_release(uuid, text) is
  'Phase 5C: first control of dual-control release. Hold remains protective (PENDING_RELEASE).';
comment on function public.approve_data_protection_legal_hold_release(uuid, text) is
  'Phase 5C: second control. Requester cannot approve. Never auto-releases.';
comment on function public.list_data_protection_lead_governance_indicators(uuid[]) is
  'Phase 5C: soft trash indicators only. No confidential hold reasons.';
comment on function public.data_protection_count_protective_legal_holds(uuid, text, uuid) is
  'Phase 5C: counts ACTIVE and PENDING_RELEASE holds that still protect a record.';
