-- Phase 5A Retention QA bootstrap (ISOLATED QA PROJECT ONLY).
-- Adds minimal canonical dependencies for retention / legal-hold RPC tests.
-- Idempotent. Does not target production. Does not enable Gate B.

create extension if not exists pgcrypto;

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

-- Minimal admissions lead tables for Phase 5A eligibility / hold ownership checks.
create table if not exists public.admission_leads (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_number text not null default 'P5A-TEMP',
  first_name text not null default 'QA',
  last_name text not null default 'Lead',
  mobile text not null default '0000000000',
  source text not null default 'OTHER',
  status text not null default 'CLOSED',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.admission_leads add column if not exists deleted_at timestamptz;
alter table public.admission_leads add column if not exists lead_number text;
alter table public.admission_leads add column if not exists first_name text;
alter table public.admission_leads add column if not exists last_name text;
alter table public.admission_leads add column if not exists mobile text;
alter table public.admission_leads add column if not exists source text;
alter table public.admission_leads add column if not exists status text;
alter table public.admission_leads add column if not exists created_at timestamptz;
alter table public.admission_leads add column if not exists updated_at timestamptz;

create table if not exists public.admission_deleted_leads (
  lead_id uuid primary key references public.admission_leads (id) on delete restrict,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  lead_number text,
  display_name text,
  deleted_at timestamptz not null default now(),
  snapshot jsonb not null default '{}'::jsonb
);

create table if not exists public.data_protection_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  request_reference text not null unique,
  institution_id uuid not null references public.institutions (id) on delete restrict,
  record_type text not null default 'ADMISSIONS_LEAD',
  target_lead_id uuid not null references public.admission_leads (id) on delete restrict,
  requester_user_id uuid not null references public.users (id) on delete restrict,
  request_reason text not null,
  status text not null default 'PENDING',
  requested_at timestamptz not null default now(),
  reviewer_user_id uuid references public.users (id) on delete restrict,
  reviewed_at timestamptz,
  decision_reason text,
  cancelled_by_user_id uuid references public.users (id) on delete restrict,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Gate B latch table present, default OFF. Do not enable.
create table if not exists public.data_protection_runtime_flags (
  flag_key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  notes text
);

insert into public.data_protection_runtime_flags (flag_key, enabled, notes)
values ('document_recovery_gate_b', false, 'Phase 5A QA: latch must remain OFF')
on conflict (flag_key) do update
  set enabled = false,
      notes = excluded.notes,
      updated_at = now();

insert into public.roles (code, name) values
  ('GLOBAL_SUPER_ADMIN', 'Global Super Admin'),
  ('SUPER_ADMIN', 'Legacy Super Admin'),
  ('STUDENT', 'Student')
on conflict (code) do nothing;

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

-- Ensure at least two institutions for isolation tests.
insert into public.institutions (name, short_name, status)
select 'Phase5A QA Institution A', 'P5A-A', 'ACTIVE'
where not exists (select 1 from public.institutions where short_name = 'P5A-A');

insert into public.institutions (name, short_name, status)
select 'Phase5A QA Institution B', 'P5A-B', 'ACTIVE'
where not exists (select 1 from public.institutions where short_name = 'P5A-B');
