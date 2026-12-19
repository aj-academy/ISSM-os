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
-- Deterministic UUID pick: order by campus_id limit 1 (no pg_catalog.min(uuid)).
create or replace function public.current_app_user_campus_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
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

  select access_row.campus_id
    into v_campus_id
  from public.user_campus_access access_row
  where access_row.user_id = auth.uid()
    and access_row.status = 'ACTIVE'
    and access_row.institution_id = v_institution_id
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now())
  order by access_row.campus_id
  limit 1;

  if v_campus_id is null then
    return null;
  end if;

  if exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = auth.uid()
      and access_row.status = 'ACTIVE'
      and access_row.institution_id = v_institution_id
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
      and access_row.campus_id is distinct from v_campus_id
  ) then
    return null;
  end if;

  return v_campus_id;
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

  -- Serialize membership mutations per target user.
  perform 1 from public.users users where users.id = p_user_id for update;

  if not public.user_id_data_class_visible(p_user_id) then
    raise exception 'FORBIDDEN';
  end if;

  select exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = p_user_id
      and access_row.campus_id = p_campus_id
      and access_row.status = 'ACTIVE'
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
  )
  into v_has_target;

  select count(*)
    into v_other_count
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE'
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now())
    and access_row.campus_id is distinct from p_campus_id;

  if v_has_target then
    return;
  end if;

  -- Prevent mixed-module identities from acquiring multiple campuses.
  if v_other_count > 0 and (
    exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = p_user_id
        and membership.status = 'ACTIVE'
    )
    or exists (
      select 1
      from public.user_module_roles module_role
      join public.modules module on module.id = module_role.module_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and module.code in ('ADMISSIONS', 'PLACEMENTS')
    )
    or exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = p_user_id
        and user_role.status = 'ACTIVE'
        and role.code = 'PLACEMENT_COORDINATOR'
    )
  ) and (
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
    or exists (
      select 1
      from public.faculty_profiles fp
      where fp.user_id = p_user_id
        and fp.institution_id = v_institution_id
        and fp.status = 'ACTIVE'
    )
  ) then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  -- Multi-membership only for Academics-capable targets.
  -- Admissions/Placements stay single-campus (GSA reassigns by closing others).
  if not (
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
      join public.roles role on role.id = module_role.role_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and module.code = 'ACADEMICS'
        and role.code = 'MODULE_ADMIN'
    )
    or exists (
      select 1
      from public.faculty_profiles fp
      where fp.user_id = p_user_id
        and fp.institution_id = v_institution_id
        and fp.status = 'ACTIVE'
    )
  ) then
    if v_other_count > 0 then
      if not v_is_gsa then
        raise exception 'CAMPUS_MISMATCH';
      end if;
      with closed as (
        update public.user_campus_access access_row
        set status = 'INACTIVE',
            effective_to = now(),
            updated_at = now()
        where access_row.user_id = p_user_id
          and access_row.status = 'ACTIVE'
          and access_row.campus_id is distinct from p_campus_id
        returning access_row.id, access_row.campus_id
      )
      insert into public.audit_logs (
        institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
        before_json, after_json, reason
      )
      select
        v_institution_id,
        v_actor,
        'GLOBAL_SUPER_ADMIN',
        'USER_CAMPUS_ACCESS_CLOSED',
        'user_campus_access',
        closed.id,
        jsonb_build_object('user_id', p_user_id, 'campus_id', closed.campus_id, 'status', 'ACTIVE'),
        jsonb_build_object('user_id', p_user_id, 'campus_id', closed.campus_id, 'status', 'INACTIVE'),
        coalesce(p_reason, 'Single-campus reassignment for non-Academics staff')
      from closed;
    end if;
  elsif not v_is_gsa and v_module in ('ADMISSIONS', 'PLACEMENTS') and v_other_count > 0 then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  update public.user_campus_access access_row
  set status = 'INACTIVE',
      updated_at = now()
  where access_row.user_id = p_user_id
    and access_row.campus_id = p_campus_id
    and access_row.status = 'ACTIVE'
    and access_row.effective_to is not null
    and access_row.effective_to <= now();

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
  where users.id = p_user_id
  for update;

  if v_target_institution is null then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_target_institution is distinct from v_institution_id then
    raise exception 'FORBIDDEN';
  end if;

  if not public.user_id_data_class_visible(p_user_id) then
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

  -- Academics Module Admin may revoke only Academics staff within authorized campuses.
  if not v_is_gsa then
    if not public.current_app_user_has_campus_access(p_campus_id) then
      raise exception 'CAMPUS_FORBIDDEN';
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
    if exists (
      select 1
      from public.admissions_staff_memberships membership
      where membership.user_id = p_user_id
        and membership.status = 'ACTIVE'
    ) or exists (
      select 1
      from public.user_roles user_role
      join public.roles role on role.id = user_role.role_id
      where user_role.user_id = p_user_id
        and user_role.status = 'ACTIVE'
        and role.code = 'PLACEMENT_COORDINATOR'
    ) or exists (
      select 1
      from public.user_module_roles module_role
      join public.modules module on module.id = module_role.module_id
      where module_role.user_id = p_user_id
        and module_role.status = 'ACTIVE'
        and module.code = 'PLACEMENTS'
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
    if not (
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
        join public.roles role on role.id = module_role.role_id
        where module_role.user_id = p_user_id
          and module_role.status = 'ACTIVE'
          and module.code = 'ACADEMICS'
          and role.code in ('FACULTY', 'FACULTY_COORDINATOR')
      )
      or exists (
        select 1
        from public.faculty_profiles fp
        where fp.user_id = p_user_id
          and fp.institution_id = v_institution_id
          and fp.status = 'ACTIVE'
      )
    ) then
      raise exception 'CAMPUS_MODULE_FORBIDDEN';
    end if;
  end if;

  -- Lock every ACTIVE membership for this user before counting/closing.
  perform 1
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE'
  for update;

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

  if not exists (
    select 1
    from public.user_campus_access other
    where other.user_id = p_user_id
      and other.id <> v_old_id
      and other.status = 'ACTIVE'
      and other.effective_from <= now()
      and (other.effective_to is null or other.effective_to > now())
  ) then
    raise exception 'CAMPUS_LAST_MEMBERSHIP';
  end if;

  update public.user_campus_access
  set status = 'INACTIVE',
      effective_to = now(),
      updated_at = now()
  where id = v_old_id
    and status = 'ACTIVE';

  if not found then
    raise exception 'CAMPUS_LAST_MEMBERSHIP';
  end if;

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
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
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
  and public.user_id_data_class_visible(user_roles.user_id)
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
      and access_row.institution_id = public.current_app_user_institution_id()
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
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
  and public.user_id_data_class_visible(user_id)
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
  public.current_app_user_is_active()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.current_app_user_has_any_active_campus()
  and exists (
    select 1
    from public.batches batch
    join public.user_roles user_role
      on user_role.id = user_role_scopes.user_role_id
    join public.roles target_role
      on target_role.id = user_role.role_id
     and target_role.code = 'FACULTY_COORDINATOR'
    join public.user_campus_access access_row
      on access_row.user_id = user_role.user_id
     and access_row.institution_id = batch.institution_id
     and access_row.campus_id = batch.campus_id
     and access_row.status = 'ACTIVE'
     and access_row.effective_from <= now()
     and (access_row.effective_to is null or access_row.effective_to > now())
    where batch.id = user_role_scopes.batch_id
      and batch.institution_id = public.current_app_user_institution_id()
      and batch.campus_id is not null
      and public.current_app_user_has_campus_access(batch.campus_id)
      and public.user_id_data_class_visible(user_role.user_id)
      and (
        user_role_scopes.section_id is null
        or exists (
          select 1
          from public.sections section
          where section.id = user_role_scopes.section_id
            and section.institution_id = batch.institution_id
            and section.batch_id = batch.id
            and section.campus_id = batch.campus_id
        )
      )
  )
)
with check (
  public.current_app_user_is_active()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.current_app_user_has_any_active_campus()
  and exists (
    select 1
    from public.batches batch
    join public.user_roles user_role
      on user_role.id = user_role_scopes.user_role_id
     and user_role.status = 'ACTIVE'
    join public.roles target_role
      on target_role.id = user_role.role_id
     and target_role.code = 'FACULTY_COORDINATOR'
    join public.user_campus_access access_row
      on access_row.user_id = user_role.user_id
     and access_row.institution_id = batch.institution_id
     and access_row.campus_id = batch.campus_id
     and access_row.status = 'ACTIVE'
     and access_row.effective_from <= now()
     and (access_row.effective_to is null or access_row.effective_to > now())
    where batch.id = user_role_scopes.batch_id
      and batch.institution_id = public.current_app_user_institution_id()
      and batch.campus_id is not null
      and public.current_app_user_has_campus_access(batch.campus_id)
      and public.user_id_data_class_visible(user_role.user_id)
      and (
        user_role_scopes.section_id is null
        or exists (
          select 1
          from public.sections section
          where section.id = user_role_scopes.section_id
            and section.institution_id = batch.institution_id
            and section.batch_id = batch.id
            and section.campus_id = batch.campus_id
        )
      )
  )
);

comment on function public.operational_row_campus_visible(uuid) is
  'GSA: institution-wide. Campus staff: rows whose campus is in the caller ACTIVE membership set.';

-- ---------------------------------------------------------------------------
-- Academics faculty directory / mapping: membership set (not sole campus_id()).
-- App selected-campus filtering remains via resolveActorCampusId / p_campus_id.
-- ---------------------------------------------------------------------------
drop policy if exists faculty_profiles_select_academic_admin_campus on public.faculty_profiles;
create policy faculty_profiles_select_academic_admin_campus
on public.faculty_profiles
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = faculty_profiles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
      and access_row.institution_id = faculty_profiles.institution_id
      and public.current_app_user_has_campus_access(access_row.campus_id)
  )
);

drop policy if exists faculty_profiles_write_academic_admin_campus on public.faculty_profiles;
create policy faculty_profiles_write_academic_admin_campus
on public.faculty_profiles
for all
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.user_id_data_class_visible(faculty_profiles.user_id)
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = faculty_profiles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
      and access_row.institution_id = faculty_profiles.institution_id
      and public.current_app_user_has_campus_access(access_row.campus_id)
  )
)
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.user_id_data_class_visible(faculty_profiles.user_id)
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = faculty_profiles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
      and access_row.institution_id = faculty_profiles.institution_id
      and public.current_app_user_has_campus_access(access_row.campus_id)
  )
);

create or replace function public.list_faculty_mapping_options()
returns table(
  faculty_profile_id uuid,
  employee_id text,
  full_name text,
  department text,
  designation text,
  status text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    fp.id,
    fp.employee_id,
    fp.full_name,
    fp.department,
    fp.designation,
    fp.status
  from public.faculty_profiles fp
  where fp.institution_id = public.current_app_user_institution_id()
    and fp.status = 'ACTIVE'
    and public.current_app_user_is_active()
    and public.user_id_data_class_visible(fp.user_id)
    and (
      public.is_academic_admin()
      or public.is_faculty_coordinator()
    )
    and (
      case
        when public.is_global_super_admin() then false
        when public.current_app_user_has_any_active_campus() then
          exists (
            select 1
            from public.user_campus_access access_row
            where access_row.user_id = fp.user_id
              and access_row.status = 'ACTIVE'
              and access_row.effective_from <= now()
              and (access_row.effective_to is null or access_row.effective_to > now())
              and access_row.institution_id = fp.institution_id
              and public.current_app_user_has_campus_access(access_row.campus_id)
          )
        else
          not exists (
            select 1
            from public.user_campus_access access_row
            where access_row.user_id = fp.user_id
              and access_row.status = 'ACTIVE'
              and access_row.effective_from <= now()
              and (access_row.effective_to is null or access_row.effective_to > now())
          )
      end
    )
  order by fp.full_name
  limit 400;
$function$;

revoke all on function public.list_faculty_mapping_options() from public, anon;
grant execute on function public.list_faculty_mapping_options() to authenticated;

create or replace function public.list_faculty_mapping_options(p_campus_id uuid)
returns table(
  faculty_profile_id uuid,
  employee_id text,
  full_name text,
  department text,
  designation text,
  status text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    fp.id,
    fp.employee_id,
    fp.full_name,
    fp.department,
    fp.designation,
    fp.status
  from public.faculty_profiles fp
  where fp.institution_id = public.current_app_user_institution_id()
    and fp.status = 'ACTIVE'
    and public.current_app_user_is_active()
    and public.user_id_data_class_visible(fp.user_id)
    and (
      public.is_academic_admin()
      or public.is_faculty_coordinator()
    )
    and public.current_app_user_has_campus_access(p_campus_id)
    and exists (
      select 1
      from public.user_campus_access access_row
      where access_row.user_id = fp.user_id
        and access_row.status = 'ACTIVE'
        and access_row.effective_from <= now()
        and (access_row.effective_to is null or access_row.effective_to > now())
        and access_row.campus_id = p_campus_id
        and access_row.institution_id = fp.institution_id
    )
  order by fp.full_name
  limit 400;
$function$;

revoke all on function public.list_faculty_mapping_options(uuid) from public, anon;
grant execute on function public.list_faculty_mapping_options(uuid) to authenticated;

create or replace function public.faculty_is_selectable_for_mapping(p_faculty_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = p_faculty_profile_id
      and fp.institution_id = public.current_app_user_institution_id()
      and fp.status = 'ACTIVE'
      and public.current_app_user_is_active()
      and public.user_id_data_class_visible(fp.user_id)
      and (
        public.is_academic_admin()
        or public.is_faculty_coordinator()
      )
      and (
        case
          when public.is_global_super_admin() then false
          when public.current_app_user_has_any_active_campus() then
            exists (
              select 1
              from public.user_campus_access access_row
              where access_row.user_id = fp.user_id
                and access_row.status = 'ACTIVE'
                and access_row.effective_from <= now()
                and (access_row.effective_to is null or access_row.effective_to > now())
                and access_row.institution_id = fp.institution_id
                and public.current_app_user_has_campus_access(access_row.campus_id)
            )
          else
            not exists (
              select 1
              from public.user_campus_access access_row
              where access_row.user_id = fp.user_id
                and access_row.status = 'ACTIVE'
                and access_row.effective_from <= now()
                and (access_row.effective_to is null or access_row.effective_to > now())
            )
        end
      )
  );
$$;

revoke all on function public.faculty_is_selectable_for_mapping(uuid) from public, anon;
grant execute on function public.faculty_is_selectable_for_mapping(uuid) to authenticated;

create or replace function public.faculty_is_selectable_for_mapping(
  p_faculty_profile_id uuid,
  p_campus_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = p_faculty_profile_id
      and fp.institution_id = public.current_app_user_institution_id()
      and fp.status = 'ACTIVE'
      and public.current_app_user_is_active()
      and public.user_id_data_class_visible(fp.user_id)
      and (
        public.is_academic_admin()
        or public.is_faculty_coordinator()
      )
      and public.current_app_user_has_campus_access(p_campus_id)
      and exists (
        select 1
        from public.user_campus_access access_row
        where access_row.user_id = fp.user_id
          and access_row.status = 'ACTIVE'
          and access_row.effective_from <= now()
          and (access_row.effective_to is null or access_row.effective_to > now())
          and access_row.campus_id = p_campus_id
          and access_row.institution_id = fp.institution_id
      )
  );
$$;

revoke all on function public.faculty_is_selectable_for_mapping(uuid, uuid) from public, anon;
grant execute on function public.faculty_is_selectable_for_mapping(uuid, uuid) to authenticated;

-- Handover campus gate patched below (full body from 20261013180000 with membership check).

create or replace function public._finalize_admission_student_handover_core(
  p_confirmation_id uuid,
  p_user_id uuid,
  p_register_number text,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns public.admission_student_handovers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_app public.admission_applications%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_map public.admission_offering_academic_mappings%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_user public.users%rowtype;
  v_student public.student_profiles%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_full_name text;
  v_student_created boolean := false;
  v_enrol_created boolean := false;
  v_handover_exists boolean := false;
  v_campus_status text;
  v_section_campus uuid;
  v_batch_campus uuid;
  v_enrolment_section_campus uuid;
  v_programme_id uuid;
begin
  if v_inst is null or auth.uid() is null then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;
  if v_conf.status <> 'CONFIRMED' then
    raise exception 'ADMISSIONS_VALIDATION: only CONFIRMED admissions can be handed over';
  end if;
  if v_conf.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: University is not set';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;
  v_handover_exists := found;

  if v_conf.campus_id is null then
    if v_handover_exists and v_handover.status = 'COMPLETED' then
      return v_handover;
    end if;
    raise exception 'CAMPUS_REQUIRED';
  end if;

  if not public.is_global_super_admin()
     and not public.current_app_user_has_campus_access(v_conf.campus_id) then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;

  if v_handover_exists and v_handover.status = 'COMPLETED' then
    return v_handover;
  end if;

  select campus.status
    into v_campus_status
  from public.campuses campus
  where campus.id = v_conf.campus_id
    and campus.institution_id = v_inst;
  if v_campus_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_campus_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;

  select * into v_app
  from public.admission_applications
  where id = v_conf.application_id
    and institution_id = v_inst
  for update;

  if v_app.awarding_university_id is distinct from v_conf.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: application awarding university does not match confirmation';
  end if;
  if v_app.campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_applicant
  from public.admission_applicants
  where id = v_conf.applicant_id
    and institution_id = v_inst
  for update;

  if p_batch_id is null or p_semester_id is null or p_section_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select an academic batch, semester, and section';
  end if;

  select offering.programme_id
    into v_programme_id
  from public.admission_program_offerings offering
  where offering.id = v_conf.admission_program_offering_id
    and offering.institution_id = v_inst;
  if v_programme_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Programme offering was not found';
  end if;

  if not exists (
    select 1
    from public.batches batch
    where batch.id = p_batch_id
      and batch.institution_id = v_inst
      and batch.programme_id = v_programme_id
      and batch.campus_id = v_conf.campus_id
      and batch.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Academic batch is not an active batch for this programme and campus';
  end if;

  if not exists (
    select 1
    from public.semesters semester
    where semester.id = p_semester_id
      and semester.institution_id = v_inst
      and semester.programme_id = v_programme_id
      and semester.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Semester is not an active semester for this programme';
  end if;

  if not exists (
    select 1
    from public.sections section
    where section.id = p_section_id
      and section.institution_id = v_inst
      and section.batch_id = p_batch_id
      and section.semester_id = p_semester_id
      and section.campus_id = v_conf.campus_id
      and section.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Section does not belong to the selected batch, semester, and campus';
  end if;

  if exists (
    select 1
    from public.admission_offering_academic_mappings mapped
    where mapped.institution_id = v_inst
      and mapped.status = 'ACTIVE'
      and mapped.awarding_university_id is not null
      and mapped.awarding_university_id is distinct from v_conf.awarding_university_id
      and (mapped.batch_id = p_batch_id or mapped.section_id = p_section_id)
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Academic batch belongs to a different awarding university';
  end if;

  if exists (
    select 1
    from public.admission_program_offering_universities link
    where link.admission_program_offering_id = v_conf.admission_program_offering_id
      and link.institution_id = v_inst
      and link.status = 'ACTIVE'
  ) and not exists (
    select 1
    from public.admission_program_offering_universities link
    where link.admission_program_offering_id = v_conf.admission_program_offering_id
      and link.institution_id = v_inst
      and link.awarding_university_id = v_conf.awarding_university_id
      and link.status = 'ACTIVE'
  ) then
    raise exception 'ADMISSIONS_VALIDATION: Awarding university is not linked to this programme offering';
  end if;

  v_map.institution_id := v_inst;
  v_map.admission_program_offering_id := v_conf.admission_program_offering_id;
  v_map.awarding_university_id := v_conf.awarding_university_id;
  v_map.programme_id := v_programme_id;
  v_map.batch_id := p_batch_id;
  v_map.semester_id := p_semester_id;
  v_map.section_id := p_section_id;
  v_map.campus_id := v_conf.campus_id;
  v_map.status := 'ACTIVE';

  select section.campus_id
    into v_section_campus
  from public.sections section
  where section.id = v_map.section_id
    and section.institution_id = v_inst;
  select batch.campus_id
    into v_batch_campus
  from public.batches batch
  where batch.id = v_map.batch_id
    and batch.institution_id = v_inst;
  if v_section_campus is distinct from v_conf.campus_id
     or v_batch_campus is distinct from v_conf.campus_id
     or v_map.campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_user
  from public.users
  where id = p_user_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: resolved user was not found in this institution';
  end if;
  if v_user.status <> 'ACTIVE' then
    raise exception 'ADMISSIONS_VALIDATION: resolved user is not ACTIVE';
  end if;

  if v_applicant.user_id is null then
    update public.admission_applicants
    set user_id = p_user_id,
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_applicant.id
      and institution_id = v_inst;
  elsif v_applicant.user_id is distinct from p_user_id then
    raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
  end if;

  v_full_name := btrim(concat_ws(' ',
    v_applicant.first_name,
    nullif(v_applicant.middle_name, ''),
    v_applicant.last_name
  ));

  select * into v_student
  from public.student_profiles
  where user_id = p_user_id
  for update;

  if found then
    if v_student.institution_id is distinct from v_inst then
      raise exception 'ADMISSIONS_VALIDATION: CROSS_INSTITUTION_IDENTITY';
    end if;
    if lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_applicant.email))
       and lower(btrim(v_student.official_email)) is distinct from lower(btrim(v_user.email)) then
      if lower(btrim(coalesce(v_user.email, ''))) is distinct from lower(btrim(v_applicant.email)) then
        raise exception 'ADMISSIONS_VALIDATION: IDENTITY_DATA_CONFLICT';
      end if;
    end if;
    if v_student.current_campus_id is not null
       and v_student.current_campus_id is distinct from v_conf.campus_id then
      raise exception 'CAMPUS_MISMATCH';
    end if;
    if v_student.current_campus_id is null then
      update public.student_profiles
      set current_campus_id = v_conf.campus_id,
          updated_by = auth.uid(),
          updated_at = now()
      where id = v_student.id
        and institution_id = v_inst
        and current_campus_id is null
      returning * into v_student;
    end if;
  else
    if length(btrim(coalesce(p_register_number, ''))) = 0 then
      raise exception 'ADMISSIONS_VALIDATION: register number is required';
    end if;
    insert into public.student_profiles (
      institution_id, user_id, register_number, full_name, official_email, mobile,
      status, current_campus_id, created_by, updated_by
    ) values (
      v_inst, p_user_id, btrim(p_register_number), v_full_name,
      lower(btrim(v_applicant.email)),
      nullif(btrim(coalesce(v_applicant.mobile, '')), ''),
      'ACTIVE', v_conf.campus_id, auth.uid(), auth.uid()
    )
    returning * into v_student;
    v_student_created := true;
  end if;

  if v_student.current_campus_id is distinct from v_conf.campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  select * into v_enrol
  from public.student_academic_enrolments
  where student_profile_id = v_student.id
    and institution_id = v_inst
    and status = 'ACTIVE'
  for update;

  if found then
    if v_enrol.programme_id is distinct from v_map.programme_id
       or v_enrol.batch_id is distinct from v_map.batch_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
    select section.campus_id
      into v_enrolment_section_campus
    from public.sections section
    where section.id = v_enrol.section_id;
    if v_enrolment_section_campus is distinct from v_conf.campus_id then
      raise exception 'CAMPUS_MISMATCH';
    end if;
    if v_enrol.awarding_university_id is null then
      update public.student_academic_enrolments
      set awarding_university_id = v_conf.awarding_university_id,
          updated_at = now()
      where id = v_enrol.id
        and institution_id = v_inst
      returning * into v_enrol;
    elsif v_enrol.awarding_university_id is distinct from v_conf.awarding_university_id then
      raise exception 'ADMISSIONS_VALIDATION: ACADEMIC_ENROLLMENT_CONFLICT';
    end if;
  else
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id,
      semester_id, section_id, awarding_university_id, status, effective_from,
      created_by
    ) values (
      v_inst, v_student.id, v_map.programme_id, v_map.batch_id,
      v_map.semester_id, v_map.section_id, v_conf.awarding_university_id,
      'ACTIVE', current_date,
      auth.uid()
    )
    returning * into v_enrol;
    v_enrol_created := true;
  end if;

  if not v_handover_exists then
    insert into public.admission_student_handovers (
      institution_id, admission_confirmation_id, application_id, applicant_id,
      user_id, resolved_user_id, student_profile_id, admission_program_offering_id, programme_id,
      academic_batch_id, academic_semester_id, academic_section_id,
      academic_enrollment_id, status, started_at, completed_at,
      attempt_count, last_attempt_at,
      created_by, updated_by
    ) values (
      v_inst, p_confirmation_id, v_conf.application_id, v_conf.applicant_id,
      p_user_id, p_user_id, v_student.id, v_conf.admission_program_offering_id, v_map.programme_id,
      v_map.batch_id, v_map.semester_id, v_map.section_id,
      v_enrol.id, 'COMPLETED', now(), now(),
      1, now(),
      auth.uid(), auth.uid()
    )
    returning * into v_handover;
  else
    update public.admission_student_handovers
    set user_id = p_user_id,
        resolved_user_id = coalesce(resolved_user_id, p_user_id),
        student_profile_id = v_student.id,
        programme_id = v_map.programme_id,
        academic_batch_id = v_map.batch_id,
        academic_semester_id = v_map.semester_id,
        academic_section_id = v_map.section_id,
        academic_enrollment_id = v_enrol.id,
        status = 'COMPLETED',
        failure_code = null,
        failure_reason = null,
        failed_at = null,
        started_at = coalesce(started_at, now()),
        completed_at = now(),
        last_attempt_at = now(),
        attempt_count = greatest(coalesce(attempt_count, 0), 1),
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_handover.id
      and institution_id = v_inst
    returning * into v_handover;
  end if;

  insert into public.admission_student_handover_events (
    institution_id, handover_id, event_type, remarks, performed_by
  ) values
    (v_inst, v_handover.id, 'HANDOVER_STARTED', null, auth.uid()),
    (
      v_inst, v_handover.id,
      case when v_student_created then 'STUDENT_PROFILE_CREATED' else 'STUDENT_PROFILE_REUSED' end,
      v_student.register_number, auth.uid()
    ),
    (
      v_inst, v_handover.id,
      case when v_enrol_created then 'ACADEMIC_ENROLLMENT_CREATED' else 'ACADEMIC_ENROLLMENT_REUSED' end,
      null, auth.uid()
    ),
    (v_inst, v_handover.id, 'HANDOVER_COMPLETED', null, auth.uid());

  perform public.admissions_crm_write_required_audit(
    'STUDENT_HANDOVER_COMPLETED',
    'ADMISSION_STUDENT_HANDOVER',
    v_handover.id,
    null,
    jsonb_build_object(
      'id', v_handover.id,
      'confirmation_id', v_handover.admission_confirmation_id,
      'user_id', v_handover.user_id,
      'student_profile_id', v_handover.student_profile_id,
      'academic_enrollment_id', v_handover.academic_enrollment_id,
      'awarding_university_id', v_conf.awarding_university_id,
      'campus_id', v_conf.campus_id,
      'status', v_handover.status,
      'actor_user_id', auth.uid()
    )
  );

  return v_handover;
end;
$$;


revoke all on function public._finalize_admission_student_handover_core(uuid, uuid, text, uuid, uuid, uuid)
  from public, anon, authenticated;

