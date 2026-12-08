-- Single-login multi-campus Academics access (QA first).
-- One ACTIVE membership per (user_id, campus_id). History preserved.
-- Authorized set = ACTIVE memberships. Operational campus = app-selected
-- authorized campus (cookie); cookie is never authorization by itself.

drop index if exists public.user_campus_access_one_active_uidx;

create unique index if not exists user_campus_access_one_active_user_campus_uidx
  on public.user_campus_access (user_id, campus_id)
  where status = 'ACTIVE';

comment on table public.user_campus_access is
  'ACTIVE campus memberships for a normal user (one row per campus). Historical INACTIVE rows stay. GLOBAL_SUPER_ADMIN has no row.';

create or replace function public.current_app_user_has_any_active_campus()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_institution_id uuid;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;
  if public.is_global_super_admin() then
    return true;
  end if;
  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    return false;
  end if;
  return exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = auth.uid()
      and access_row.status = 'ACTIVE'
      and access_row.institution_id = v_institution_id
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
  );
end;
$$;

create or replace function public.current_app_user_has_campus_access(p_campus_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_institution_id uuid;
begin
  if p_campus_id is null then
    return false;
  end if;
  if auth.uid() is null or not public.current_app_user_is_active() then
    return false;
  end if;

  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    return false;
  end if;

  if not exists (
    select 1
    from public.campuses campus
    where campus.id = p_campus_id
      and campus.institution_id = v_institution_id
      and campus.status = 'ACTIVE'
  ) then
    return false;
  end if;

  if public.is_global_super_admin() then
    return true;
  end if;

  return exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = auth.uid()
      and access_row.campus_id = p_campus_id
      and access_row.status = 'ACTIVE'
      and access_row.institution_id = v_institution_id
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
  );
end;
$$;

-- Sole-campus convenience. Multi-membership returns null (no AMBIGUOUS raise).
create or replace function public.current_app_user_campus_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_campus_id uuid;
  v_institution_id uuid;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    return null;
  end if;

  v_institution_id := public.current_app_user_institution_id();
  if v_institution_id is null then
    return null;
  end if;

  select count(*), min(access_row.campus_id)
    into v_count, v_campus_id
  from public.user_campus_access access_row
  where access_row.user_id = auth.uid()
    and access_row.status = 'ACTIVE'
    and access_row.institution_id = v_institution_id
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now());

  if v_count = 1 then
    return v_campus_id;
  end if;
  return null;
end;
$$;

create or replace function public.assert_current_app_user_campus_access(p_campus_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_institution_id uuid;
  v_status text;
begin
  if p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  select campus.status
    into v_status
  from public.campuses campus
  where campus.id = p_campus_id
    and campus.institution_id = v_institution_id;

  if v_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  if public.is_global_super_admin() then
    return;
  end if;

  if not public.current_app_user_has_campus_access(p_campus_id) then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;
end;
$$;

-- Grant = add membership (does not close other ACTIVE campuses).
create or replace function public.grant_user_campus_access(
  p_user_id uuid,
  p_campus_id uuid,
  p_reason text default null,
  p_module text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_institution_id uuid;
  v_target_institution uuid;
  v_status text;
  v_has_target boolean;
  v_other_count integer;
  v_module text := upper(btrim(coalesce(p_module, '')));
  v_is_gsa boolean;
  v_new_id uuid;
begin
  if v_actor is null or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;
  if p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  v_is_gsa := public.is_global_super_admin();
  if not v_is_gsa
     and not public.is_academic_admin()
     and not public.is_admissions_module_admin()
     and not public.is_placements_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if exists (
    select 1
    from public.user_roles user_role
    join public.roles role on role.id = user_role.role_id
    where user_role.user_id = p_user_id
      and user_role.status = 'ACTIVE'
      and role.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  ) then
    raise exception 'GSA_CAMPUS_NOT_STORED';
  end if;

  if p_user_id = v_actor and not v_is_gsa then
    raise exception 'FORBIDDEN_SELF_ASSIGN';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  select users.institution_id
    into v_target_institution
  from public.users users
  where users.id = p_user_id;

  if v_target_institution is null then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_target_institution is distinct from v_institution_id then
    raise exception 'FORBIDDEN';
  end if;

  select campus.status
    into v_status
  from public.campuses campus
  where campus.id = p_campus_id
    and campus.institution_id = v_institution_id;

  if v_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  if not v_is_gsa then
    if not public.current_app_user_has_campus_access(p_campus_id) then
      raise exception 'CAMPUS_FORBIDDEN';
    end if;
    if v_module not in ('ACADEMICS', 'ADMISSIONS', 'PLACEMENTS') then
      raise exception 'CAMPUS_MODULE_REQUIRED';
    end if;
    if v_module = 'ACADEMICS' and not public.is_academic_admin() then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module = 'ADMISSIONS' and not public.is_admissions_module_admin() then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module = 'PLACEMENTS' and not public.is_placements_admin() then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if exists (
      select 1
      from public.user_module_roles module_role
      join public.roles role on role.id = module_role.role_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and role.code = 'MODULE_ADMIN'
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module <> 'ACADEMICS' and (
      exists (
        select 1
        from public.user_roles user_role
        join public.roles role on role.id = user_role.role_id
        where user_role.user_id = p_user_id
          and user_role.status = 'ACTIVE'
          and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
      )
      or exists (
        select 1
        from public.user_module_roles module_role
        join public.modules module on module.id = module_role.module_id
        where module_role.user_id = p_user_id
          and module_role.status = 'ACTIVE'
          and module.code = 'ACADEMICS'
      )
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module <> 'ADMISSIONS' and exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = p_user_id
        and membership.status = 'ACTIVE'
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if v_module <> 'PLACEMENTS' and (
      exists (
        select 1
        from public.user_roles user_role
        join public.roles role on role.id = user_role.role_id
        where user_role.user_id = p_user_id
          and user_role.status = 'ACTIVE'
          and role.code = 'PLACEMENT_COORDINATOR'
      )
      or exists (
        select 1
        from public.user_module_roles module_role
        join public.modules module on module.id = module_role.module_id
        where module_role.user_id = p_user_id
          and module_role.status = 'ACTIVE'
          and module.code = 'PLACEMENTS'
      )
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
  end if;

  select exists (
           select 1
           from public.user_campus_access access_row
           where access_row.user_id = p_user_id
             and access_row.campus_id = p_campus_id
             and access_row.status = 'ACTIVE'
         ),
         count(*) filter (where access_row.campus_id is distinct from p_campus_id)
    into v_has_target, v_other_count
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE';

  if v_has_target then
    return;
  end if;

  if not v_is_gsa and v_module in ('ADMISSIONS', 'PLACEMENTS') and v_other_count > 0 then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  insert into public.user_campus_access (
    institution_id, user_id, campus_id, status, effective_from, assigned_by
  )
  values (
    v_institution_id, p_user_id, p_campus_id, 'ACTIVE', now(), v_actor
  )
  returning id into v_new_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  )
  values (
    v_institution_id,
    v_actor,
    case when v_is_gsa then 'GLOBAL_SUPER_ADMIN' else 'MODULE_ADMIN' end,
    'USER_CAMPUS_ASSIGNED',
    'user_campus_access',
    v_new_id,
    null,
    jsonb_build_object('user_id', p_user_id, 'campus_id', p_campus_id, 'status', 'ACTIVE'),
    p_reason
  );
end;
$$;

create or replace function public.revoke_user_campus_access(
  p_user_id uuid,
  p_campus_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_institution_id uuid;
  v_target_institution uuid;
  v_is_gsa boolean;
  v_old_id uuid;
  v_active_count integer;
begin
  if v_actor is null or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;
  if p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  v_is_gsa := public.is_global_super_admin();
  if not v_is_gsa and not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if p_user_id = v_actor and not v_is_gsa then
    raise exception 'FORBIDDEN_SELF_ASSIGN';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  select users.institution_id
    into v_target_institution
  from public.users users
  where users.id = p_user_id;

  if v_target_institution is null then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_target_institution is distinct from v_institution_id then
    raise exception 'FORBIDDEN';
  end if;

  if not v_is_gsa and not public.current_app_user_has_campus_access(p_campus_id) then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;

  select access_row.id
    into v_old_id
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.campus_id = p_campus_id
    and access_row.status = 'ACTIVE'
  limit 1;

  if v_old_id is null then
    return;
  end if;

  select count(*)
    into v_active_count
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE';

  if v_active_count <= 1 then
    raise exception 'CAMPUS_LAST_MEMBERSHIP';
  end if;

  update public.user_campus_access
  set status = 'INACTIVE',
      effective_to = now(),
      updated_at = now()
  where id = v_old_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  )
  values (
    v_institution_id,
    v_actor,
    case when v_is_gsa then 'GLOBAL_SUPER_ADMIN' else 'MODULE_ADMIN' end,
    'USER_CAMPUS_ACCESS_CLOSED',
    'user_campus_access',
    v_old_id,
    jsonb_build_object('user_id', p_user_id, 'campus_id', p_campus_id, 'status', 'ACTIVE'),
    jsonb_build_object('user_id', p_user_id, 'campus_id', p_campus_id, 'status', 'INACTIVE'),
    p_reason
  );
end;
$$;

revoke all on function public.revoke_user_campus_access(uuid, uuid, text) from public, anon;
grant execute on function public.revoke_user_campus_access(uuid, uuid, text) to authenticated;
revoke all on function public.current_app_user_has_any_active_campus() from public, anon;
grant execute on function public.current_app_user_has_any_active_campus() to authenticated;

-- Module-admin RLS: membership intersection instead of sole campus equality.
drop policy if exists users_select_module_admin_same_campus on public.users;
create policy users_select_module_admin_same_campus
on public.users
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_has_any_active_campus()
  and not public.is_global_super_admin()
  and (
    public.is_academic_admin()
    or public.is_admissions_module_admin()
    or public.is_placements_admin()
  )
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = users.id
      and access_row.status = 'ACTIVE'
      and access_row.institution_id = users.institution_id
      and public.current_app_user_has_campus_access(access_row.campus_id)
  )
);

drop policy if exists user_roles_select_module_admin_same_campus on public.user_roles;
create policy user_roles_select_module_admin_same_campus
on public.user_roles
for select
to authenticated
using (
  public.current_app_user_is_active()
  and public.current_app_user_has_any_active_campus()
  and not public.is_global_super_admin()
  and (
    public.is_academic_admin()
    or public.is_admissions_module_admin()
    or public.is_placements_admin()
  )
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = user_roles.user_id
      and access_row.status = 'ACTIVE'
      and public.current_app_user_has_campus_access(access_row.campus_id)
  )
);

drop policy if exists user_campus_access_select_module_admin_campus on public.user_campus_access;
create policy user_campus_access_select_module_admin_campus
on public.user_campus_access
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and campus_id is not null
  and public.current_app_user_has_campus_access(campus_id)
  and not public.is_global_super_admin()
  and (
    public.is_academic_admin()
    or public.is_admissions_module_admin()
    or public.is_placements_admin()
  )
);

drop policy if exists user_role_scopes_academic_admin_campus on public.user_role_scopes;
create policy user_role_scopes_academic_admin_campus
on public.user_role_scopes
for all
to authenticated
using (
  public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.current_app_user_has_any_active_campus()
  and exists (
    select 1
    from public.user_roles user_role
    join public.user_campus_access access_row
      on access_row.user_id = user_role.user_id
     and access_row.status = 'ACTIVE'
     and public.current_app_user_has_campus_access(access_row.campus_id)
    where user_role.id = user_role_scopes.user_role_id
  )
  and exists (
    select 1
    from public.batches batch
    where batch.id = user_role_scopes.batch_id
      and public.current_app_user_has_campus_access(batch.campus_id)
  )
  and (
    user_role_scopes.section_id is null
    or exists (
      select 1
      from public.sections section
      where section.id = user_role_scopes.section_id
        and public.current_app_user_has_campus_access(section.campus_id)
    )
  )
)
with check (
  public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.current_app_user_has_any_active_campus()
  and exists (
    select 1
    from public.user_roles user_role
    join public.user_campus_access access_row
      on access_row.user_id = user_role.user_id
     and access_row.status = 'ACTIVE'
     and public.current_app_user_has_campus_access(access_row.campus_id)
    where user_role.id = user_role_scopes.user_role_id
  )
  and exists (
    select 1
    from public.batches batch
    where batch.id = user_role_scopes.batch_id
      and public.current_app_user_has_campus_access(batch.campus_id)
  )
  and (
    user_role_scopes.section_id is null
    or exists (
      select 1
      from public.sections section
      where section.id = user_role_scopes.section_id
        and public.current_app_user_has_campus_access(section.campus_id)
    )
  )
);

comment on function public.operational_row_campus_visible(uuid) is
  'GSA: institution-wide. Campus staff: rows whose campus is in the caller ACTIVE membership set.';
