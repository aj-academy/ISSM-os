-- Phase 1 campus foundation.
-- Institution stays the tenant boundary. Campus is the operational access
-- boundary inside an institution. Awarding university is not campus.
--
-- Seed strategy: ALU/Alagappa and MUST/Malaysian are ISSM campuses.
-- institutions.short_name is unique. Seed only the ACTIVE institution whose
-- short_name is ISSM. No institution UUID is hardcoded, other tenants are
-- not seeded, and awarding-university tables are not read or changed.
--
-- Legacy staff with no user_campus_access row stay unassigned. This migration
-- does not add campus predicates to admissions, academic, or placement
-- business tables, so existing logins keep working. New campus-aware checks
-- fail closed when a normal user has no single ACTIVE campus. A missing
-- campus is never treated as visible to every staff member.
-- GLOBAL_SUPER_ADMIN is not stored in user_campus_access.

-- ---------------------------------------------------------------------------
-- Campus master
-- ---------------------------------------------------------------------------
create table public.campuses (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  code text not null,
  name text not null,
  status text not null default 'ACTIVE',
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint campuses_code_nonblank check (btrim(code) <> '' and code = btrim(code)),
  constraint campuses_name_nonblank check (btrim(name) <> ''),
  constraint campuses_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint campuses_institution_code_unique unique (institution_id, code)
);

create unique index campuses_institution_code_lower_uidx
  on public.campuses (institution_id, lower(code));

create index campuses_institution_status_display_order_idx
  on public.campuses (institution_id, status, display_order);

create trigger campuses_set_updated_at
before update on public.campuses
for each row execute function public.set_updated_at();

comment on table public.campuses is
  'Operational campuses inside an institution. Not an awarding university.';

-- ---------------------------------------------------------------------------
-- User campus access. History is retained. One ACTIVE row per user.
-- ---------------------------------------------------------------------------
create table public.user_campus_access (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  campus_id uuid not null references public.campuses (id) on delete restrict,
  status text not null default 'ACTIVE',
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  assigned_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_campus_access_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint user_campus_access_effective_window_check check (
    effective_to is null or effective_to >= effective_from
  )
);

create index user_campus_access_user_status_idx
  on public.user_campus_access (user_id, status);

create unique index user_campus_access_one_active_uidx
  on public.user_campus_access (user_id)
  where status = 'ACTIVE';

create index user_campus_access_institution_campus_status_idx
  on public.user_campus_access (institution_id, campus_id, status);

create trigger user_campus_access_set_updated_at
before update on public.user_campus_access
for each row execute function public.set_updated_at();

comment on table public.user_campus_access is
  'One current ACTIVE campus for a normal user. Historical rows stay. GLOBAL_SUPER_ADMIN has no row. Unassigned users are not visible on every campus.';

create or replace function public.enforce_user_campus_access_institution()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_user_institution uuid;
  v_campus_institution uuid;
begin
  select institution_id into v_user_institution
  from public.users
  where id = new.user_id;

  select institution_id into v_campus_institution
  from public.campuses
  where id = new.campus_id;

  if v_user_institution is null
     or v_campus_institution is null
     or v_user_institution is distinct from v_campus_institution
     or new.institution_id is distinct from v_user_institution then
    raise exception 'CAMPUS_INSTITUTION_MISMATCH';
  end if;
  return new;
end;
$$;

create trigger user_campus_access_same_institution
before insert or update on public.user_campus_access
for each row execute function public.enforce_user_campus_access_institution();

create or replace function public.protect_campus_master()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if exists (
      select 1 from public.user_campus_access access_row
      where access_row.campus_id = old.id
    ) then
      raise exception 'CAMPUS_REFERENCED';
    end if;
    return old;
  end if;

  if new.code is distinct from old.code then
    raise exception 'CAMPUS_CODE_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger campuses_protect_master
before update or delete on public.campuses
for each row execute function public.protect_campus_master();

-- ---------------------------------------------------------------------------
-- ISSM-only seed. ALU = Alagappa. MUST = Malaysian.
-- ---------------------------------------------------------------------------
insert into public.campuses (institution_id, code, name, status, display_order)
select institution.id, seed.code, seed.name, 'ACTIVE', seed.display_order
from public.institutions institution
cross join (
  values
    ('ALU'::text, 'Alagappa'::text, 1),
    ('MUST'::text, 'Malaysian'::text, 2)
) as seed(code, name, display_order)
where institution.status = 'ACTIVE'
  and institution.short_name = 'ISSM'
  and not exists (
    select 1
    from public.campuses campus
    where campus.institution_id = institution.id
      and lower(campus.code) = lower(seed.code)
  );

-- ---------------------------------------------------------------------------
-- Helpers. Ambiguous ACTIVE rows fail safe. Null campus is not access.
-- ---------------------------------------------------------------------------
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

  select count(*)
    into v_count
  from public.user_campus_access access_row
  where access_row.user_id = auth.uid()
    and access_row.status = 'ACTIVE'
    and access_row.institution_id = v_institution_id
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now());

  if v_count > 1 then
    raise exception 'CAMPUS_ACCESS_AMBIGUOUS';
  end if;
  if v_count = 1 then
    select access_row.campus_id
      into v_campus_id
    from public.user_campus_access access_row
    where access_row.user_id = auth.uid()
      and access_row.status = 'ACTIVE'
      and access_row.institution_id = v_institution_id
      and access_row.effective_from <= now()
      and (access_row.effective_to is null or access_row.effective_to > now())
    limit 1;
    return v_campus_id;
  end if;
  return null;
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
  v_count integer;
  v_campus_id uuid;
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

  select count(*)
    into v_count
  from public.user_campus_access access_row
  where access_row.user_id = auth.uid()
    and access_row.status = 'ACTIVE'
    and access_row.institution_id = v_institution_id
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now());

  if v_count <> 1 then
    return false;
  end if;

  select access_row.campus_id
    into v_campus_id
  from public.user_campus_access access_row
  where access_row.user_id = auth.uid()
    and access_row.status = 'ACTIVE'
    and access_row.institution_id = v_institution_id
    and access_row.effective_from <= now()
    and (access_row.effective_to is null or access_row.effective_to > now())
  limit 1;
  return v_campus_id = p_campus_id;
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

  if public.current_app_user_campus_id() is distinct from p_campus_id then
    raise exception 'CAMPUS_FORBIDDEN';
  end if;
end;
$$;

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
  v_active_count integer;
  v_old_id uuid;
  v_old_campus uuid;
  v_actor_campus uuid;
  v_module text := upper(btrim(coalesce(p_module, '')));
  v_is_gsa boolean;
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
    v_actor_campus := public.current_app_user_campus_id();
    if v_actor_campus is null then
      raise exception 'CAMPUS_REQUIRED';
    end if;
    if v_actor_campus is distinct from p_campus_id then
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

  select count(*)
    into v_active_count
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE';

  if v_active_count > 1 then
    raise exception 'CAMPUS_ACCESS_AMBIGUOUS';
  end if;

  select access_row.id, access_row.campus_id
    into v_old_id, v_old_campus
  from public.user_campus_access access_row
  where access_row.user_id = p_user_id
    and access_row.status = 'ACTIVE';

  if v_old_campus is not distinct from p_campus_id then
    return;
  end if;

  if v_old_id is not null and not v_is_gsa then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if v_old_id is not null then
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
      jsonb_build_object('user_id', p_user_id, 'campus_id', v_old_campus, 'status', 'ACTIVE'),
      jsonb_build_object('user_id', p_user_id, 'campus_id', v_old_campus, 'status', 'INACTIVE'),
      p_reason
    );
  end if;

  insert into public.user_campus_access (
    institution_id, user_id, campus_id, status, effective_from, assigned_by
  )
  values (
    v_institution_id, p_user_id, p_campus_id, 'ACTIVE', now(), v_actor
  );

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  )
  values (
    v_institution_id,
    v_actor,
    case when v_is_gsa then 'GLOBAL_SUPER_ADMIN' else 'MODULE_ADMIN' end,
    case when v_old_id is null then 'USER_CAMPUS_ASSIGNED' else 'USER_CAMPUS_REASSIGNED' end,
    'user_campus_access',
    p_user_id,
    case
      when v_old_id is null then null
      else jsonb_build_object('campus_id', v_old_campus, 'status', 'ACTIVE')
    end,
    jsonb_build_object('campus_id', p_campus_id, 'status', 'ACTIVE'),
    p_reason
  );
end;
$$;

create or replace function public.update_campus(
  p_campus_id uuid,
  p_name text,
  p_display_order integer,
  p_status text,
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
  v_old public.campuses%rowtype;
begin
  if v_actor is null or not public.is_global_super_admin() then
    raise exception 'FORBIDDEN';
  end if;

  v_institution_id := public.current_app_user_institution_id();
  select * into v_old
  from public.campuses campus
  where campus.id = p_campus_id
    and campus.institution_id = v_institution_id;

  if not found then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if btrim(coalesce(p_name, '')) = '' then
    raise exception 'CAMPUS_NAME_REQUIRED';
  end if;
  if p_status not in ('ACTIVE', 'INACTIVE') then
    raise exception 'CAMPUS_STATUS_INVALID';
  end if;
  if p_status = 'INACTIVE' and v_old.status = 'ACTIVE' and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.campus_id = p_campus_id
      and access_row.status = 'ACTIVE'
  ) then
    raise exception 'CAMPUS_IN_USE';
  end if;

  update public.campuses
  set name = btrim(p_name),
      display_order = coalesce(p_display_order, v_old.display_order),
      status = p_status,
      updated_by = v_actor,
      updated_at = now()
  where id = p_campus_id;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  )
  values (
    v_institution_id,
    v_actor,
    'GLOBAL_SUPER_ADMIN',
    'CAMPUS_UPDATED',
    'campuses',
    p_campus_id,
    jsonb_build_object('name', v_old.name, 'display_order', v_old.display_order, 'status', v_old.status, 'code', v_old.code),
    jsonb_build_object('name', btrim(p_name), 'display_order', coalesce(p_display_order, v_old.display_order), 'status', p_status, 'code', v_old.code),
    p_reason
  );

  if v_old.status is distinct from p_status then
    insert into public.audit_logs (
      institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, reason
    )
    values (
      v_institution_id,
      v_actor,
      'GLOBAL_SUPER_ADMIN',
      'CAMPUS_STATUS_CHANGED',
      'campuses',
      p_campus_id,
      jsonb_build_object('status', v_old.status),
      jsonb_build_object('status', p_status),
      p_reason
    );
  end if;
end;
$$;

-- Module admin assignment for ACADEMICS, ADMISSIONS, and PLACEMENTS requires a campus.
-- The previous 3-argument signature stays callable and fails closed.
create or replace function public.assign_module_admin(
  p_user_id uuid,
  p_module text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'CAMPUS_REQUIRED';
end;
$$;

create or replace function public.assign_module_admin(
  p_user_id uuid,
  p_module text,
  p_campus_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_module_id uuid;
  v_role_id uuid;
  v_institution_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.is_global_super_admin() then
    raise exception 'FORBIDDEN';
  end if;
  if p_user_id = v_actor then
    raise exception 'FORBIDDEN_SELF_ASSIGN';
  end if;
  if p_campus_id is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;
  if upper(p_module) not in ('ACADEMICS', 'ADMISSIONS', 'PLACEMENTS') then
    raise exception 'MODULE_NOT_FOUND';
  end if;

  select id into v_module_id
  from public.modules
  where code = upper(p_module)
    and status = 'ACTIVE';
  if v_module_id is null then
    raise exception 'MODULE_NOT_FOUND';
  end if;

  select id into v_role_id from public.roles where code = 'MODULE_ADMIN';
  select institution_id into v_institution_id from public.users where id = p_user_id;
  if v_institution_id is null then
    raise exception 'USER_NOT_FOUND';
  end if;
  if v_institution_id is distinct from public.current_app_user_institution_id() then
    raise exception 'FORBIDDEN';
  end if;

  insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
  values (v_institution_id, p_user_id, upper(p_module), 'ACTIVE', v_actor)
  on conflict (user_id, module) do update
  set status = 'ACTIVE', granted_by = v_actor, updated_at = now();

  insert into public.user_module_roles (
    institution_id, user_id, module_id, role_id, status, assigned_by
  )
  values (v_institution_id, p_user_id, v_module_id, v_role_id, 'ACTIVE', v_actor)
  on conflict (user_id, module_id, role_id) do update
  set status = 'ACTIVE', assigned_by = v_actor, updated_at = now();

  perform public.grant_user_campus_access(p_user_id, p_campus_id, p_reason);

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id, reason, metadata
  )
  values (
    v_institution_id,
    v_actor,
    'GLOBAL_SUPER_ADMIN',
    'MODULE_ADMIN_ASSIGNED',
    'user_module_roles',
    p_user_id,
    p_reason,
    jsonb_build_object('module', upper(p_module), 'campus_id', p_campus_id)
  );
end;
$$;

revoke all on function public.current_app_user_campus_id() from public, anon;
revoke all on function public.current_app_user_has_campus_access(uuid) from public, anon;
revoke all on function public.assert_current_app_user_campus_access(uuid) from public, anon;
revoke all on function public.grant_user_campus_access(uuid, uuid, text, text) from public, anon;
revoke all on function public.update_campus(uuid, text, integer, text, text) from public, anon;
revoke all on function public.assign_module_admin(uuid, text, text) from public, anon;
revoke all on function public.assign_module_admin(uuid, text, uuid, text) from public, anon;

grant execute on function public.current_app_user_campus_id() to authenticated;
grant execute on function public.current_app_user_has_campus_access(uuid) to authenticated;
grant execute on function public.assert_current_app_user_campus_access(uuid) to authenticated;
grant execute on function public.grant_user_campus_access(uuid, uuid, text, text) to authenticated;
grant execute on function public.update_campus(uuid, text, integer, text, text) to authenticated;
grant execute on function public.assign_module_admin(uuid, text, text) to authenticated;
grant execute on function public.assign_module_admin(uuid, text, uuid, text) to authenticated;

alter table public.campuses enable row level security;
alter table public.campuses force row level security;
alter table public.user_campus_access enable row level security;
alter table public.user_campus_access force row level security;

drop policy if exists campuses_select_same_institution on public.campuses;
create policy campuses_select_same_institution
on public.campuses
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
);

drop policy if exists user_campus_access_select_own_or_gsa on public.user_campus_access;
create policy user_campus_access_select_own_or_gsa
on public.user_campus_access
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (
    user_id = auth.uid()
    or public.is_global_super_admin()
  )
);

revoke all on table public.campuses from public, anon, authenticated;
revoke all on table public.user_campus_access from public, anon, authenticated;
grant select on table public.campuses to authenticated;
grant select on table public.user_campus_access to authenticated;
