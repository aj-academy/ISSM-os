-- Phase 4 Storage QA bootstrap (ISOLATED QA PROJECT ONLY).
-- Minimal compatible schema for document recovery + Storage tests.
-- Idempotent. Does not target production.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Core identity tables (create if missing on a fresh QA project)
-- ---------------------------------------------------------------------------
create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now()
);

create table if not exists public.users (
  id uuid primary key,
  institution_id uuid not null references public.institutions (id),
  email text not null,
  full_name text not null,
  phone text,
  status text not null default 'ACTIVE',
  disabled_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Align existing QA DBs created before phone/disabled_at/last_login_at/updated_at existed.
alter table public.users add column if not exists phone text;
alter table public.users add column if not exists disabled_at timestamptz;
alter table public.users add column if not exists last_login_at timestamptz;
alter table public.users add column if not exists updated_at timestamptz not null default now();

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null
);

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id),
  role_id uuid not null references public.roles (id),
  status text not null default 'ACTIVE',
  unique (user_id, role_id)
);

create table if not exists public.campuses (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions (id),
  name text,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid,
  actor_user_id uuid,
  actor_role text,
  action text,
  entity_type text,
  entity_id uuid,
  before_json jsonb,
  after_json jsonb,
  reason text,
  request_id text,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.admissions_staff_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id),
  institution_id uuid not null references public.institutions (id),
  role_code text not null,
  status text not null default 'ACTIVE'
);

create table if not exists public.admission_document_types (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  category text not null,
  code text,
  name text,
  created_at timestamptz not null default now()
);

create table if not exists public.admission_applications (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  application_number text,
  status text not null default 'DRAFT',
  created_at timestamptz not null default now()
);

create table if not exists public.admission_application_documents (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id),
  application_id uuid references public.admission_applications (id),
  document_type_id uuid references public.admission_document_types (id),
  storage_bucket text not null,
  storage_path text not null,
  mime_type text,
  file_size_bytes bigint,
  document_status text not null,
  is_current boolean not null default true,
  original_file_name text,
  updated_at timestamptz default now(),
  created_at timestamptz default now()
);

-- Seed role codes used by Phase 4
insert into public.roles (code, name) values
  ('GLOBAL_SUPER_ADMIN', 'Global Super Admin'),
  ('SUPER_ADMIN', 'Legacy Super Admin'),
  ('STUDENT', 'Student')
on conflict (code) do nothing;

-- Auth helpers required by Phase 4
create or replace function public.is_canonical_global_super_admin()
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
      and r.code = 'GLOBAL_SUPER_ADMIN'
  );
$$;

revoke all on function public.is_canonical_global_super_admin() from public, anon, authenticated;
grant execute on function public.is_canonical_global_super_admin() to authenticated;

create or replace function public.is_admissions_documents_uploader()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admissions_staff_memberships m
    join public.users u on u.id = m.user_id
    where m.user_id = auth.uid()
      and m.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and m.role_code in ('COUNSELLOR', 'ADMISSIONS_MANAGER')
  );
$$;

revoke all on function public.is_admissions_documents_uploader() from public, anon, authenticated;
grant execute on function public.is_admissions_documents_uploader() to authenticated;
