-- Admissions staff membership remove (membership-only; never deletes global users).
-- Additive: does not rewrite historical migrations.
-- Allows SECURITY DEFINER removal after panel FK is relaxed (history rows retained).
-- Authoritative guards: self-remove, last ADMISSIONS_ADMIN, active operational ownership (TOCTOU).

-- ---------------------------------------------------------------------------
-- Interview panel: keep assignment history when membership is removed
-- ---------------------------------------------------------------------------
alter table public.admission_interview_panel_assignments
  alter column staff_membership_id drop not null;

alter table public.admission_interview_panel_assignments
  drop constraint if exists admission_interview_panel_assignments_staff_membership_id_fkey;

alter table public.admission_interview_panel_assignments
  add constraint admission_interview_panel_assignments_staff_membership_id_fkey
  foreign key (staff_membership_id)
  references public.admissions_staff_memberships (id)
  on delete set null;

comment on column public.admission_interview_panel_assignments.staff_membership_id is
  'Nullable so Admissions membership removal can retain panel history without orphaning FK.';

-- ---------------------------------------------------------------------------
-- Serialize Admissions Admin lifecycle mutations per institution (last-admin races)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_lock_admin_lifecycle(p_institution_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Lock all ACTIVE Admissions Admin memberships for this institution.
  perform 1
  from public.admissions_staff_memberships
  where institution_id = p_institution_id
    and role_code = 'ADMISSIONS_ADMIN'
    and status = 'ACTIVE'
  for update;
end;
$$;

revoke all on function public.admissions_lock_admin_lifecycle(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Last ACTIVE Admissions Admin guard (shared by status change + role change + remove)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_is_last_active_admin_membership(
  p_membership_id uuid,
  p_institution_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_status text;
  v_other integer;
begin
  select role_code, status
    into v_role, v_status
  from public.admissions_staff_memberships
  where id = p_membership_id
    and institution_id = p_institution_id;

  if not found then
    return false;
  end if;

  if v_role is distinct from 'ADMISSIONS_ADMIN' or v_status is distinct from 'ACTIVE' then
    return false;
  end if;

  select count(*)::integer
    into v_other
  from public.admissions_staff_memberships
  where institution_id = p_institution_id
    and role_code = 'ADMISSIONS_ADMIN'
    and status = 'ACTIVE'
    and id is distinct from p_membership_id;

  return coalesce(v_other, 0) = 0;
end;
$$;

revoke all on function public.admissions_is_last_active_admin_membership(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Authoritative active ownership check (leads / open tasks / open follow-ups)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_staff_has_blocking_active_work(
  p_institution_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_leads integer := 0;
  v_tasks integer := 0;
  v_followups integer := 0;
begin
  select count(*)::integer
    into v_leads
  from public.admission_leads
  where institution_id = p_institution_id
    and assigned_to_user_id = p_user_id
    and deleted_at is null
    and status in ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED');

  if coalesce(v_leads, 0) > 0 then
    return true;
  end if;

  select count(*)::integer
    into v_tasks
  from public.admission_crm_tasks
  where institution_id = p_institution_id
    and assigned_to_user_id = p_user_id
    and status in ('OPEN', 'IN_PROGRESS');

  if coalesce(v_tasks, 0) > 0 then
    return true;
  end if;

  select count(*)::integer
    into v_followups
  from public.admission_lead_followups f
  join public.admission_leads l
    on l.id = f.lead_id
   and l.institution_id = f.institution_id
  where f.institution_id = p_institution_id
    and f.status = 'OPEN'
    and l.assigned_to_user_id = p_user_id
    and l.deleted_at is null;

  return coalesce(v_followups, 0) > 0;
end;
$$;

revoke all on function public.admissions_staff_has_blocking_active_work(uuid, uuid)
  from public, anon, authenticated;

comment on function public.admissions_staff_has_blocking_active_work(uuid, uuid) is
  'True when target still owns active Admissions leads, open CRM tasks, or open follow-ups via lead ownership. Used by remove RPC for TOCTOU-safe rejection.';

-- ---------------------------------------------------------------------------
-- Harden role change: last admin cannot be downgraded
-- ---------------------------------------------------------------------------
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

  perform public.admissions_lock_admin_lifecycle(v_inst);

  select * into v_before
  from public.admissions_staff_memberships
  where id = p_membership_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND';
  end if;

  -- Downgrading the final ACTIVE Admissions Admin leaves the institution without an admin.
  if v_before.role_code = 'ADMISSIONS_ADMIN'
     and v_before.status = 'ACTIVE'
     and p_role_code is distinct from 'ADMISSIONS_ADMIN'
     and public.admissions_is_last_active_admin_membership(p_membership_id, v_inst) then
    raise exception 'ADMISSIONS_LAST_ADMIN';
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

comment on function public.update_admissions_staff_membership_role(uuid, text) is
  'SECURITY DEFINER. Updates Admissions membership role. Blocks downgrading the last ACTIVE Admissions Admin.';

-- ---------------------------------------------------------------------------
-- Harden status mutation: self-lockout + last admin
-- ---------------------------------------------------------------------------
create or replace function public.set_admissions_staff_membership_status(
  p_membership_id uuid,
  p_status text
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
  v_granted boolean := false;
  v_revoked boolean := false;
begin
  if auth.uid() is null or not public.is_admissions_super_admin() then
    raise exception 'ADMISSIONS_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_membership_id is null or p_status is null then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;
  if p_status not in ('ACTIVE', 'INACTIVE', 'SUSPENDED') then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;

  perform public.admissions_lock_admin_lifecycle(v_inst);

  select * into v_before
  from public.admissions_staff_memberships
  where id = p_membership_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND';
  end if;

  if v_before.user_id = auth.uid() and p_status is distinct from 'ACTIVE' then
    raise exception 'ADMISSIONS_SELF_STATUS';
  end if;

  if p_status is distinct from 'ACTIVE'
     and public.admissions_is_last_active_admin_membership(p_membership_id, v_inst) then
    raise exception 'ADMISSIONS_LAST_ADMIN';
  end if;

  update public.admissions_staff_memberships
  set status = p_status,
      updated_by = auth.uid()
  where id = p_membership_id
    and institution_id = v_inst
  returning * into v_row;

  if p_status = 'ACTIVE' then
    v_granted := public.admissions_ensure_module_access(v_row.user_id, v_inst);
  else
    v_revoked := public.admissions_revoke_module_access(v_row.user_id);
  end if;

  perform public.admissions_staff_write_required_audit(
    'ADMISSIONS_STAFF_STATUS_CHANGED',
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

  if v_granted then
    perform public.admissions_staff_write_required_audit(
      'ADMISSIONS_MODULE_ACCESS_GRANTED',
      v_row.id,
      jsonb_build_object('user_id', v_row.user_id, 'module', 'ADMISSIONS', 'status', 'INACTIVE'),
      jsonb_build_object('user_id', v_row.user_id, 'module', 'ADMISSIONS', 'status', 'ACTIVE')
    );
  end if;

  if v_revoked then
    perform public.admissions_staff_write_required_audit(
      'ADMISSIONS_MODULE_ACCESS_REVOKED',
      v_row.id,
      jsonb_build_object('user_id', v_row.user_id, 'module', 'ADMISSIONS', 'status', 'ACTIVE'),
      jsonb_build_object('user_id', v_row.user_id, 'module', 'ADMISSIONS', 'status', 'INACTIVE')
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
end;
$$;

comment on function public.set_admissions_staff_membership_status(uuid, text) is
  'SECURITY DEFINER. Sets membership status. Blocks self non-ACTIVE changes and last ACTIVE Admissions Admin. Revokes ADMISSIONS module access unless target is SUPER_ADMIN. Never changes ACADEMICS or PLACEMENTS.';

-- ---------------------------------------------------------------------------
-- Remove Admissions membership only (does not delete public.users / auth.users)
-- ---------------------------------------------------------------------------
create or replace function public.remove_admissions_staff_membership(
  p_membership_id uuid,
  p_reason text default 'STAFF_REMOVAL'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_row public.admissions_staff_memberships%rowtype;
  v_revoked boolean := false;
  v_reason text;
begin
  if auth.uid() is null or not public.is_admissions_super_admin() then
    raise exception 'ADMISSIONS_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_membership_id is null then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_reason is null then
    v_reason := 'STAFF_REMOVAL';
  end if;
  if char_length(v_reason) > 80 then
    raise exception 'ADMISSIONS_VALIDATION';
  end if;

  perform public.admissions_lock_admin_lifecycle(v_inst);

  select * into v_row
  from public.admissions_staff_memberships
  where id = p_membership_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND';
  end if;

  if v_row.user_id = auth.uid() then
    raise exception 'ADMISSIONS_SELF_REMOVE';
  end if;

  if public.admissions_is_last_active_admin_membership(p_membership_id, v_inst) then
    raise exception 'ADMISSIONS_LAST_ADMIN';
  end if;

  -- Authoritative TOCTOU re-check after row lock. TS precheck is UX only.
  if public.admissions_staff_has_blocking_active_work(v_inst, v_row.user_id) then
    raise exception 'STAFF_HAS_ACTIVE_WORK';
  end if;

  -- Active panel seats are released; historical REMOVED/completed rows stay intact.
  update public.admission_interview_panel_assignments
  set status = 'REMOVED',
      staff_membership_id = null,
      updated_at = now()
  where staff_membership_id = p_membership_id
    and institution_id = v_inst
    and status = 'ACTIVE';

  update public.admission_interview_panel_assignments
  set staff_membership_id = null,
      updated_at = now()
  where staff_membership_id = p_membership_id
    and institution_id = v_inst;

  v_revoked := public.admissions_revoke_module_access(v_row.user_id);

  perform public.admissions_staff_write_required_audit(
    'ADMISSIONS_MEMBERSHIP_REMOVED',
    v_row.id,
    jsonb_build_object(
      'membership_id', v_row.id,
      'user_id', v_row.user_id,
      'role_code', v_row.role_code,
      'status', v_row.status,
      'institution_id', v_row.institution_id
    ),
    jsonb_build_object(
      'membership_id', v_row.id,
      'user_id', v_row.user_id,
      'removed', true,
      'reason', v_reason,
      'removed_by', auth.uid()
    )
  );

  if v_revoked then
    perform public.admissions_staff_write_required_audit(
      'ADMISSIONS_MODULE_ACCESS_REVOKED',
      v_row.id,
      jsonb_build_object('user_id', v_row.user_id, 'module', 'ADMISSIONS', 'status', 'ACTIVE'),
      jsonb_build_object('user_id', v_row.user_id, 'module', 'ADMISSIONS', 'status', 'INACTIVE')
    );
  end if;

  delete from public.admissions_staff_memberships
  where id = p_membership_id
    and institution_id = v_inst;

  return jsonb_build_object(
    'removed', true,
    'membership_id', v_row.id,
    'user_id', v_row.user_id,
    'previous_role_code', v_row.role_code,
    'previous_status', v_row.status,
    'reason', v_reason,
    'module_access_revoked', v_revoked
  );
end;
$$;

revoke all on function public.remove_admissions_staff_membership(uuid, text) from public, anon;
grant execute on function public.remove_admissions_staff_membership(uuid, text) to authenticated;

comment on function public.remove_admissions_staff_membership(uuid, text) is
  'SECURITY DEFINER. Deletes Admissions membership only. Never deletes public.users or auth.users. Blocks self-remove, last ACTIVE Admissions Admin, and STAFF_HAS_ACTIVE_WORK (leads/tasks/open follow-ups). Releases active panel seats while retaining history. Revokes ADMISSIONS module access unless target is SUPER_ADMIN.';
