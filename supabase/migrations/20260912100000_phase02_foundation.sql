-- ISSM College OS
-- Phase 2 foundation: institutions, users, roles, scopes, settings, audit, RLS

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Updated-at helper
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Institutions
-- ---------------------------------------------------------------------------
create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text not null,
  legal_name text,
  timezone text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint institutions_status_check check (status in ('ACTIVE', 'ARCHIVED')),
  constraint institutions_short_name_key unique (short_name)
);

create trigger institutions_set_updated_at
before update on public.institutions
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Users (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.users (
  id uuid primary key references auth.users (id) on delete restrict,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  email text not null,
  full_name text not null,
  phone text,
  status text not null default 'ACTIVE',
  disabled_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_status_check check (status in ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
  constraint users_institution_email_key unique (institution_id, email)
);

create index users_institution_id_idx on public.users (institution_id);
create index users_status_idx on public.users (status);

create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  created_at timestamptz not null default now(),
  constraint roles_code_check check (
    code in ('SUPER_ADMIN', 'FACULTY_COORDINATOR', 'FACULTY', 'STUDENT')
  )
);

-- ---------------------------------------------------------------------------
-- User roles
-- ---------------------------------------------------------------------------
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete restrict,
  role_id uuid not null references public.roles (id) on delete restrict,
  status text not null default 'ACTIVE',
  assigned_at timestamptz not null default now(),
  assigned_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_roles_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint user_roles_user_role_key unique (user_id, role_id)
);

create index user_roles_user_id_idx on public.user_roles (user_id);
create index user_roles_role_id_idx on public.user_roles (role_id);

create trigger user_roles_set_updated_at
before update on public.user_roles
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Coordinator / scoped-role foundation
-- Academic FKs are intentionally omitted until Phase 3 masters exist.
-- ---------------------------------------------------------------------------
create table public.user_role_scopes (
  id uuid primary key default gen_random_uuid(),
  user_role_id uuid not null references public.user_roles (id) on delete restrict,
  programme_id uuid,
  batch_id uuid,
  semester_id uuid,
  section_id uuid,
  department_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_role_scopes_has_scope check (
    programme_id is not null
    or batch_id is not null
    or semester_id is not null
    or section_id is not null
    or nullif(btrim(department_key), '') is not null
  )
);

create index user_role_scopes_user_role_id_idx on public.user_role_scopes (user_role_id);

create trigger user_role_scopes_set_updated_at
before update on public.user_role_scopes
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- App settings
-- ---------------------------------------------------------------------------
create table public.app_settings (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint app_settings_institution_key unique (institution_id, key)
);

create trigger app_settings_set_updated_at
before update on public.app_settings
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Audit logs — append-only
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  actor_user_id uuid references public.users (id) on delete restrict,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_json jsonb,
  after_json jsonb,
  reason text,
  request_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_institution_id_idx on public.audit_logs (institution_id, created_at desc);
create index audit_logs_actor_user_id_idx on public.audit_logs (actor_user_id);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- Seed: institution + frozen roles
-- ---------------------------------------------------------------------------
insert into public.institutions (name, short_name, status)
values ('ISSM', 'ISSM', 'ACTIVE');

insert into public.roles (code, name)
values
  ('SUPER_ADMIN', 'Super Admin'),
  ('FACULTY_COORDINATOR', 'Faculty Coordinator'),
  ('FACULTY', 'Faculty'),
  ('STUDENT', 'Student');

-- ---------------------------------------------------------------------------
-- Auth user -> application user (no role assignment)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inst_id uuid;
begin
  select id into inst_id
  from public.institutions
  where status = 'ACTIVE'
  order by created_at asc
  limit 1;

  if inst_id is null then
    raise exception 'No active institution is configured';
  end if;

  insert into public.users (id, institution_id, email, full_name, status)
  values (
    new.id,
    inst_id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, 'user'), '@', 1)),
    'ACTIVE'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- RLS helpers
-- ---------------------------------------------------------------------------
create or replace function public.current_app_user_id()
returns uuid
language sql
stable
as $$
  select auth.uid();
$$;

create or replace function public.current_app_user_institution_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select institution_id
  from public.users
  where id = auth.uid();
$$;

create or replace function public.current_app_user_is_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users
    where id = auth.uid()
      and status = 'ACTIVE'
  );
$$;

create or replace function public.is_super_admin()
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
      and r.code = 'SUPER_ADMIN'
      and u.status = 'ACTIVE'
  );
$$;

-- ---------------------------------------------------------------------------
-- Grants: default deny, then least privilege
-- ---------------------------------------------------------------------------
revoke all on table public.institutions from public, anon, authenticated;
revoke all on table public.users from public, anon, authenticated;
revoke all on table public.roles from public, anon, authenticated;
revoke all on table public.user_roles from public, anon, authenticated;
revoke all on table public.user_role_scopes from public, anon, authenticated;
revoke all on table public.app_settings from public, anon, authenticated;
revoke all on table public.audit_logs from public, anon, authenticated;

grant select on table public.institutions to authenticated;
grant select on table public.users to authenticated;
grant select on table public.roles to authenticated;
grant select on table public.user_roles to authenticated;
grant select on table public.user_role_scopes to authenticated;
grant select on table public.app_settings to authenticated;
grant select on table public.audit_logs to authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------------
alter table public.institutions enable row level security;
alter table public.users enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;
alter table public.user_role_scopes enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_logs enable row level security;

alter table public.institutions force row level security;
alter table public.users force row level security;
alter table public.roles force row level security;
alter table public.user_roles force row level security;
alter table public.user_role_scopes force row level security;
alter table public.app_settings force row level security;
alter table public.audit_logs force row level security;

-- institutions: own institution only
create policy institutions_select_own
on public.institutions
for select
to authenticated
using (
  public.current_app_user_is_active()
  and id = public.current_app_user_institution_id()
);

-- users: self, or super admin in the same institution
create policy users_select_self_or_super_admin
on public.users
for select
to authenticated
using (
  id = auth.uid()
  or (
    public.is_super_admin()
    and institution_id = public.current_app_user_institution_id()
  )
);

-- roles: static catalogue for signed-in users
create policy roles_select_authenticated
on public.roles
for select
to authenticated
using (public.current_app_user_is_active());

-- user_roles: own rows, or super admin
create policy user_roles_select_self_or_super_admin
on public.user_roles
for select
to authenticated
using (
  user_id = auth.uid()
  or public.is_super_admin()
);

-- user_role_scopes: via own role assignment, or super admin
create policy user_role_scopes_select_self_or_super_admin
on public.user_role_scopes
for select
to authenticated
using (
  public.is_super_admin()
  or exists (
    select 1
    from public.user_roles ur
    where ur.id = user_role_scopes.user_role_id
      and ur.user_id = auth.uid()
  )
);

-- app_settings: super admin only
create policy app_settings_select_super_admin
on public.app_settings
for select
to authenticated
using (public.is_super_admin());

-- audit_logs: super admin read only; no insert/update/delete policies
create policy audit_logs_select_super_admin
on public.audit_logs
for select
to authenticated
using (public.is_super_admin());
