-- Isolated Phase 2 security harness bootstrap (NOT production).
-- Minimal schema to exercise Phase 1 restore + Phase 2 deletion-request RPCs.

create extension if not exists pgcrypto;

create schema if not exists auth;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

grant usage on schema public to anon, authenticated;
grant usage on schema auth to anon, authenticated;

create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now()
);

create table public.users (
  id uuid primary key,
  institution_id uuid not null references public.institutions (id),
  email text not null,
  full_name text not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now()
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id),
  role_id uuid not null references public.roles (id),
  status text not null default 'ACTIVE',
  unique (user_id, role_id)
);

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

create table public.user_module_access (
  user_id uuid not null references public.users (id),
  module_code text not null,
  status text not null default 'ACTIVE',
  primary key (user_id, module_code)
);

create table public.admissions_staff_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id),
  institution_id uuid not null references public.institutions (id),
  role_code text not null,
  status text not null default 'ACTIVE'
);

create table public.admission_leads (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  lead_number text not null,
  first_name text not null default 'Test',
  last_name text not null default 'Lead',
  email text,
  mobile text,
  email_normalized text,
  mobile_normalized text,
  source text,
  status text not null default 'NEW',
  external_provider text,
  external_lead_id text,
  programme_id uuid,
  admission_program_offering_id uuid,
  assigned_to_user_id uuid,
  converted_applicant_id uuid,
  converted_application_id uuid,
  deleted_at timestamptz,
  deleted_by uuid references public.users (id),
  created_by uuid references public.users (id),
  updated_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admission_deleted_leads (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_id uuid not null,
  lead_number text not null,
  display_name text not null,
  mobile text,
  email text,
  source text,
  status_before text not null,
  assigned_to_user_id uuid,
  assigned_to_name text,
  programme_id uuid,
  admission_program_offering_id uuid,
  snapshot jsonb not null default '{}'::jsonb,
  deleted_by uuid references public.users (id) on delete set null,
  deleted_by_name text,
  deleted_at timestamptz not null default now(),
  constraint admission_deleted_leads_lead_unique unique (lead_id)
);

create table public.admission_lead_followups (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  lead_id uuid not null references public.admission_leads (id),
  summary text not null default 'note',
  created_at timestamptz not null default now()
);

create table public.admission_lead_calls (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  lead_id uuid not null references public.admission_leads (id),
  created_at timestamptz not null default now()
);

create table public.admission_lead_crm_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  lead_id uuid not null references public.admission_leads (id),
  created_at timestamptz not null default now()
);

create table public.admission_communication_jobs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  lead_id uuid references public.admission_leads (id),
  created_at timestamptz not null default now()
);

create table public.admission_communication_reminders (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  lead_id uuid references public.admission_leads (id),
  created_at timestamptz not null default now()
);

create table public.student_profiles (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  full_name text not null,
  created_at timestamptz not null default now()
);

create or replace function public.current_app_user_id()
returns uuid language sql stable as $$ select auth.uid(); $$;

create or replace function public.current_app_user_institution_id()
returns uuid
language sql stable security definer set search_path = public
as $$ select institution_id from public.users where id = auth.uid(); $$;

create or replace function public.current_app_user_is_active()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.users where id = auth.uid() and status = 'ACTIVE'
  );
$$;

create or replace function public.current_user_has_module(p_module text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.user_module_access a
    where a.user_id = auth.uid()
      and a.module_code = upper(p_module)
      and a.status = 'ACTIVE'
  );
$$;

create or replace function public.is_admissions_module_admin()
returns boolean
language sql stable security definer set search_path = public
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
  )
  or exists (
    select 1 from public.admissions_staff_memberships m
    where m.user_id = auth.uid()
      and m.institution_id = public.current_app_user_institution_id()
      and m.status = 'ACTIVE'
      and m.role_code = 'ADMISSIONS_ADMIN'
  );
$$;

create or replace function public.is_admissions_leads_writer()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.current_app_user_is_active()
    and public.current_user_has_module('ADMISSIONS')
    and (
      public.is_admissions_module_admin()
      or exists (
        select 1 from public.admissions_staff_memberships m
        where m.user_id = auth.uid()
          and m.institution_id = public.current_app_user_institution_id()
          and m.status = 'ACTIVE'
          and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR')
      )
    );
$$;

create or replace function public.admissions_emit_domain_event(
  p_institution_id uuid,
  p_event_type text,
  p_entity_type text,
  p_entity_id uuid,
  p_dedupe_key text,
  p_payload jsonb
) returns void
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id, after_json, metadata
  ) values (
    p_institution_id, auth.uid(), 'SYSTEM', 'DOMAIN_EVENT:' || p_event_type, p_entity_type, p_entity_id,
    coalesce(p_payload, '{}'::jsonb), jsonb_build_object('dedupe', p_dedupe_key)
  );
end;
$$;

revoke all on function public.is_admissions_leads_writer() from public, anon;
grant execute on function public.is_admissions_leads_writer() to authenticated;
revoke all on function public.is_admissions_module_admin() from public, anon;
grant execute on function public.is_admissions_module_admin() to authenticated;
revoke all on function public.current_user_has_module(text) from public, anon;
grant execute on function public.current_user_has_module(text) to authenticated;
revoke all on function public.current_app_user_institution_id() from public, anon;
grant execute on function public.current_app_user_institution_id() to authenticated;
revoke all on function public.current_app_user_is_active() from public, anon;
grant execute on function public.current_app_user_is_active() to authenticated;

-- Seed roles
insert into public.roles (code, name) values
  ('GLOBAL_SUPER_ADMIN', 'Global Super Admin'),
  ('SUPER_ADMIN', 'Super Admin'),
  ('STUDENT', 'Student'),
  ('FACULTY', 'Faculty');
