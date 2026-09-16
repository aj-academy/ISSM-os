-- ISSM College OS
-- Admissions Phase 1: staff memberships, RLS, Super Admin ADMISSIONS grant
-- Additive only. Does not modify historical migrations.
-- Does not alter public.roles, public.users, student_profiles, or handle_new_auth_user.
-- Does not create a second user or student master.
-- Does not add Admissions event keys, storage, email, or WhatsApp.
--
-- Future Super Admin provisioning still grants ACADEMICS only in application code
-- (src/server/services/user-provisioning/provision.ts). This INSERT backfills
-- ADMISSIONS for existing ACTIVE SUPER_ADMIN users. It is not a change to
-- handle_new_auth_user.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------
create table public.admissions_staff_memberships (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  role_code text not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint admissions_staff_memberships_role_check check (
    role_code in (
      'ADMISSIONS_ADMIN',
      'ADMISSIONS_MANAGER',
      'COUNSELLOR',
      'APPLICATION_REVIEWER',
      'SELECTION_COORDINATOR',
      'PANEL_MEMBER',
      'FINANCE_OFFICER',
      'MARKETING_USER',
      'VENDOR_USER',
      'ADMISSIONS_AUDITOR'
    )
  ),
  constraint admissions_staff_memberships_status_check check (
    status in ('ACTIVE', 'INACTIVE', 'SUSPENDED')
  )
);

comment on table public.admissions_staff_memberships is
  'Admissions-owned staff permission. One primary role per user per institution. Not a global role and not a student identity.';
comment on column public.admissions_staff_memberships.role_code is
  'Admissions module permission. Must not be inserted into public.roles.';
comment on column public.admissions_staff_memberships.user_id is
  'Shared application user: public.users.id. Not student_profiles.id.';

create unique index admissions_staff_memberships_institution_user_uidx
  on public.admissions_staff_memberships (institution_id, user_id);
create index admissions_staff_memberships_institution_status_idx
  on public.admissions_staff_memberships (institution_id, status);
create index admissions_staff_memberships_institution_role_idx
  on public.admissions_staff_memberships (institution_id, role_code);
create index admissions_staff_memberships_user_id_idx
  on public.admissions_staff_memberships (user_id);

create trigger admissions_staff_memberships_set_updated_at
before update on public.admissions_staff_memberships
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Institution integrity (Admissions-owned). public.users has no (id, institution_id)
-- unique constraint, so a composite FK is not added. This trigger runs for
-- authenticated and service-role writes.
-- ---------------------------------------------------------------------------
create or replace function public.admissions_staff_memberships_assert_same_institution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_institution uuid;
begin
  if tg_op = 'UPDATE' then
    if new.institution_id is distinct from old.institution_id
       or new.user_id is distinct from old.user_id then
      raise exception 'ADMISSIONS_INSTITUTION';
    end if;
  end if;

  select u.institution_id
    into v_user_institution
  from public.users u
  where u.id = new.user_id;

  if v_user_institution is null then
    raise exception 'ADMISSIONS_NOT_FOUND';
  end if;
  if v_user_institution is distinct from new.institution_id then
    raise exception 'ADMISSIONS_INSTITUTION';
  end if;

  return new;
end;
$$;

revoke all on function public.admissions_staff_memberships_assert_same_institution()
  from public, anon, authenticated;

comment on function public.admissions_staff_memberships_assert_same_institution() is
  'SECURITY DEFINER. Admissions-owned. Blocks cross-institution membership rows. EXECUTE revoked from authenticated.';

create trigger admissions_staff_memberships_same_institution
before insert or update on public.admissions_staff_memberships
for each row execute function public.admissions_staff_memberships_assert_same_institution();

-- ---------------------------------------------------------------------------
-- Authorization helper (does not read admissions_staff_memberships — no RLS recursion)
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin()
     and public.current_app_user_is_active()
     and public.current_user_has_module('ADMISSIONS');
$$;

revoke all on function public.is_admissions_super_admin() from public, anon;
grant execute on function public.is_admissions_super_admin() to authenticated;

comment on function public.is_admissions_super_admin() is
  'SECURITY DEFINER. True when auth.uid() is an ACTIVE institution Super Admin with explicit ADMISSIONS module access.';

-- ---------------------------------------------------------------------------
-- Grants and RLS — no public/anon access, no DELETE
-- ---------------------------------------------------------------------------
revoke all on table public.admissions_staff_memberships from public, anon, authenticated;
grant select, insert, update on table public.admissions_staff_memberships to authenticated;

alter table public.admissions_staff_memberships enable row level security;
alter table public.admissions_staff_memberships force row level security;

create policy admissions_staff_memberships_select_super_admin
on public.admissions_staff_memberships
for select
to authenticated
using (
  public.is_admissions_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy admissions_staff_memberships_select_own
on public.admissions_staff_memberships
for select
to authenticated
using (
  public.current_app_user_is_active()
  and public.current_user_has_module('ADMISSIONS')
  and user_id = auth.uid()
  and status = 'ACTIVE'
  and institution_id = public.current_app_user_institution_id()
);

create policy admissions_staff_memberships_insert_super_admin
on public.admissions_staff_memberships
for insert
to authenticated
with check (
  public.is_admissions_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy admissions_staff_memberships_update_super_admin
on public.admissions_staff_memberships
for update
to authenticated
using (
  public.is_admissions_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_admissions_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

-- ---------------------------------------------------------------------------
-- Super Admin ADMISSIONS module grant (idempotent). Does not grant PLACEMENTS
-- and does not change ACADEMICS. Does not grant ADMISSIONS to non-Super-Admin.
-- ---------------------------------------------------------------------------
insert into public.user_module_access (institution_id, user_id, module, status)
select u.institution_id, u.id, 'ADMISSIONS', 'ACTIVE'
from public.users u
join public.user_roles ur
  on ur.user_id = u.id
 and ur.status = 'ACTIVE'
join public.roles r
  on r.id = ur.role_id
 and r.code = 'SUPER_ADMIN'
where u.status = 'ACTIVE'
on conflict (user_id, module) do update
set status = 'ACTIVE',
    institution_id = excluded.institution_id,
    updated_at = now();

-- ---------------------------------------------------------------------------
-- Atomic membership + ADMISSIONS module access + required audit
-- ---------------------------------------------------------------------------
create or replace function public.admissions_staff_write_required_audit(
  p_action text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    'SUPER_ADMIN',
    p_action,
    'ADMISSIONS_STAFF_MEMBERSHIP',
    p_entity_id,
    p_before,
    p_after,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.admissions_staff_write_required_audit(text, uuid, jsonb, jsonb)
  from public, anon, authenticated;

comment on function public.admissions_staff_write_required_audit(text, uuid, jsonb, jsonb) is
  'SECURITY DEFINER. Internal Admissions audit insert. EXECUTE revoked from authenticated.';

create or replace function public.admissions_target_user_is_super_admin(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.users u on u.id = ur.user_id
    where ur.user_id = p_user_id
      and ur.status = 'ACTIVE'
      and r.code = 'SUPER_ADMIN'
      and u.status = 'ACTIVE'
  );
$$;

revoke all on function public.admissions_target_user_is_super_admin(uuid)
  from public, anon, authenticated;

create or replace function public.admissions_ensure_module_access(p_user_id uuid, p_institution_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing text;
begin
  select a.status
    into v_existing
  from public.user_module_access a
  where a.user_id = p_user_id
    and a.module = 'ADMISSIONS'
  for update;

  if not found then
    insert into public.user_module_access (
      institution_id, user_id, module, status, granted_by
    ) values (
      p_institution_id, p_user_id, 'ADMISSIONS', 'ACTIVE', auth.uid()
    );
    return true;
  end if;

  if v_existing is distinct from 'ACTIVE' then
    update public.user_module_access
    set status = 'ACTIVE',
        institution_id = p_institution_id,
        granted_by = coalesce(granted_by, auth.uid()),
        updated_at = now()
    where user_id = p_user_id
      and module = 'ADMISSIONS';
    return true;
  end if;

  return false;
end;
$$;

revoke all on function public.admissions_ensure_module_access(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.admissions_revoke_module_access(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if public.admissions_target_user_is_super_admin(p_user_id) then
    return false;
  end if;

  update public.user_module_access
  set status = 'INACTIVE',
      updated_at = now()
  where user_id = p_user_id
    and module = 'ADMISSIONS'
    and status = 'ACTIVE';

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.admissions_revoke_module_access(uuid)
  from public, anon, authenticated;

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
    'FINANCE_OFFICER',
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
    'FINANCE_OFFICER',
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

  select * into v_before
  from public.admissions_staff_memberships
  where id = p_membership_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND';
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

revoke all on function public.set_admissions_staff_membership_status(uuid, text) from public, anon;
grant execute on function public.set_admissions_staff_membership_status(uuid, text) to authenticated;

comment on function public.set_admissions_staff_membership_status(uuid, text) is
  'SECURITY DEFINER. Sets membership status. Revokes ADMISSIONS module access unless the target user is SUPER_ADMIN. Never changes ACADEMICS or PLACEMENTS.';
