-- ISSM College OS
-- Phase 8F: Global Super Admin + Module Admin authorization
-- Does NOT edit prior migrations. Does NOT implement Attendance.

-- ---------------------------------------------------------------------------
-- 1) Modules catalogue
-- ---------------------------------------------------------------------------
create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint modules_status_check check (status in ('ACTIVE', 'INACTIVE', 'DEPRECATED')),
  constraint modules_code_check check (code = upper(code))
);

create trigger modules_set_updated_at
before update on public.modules
for each row execute function public.set_updated_at();

insert into public.modules (code, name, status)
values
  ('ACADEMICS', 'Academics', 'ACTIVE'),
  ('ADMISSIONS', 'Admissions', 'ACTIVE'),
  ('PLACEMENTS', 'Placements', 'ACTIVE'),
  ('STUDENTS', 'Student Portal', 'INACTIVE'),
  ('LIBRARY', 'Library', 'INACTIVE'),
  ('HOSTEL', 'Hostel', 'INACTIVE'),
  ('TRANSPORT', 'Transport', 'INACTIVE'),
  ('FEES', 'Fees', 'INACTIVE'),
  ('HR', 'HR', 'INACTIVE')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 2) Expand roles: GLOBAL_SUPER_ADMIN + MODULE_ADMIN; deprecate SUPER_ADMIN
-- ---------------------------------------------------------------------------
alter table public.roles
  add column if not exists role_scope text,
  add column if not exists module_id uuid references public.modules (id) on delete restrict,
  add column if not exists is_deprecated boolean not null default false;

update public.roles
set role_scope = case
  when code = 'SUPER_ADMIN' then 'GLOBAL'
  else 'MODULE'
end
where role_scope is null;

alter table public.roles
  drop constraint if exists roles_code_check;

alter table public.roles
  add constraint roles_code_check check (
    code in (
      'SUPER_ADMIN',
      'GLOBAL_SUPER_ADMIN',
      'MODULE_ADMIN',
      'FACULTY_COORDINATOR',
      'FACULTY',
      'STUDENT'
    )
  );

alter table public.roles
  drop constraint if exists roles_role_scope_check;

alter table public.roles
  add constraint roles_role_scope_check check (
    role_scope in ('GLOBAL', 'MODULE')
  );

alter table public.roles
  drop constraint if exists roles_global_module_null_check;

alter table public.roles
  add constraint roles_global_module_null_check check (
    (role_scope = 'GLOBAL' and module_id is null)
    or (role_scope = 'MODULE')
  );

insert into public.roles (code, name, role_scope, module_id, is_deprecated)
values
  ('GLOBAL_SUPER_ADMIN', 'Global Super Admin', 'GLOBAL', null, false),
  ('MODULE_ADMIN', 'Module Admin', 'MODULE', null, false)
on conflict (code) do update
set
  name = excluded.name,
  role_scope = excluded.role_scope,
  is_deprecated = excluded.is_deprecated;

update public.roles
set
  name = 'Super Admin (deprecated)',
  role_scope = 'GLOBAL',
  is_deprecated = true
where code = 'SUPER_ADMIN';

update public.roles
set role_scope = 'MODULE', module_id = null, is_deprecated = false
where code in ('FACULTY_COORDINATOR', 'FACULTY', 'STUDENT', 'MODULE_ADMIN');

-- ---------------------------------------------------------------------------
-- 3) Permissions catalogue + role_permissions
-- ---------------------------------------------------------------------------
create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  description text not null default '',
  module_id uuid references public.modules (id) on delete restrict,
  scope text not null,
  created_at timestamptz not null default now(),
  constraint permissions_scope_check check (scope in ('GLOBAL', 'MODULE'))
);

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint role_permissions_unique unique (role_id, permission_id)
);

insert into public.permissions (key, description, scope, module_id)
select v.key, v.description, v.scope, m.id
from (
  values
    ('global.users.view', 'View global user directory', 'GLOBAL', null::text),
    ('global.users.manage', 'Manage global users', 'GLOBAL', null),
    ('global.modules.manage', 'Manage module catalogue', 'GLOBAL', null),
    ('global.module_access.manage', 'Grant or revoke module access', 'GLOBAL', null),
    ('global.admins.manage', 'Assign module admins', 'GLOBAL', null),
    ('global.audit.view', 'View institution audit history', 'GLOBAL', null),
    ('global.settings.manage', 'Manage institution settings', 'GLOBAL', null),
    ('academics.dashboard.view', 'View academics admin dashboard', 'MODULE', 'ACADEMICS'),
    ('academics.students.view', 'View students', 'MODULE', 'ACADEMICS'),
    ('academics.students.create', 'Create students', 'MODULE', 'ACADEMICS'),
    ('academics.students.edit', 'Edit students', 'MODULE', 'ACADEMICS'),
    ('academics.students.archive', 'Archive students', 'MODULE', 'ACADEMICS'),
    ('academics.faculty.view', 'View faculty', 'MODULE', 'ACADEMICS'),
    ('academics.faculty.manage', 'Manage faculty', 'MODULE', 'ACADEMICS'),
    ('academics.mappings.view', 'View mappings', 'MODULE', 'ACADEMICS'),
    ('academics.mappings.manage', 'Manage mappings', 'MODULE', 'ACADEMICS'),
    ('academics.timetable.view', 'View timetable', 'MODULE', 'ACADEMICS'),
    ('academics.timetable.manage', 'Manage timetable', 'MODULE', 'ACADEMICS'),
    ('academics.notifications.view', 'View academic notifications', 'MODULE', 'ACADEMICS'),
    ('academics.attendance.mark', 'Reserved: mark attendance', 'MODULE', 'ACADEMICS'),
    ('academics.attendance.submit', 'Reserved: submit attendance', 'MODULE', 'ACADEMICS'),
    ('academics.attendance.correct', 'Reserved: correct attendance', 'MODULE', 'ACADEMICS'),
    ('academics.attendance.approve', 'Reserved: approve attendance', 'MODULE', 'ACADEMICS'),
    ('academics.attendance.view', 'Reserved: view attendance', 'MODULE', 'ACADEMICS'),
    ('academics.attendance.export', 'Reserved: export attendance', 'MODULE', 'ACADEMICS'),
    ('admissions.dashboard.view', 'View admissions dashboard', 'MODULE', 'ADMISSIONS'),
    ('admissions.team.manage', 'Manage admissions team', 'MODULE', 'ADMISSIONS'),
    ('placements.dashboard.view', 'View placements dashboard', 'MODULE', 'PLACEMENTS'),
    ('placements.companies.manage', 'Manage placement companies', 'MODULE', 'PLACEMENTS'),
    ('placements.drives.manage', 'Manage placement drives', 'MODULE', 'PLACEMENTS')
) as v(key, description, scope, module_code)
left join public.modules m on m.code = v.module_code
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.code = 'GLOBAL_SUPER_ADMIN'
  and p.scope = 'GLOBAL'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key like 'academics.%'
where r.code = 'MODULE_ADMIN'
  and p.key not like 'academics.attendance.%'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4) user_module_roles
-- ---------------------------------------------------------------------------
create table if not exists public.user_module_roles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  module_id uuid not null references public.modules (id) on delete restrict,
  role_id uuid not null references public.roles (id) on delete restrict,
  status text not null default 'ACTIVE',
  assigned_by uuid references public.users (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_module_roles_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint user_module_roles_user_module_role_key unique (user_id, module_id, role_id)
);

create index if not exists user_module_roles_user_id_idx on public.user_module_roles (user_id);
create index if not exists user_module_roles_module_id_idx on public.user_module_roles (module_id);

create trigger user_module_roles_set_updated_at
before update on public.user_module_roles
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5) Migrate existing SUPER_ADMIN → GLOBAL_SUPER_ADMIN + MODULE_ADMIN grants
-- ---------------------------------------------------------------------------
insert into public.user_roles (user_id, role_id, status, assigned_by)
select ur.user_id, gsa.id, 'ACTIVE', ur.assigned_by
from public.user_roles ur
join public.roles old on old.id = ur.role_id and old.code = 'SUPER_ADMIN'
join public.roles gsa on gsa.code = 'GLOBAL_SUPER_ADMIN'
where ur.status = 'ACTIVE'
on conflict (user_id, role_id) do update
set status = 'ACTIVE', updated_at = now();

insert into public.user_module_roles (
  institution_id, user_id, module_id, role_id, status, assigned_by
)
select distinct on (uma.user_id, m.id, ma.id)
  u.institution_id,
  uma.user_id,
  m.id,
  ma.id,
  'ACTIVE',
  uma.granted_by
from public.user_module_access uma
join public.users u on u.id = uma.user_id
join public.modules m on m.code = uma.module::text
join public.roles ma on ma.code = 'MODULE_ADMIN'
where uma.status = 'ACTIVE'
  and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = uma.user_id
      and ur.status = 'ACTIVE'
      and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
  )
order by uma.user_id, m.id, ma.id
on conflict (user_id, module_id, role_id) do update
set status = 'ACTIVE', updated_at = now();

update public.user_roles ur
set status = 'INACTIVE', updated_at = now()
from public.roles r
where ur.role_id = r.id
  and r.code = 'SUPER_ADMIN'
  and ur.status = 'ACTIVE';

-- ---------------------------------------------------------------------------
-- 6) Authorization helpers (SECURITY DEFINER, pinned search_path)
-- ---------------------------------------------------------------------------
create or replace function public.is_global_super_admin()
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
    where ur.user_id = auth.uid()
      and ur.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  );
$$;

create or replace function public.is_module_admin(p_module text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_global_super_admin()
    or exists (
      select 1
      from public.user_module_roles umr
      join public.modules m on m.id = umr.module_id
      join public.roles r on r.id = umr.role_id
      join public.users u on u.id = umr.user_id
      join public.user_module_access uma
        on uma.user_id = umr.user_id
       and uma.module = m.code
       and uma.status = 'ACTIVE'
      where umr.user_id = auth.uid()
        and umr.status = 'ACTIVE'
        and u.status = 'ACTIVE'
        and r.code = 'MODULE_ADMIN'
        and m.code = upper(p_module)
        and m.status = 'ACTIVE'
    );
$$;

create or replace function public.is_academic_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_module_admin('ACADEMICS');
$$;

create or replace function public.is_placements_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_module_admin('PLACEMENTS');
$$;

create or replace function public.is_admissions_module_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_module_admin('ADMISSIONS');
$$;

-- Legacy alias: platform global admin only (not any module admin).
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_global_super_admin();
$$;

-- Admissions team manage: global SA or admissions module admin
create or replace function public.is_admissions_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admissions_module_admin();
$$;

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
    where ur.user_id = p_user_id
      and ur.status = 'ACTIVE'
      and r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')
  );
$$;

revoke all on function public.is_global_super_admin() from public, anon;
revoke all on function public.is_module_admin(text) from public, anon;
revoke all on function public.is_academic_admin() from public, anon;
revoke all on function public.is_placements_admin() from public, anon;
revoke all on function public.is_admissions_module_admin() from public, anon;
revoke all on function public.is_super_admin() from public, anon;
revoke all on function public.is_admissions_super_admin() from public, anon;
revoke all on function public.admissions_target_user_is_super_admin(uuid) from public, anon;

grant execute on function public.is_global_super_admin() to authenticated;
grant execute on function public.is_module_admin(text) to authenticated;
grant execute on function public.is_academic_admin() to authenticated;
grant execute on function public.is_placements_admin() to authenticated;
grant execute on function public.is_admissions_module_admin() to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.is_admissions_super_admin() to authenticated;
grant execute on function public.admissions_target_user_is_super_admin(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7) Retarget RLS policies that used is_super_admin() for module domains
-- ---------------------------------------------------------------------------
do $$
declare
  pol record;
  new_qual text;
  new_check text;
  admin_expr text;
  role_list text;
  cmd_sql text;
  using_sql text;
  check_sql text;
begin
  for pol in
    select *
    from pg_policies
    where schemaname = 'public'
      and (
        coalesce(qual, '') like '%is_super_admin%'
        or coalesce(with_check, '') like '%is_super_admin%'
      )
  loop
    if pol.tablename like 'placement%' then
      admin_expr := 'public.is_placements_admin()';
    elsif pol.tablename like 'admissions%' then
      admin_expr := 'public.is_admissions_module_admin()';
    elsif pol.tablename = 'user_module_access' and pol.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') then
      admin_expr := 'public.is_global_super_admin()';
    elsif pol.tablename in ('users', 'user_roles', 'user_role_scopes', 'roles', 'app_settings', 'audit_logs', 'institutions') then
      admin_expr := 'public.is_global_super_admin()';
    else
      admin_expr := 'public.is_academic_admin()';
    end if;

    new_qual := replace(coalesce(pol.qual, ''), 'public.is_super_admin()', admin_expr);
    new_qual := replace(new_qual, 'is_super_admin()', admin_expr);
    new_check := replace(coalesce(pol.with_check, ''), 'public.is_super_admin()', admin_expr);
    new_check := replace(new_check, 'is_super_admin()', admin_expr);

    if new_qual = coalesce(pol.qual, '') and new_check = coalesce(pol.with_check, '') then
      continue;
    end if;

    execute format('drop policy if exists %I on public.%I', pol.policyname, pol.tablename);

    role_list := array_to_string(
      array(
        select quote_ident(r)
        from unnest(pol.roles) as r
      ),
      ', '
    );
    if role_list is null or role_list = '' then
      role_list := 'public';
    end if;

    cmd_sql := case pol.cmd
      when 'SELECT' then 'SELECT'
      when 'INSERT' then 'INSERT'
      when 'UPDATE' then 'UPDATE'
      when 'DELETE' then 'DELETE'
      else 'ALL'
    end;

    using_sql := case when pol.qual is null then '' else format(' using (%s)', new_qual) end;
    check_sql := case
      when pol.with_check is null then ''
      else format(' with check (%s)', new_check)
    end;

    execute format(
      'create policy %I on public.%I as %s for %s to %s%s%s',
      pol.policyname,
      pol.tablename,
      case when pol.permissive = 'PERMISSIVE' then 'permissive' else 'restrictive' end,
      cmd_sql,
      role_list,
      using_sql,
      check_sql
    );
  end loop;
end $$;

-- Module gate: Global Super Admin may enter any active product module without
-- a separate user_module_access row (authority remains auditable in app layer).
create or replace function public.current_user_has_module(p_module text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_global_super_admin()
    or exists (
      select 1
      from public.user_module_access a
      join public.users u on u.id = a.user_id
      where a.user_id = auth.uid()
        and a.module = p_module
        and a.status = 'ACTIVE'
        and u.status = 'ACTIVE'
    );
$$;

revoke all on function public.current_user_has_module(text) from public, anon;
grant execute on function public.current_user_has_module(text) to authenticated;

-- Placement RPCs that still call is_super_admin() in their bodies must accept
-- placements module admins. Patch known functions by replacing the guard.
-- Placement/academic RPC bodies still calling is_super_admin() are updated in
-- a follow-up statement only for known prokind=f functions (subquery-safe).
do $$
declare
  fn record;
  src text;
  new_src text;
begin
  for fn in
    select c.sig, pg_get_functiondef(c.oid) as def
    from (
      select p.oid, p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.prokind = 'f'
        and p.proname not in (
          'is_super_admin',
          'is_global_super_admin',
          'is_module_admin',
          'is_academic_admin',
          'is_placements_admin',
          'is_admissions_module_admin',
          'is_admissions_super_admin',
          'admissions_target_user_is_super_admin',
          'current_user_has_module',
          'assign_module_admin',
          'revoke_module_admin'
        )
    ) c
    where pg_get_functiondef(c.oid) like '%is_super_admin%'
  loop
    src := fn.def;
    if fn.sig::text like '%placement%' then
      new_src := replace(src, 'public.is_super_admin()', 'public.is_placements_admin()');
      new_src := replace(new_src, 'is_super_admin()', 'public.is_placements_admin()');
    elsif fn.sig::text like '%admission%' then
      new_src := replace(src, 'public.is_super_admin()', 'public.is_admissions_module_admin()');
      new_src := replace(new_src, 'is_super_admin()', 'public.is_admissions_module_admin()');
    else
      new_src := replace(src, 'public.is_super_admin()', 'public.is_academic_admin()');
      new_src := replace(new_src, 'is_super_admin()', 'public.is_academic_admin()');
    end if;
    if new_src is distinct from src then
      execute new_src;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 8) RLS for new tables
-- ---------------------------------------------------------------------------
alter table public.modules enable row level security;
alter table public.modules force row level security;
alter table public.permissions enable row level security;
alter table public.permissions force row level security;
alter table public.role_permissions enable row level security;
alter table public.role_permissions force row level security;
alter table public.user_module_roles enable row level security;
alter table public.user_module_roles force row level security;

revoke all on table public.modules from public, anon, authenticated;
revoke all on table public.permissions from public, anon, authenticated;
revoke all on table public.role_permissions from public, anon, authenticated;
revoke all on table public.user_module_roles from public, anon, authenticated;

grant select on table public.modules to authenticated;
grant select on table public.permissions to authenticated;
grant select on table public.role_permissions to authenticated;
grant select on table public.user_module_roles to authenticated;

drop policy if exists modules_select_authenticated on public.modules;
create policy modules_select_authenticated
on public.modules
for select
to authenticated
using (public.current_app_user_is_active());

drop policy if exists modules_write_global_admin on public.modules;
create policy modules_write_global_admin
on public.modules
for all
to authenticated
using (public.is_global_super_admin())
with check (public.is_global_super_admin());

drop policy if exists permissions_select_authenticated on public.permissions;
create policy permissions_select_authenticated
on public.permissions
for select
to authenticated
using (public.current_app_user_is_active());

drop policy if exists permissions_write_global_admin on public.permissions;
create policy permissions_write_global_admin
on public.permissions
for all
to authenticated
using (public.is_global_super_admin())
with check (public.is_global_super_admin());

drop policy if exists role_permissions_select_authenticated on public.role_permissions;
create policy role_permissions_select_authenticated
on public.role_permissions
for select
to authenticated
using (public.current_app_user_is_active());

drop policy if exists role_permissions_write_global_admin on public.role_permissions;
create policy role_permissions_write_global_admin
on public.role_permissions
for all
to authenticated
using (public.is_global_super_admin())
with check (public.is_global_super_admin());

drop policy if exists user_module_roles_select_own_or_admin on public.user_module_roles;
create policy user_module_roles_select_own_or_admin
on public.user_module_roles
for select
to authenticated
using (
  public.current_app_user_is_active()
  and (
    user_id = auth.uid()
    or public.is_global_super_admin()
    or public.is_module_admin(
      (select m.code from public.modules m where m.id = module_id)
    )
  )
);

drop policy if exists user_module_roles_write_global_admin on public.user_module_roles;
create policy user_module_roles_write_global_admin
on public.user_module_roles
for all
to authenticated
using (public.is_global_super_admin())
with check (public.is_global_super_admin());

-- ---------------------------------------------------------------------------
-- 9) Privileged RPCs for authorization changes (service-style, auth.uid actor)
-- ---------------------------------------------------------------------------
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

  select id into v_module_id from public.modules where code = upper(p_module) and status = 'ACTIVE';
  if v_module_id is null then
    raise exception 'MODULE_NOT_FOUND';
  end if;
  select id into v_role_id from public.roles where code = 'MODULE_ADMIN';
  select institution_id into v_institution_id from public.users where id = p_user_id;
  if v_institution_id is null then
    raise exception 'USER_NOT_FOUND';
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
    jsonb_build_object('module', upper(p_module))
  );
end;
$$;

create or replace function public.revoke_module_admin(
  p_user_id uuid,
  p_module text,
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

  select id into v_module_id from public.modules where code = upper(p_module);
  select id into v_role_id from public.roles where code = 'MODULE_ADMIN';
  select institution_id into v_institution_id from public.users where id = p_user_id;

  update public.user_module_roles
  set status = 'INACTIVE', updated_at = now()
  where user_id = p_user_id
    and module_id = v_module_id
    and role_id = v_role_id
    and status = 'ACTIVE';

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id, reason, metadata
  )
  values (
    v_institution_id,
    v_actor,
    'GLOBAL_SUPER_ADMIN',
    'MODULE_ADMIN_REVOKED',
    'user_module_roles',
    p_user_id,
    p_reason,
    jsonb_build_object('module', upper(p_module))
  );
end;
$$;

revoke all on function public.assign_module_admin(uuid, text, text) from public, anon;
revoke all on function public.revoke_module_admin(uuid, text, text) from public, anon;
grant execute on function public.assign_module_admin(uuid, text, text) to authenticated;
grant execute on function public.revoke_module_admin(uuid, text, text) to authenticated;

comment on table public.modules is 'Phase 8F module catalogue. Active product modules: ACADEMICS, ADMISSIONS, PLACEMENTS.';
comment on table public.user_module_roles is 'Phase 8F module-scoped role assignments. GLOBAL_SUPER_ADMIN is never stored here.';
comment on column public.roles.is_deprecated is 'SUPER_ADMIN is deprecated; use GLOBAL_SUPER_ADMIN / MODULE_ADMIN.';
