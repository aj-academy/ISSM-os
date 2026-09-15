-- ISSM College OS
-- Placement Phase 1: Company Master
-- Additive only. Does not modify Phase 2–8C migrations.
-- Does not create Placement drives, eligibility, offers, or a second student table.
-- Does not extend the frozen V1 role catalogue.

-- ---------------------------------------------------------------------------
-- Company Master
-- ---------------------------------------------------------------------------
create table public.placement_companies (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  company_code text not null,
  company_name text not null,
  industry text,
  website text,
  status text not null default 'ACTIVE',
  contact_person_name text,
  contact_person_email text,
  contact_person_mobile text,
  internal_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_companies_status_check check (status in ('ACTIVE', 'INACTIVE')),
  constraint placement_companies_code_not_blank check (length(btrim(company_code)) > 0),
  constraint placement_companies_name_not_blank check (length(btrim(company_name)) > 0)
);

create unique index placement_companies_institution_code_uidx
  on public.placement_companies (institution_id, lower(btrim(company_code)));
create unique index placement_companies_institution_name_uidx
  on public.placement_companies (institution_id, lower(btrim(company_name)));
create index placement_companies_institution_status_idx
  on public.placement_companies (institution_id, status);
create index placement_companies_institution_updated_idx
  on public.placement_companies (institution_id, updated_at desc);

create trigger placement_companies_set_updated_at
before update on public.placement_companies
for each row execute function public.set_updated_at();

comment on table public.placement_companies is
  'Placement Company Master. Super Admin manage only in Phase 1. Contact fields and internal_notes are admin-private.';
comment on column public.placement_companies.internal_notes is
  'Placement/Admin-private. Must not be exposed to students.';
comment on column public.placement_companies.contact_person_email is
  'Placement/Admin-private contact. Must not be exposed to students in Phase 1.';
comment on column public.placement_companies.contact_person_mobile is
  'Placement/Admin-private contact. Must not be exposed to students in Phase 1.';

-- ---------------------------------------------------------------------------
-- Grants and RLS — no public/anon access, no DELETE
-- ---------------------------------------------------------------------------
revoke all on table public.placement_companies from public, anon, authenticated;
grant select, insert, update on table public.placement_companies to authenticated;

alter table public.placement_companies enable row level security;
alter table public.placement_companies force row level security;

create policy placement_companies_select_super_admin
on public.placement_companies
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_companies_insert_super_admin
on public.placement_companies
for insert
to authenticated
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_companies_update_super_admin
on public.placement_companies
for update
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);
