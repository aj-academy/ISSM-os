-- ISSM College OS
-- Admissions Phase 2A: remove FINANCE_OFFICER from Admissions staff role scope.
-- Additive only. Does not edit 20260916200000_admissions_access_foundation.sql.
-- Does not alter public.roles, public.users, student_profiles, Academics, or Placements.
-- Does not create payment tables or payment permissions.
-- Does not delete, remap, or silently modify existing FINANCE_OFFICER membership rows.

do $$
declare
  v_finance_count integer;
  v_constraint_def text;
begin
  if to_regclass('public.admissions_staff_memberships') is null then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: public.admissions_staff_memberships is missing. Apply Phase 1 admissions foundation before this migration.';
  end if;

  select count(*)::integer
  into v_finance_count
  from public.admissions_staff_memberships
  where role_code = 'FINANCE_OFFICER';

  if v_finance_count > 0 then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: % existing FINANCE_OFFICER membership row(s) require human review. Do not delete or remap automatically.',
      v_finance_count;
  end if;

  select pg_get_constraintdef(c.oid)
  into v_constraint_def
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'admissions_staff_memberships'
    and c.conname = 'admissions_staff_memberships_role_check'
    and c.contype = 'c';

  if v_constraint_def is null then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: expected check constraint admissions_staff_memberships_role_check is missing. Refusing to hide schema drift.';
  end if;

  if position('FINANCE_OFFICER' in v_constraint_def) = 0 then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: admissions_staff_memberships_role_check does not include FINANCE_OFFICER as expected from Phase 1. Refusing to hide schema drift.';
  end if;

  if to_regprocedure('public.assign_admissions_staff_membership(uuid, text)') is null then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: assign_admissions_staff_membership(uuid, text) is missing. Refusing to hide schema drift.';
  end if;

  if to_regprocedure('public.update_admissions_staff_membership_role(uuid, text)') is null then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: update_admissions_staff_membership_role(uuid, text) is missing. Refusing to hide schema drift.';
  end if;

  if position(
    'FINANCE_OFFICER' in pg_get_functiondef(
      'public.assign_admissions_staff_membership(uuid, text)'::regprocedure
    )
  ) = 0 then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: assign_admissions_staff_membership does not include FINANCE_OFFICER as expected from Phase 1. Refusing to hide schema drift.';
  end if;

  if position(
    'FINANCE_OFFICER' in pg_get_functiondef(
      'public.update_admissions_staff_membership_role(uuid, text)'::regprocedure
    )
  ) = 0 then
    raise exception
      'ADMISSIONS_SCOPE_CORRECTION: update_admissions_staff_membership_role does not include FINANCE_OFFICER as expected from Phase 1. Refusing to hide schema drift.';
  end if;
end;
$$;

alter table public.admissions_staff_memberships
  drop constraint admissions_staff_memberships_role_check;

alter table public.admissions_staff_memberships
  add constraint admissions_staff_memberships_role_check check (
    role_code in (
      'ADMISSIONS_ADMIN',
      'ADMISSIONS_MANAGER',
      'COUNSELLOR',
      'APPLICATION_REVIEWER',
      'SELECTION_COORDINATOR',
      'PANEL_MEMBER',
      'MARKETING_USER',
      'VENDOR_USER',
      'ADMISSIONS_AUDITOR'
    )
  );

create or replace function public.assign_admissions_staff_membership(
  p_user_id uuid,
  p_role_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_target public.users%rowtype;
  v_row public.admissions_staff_memberships%rowtype;
  v_granted boolean;
begin
  if auth.uid() is null or not public.is_admissions_super_admin() then
    raise exception 'ADMISSIONS_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_user_id is null or p_role_code is null then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;

  if p_role_code not in (
    'ADMISSIONS_ADMIN',
    'ADMISSIONS_MANAGER',
    'COUNSELLOR',
    'APPLICATION_REVIEWER',
    'SELECTION_COORDINATOR',
    'PANEL_MEMBER',
    'MARKETING_USER',
    'VENDOR_USER',
    'ADMISSIONS_AUDITOR'
  ) then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;

  select * into v_target
  from public.users
  where id = p_user_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND';
  end if;
  if v_target.status is distinct from 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;

  insert into public.admissions_staff_memberships (
    institution_id, user_id, role_code, status, created_by, updated_by
  ) values (
    v_inst, p_user_id, p_role_code, 'ACTIVE', auth.uid(), auth.uid()
  )
  returning * into v_row;

  v_granted := public.admissions_ensure_module_access(p_user_id, v_inst);

  perform public.admissions_staff_write_required_audit(
    'ADMISSIONS_STAFF_ASSIGNED',
    v_row.id,
    null,
    jsonb_build_object(
      'membership_id', v_row.id,
      'user_id', v_row.user_id,
      'role_code', v_row.role_code,
      'status', v_row.status
    )
  );

  if v_granted then
    perform public.admissions_staff_write_required_audit(
      'ADMISSIONS_MODULE_ACCESS_GRANTED',
      v_row.id,
      null,
      jsonb_build_object(
        'user_id', v_row.user_id,
        'module', 'ADMISSIONS',
        'status', 'ACTIVE'
      )
    );
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'institution_id', v_row.institution_id,
    'user_id', v_row.user_id,
    'role_code', v_row.role_code,
    'status', v_row.status,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
exception
  when unique_violation then
    raise exception 'ADMISSIONS_CONFLICT';
end;
$$;

revoke all on function public.assign_admissions_staff_membership(uuid, text) from public, anon;
grant execute on function public.assign_admissions_staff_membership(uuid, text) to authenticated;

comment on function public.assign_admissions_staff_membership(uuid, text) is
  'SECURITY DEFINER. Super Admin with ADMISSIONS module assigns one Admissions role and ensures ADMISSIONS module access only.';

create or replace function public.update_admissions_staff_membership_role(
  p_membership_id uuid,
  p_role_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.admissions_staff_memberships%rowtype;
  v_row public.admissions_staff_memberships%rowtype;
begin
  if auth.uid() is null or not public.is_admissions_super_admin() then
    raise exception 'ADMISSIONS_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_membership_id is null or p_role_code is null then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;
  if p_role_code not in (
    'ADMISSIONS_ADMIN',
    'ADMISSIONS_MANAGER',
    'COUNSELLOR',
    'APPLICATION_REVIEWER',
    'SELECTION_COORDINATOR',
    'PANEL_MEMBER',
    'MARKETING_USER',
    'VENDOR_USER',
    'ADMISSIONS_AUDITOR'
  ) then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;

  select * into v_before
  from public.admissions_staff_memberships
  where id = p_membership_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND';
  end if;

  update public.admissions_staff_memberships
  set role_code = p_role_code,
      updated_by = auth.uid()
  where id = p_membership_id
    and institution_id = v_inst
  returning * into v_row;

  perform public.admissions_staff_write_required_audit(
    'ADMISSIONS_STAFF_ROLE_CHANGED',
    v_row.id,
    jsonb_build_object(
      'membership_id', v_before.id,
      'user_id', v_before.user_id,
      'role_code', v_before.role_code,
      'status', v_before.status
    ),
    jsonb_build_object(
      'membership_id', v_row.id,
      'user_id', v_row.user_id,
      'role_code', v_row.role_code,
      'status', v_row.status
    )
  );

  return jsonb_build_object(
    'id', v_row.id,
    'institution_id', v_row.institution_id,
    'user_id', v_row.user_id,
    'role_code', v_row.role_code,
    'status', v_row.status,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
end;
$$;

revoke all on function public.update_admissions_staff_membership_role(uuid, text) from public, anon;
grant execute on function public.update_admissions_staff_membership_role(uuid, text) to authenticated;
